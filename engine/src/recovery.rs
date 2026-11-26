//! Documented recovery candidates. An ARP reply is not proof of bootloader or model.
use crate::{devices, firmware::VerifiedFirmware, tftp};
use std::{net::{Ipv4Addr, SocketAddr}, io};
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Profile {
    pub local: Ipv4Addr,
    pub remote: Ipv4Addr,
    pub port: u16,
    pub filename: &'static str,
    pub documented_wrq: bool,
}
pub fn profile(code: &str) -> Option<Profile> {
    let documented_wrq = match code {
        "iptime-ax3000se" => true,
        "iptime-ax3000sm" => false, // OEM wizard documented; raw WRQ still needs capture.
        _ => return None,
    };
    Some(Profile { local: Ipv4Addr::new(192,168,0,100), remote: Ipv4Addr::new(192,168,0,1), port:69, filename:"ipTIME_FIRM_WARE", documented_wrq })
}
/// Normal builds require physical verification. A separate lab feature allows only
/// the documented SE protocol on isolated hardware with explicit operator consent.
pub fn transfer_allowed(code: &str, lab: bool) -> bool {
    let Some(p) = profile(code) else { return false; };
    p.documented_wrq && (devices::find(code).is_some_and(|d| d.recovery_verified) || lab)
}
/// No frontend supplied address, filename, or bytes. Final ACK is not flash completion.
pub fn transfer(code: &str, firmware: &VerifiedFirmware, lab: bool, progress: impl FnMut(usize)) -> io::Result<()> {
    if !transfer_allowed(code, lab) { return Err(io::Error::new(io::ErrorKind::PermissionDenied,"unverified recovery profile")); }
    let p = profile(code).ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput,"unsupported device"))?;
    let bytes = firmware.bytes_for(code).map_err(|e| io::Error::new(io::ErrorKind::InvalidData,e.message()))?;
    tftp::upload(SocketAddr::from((p.local,0)), SocketAddr::from((p.remote,p.port)),p.filename,bytes,tftp::Options::default(),progress)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn profiles_and_gate() {
        let p=profile("iptime-ax3000se").unwrap();
        assert_eq!(p.local, Ipv4Addr::new(192,168,0,100));
        assert_eq!(p.remote, Ipv4Addr::new(192,168,0,1));
        assert_eq!(p.filename,"ipTIME_FIRM_WARE");
        assert!(!transfer_allowed("iptime-ax3000se",false));
        assert!(transfer_allowed("iptime-ax3000se",true));
        assert!(!transfer_allowed("iptime-ax3000sm",true));
        assert!(profile("iptime-a3004t").is_none());
    }
}
