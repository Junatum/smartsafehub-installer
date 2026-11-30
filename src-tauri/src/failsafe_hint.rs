//! Optional OpenWrt preinit broadcast hint, never proof of recovery identity.
use std::{io::ErrorKind, net::{Ipv4Addr, SocketAddr, UdpSocket}, time::{Duration, Instant}};
const WINDOW: Duration = Duration::from_secs(45);
const MESSAGE: &[u8] = b"Please press button now to enter failsafe";
fn matches_hint(peer: SocketAddr, bytes: &[u8]) -> bool {
    peer.ip() == std::net::IpAddr::V4(Ipv4Addr::new(192,168,1,1)) &&
        (bytes == MESSAGE || bytes.strip_suffix(b"\0") == Some(MESSAGE) || bytes.strip_suffix(b"\n") == Some(MESSAGE))
}
pub fn wait() -> Result<bool,String> {
    // Broadcasts may arrive on any interface. Physical isolation is required;
    // this advisory signal never authorizes SSH or a destructive operation.
    let socket=UdpSocket::bind((Ipv4Addr::UNSPECIFIED,4919)).map_err(|_|"UDP 4919 감지를 시작할 수 없습니다. LED를 보고 수동으로 진입하세요.")?;
    let start=Instant::now();
    let mut buf=[0u8;256];
    while let Some(left)=WINDOW.checked_sub(start.elapsed()) {
        if left.is_zero() {break;}
        socket.set_read_timeout(Some(left.min(Duration::from_millis(250)))).map_err(|_|"부팅 신호 감지를 설정하지 못했습니다.")?;
        match socket.recv_from(&mut buf) {
            Ok((n,peer)) if matches_hint(peer,&buf[..n]) => return Ok(true),
            Ok(_) => {},
            Err(e) if matches!(e.kind(),ErrorKind::WouldBlock|ErrorKind::TimedOut|ErrorKind::Interrupted) => {},
            Err(_) => return Err("부팅 신호를 수신하지 못했습니다. LED 안내를 이용하세요.".into()),
        }
    }
    Ok(false)
}
#[cfg(test)] mod tests {
    use super::*;
    #[test] fn accepts_only_expected_hint() {
        let peer="192.168.1.1:4919".parse().unwrap();
        assert!(matches_hint(peer,MESSAGE));
        assert!(matches_hint(peer,b"Please press button now to enter failsafe\0"));
        assert!(!matches_hint(peer,b"Doing OpenWrt Preinit\n"));
        assert!(!matches_hint(peer,b"Please press button now to enter failsafe extra"));
        assert!(!matches_hint("192.168.0.1:4919".parse().unwrap(),MESSAGE));
    }
}
