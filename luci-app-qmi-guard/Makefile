include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-qmi-guard
PKG_VERSION:=1.0.0
PKG_RELEASE:=3
PKG_LICENSE:=MIT
PKG_MAINTAINER:=Marshall Wagner

include $(INCLUDE_DIR)/package.mk

# LuCI itself is not listed in DEPENDS so the package builds in a plain SDK
# without the LuCI feed. X-WRT ships with LuCI.
define Package/luci-app-qmi-guard
  SECTION:=luci
  CATEGORY:=LuCI
  SUBMENU:=3. Applications
  TITLE:=Web interface for qmi-guard
  DEPENDS:=+qmi-guard
  PKGARCH:=all
endef

define Package/luci-app-qmi-guard/description
 A LuCI page for qmi-guard: the health report, the recent log, a button to
 run the fix, and the settings in /etc/config/qmiguard.
endef

define Build/Compile
endef

define Package/luci-app-qmi-guard/install
	$(INSTALL_DIR) $(1)/www
	$(CP) ./htdocs/* $(1)/www/
	$(CP) ./root/* $(1)/
endef

# Clear LuCI's menu cache and reload rpcd so the page and its permissions show up.
define Package/luci-app-qmi-guard/postinst
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] || {
	rm -f /tmp/luci-indexcache /tmp/luci-indexcache.*
	rm -rf /tmp/luci-modulecache/
	killall -HUP rpcd 2>/dev/null
}
exit 0
endef

$(eval $(call BuildPackage,luci-app-qmi-guard))
