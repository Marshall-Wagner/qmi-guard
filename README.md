# qmi-guard

Keeps a Quectel 5G modem on the in-kernel `qmi_wwan` driver on X-WRT 26.10,
where Quectel's out-of-tree `qmi_wwan_q` driver breaks the QMI WAN connection.
It checks which driver has the modem, fixes it on demand, and corrects it at
every boot before the network starts.

It is plain shell (`PKGARCH:=all`), so one build works on any architecture.

## Symptom

The QMI WAN interface keeps going down and coming back up, and the system log
(`logread`) shows:

```
Device only supports raw-ip mode but is missing this required driver attribute: /sys/class/net/wwan0/qmi/raw_ip
```

If the QMI control device is missing entirely, OpenWrt's QMI handler stops
earlier with this message instead:

```
The specified control device does not exist
```

To check whether the vendor driver is the cause:

```sh
lsmod | grep qmi                                  # qmi_wwan_q listed = vendor driver loaded
ls /sys/bus/usb/drivers/qmi_wwan_q/ 2>/dev/null   # an entry like 2-1:1.4 = it owns the modem
ls /sys/class/net/wwan0/qmi/raw_ip                # missing = the driver has no raw-IP switch
ls -l /dev/cdc-wdm0                               # missing = no QMI control device
```

## Tested on

| | |
|---|---|
| X-WRT | `X-WRT-docker 26.10_b202611201234 Stonking` (OpenWrt 26.10 base) |
| Kernel | 6.18.64 |
| Hardware | x86_64 VM on Proxmox, modem passed through over USB |
| Modem | Quectel RM520N-GLAA, over USB |
| Package | qmi-guard 1.0.0-r4 and luci-app-qmi-guard 1.0.0-r3 (`.apk`, built with the OpenWrt 26.10 SDK) |
| Date | 2026-11-27 (check on r4; `fix` on r2, and its steps have not changed since) |

This bug comes from the driver and the USB connection, so the modem's
model and firmware version don't change it. `qmi_wwan_q` is Quectel's driver and only claims Quectel
modems, so modems from other makers aren't affected. QMI itself is Qualcomm's
modem control protocol and also runs over PCIe, but `qmi_wwan` and
`qmi_wwan_q` are USB drivers, so this bug only affects modems connected over
USB, such as an M.2 modem in a USB adapter. In PCIe mode the modem uses a
different driver (MHI), and this package doesn't apply.

If you are building a USB setup with an RM520N, get the RM520N-GLAA. The GLAP
variant only works in PCIe mode, so it won't work in a USB adapter.

Other OpenWrt-based firmware, such as ROOter, is untested. qmi-guard only
helps where `qmi_wwan_q` claims the modem and the WAN fails as described
above. If your WAN works with `qmi_wwan_q`, don't install qmi-guard, because its
boot service would move the modem to `qmi_wwan`. Its WAN checks and `fix` look for
an interface with netifd's `qmi` protocol. If your firmware brings the modem
up another way, set `option interface` in `/etc/config/qmiguard` and try
`qmi-guard fix` from the LAN first. Build with the SDK for your firmware's
OpenWrt release. Releases before 25.x use `.ipk` packages and `opkg install`
instead of `.apk`.

## What is known and what is not

Observed:

- Both drivers were loaded, and the modem was bound to `qmi_wwan_q`. Both
  drivers match the modem's USB interface and whichever binds first owns it,
  so the result can change from one boot to the next.
- `/dev/cdc-wdm0` was always there, but with `qmi_wwan_q` bound there was no
  `/sys/class/net/wwan0/qmi/raw_ip` file, the switch netifd uses to put the
  driver in raw-IP mode. netifd logged the raw-ip error above, and the WAN
  looped between down and up.
- Unloading `qmi_wwan_q` and reloading `qmi_wwan` (what `qmi-guard fix` does)
  brought the WAN back. With the package installed, the boot service puts the
  modem on `qmi_wwan` before the WAN starts, and the WAN comes up normally
  after a reboot.

Not confirmed: why `qmi_wwan_q` fails on 26.10. It could be a kernel change the
out-of-tree driver has not caught up with, or a packaging change in X-WRT. If
you know, please open an issue.

## Why not switch the modem to ECM mode?

In ECM mode the modem does its own NAT and gives your router a private
address, so a static IP stays on the modem, and servers or peer-to-peer games
behind your router can't be reached from outside. With QMI your router gets
the carrier's address directly, which is why qmi-guard fixes QMI instead of
switching modes.

If you don't have a static IP, ECM mode may be the better choice, and X-WRT
supports it with its built-in interface settings (qmi-guard isn't needed
then). On the tested setup, several indoor antennas kept a stable connection
in ECM mode but kept dropping in QMI mode. QMI needed a better antenna with
more gain to stay connected.

The modem's USB network mode is set with the AT command
`AT+QCFG="usbnet",<mode>`: `0` is QMI (Quectel calls it RMNET), which this
package is for, and `1` is ECM. Send `AT+QCFG="usbnet"` to see the current
mode, and `AT+CFUN=1,1` to restart the modem after changing it.

For the whole setup this package came from (choosing the modem, enclosure
and antenna, the carrier plan and static IP, and getting peer-to-peer games
working), see my
[DIY 5G home internet guide](https://marshall-wagner.github.io/diy-5g-home-internet/).

## ModemManager

If ModemManager is running, it can undo the fix. Each time the driver is
reloaded, ModemManager detects the modem as new and starts setting it up
through the same control device and network port that netifd's `qmi` protocol
is using. On the tested router, with ModemManager running, the WAN got an
address and dropped one second later, twice, each time in the same second
that ModemManager re-detected the modem. With ModemManager stopped, the same
fix kept the connection.

In `logread`, look for a `creating modem with plugin 'quectel'` line at the
same time as netifd's `Network device 'wwan0' link is down`. While both
programs use the control device, netifd's QMI script may also log
`Request timed out` and `Failed to parse message data`.

If no interface uses `proto 'modemmanager'`, turn it off:

```
/etc/init.d/modemmanager stop
/etc/init.d/modemmanager disable
```

`qmi-guard` warns when ModemManager is running or set to start at boot.

## What it does

| Command | What happens |
|---|---|
| `qmi-guard` | Read-only report: which driver is loaded, which one the modem is bound to, `/dev/cdc-wdm0`, the blacklist, whether [ModemManager](#modemmanager) is running, the WAN interface and address, and the modem's data session. Exit code 0 = healthy, 1 = problem. |
| `qmi-guard fix` | Takes the WAN down, unloads `qmi_wwan_q`, reloads `qmi_wwan`, waits for `/dev/cdc-wdm0`, brings the WAN up, then re-runs the check. **Internet is down for about a minute.** |
| Boot service | `/etc/init.d/qmi-guard` runs before the network starts (START=19). If the vendor driver is loaded, it swaps to `qmi_wwan` so the WAN comes up on the right driver, then writes a full report to the system log 2 minutes later. |
| `/etc/init.d/qmi-guard fix` | Runs `qmi-guard fix` in the background and returns at once. Progress goes to the system log. The web interface uses this. |

Run it from an SSH session or the router's console, or install the optional
[web interface](#web-interface-optional).
Results go to the system log too: `logread -e qmi-guard`.

## Files

```
README.md                          this file
LICENSE                            MIT license (both packages)
docs/web-page.png                  screenshot of the web interface
qmi-guard/
  Makefile                         OpenWrt package definition
  files/qmi-guard                  the checker (installed to /usr/sbin)
  files/qmi-guard.init             boot service (installed to /etc/init.d)
  files/qmi-guard.config           settings (installed to /etc/config/qmiguard)
luci-app-qmi-guard/                optional web interface
  Makefile                         OpenWrt package definition
  htdocs/.../view/qmi-guard.js     the page
  root/usr/share/luci/menu.d/      menu entry (Network > QMI Guard)
  root/usr/share/rpcd/acl.d/       the only commands the page may run
```

## Download

Ready-made `.apk` files, with SHA256 checksums, are on the
[latest release](https://github.com/Marshall-Wagner/qmi-guard/releases/latest).
They work on any CPU and need firmware that uses `apk` packages (OpenWrt 25.x
or newer). To build them yourself, or for older firmware that uses `.ipk`
packages, see the next section.

## Build with the OpenWrt SDK (Ubuntu 26.10)

1. On X-WRT, check which OpenWrt release it is based on:
   `cat /etc/openwrt_release`
   Use the SDK from the same release series. The CPU target does not matter
   for this package, but the release decides the package format (`.apk` on
   25.x and newer).
2. Install the build prerequisites:
   ```
   sudo apt install build-essential gawk gettext git libncurses-dev python3 rsync unzip wget file zstd
   ```
3. Download the SDK for that release from
   `https://downloads.openwrt.org/releases/<version>/targets/x86/64/`
   (the file named `openwrt-sdk-...Linux-x86_64.tar.zst`), then extract it:
   ```
   tar --zstd -xf openwrt-sdk-*.tar.zst
   cd openwrt-sdk-*/
   ```
4. Copy the package in and build it:
   ```
   cp -r /path/to/repo/qmi-guard package/    # repo = the folder with this README
   make defconfig
   make package/qmi-guard/compile V=s
   find bin -name 'qmi-guard*'
   ```
   The result is something like `bin/packages/x86_64/base/qmi-guard-1.0.0-r4.apk`.
   Keep a copy next to your X-WRT firmware images.

## Install on X-WRT

1. Copy the `.apk` to the router from a computer on the LAN (use your router's
   LAN address):
   ```
   scp -O qmi-guard-1.0.0-r4.apk root@192.168.15.1:/tmp/
   ```
   (`-O` is needed because OpenWrt's SSH server has no SFTP support.)
2. Install it from an SSH session or the router's console. The package is not
   signed with a key X-WRT trusts, so the web UI's package upload may refuse
   it:
   ```
   apk add --allow-untrusted /tmp/qmi-guard-1.0.0-r4.apk
   ```
3. Run `qmi-guard`.

## Web interface (optional)

`luci-app-qmi-guard` adds a page at **Network > QMI Guard** in the X-WRT web
interface. It shows the same report as `qmi-guard`, the recent qmi-guard lines
from the system log, **Check again** and **Fix now** buttons, and the settings
listed below. It is a separate package in the `luci-app-qmi-guard` folder, and
it needs qmi-guard 1.0.0-r2 or newer.

![The QMI Guard page under Network in the X-WRT web interface, showing a healthy report](docs/web-page.png)

Download it from the same
[release](https://github.com/Marshall-Wagner/qmi-guard/releases/latest), or
build it in the same SDK, with qmi-guard also in `package/`:

```
cp -r /path/to/repo/luci-app-qmi-guard package/
make package/luci-app-qmi-guard/compile V=s
find bin -name 'luci-app-qmi-guard*'
```

Install it from the console the same way as qmi-guard
(`apk add --allow-untrusted`), then reload the web page.

**Fix now** runs the same steps as `qmi-guard fix`, in the background, and the
page shows progress from the log. It takes the WAN down for about a minute, so
use it from the LAN, not over a VPN that runs through the 5G connection.

Tested on the router listed above (2026-11-27): the status report, the log,
**Fix now** and saving settings all work.

## After every X-WRT upgrade or reinstall

1. **Before:** LuCI System > Backup / Flash Firmware > Generate archive. If
   X-WRT runs in a virtual machine, take a snapshot or backup of it too.
2. Upgrade.
3. Reinstall the `.apk` files: qmi-guard, and luci-app-qmi-guard if you use
   it (an upgrade does not keep added packages, but `/etc/config/qmiguard` is
   kept).
4. Run `qmi-guard`. Every line should be `[ OK ]`.
5. If anything says `[FAIL]`, run `qmi-guard fix` **over SSH from the LAN or on
   the router's console, never over a VPN that runs through the 5G WAN** (such
   as WireGuard). The fix takes the 5G WAN down, and the VPN with it.
6. If it warns that `qmi_wwan_q` is set to autoload and is not blacklisted,
   blacklist it and make upgrades keep the file:
   ```
   echo "blacklist qmi_wwan_q" >> /etc/modules.conf
   echo "/etc/modules.conf" >> /etc/sysupgrade.conf
   ```
   Use `/etc/modules.conf`, not `/etc/modprobe.d/`. OpenWrt's module loader
   reads blacklists only from `/etc/modules.conf`.
7. If it warns about ModemManager, turn it off again (see
   [ModemManager](#modemmanager)). An upgrade can turn it back on.
8. If you reach your network remotely through a VPN over the 5G WAN, test it
   from outside, for example from a phone on cellular data.

## Settings (`/etc/config/qmiguard`)

| Option | Default | Meaning |
|---|---|---|
| `enabled` | `1` | `0` turns off the boot-time correction (the checker still works) |
| `good_module` | `qmi_wwan` | driver that should run the modem |
| `bad_module` | `qmi_wwan_q` | driver that must stay unloaded |
| `interface` | (auto) | WAN interface; auto-detect picks the first one with proto `qmi` |
| `device` | (auto) | QMI control device; auto-detect reads it from that interface, else `/dev/cdc-wdm0` |
| `addr_wait` | `120` | seconds `fix` waits for a WAN address |

## Limits

- The blacklist check looks for a `blacklist qmi_wwan_q` line in
  `/etc/modules.conf`, the only place OpenWrt's module loader reads blacklists
  from, and for an autoload entry in `/etc/modules.d/*`. The runtime checks
  (loaded, bound, device, WAN) are what matter most.
- The data-session line needs `uqmi` and `timeout`, and is skipped without them.
- Before going on the router, it was tested on 2026-11-12 against simulated
  router states (healthy, broken after an upgrade, `fix`, boot service) under
  `dash`, with a BusyBox syntax check. For testing on the real router, see
  [Tested on](#tested-on).
