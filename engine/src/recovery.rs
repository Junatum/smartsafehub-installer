//! Documented recovery candidates. An ARP reply is not proof of bootloader or model.
use crate::{firmware::VerifiedFirmware, tftp};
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
        "iptime-ax3000se" | crate::devices::Q => true,
        "iptime-ax3000sm" => false, // OEM wizard documented, raw WRQ still needs capture.
        _ => return None,
    };
    Some(Profile { local: Ipv4Addr::new(192,168,0,100), remote: Ipv4Addr::new(192,168,0,1), port:69, filename:"ipTIME_FIRM_WARE", documented_wrq })
}
/// Only explicitly supported profiles may transfer. Physical validation is a release
/// requirement, not a separate build mode. Neither model is marked verified yet.
pub fn transfer_allowed(code: &str) -> bool {
    profile(code).is_some()
}
/// No frontend supplied address, filename, or bytes. Final ACK is not flash completion.
pub fn transfer(code: &str, firmware: &VerifiedFirmware, progress: impl FnMut(usize), stats:&mut tftp::TransferStats, setup:impl FnOnce(&std::net::UdpSocket)->io::Result<()>) -> io::Result<()> {
    if !transfer_allowed(code) { return Err(io::Error::new(io::ErrorKind::PermissionDenied,"unsupported recovery profile")); }
    let p = profile(code).ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput,"unsupported device"))?;
    let bytes = firmware.bytes_for(code).map_err(|e| io::Error::new(io::ErrorKind::InvalidData,e.message()))?;
    tftp::upload_with_socket_setup(SocketAddr::from((p.local,0)), SocketAddr::from((p.remote,p.port)),p.filename,bytes,tftp::Options::default(),progress,stats,setup)
}
/// Local Factory test images use the same fixed transport, with independent model/expiry checks.
pub fn transfer_local_factory(code: &str, firmware: &crate::firmware::LocalFactory, progress: impl FnMut(usize), stats: &mut tftp::TransferStats, setup:impl FnOnce(&std::net::UdpSocket)->io::Result<()>) -> io::Result<()> {
    let p = profile(code).ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput,"unsupported device"))?;
    let bytes = firmware.bytes_for(code).map_err(|e| io::Error::new(io::ErrorKind::InvalidData,e.message()))?;
    tftp::upload_with_socket_setup(SocketAddr::from((p.local,0)), SocketAddr::from((p.remote,p.port)),p.filename,bytes,tftp::Options::default(),progress,stats,setup)
}
/// Stock images have a distinct local type and cannot enter the Hub install path.
pub fn transfer_stock(code: &str, firmware: &crate::stock::LocalStock, progress: impl FnMut(usize), stats:&mut tftp::TransferStats, setup:impl FnOnce(&std::net::UdpSocket)->io::Result<()>) -> io::Result<()> {
    let p = profile(code).ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput,"unsupported device"))?;
    let bytes = firmware.bytes_for(code).map_err(|e| io::Error::new(io::ErrorKind::InvalidData,e))?;
    tftp::upload_with_socket_setup(SocketAddr::from((p.local,0)), SocketAddr::from((p.remote,p.port)),p.filename,bytes,tftp::Options::default(),progress,stats,setup)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn supported_profiles_and_unsupported_models() {
        let p=profile("iptime-ax3000se").unwrap();
        assert_eq!(p.local, Ipv4Addr::new(192,168,0,100));
        assert_eq!(p.remote, Ipv4Addr::new(192,168,0,1));
        assert_eq!(p.filename,"ipTIME_FIRM_WARE");
        assert!(transfer_allowed("iptime-ax3000se"));
        assert_eq!(profile(crate::devices::Q), Some(p));
        assert!(crate::devices::find(crate::devices::Q).is_none());
        assert!(crate::stock::prepare(crate::devices::Q,b"abc",true,".bin").is_err());
        let sm=profile("iptime-ax3000sm").unwrap();
        assert!(!sm.documented_wrq);
        assert!(p.documented_wrq);
        assert_eq!((sm.local,sm.remote,sm.port,sm.filename),(p.local,p.remote,p.port,p.filename));
        assert!(transfer_allowed("iptime-ax3000sm"));
        assert!(!transfer_allowed("iptime-a3004t"));
        assert!(!transfer_allowed("unknown"));
        assert!(!transfer_allowed(""));
        assert!(profile("iptime-a3004t").is_none());
    }
}
