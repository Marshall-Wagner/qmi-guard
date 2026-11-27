include $(TOPDIR)/rules.mk

PKG_NAME:=qmi-guard
PKG_VERSION:=1.0.0
PKG_RELEASE:=4
PKG_LICENSE:=MIT
PKG_MAINTAINER:=Marshall Wagner

include $(INCLUDE_DIR)/package.mk

define Package/qmi-guard
  SECTION:=net
  CATEGORY:=Network
  TITLE:=Check and enforce the in-kernel qmi_wwan driver for a QMI modem
  PKGARCH:=all
endef

define Package/qmi-guard/description
 Checks that a Quectel QMI modem is driven by the in-kernel qmi_wwan driver
 rather than the out-of-tree qmi_wwan_q driver, that /dev/cdc-wdm0 exists,
 and that the QMI WAN interface is up. A boot service corrects the driver
 state before the network starts.
endef

define Package/qmi-guard/conffiles
/etc/config/qmiguard
endef

define Build/Compile
endef

define Package/qmi-guard/install
	$(INSTALL_DIR) $(1)/usr/sbin $(1)/etc/init.d $(1)/etc/config
	$(INSTALL_BIN) ./files/qmi-guard $(1)/usr/sbin/qmi-guard
	$(INSTALL_BIN) ./files/qmi-guard.init $(1)/etc/init.d/qmi-guard
	$(INSTALL_CONF) ./files/qmi-guard.config $(1)/etc/config/qmiguard
endef

$(eval $(call BuildPackage,qmi-guard))
