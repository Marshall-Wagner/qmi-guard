'use strict';
'require view';
'require form';
'require fs';
'require ui';
'require poll';
'require dom';

// LuCI page for qmi-guard: the health report, a fix button, the recent log,
// and the settings in /etc/config/qmiguard. Every command run here must be
// listed in /usr/share/rpcd/acl.d/luci-app-qmi-guard.json.
//
// Text from commands is always passed to E()/dom.content() inside an array,
// so it is added as plain text, never as HTML.

function runCheck() {
	return fs.exec('/usr/sbin/qmi-guard', [ 'check' ]).then(function(res) {
		return { code: res.code, text: res.stdout || res.stderr || '' };
	}).catch(function(err) {
		return { code: -1, text: _('Could not run qmi-guard: %s').format(err.message) };
	});
}

function readLog() {
	return fs.exec('/sbin/logread', [ '-e', 'qmi-guard' ]).then(function(res) {
		return (res.stdout || '').split('\n').filter(function(line) { return line !== ''; });
	}).catch(function() {
		return [];
	});
}

// The last "RESULT:" line in the log. Every check, including the one at the
// end of a fix, writes a new one.
function lastResult(lines) {
	for (var i = lines.length - 1; i >= 0; i--)
		if (lines[i].indexOf('RESULT:') !== -1)
			return lines[i];
	return null;
}

function summary(check) {
	if (check.code === 0 && check.text.indexOf('[WARN]') !== -1)
		return E('div', { 'class': 'alert-message warning' }, [ _('No problems found, but see the warnings below.') ]);
	if (check.code === 0)
		return E('div', { 'class': 'alert-message success' }, [ _('Healthy: no problems found.') ]);
	if (check.code === 1)
		return E('div', { 'class': 'alert-message error' }, [ _('Problem found. See the report below, or use Fix now.') ]);
	return E('div', { 'class': 'alert-message warning' }, [ _('The check could not run.') ]);
}

function logText(lines) {
	return lines.length ? lines.slice(-40).join('\n') : _('No qmi-guard messages in the system log.');
}

return view.extend({
	load: function() {
		return Promise.all([ runCheck(), readLog() ]);
	},

	showCheck: function(check) {
		dom.content(document.getElementById('qmi-guard-summary'), summary(check));
		dom.content(document.getElementById('qmi-guard-report'), [ check.text ]);
	},

	showLog: function(lines) {
		dom.content(document.getElementById('qmi-guard-log'), [ logText(lines) ]);
	},

	handleCheck: function() {
		return Promise.all([ runCheck(), readLog() ]).then(L.bind(function(data) {
			this.showCheck(data[0]);
			this.showLog(data[1]);
		}, this));
	},

	handleFix: function() {
		ui.showModal(_('Run qmi-guard fix?'), [
			E('p', {}, [ _('This takes the WAN down, switches the modem to the in-kernel driver and brings the WAN back up. Internet is down for about a minute.') ]),
			E('p', {}, [ _('If you opened this page over a VPN that runs through the 5G connection, such as WireGuard, you will lose this page until the WAN is back. Run the fix from the LAN instead.') ]),
			E('div', { 'class': 'right' }, [
				E('button', { 'class': 'btn cbi-button', 'click': ui.hideModal }, [ _('Cancel') ]),
				' ',
				E('button', {
					'class': 'btn cbi-button cbi-button-negative',
					'click': ui.createHandlerFn(this, 'startFix')
				}, [ _('Run fix') ])
			])
		]);
	},

	startFix: function() {
		return readLog().then(L.bind(function(before) {
			var previous = lastResult(before);

			return fs.exec('/etc/init.d/qmi-guard', [ 'fix' ]).then(L.bind(function(res) {
				ui.hideModal();
				if (res.code !== 0)
					throw new Error(_('exit code %d').format(res.code));
				this.watchFix(previous);
			}, this));
		}, this)).catch(function(err) {
			ui.hideModal();
			ui.addNotification(null, E('p', {}, [ _('Could not start the fix: %s').format(err.message) ]), 'error');
		});
	},

	// Refresh the log every 5 seconds until the fix writes a new RESULT line
	// (or 5 minutes pass), then run the check again.
	watchFix: function(previous) {
		var self = this;
		var started = Date.now();

		dom.content(document.getElementById('qmi-guard-summary'),
			E('div', { 'class': 'alert-message notice' }, [ _('Fix running. The log below updates every 5 seconds.') ]));

		var step = function() {
			return readLog().then(function(lines) {
				var last = lastResult(lines);

				self.showLog(lines);

				if ((last !== null && last !== previous) || Date.now() - started > 300000) {
					poll.remove(step);
					return self.handleCheck();
				}
			});
		};

		poll.add(step, 5);
	},

	render: function(data) {
		var check = data[0], logLines = data[1];
		var m, s, o;

		m = new form.Map('qmiguard');

		s = m.section(form.NamedSection, 'main', 'qmiguard', _('Settings'));

		o = s.option(form.Flag, 'enabled', _('Correct the driver at boot'),
			_('When off, the boot service does nothing. The check and Fix now still work.'));
		o.default = '1';
		o.rmempty = false;

		o = s.option(form.Value, 'good_module', _('Driver to use'));
		o.placeholder = 'qmi_wwan';

		o = s.option(form.Value, 'bad_module', _('Driver to keep off'));
		o.placeholder = 'qmi_wwan_q';

		o = s.option(form.Value, 'interface', _('WAN interface'),
			_('Leave empty to use the first interface with protocol QMI.'));

		o = s.option(form.Value, 'device', _('Control device'),
			_('Leave empty to read it from the WAN interface, falling back to /dev/cdc-wdm0.'));

		o = s.option(form.Value, 'addr_wait', _('Seconds to wait for a WAN address'),
			_('How long a fix waits for the WAN to get an address.'));
		o.datatype = 'uinteger';
		o.placeholder = '120';

		var status = E('div', { 'class': 'cbi-section' }, [
			E('h3', {}, [ _('Status') ]),
			E('div', { 'id': 'qmi-guard-summary' }, [ summary(check) ]),
			E('pre', { 'id': 'qmi-guard-report', 'style': 'white-space:pre-wrap' }, [ check.text ]),
			E('div', { 'style': 'margin:0.5em 0 1.5em' }, [
				E('button', {
					'class': 'btn cbi-button cbi-button-action',
					'click': ui.createHandlerFn(this, 'handleCheck')
				}, [ _('Check again') ]),
				' ',
				E('button', {
					'class': 'btn cbi-button cbi-button-negative',
					'click': ui.createHandlerFn(this, 'handleFix')
				}, [ _('Fix now…') ])
			]),
			E('h3', {}, [ _('Recent log') ]),
			E('pre', { 'id': 'qmi-guard-log', 'style': 'white-space:pre-wrap' }, [ logText(logLines) ])
		]);

		return m.render().then(function(mapEl) {
			return E('div', {}, [
				E('h2', {}, [ _('QMI Guard') ]),
				E('div', { 'class': 'cbi-map-descr' }, [
					_('Keeps a Quectel modem on the in-kernel qmi_wwan driver instead of Quectel\'s qmi_wwan_q driver.')
				]),
				status,
				mapEl
			]);
		});
	}
});
