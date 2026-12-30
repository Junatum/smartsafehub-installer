#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Device {
    pub code: &'static str,
    pub model: &'static str,
    pub profile: &'static str,
    pub image_suffix: &'static str,
    // Recovery IPs and transport direction must be validated on physical hardware.
    pub recovery_verified: bool,
}
pub const DEVICES: [Device; 1] = [
    Device { code: "iptime-ax3000sm", model: "ipTIME AX3000SM", profile: "iptime_ax3000sm", image_suffix: "iptime_ax3000sm-squashfs-factory.bin", recovery_verified: false },
];
pub const Q: &str = "iptime-ax3000q";
pub const SE: &str = "iptime-ax3000se";
// Same board, flash and volume layout, so both use one workflow (macOS and Windows).
// Only the names, the manufacturer product code and the OEM images differ.
pub const Q_DEVICES: [Device; 2] = [
    Device { code: Q, model: "ipTIME AX3000Q", profile: "iptime_ax3000q", image_suffix: "iptime_ax3000q-squashfs-factory.bin", recovery_verified: false },
    Device { code: SE, model: "ipTIME AX3000SE", profile: "iptime_ax3000se", image_suffix: "iptime_ax3000se-squashfs-factory.bin", recovery_verified: false },
];
pub fn q_device(code: &str) -> Option<&'static Device> { Q_DEVICES.iter().find(|d| d.code == code) }
pub fn is_q(code: &str) -> bool { q_device(code).is_some() }
/// Product code in the ipTIME image header, bootloader environment and OEM page.
pub fn oem_product(code: &str) -> Option<&'static str> {
    match code { Q => Some("ax3000q"), SE => Some("ax3kse"), _ => None }
}
pub fn local_model(code: &str) -> bool {
    code == "iptime-ax3000sm" || is_q(code)
}
pub fn find(code: &str) -> Option<&'static Device> { DEVICES.iter().find(|d| d.code == code) }
impl Device {
    pub fn accepts_filename(&self, name: &str) -> bool {
        !name.contains('/') && !name.contains('\\') && !name.contains('\0') &&
        name.ends_with(self.image_suffix) &&
        (name == self.image_suffix || name.strip_suffix(self.image_suffix).is_some_and(|p| p.ends_with('-')))
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn catalog_is_fail_closed() {
        assert!(find("iptime-a3004t").is_none());
        for d in DEVICES.iter().chain(&Q_DEVICES) { assert!(!d.recovery_verified); assert!(d.accepts_filename(&format!("openwrt-{}", d.image_suffix))); }
    }
    #[test] fn shared_workflow_models_keep_their_own_names() {
        for (code, product) in [(Q, "ax3000q"), (SE, "ax3kse")] {
            let d = q_device(code).unwrap();
            assert!(is_q(code) && local_model(code) && find(code).is_none());
            assert_eq!(d.profile, code.replace('-', "_"));
            assert_eq!(oem_product(code), Some(product));
            for other in DEVICES.iter().chain(&Q_DEVICES).filter(|o| o.code != code) { assert!(!d.accepts_filename(other.image_suffix)); }
        }
        for code in ["iptime-ax3000sm", "iptime-a3004t", "ax3000q", ""] { assert!(!is_q(code) && oem_product(code).is_none()); }
    }
    #[test] fn wrong_model_and_sysupgrade_rejected() {
        let d = find("iptime-ax3000sm").unwrap();
        assert!(!d.accepts_filename(Q_DEVICES[1].image_suffix));
        assert!(!d.accepts_filename("iptime_ax3000sm-squashfs-sysupgrade.bin"));
        assert!(!d.accepts_filename("../iptime_ax3000sm-squashfs-factory.bin"));
    }
}
