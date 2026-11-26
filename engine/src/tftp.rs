//! RFC 1350 WRQ client (octet, 512-byte blocks). Used by the guarded recovery controller.
//! The destination must be explicitly provided by a trusted caller; never use an unverified profile.
use std::{io, net::{SocketAddr, UdpSocket}, time::{Duration, Instant}};
const BLOCK: usize = 512;
pub const MAX_IMAGE: usize = 32 * 1024 * 1024 - 1024; // no 16-bit block rollover
#[derive(Clone, Copy)]
pub struct Options { pub timeout: Duration, pub attempts: u8 }
impl Default for Options { fn default() -> Self { Self { timeout: Duration::from_secs(2), attempts: 4 } } }
fn invalid(msg: &str) -> io::Error { io::Error::new(io::ErrorKind::InvalidInput, msg) }
fn exchange(socket: &UdpSocket, remote: SocketAddr, packet: &[u8], block: u16, initial: bool, opts: Options) -> io::Result<SocketAddr> {
    let mut buf = [0u8; 516];
    for _ in 0..opts.attempts {
        socket.send_to(packet, remote)?;
        let deadline = Instant::now() + opts.timeout;
        loop {
            let left = deadline.saturating_duration_since(Instant::now());
            if left.is_zero() { break; }
            socket.set_read_timeout(Some(left))?;
            match socket.recv_from(&mut buf) {
                Ok((n, from)) => {
                    if from.ip() != remote.ip() || (!initial && from != remote) || n < 4 { continue; }
                    let opcode = u16::from_be_bytes([buf[0], buf[1]]);
                    let value = u16::from_be_bytes([buf[2], buf[3]]);
                    if opcode == 5 && n >= 5 && buf[n-1] == 0 {
                        return Err(io::Error::other(format!("TFTP peer error {value}")));
                    }
                    if opcode == 4 && n == 4 && value == block { return Ok(from); }
                }
                Err(e) if matches!(e.kind(), io::ErrorKind::TimedOut | io::ErrorKind::WouldBlock) => break,
                Err(e) => return Err(e),
            }
        }
    }
    Err(io::Error::new(io::ErrorKind::TimedOut, format!("TFTP ACK {block} timed out")))
}
/// Returns after final ACK, NOT after flash/reboot completion. No automatic whole-image retry.
pub fn upload(local: SocketAddr, remote: SocketAddr, filename: &str, image: &[u8], opts: Options, mut progress: impl FnMut(usize)) -> io::Result<()> {
    if image.is_empty() || image.len() > MAX_IMAGE || filename.is_empty() || filename.len() > 200 ||
        !filename.bytes().all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b)) || filename == "." || filename == ".." ||
        opts.attempts == 0 || opts.attempts > 8 || opts.timeout.is_zero() || opts.timeout > Duration::from_secs(10) ||
        !local.is_ipv4() || !remote.is_ipv4() || local.ip().is_unspecified() || remote.ip().is_unspecified() || remote.ip().is_multicast() || remote.port() == 0 {
        return Err(invalid("invalid TFTP upload parameters"));
    }
    let socket = UdpSocket::bind(local)?;
    let deadline = Instant::now() + Duration::from_secs(600);
    let mut wrq = vec![0,2]; wrq.extend(filename.as_bytes()); wrq.extend(b"\0octet\0");
    let peer = exchange(&socket, remote, &wrq, 0, true, opts)?;
    let mut offset = 0; let mut block = 1u16;
    loop {
        if Instant::now() >= deadline { return Err(io::Error::new(io::ErrorKind::TimedOut,"TFTP transfer deadline exceeded")); }
        let end = (offset + BLOCK).min(image.len());
        let mut data = vec![0,3]; data.extend(block.to_be_bytes()); data.extend(&image[offset..end]);
        exchange(&socket, peer, &data, block, false, opts)?;
        progress(end);
        if end - offset < BLOCK { return Ok(()); }
        offset = end;
        block = block.checked_add(1).ok_or_else(|| invalid("TFTP block rollover"))?;
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use std::thread;
    fn bind() -> UdpSocket { let s = UdpSocket::bind("127.0.0.1:0").unwrap(); s.set_read_timeout(Some(Duration::from_secs(3))).unwrap(); s }
    fn opts() -> Options { Options { timeout: Duration::from_millis(100), attempts: 4 } }
    #[test] fn exact_block_final_empty_and_tid_and_retry() {
        let server = bind(); let target = server.local_addr().unwrap();
        let worker = thread::spawn(move || {
            let mut b = [0; 516]; let (n, client) = server.recv_from(&mut b).unwrap();
            assert_eq!(&b[..n], b"\0\x02test.bin\0octet\0");
            let peer = bind(); peer.send_to(&[0,4,0,0],client).unwrap();
            let (n, _) = peer.recv_from(&mut b).unwrap(); assert_eq!(n,516); assert_eq!(&b[..4], &[0,3,0,1]);
            // An ACK from the original port must not be accepted once TID is selected.
            server.send_to(&[0,4,0,1],client).unwrap();
            let (n, _) = peer.recv_from(&mut b).unwrap(); assert_eq!(n,516); assert_eq!(&b[..4], &[0,3,0,1]);
            peer.send_to(&[0,4,0,1],client).unwrap();
            let (n, _) = peer.recv_from(&mut b).unwrap(); assert_eq!(&b[..n], &[0,3,0,2]); peer.send_to(&[0,4,0,2],client).unwrap();
        });
        let mut progress = vec![];
        upload("127.0.0.1:0".parse().unwrap(),target,"test.bin",&[42;512],opts(),|n| progress.push(n)).unwrap();
        worker.join().unwrap(); assert_eq!(progress,vec![512,512]);
    }
    #[test] fn timeout_and_invalid_input() {
        let server = bind(); let target = server.local_addr().unwrap(); let local = "127.0.0.1:0".parse().unwrap();
        assert_eq!(upload(local,target,"../bad", &[1],opts(), |_|{}).unwrap_err().kind(),io::ErrorKind::InvalidInput);
        assert_eq!(upload(local,target,"test.bin", &[1],opts(), |_|{}).unwrap_err().kind(),io::ErrorKind::TimedOut);
    }
    #[test] fn peer_error_stops_transfer() {
        let server = bind(); let target=server.local_addr().unwrap();
        let worker=thread::spawn(move || { let mut b=[0;516]; let (_,c)=server.recv_from(&mut b).unwrap(); server.send_to(&[0,5,0,2,b'x',0],c).unwrap(); });
        assert!(upload("127.0.0.1:0".parse().unwrap(),target,"test.bin",&[1],opts(), |_|{}).unwrap_err().to_string().contains("peer error 2")); worker.join().unwrap();
    }
}
