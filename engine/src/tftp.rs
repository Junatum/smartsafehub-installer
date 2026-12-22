//! RFC 1350 WRQ client (octet, 512-byte blocks). Used by the guarded recovery controller.
//! The destination must be explicitly provided by a trusted caller; never use an unverified profile.
use serde::{Deserialize, Serialize};
use std::{io, net::{SocketAddr, UdpSocket}, time::{Duration, Instant}};
const BLOCK: usize = 512;
pub const MAX_IMAGE: usize = 32 * 1024 * 1024 - 1024; // no 16-bit block rollover
const TRANSFER_LIMIT: Duration = Duration::from_secs(600);
#[derive(Clone, Copy)]
pub struct Options { pub timeout: Duration, pub attempts: u8 }
impl Default for Options { fn default() -> Self { Self { timeout: Duration::from_secs(2), attempts: 8 } } }

// Only numeric counters and fixed categories: never retain peer messages, addresses,
// file names, firmware data or arbitrary OS error text in an exported summary.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all="snake_case")]
pub enum Outcome {
    #[default] InProgress, Completed, InvalidInput, BindFailed, SocketConfigFailed,
    SendFailed, ReceiveFailed, AckTimeout, DeadlineExceeded, PeerError,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all="snake_case")]
pub enum IoKind { TimedOut, WouldBlock, Interrupted, PermissionDenied, AddrNotAvailable, AddrInUse, ConnectionReset, ConnectionRefused, NetworkUnreachable, Other }
impl From<io::ErrorKind> for IoKind {
    fn from(kind:io::ErrorKind)->Self { match kind {
        io::ErrorKind::TimedOut=>Self::TimedOut, io::ErrorKind::WouldBlock=>Self::WouldBlock,
        io::ErrorKind::Interrupted=>Self::Interrupted, io::ErrorKind::PermissionDenied=>Self::PermissionDenied,
        io::ErrorKind::AddrNotAvailable=>Self::AddrNotAvailable, io::ErrorKind::AddrInUse=>Self::AddrInUse,
        io::ErrorKind::ConnectionReset=>Self::ConnectionReset, io::ErrorKind::ConnectionRefused=>Self::ConnectionRefused,
        io::ErrorKind::NetworkUnreachable=>Self::NetworkUnreachable, _=>Self::Other,
    }}
}
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub struct TransferStats {
    pub image_size: usize,
    pub acknowledged_bytes: usize,
    pub last_ack_block: Option<u16>, // ACK 0 is WRQ; a final empty DATA block also has an ACK.
    pub failed_block: Option<u16>,
    pub retransmissions: u32, // extra send attempts for the current WRQ or DATA, not whole images
    pub ack_timeouts: u32,
    pub send_timeouts: u32,
    pub duplicate_acks: u32,
    pub ignored_packets: u32,
    pub interrupted_io: u32,
    pub elapsed_ms: u64,
    pub outcome: Outcome,
    pub peer_error_code: Option<u16>,
    pub io_error_kind: Option<IoKind>,
}
impl TransferStats {
    pub fn valid(&self)->bool {
        if self.image_size==0 || self.image_size>MAX_IMAGE || self.acknowledged_bytes>self.image_size || self.elapsed_ms>86_400_000 {return false;}
        let final_block=(self.image_size/BLOCK+1) as u16;
        let ack=self.last_ack_block.unwrap_or(0);
        if ack>final_block || self.acknowledged_bytes!=(usize::from(ack)*BLOCK).min(self.image_size) {return false;}
        if let Some(block)=self.failed_block {
            if block>final_block || (self.last_ack_block.is_none() && block!=0) || (self.last_ack_block.is_some() && ack.checked_add(1)!=Some(block)) {return false;}
        }
        if self.outcome==Outcome::InProgress {return false;}
        if self.outcome==Outcome::Completed {return self.last_ack_block==Some(final_block) && self.failed_block.is_none() && self.peer_error_code.is_none() && self.io_error_kind.is_none();}
        (self.outcome==Outcome::PeerError)==self.peer_error_code.is_some() && self.io_error_kind.is_some()
    }
    fn fail<T>(&mut self, outcome:Outcome, error:io::Error)->io::Result<T> {
        self.outcome=outcome; self.io_error_kind=Some(error.kind().into()); Err(error)
    }
}
fn invalid(msg: &str) -> io::Error { io::Error::new(io::ErrorKind::InvalidInput, msg) }
fn deadline_error<T>(stats:&mut TransferStats)->io::Result<T> {
    stats.fail(Outcome::DeadlineExceeded,io::Error::new(io::ErrorKind::TimedOut,"TFTP transfer deadline exceeded"))
}
fn exchange(socket: &UdpSocket, remote: SocketAddr, packet: &[u8], block: u16, initial: bool, opts: Options, overall:Instant, stats:&mut TransferStats) -> io::Result<SocketAddr> {
    let mut buf = [0u8; 516];
    stats.failed_block=Some(block);
    let ack_timeouts_before=stats.ack_timeouts;
    for attempt in 0..opts.attempts {
        if Instant::now()>=overall {return deadline_error(stats);}
        let deadline = (Instant::now() + opts.timeout).min(overall);
        if attempt>0 {stats.retransmissions=stats.retransmissions.saturating_add(1);}
        // Retransmit only the outstanding block. Interrupted syscalls do not consume
        // another attempt, and every operation shares a bounded attempt/transfer deadline.
        let sent=loop {
            let left=deadline.saturating_duration_since(Instant::now());
            if left.is_zero() {break false;}
            if let Err(e)=socket.set_write_timeout(Some(left)) {return stats.fail(Outcome::SocketConfigFailed,e);}
            match socket.send_to(packet, remote) {
                Ok(n) if n==packet.len()=>break true,
                Ok(_)=>return stats.fail(Outcome::SendFailed,io::Error::new(io::ErrorKind::WriteZero,"partial UDP datagram")),
                Err(e) if e.kind()==io::ErrorKind::Interrupted=>{stats.interrupted_io=stats.interrupted_io.saturating_add(1);},
                Err(e) if matches!(e.kind(),io::ErrorKind::TimedOut|io::ErrorKind::WouldBlock)=>break false,
                Err(e)=>return stats.fail(Outcome::SendFailed,e),
            }
        };
        if !sent {stats.send_timeouts=stats.send_timeouts.saturating_add(1);continue;}
        loop {
            let left = deadline.saturating_duration_since(Instant::now());
            if left.is_zero() { break; }
            if let Err(e)=socket.set_read_timeout(Some(left)) {return stats.fail(Outcome::SocketConfigFailed,e);}
            match socket.recv_from(&mut buf) {
                Ok((n, from)) => {
                    if from.ip() != remote.ip() || (!initial && from != remote) || n < 4 { stats.ignored_packets=stats.ignored_packets.saturating_add(1); continue; }
                    let opcode = u16::from_be_bytes([buf[0], buf[1]]);
                    let value = u16::from_be_bytes([buf[2], buf[3]]);
                    if opcode == 5 && n >= 5 && buf[n-1] == 0 {
                        stats.peer_error_code=Some(value);
                        return stats.fail(Outcome::PeerError,io::Error::other(format!("TFTP peer error {value}")));
                    }
                    if opcode == 4 && n == 4 && value == block {
                        stats.last_ack_block=Some(block);stats.failed_block=None;return Ok(from);
                    }
                    // Old ACKs never trigger an immediate retransmission (RFC 1123).
                    if opcode==4 && n==4 && value<block {stats.duplicate_acks=stats.duplicate_acks.saturating_add(1);}
                    else {stats.ignored_packets=stats.ignored_packets.saturating_add(1);}
                }
                Err(e) if matches!(e.kind(), io::ErrorKind::TimedOut | io::ErrorKind::WouldBlock) => break,
                Err(e) if e.kind()==io::ErrorKind::Interrupted=>{stats.interrupted_io=stats.interrupted_io.saturating_add(1);},
                Err(e) => return stats.fail(Outcome::ReceiveFailed,e),
            }
        }
        stats.ack_timeouts=stats.ack_timeouts.saturating_add(1);
    }
    if Instant::now()>=overall {return deadline_error(stats);}
    if stats.ack_timeouts==ack_timeouts_before {
        return stats.fail(Outcome::SendFailed,io::Error::new(io::ErrorKind::TimedOut,"TFTP datagram send timed out"));
    }
    stats.fail(Outcome::AckTimeout,io::Error::new(io::ErrorKind::TimedOut,format!("TFTP ACK {block} timed out")))
}
/// Returns after final ACK, NOT after flash/reboot completion. No automatic whole-image retry.
/// The caller receives a final summary even when the socket or ACK exchange fails.
pub fn upload(local: SocketAddr, remote: SocketAddr, filename: &str, image: &[u8], opts: Options, progress: impl FnMut(usize), stats:&mut TransferStats) -> io::Result<()> {
    upload_with_socket_setup(local,remote,filename,image,opts,progress,stats,|_|Ok(()))
}
/// Configure the bound socket before the first datagram; a setup error never sends a WRQ.
pub fn upload_with_socket_setup(local:SocketAddr,remote:SocketAddr,filename:&str,image:&[u8],opts:Options,progress:impl FnMut(usize),stats:&mut TransferStats,setup:impl FnOnce(&UdpSocket)->io::Result<()>)->io::Result<()> {
    *stats=TransferStats{image_size:image.len(),..TransferStats::default()};
    let start=Instant::now();
    let result=upload_inner(local,remote,filename,image,opts,progress,start+TRANSFER_LIMIT,stats,setup);
    stats.elapsed_ms=start.elapsed().as_millis().min(86_400_000) as u64;
    if result.is_ok() {stats.outcome=Outcome::Completed;}
    result
}
fn upload_inner(local:SocketAddr,remote:SocketAddr,filename:&str,image:&[u8],opts:Options,mut progress:impl FnMut(usize),deadline:Instant,stats:&mut TransferStats,setup:impl FnOnce(&UdpSocket)->io::Result<()>)->io::Result<()> {
    if image.is_empty() || image.len() > MAX_IMAGE || filename.is_empty() || filename.len() > 200 ||
        !filename.bytes().all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b)) || filename == "." || filename == ".." ||
        opts.attempts == 0 || opts.attempts > 8 || opts.timeout.is_zero() || opts.timeout > Duration::from_secs(10) ||
        !local.is_ipv4() || !remote.is_ipv4() || local.ip().is_unspecified() || remote.ip().is_unspecified() || remote.ip().is_multicast() || remote.port() == 0 {
        return stats.fail(Outcome::InvalidInput, invalid("invalid TFTP upload parameters"));
    }
    let socket = match UdpSocket::bind(local) {Ok(socket)=>socket,Err(e)=>return stats.fail(Outcome::BindFailed,e)};
    if let Err(e)=setup(&socket) {return stats.fail(Outcome::SocketConfigFailed,e);}
    let mut wrq = vec![0,2]; wrq.extend(filename.as_bytes()); wrq.extend(b"\0octet\0");
    let peer = exchange(&socket, remote, &wrq, 0, true, opts, deadline, stats)?;
    let mut offset = 0; let mut block = 1u16;
    let mut data = [0u8; BLOCK+4];
    data[..2].copy_from_slice(&[0,3]);
    loop {
        let end = (offset + BLOCK).min(image.len());
        data[2..4].copy_from_slice(&block.to_be_bytes());
        data[4..4+end-offset].copy_from_slice(&image[offset..end]);
        exchange(&socket, peer, &data[..4+end-offset], block, false, opts, deadline, stats)?;
        stats.acknowledged_bytes=end;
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
    #[test] fn socket_setup_failure_sends_no_datagrams() {
        let server=bind();server.set_read_timeout(Some(Duration::from_millis(100))).unwrap();
        let mut stats=TransferStats::default();
        let result=upload_with_socket_setup("127.0.0.1:0".parse().unwrap(),server.local_addr().unwrap(),"test.bin",&[42],opts(),|_|panic!("no progress"),&mut stats,|_|Err(io::Error::new(io::ErrorKind::PermissionDenied,"scope failure")));
        assert_eq!(result.unwrap_err().kind(),io::ErrorKind::PermissionDenied);
        assert_eq!(stats.outcome,Outcome::SocketConfigFailed);
        assert!(server.recv_from(&mut [0;64]).is_err());
    }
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
        upload_with_socket_setup("127.0.0.1:0".parse().unwrap(),target,"test.bin",&[42;512],opts(),|n| progress.push(n), &mut TransferStats::default(), |socket| {assert!(socket.local_addr()?.ip().is_loopback());Ok(())}).unwrap();
        worker.join().unwrap(); assert_eq!(progress,vec![512,512]);
    }
    #[test] fn ax3000q_retries_ack22_without_restarting_the_image() {
        let size = 11_059_564;
        let server = bind();
        let target = server.local_addr().unwrap();
        let name = crate::recovery::profile(crate::devices::Q).unwrap().filename;
        let worker = thread::spawn(move || {
            let mut buf = [0; 516];
            let (n, client) = server.recv_from(&mut buf).unwrap();
            assert_eq!(&buf[..n], b"\0\x02ipTIME_FIRM_WARE\0octet\0");
            server.send_to(&[0,4,0,0], client).unwrap();
            let mut dropped=false;
            for block in (1u16..=22).chain(22..=21601) {
                let (n, source) = server.recv_from(&mut buf).unwrap();
                assert_eq!(source, client);
                let [hi,lo] = block.to_be_bytes();
                assert_eq!(&buf[..4], &[0,3,hi,lo]);
                assert_eq!(n, if block==21601 {4+size%BLOCK} else {516});
                if block==22 && !dropped { dropped=true; continue; }
                server.send_to(&[0,4,hi,lo],client).unwrap();
            }
        });
        let mut progress=Vec::new();
        upload_with_socket_setup("127.0.0.1:0".parse().unwrap(),target,name,&vec![42;size],
            Options {timeout:Duration::from_millis(500), attempts:4},|n|progress.push(n),
            &mut TransferStats::default(),|_|Ok(())).unwrap();
        worker.join().unwrap();
        assert_eq!(progress.len(),21601);
        assert_eq!(progress.last(),Some(&size));
    }
    #[test] fn reused_data_buffer_sends_only_current_payload() {
        let server=bind();let target=server.local_addr().unwrap();
        let worker=thread::spawn(move||{
            let mut buf=[0u8;516];let (_,client)=server.recv_from(&mut buf).unwrap();
            server.send_to(&[0,4,0,0],client).unwrap();
            let (n,_)=server.recv_from(&mut buf).unwrap();assert_eq!(n,516);assert_eq!(&buf[..4],&[0,3,0,1]);assert!(buf[4..].iter().all(|b|*b==42));
            server.send_to(&[0,4,0,1],client).unwrap();
            let (n,_)=server.recv_from(&mut buf).unwrap();assert_eq!(&buf[..n],&[0,3,0,2,99]);
            server.send_to(&[0,4,0,2],client).unwrap();
        });
        let mut image=vec![42;512];image.push(99);let mut stats=TransferStats::default();
        upload("127.0.0.1:0".parse().unwrap(),target,"test.bin",&image,opts(),|_|{},&mut stats).unwrap();
        worker.join().unwrap();assert_eq!(stats.acknowledged_bytes,513);assert!(stats.valid());
    }
    #[test] fn timeout_and_invalid_input() {
        let server = bind(); let target = server.local_addr().unwrap(); let local = "127.0.0.1:0".parse().unwrap();
        assert_eq!(upload(local,target,"../bad", &[1],opts(), |_|{}, &mut TransferStats::default()).unwrap_err().kind(),io::ErrorKind::InvalidInput);
        assert_eq!(upload(local,target,"test.bin", &[1],opts(), |_|{}, &mut TransferStats::default()).unwrap_err().kind(),io::ErrorKind::TimedOut);
    }
    #[test] fn peer_error_stops_transfer() {
        let server = bind(); let target=server.local_addr().unwrap();
        let worker=thread::spawn(move || { let mut b=[0;516]; let (_,c)=server.recv_from(&mut b).unwrap(); server.send_to(&[0,5,0,2,b'x',0],c).unwrap(); });
        assert!(upload("127.0.0.1:0".parse().unwrap(),target,"test.bin",&[1],opts(), |_|{}, &mut TransferStats::default()).unwrap_err().to_string().contains("peer error 2")); worker.join().unwrap();
    }
    #[test] fn retry_more_than_old_limit_and_count_duplicate_acks() {
        let server=bind();let target=server.local_addr().unwrap();
        let worker=thread::spawn(move || {
            let mut b=[0;516];let (_,client)=server.recv_from(&mut b).unwrap();
            server.send_to(&[0,4,0,0],client).unwrap();
            // Drop five ACKs; six transmissions of the same DATA block are needed.
            for _ in 0..6 {let (n,c)=server.recv_from(&mut b).unwrap();assert_eq!(c,client);assert_eq!(&b[..n],&[0,3,0,1,42]);}
            server.send_to(&[0,4,0,0],client).unwrap();
            server.send_to(&[0,4,0,1],client).unwrap();
        });
        let mut stats=TransferStats::default();
        let opts=Options{timeout:Duration::from_millis(60),..Options::default()};
        upload("127.0.0.1:0".parse().unwrap(),target,"test.bin",&[42],opts,|_|{},&mut stats).unwrap();
        worker.join().unwrap();
        assert_eq!(stats.outcome,Outcome::Completed);assert_eq!(stats.last_ack_block,Some(1));
        assert_eq!(stats.retransmissions,5);assert_eq!(stats.ack_timeouts,5);assert_eq!(stats.duplicate_acks,1);
        assert_eq!(stats.acknowledged_bytes,1);assert!(stats.valid());
    }
    #[test] fn mid_transfer_failure_reports_exact_ack_and_never_restarts_wrq() {
        let server=bind();let target=server.local_addr().unwrap();
        let worker=thread::spawn(move || {
            let mut b=[0;516];let (_,c)=server.recv_from(&mut b).unwrap();server.send_to(&[0,4,0,0],c).unwrap();
            let (n,_)=server.recv_from(&mut b).unwrap();assert_eq!(n,516);assert_eq!(&b[..4],&[0,3,0,1]);server.send_to(&[0,4,0,1],c).unwrap();
            for _ in 0..4 {let (n,_)=server.recv_from(&mut b).unwrap();assert_eq!(&b[..n],&[0,3,0,2,42]);}
            // No new WRQ or additional DATA after the bounded retry budget.
            server.set_read_timeout(Some(Duration::from_millis(600))).unwrap();
            assert!(server.recv_from(&mut b).is_err());
        });
        let mut stats=TransferStats::default();let mut progress=vec![];
        let error=upload("127.0.0.1:0".parse().unwrap(),target,"test.bin",&[42;513],opts(),|n|progress.push(n),&mut stats).unwrap_err();
        assert_eq!(error.kind(),io::ErrorKind::TimedOut);assert_eq!(progress,vec![512]);
        assert_eq!(stats.acknowledged_bytes,512);assert_eq!(stats.last_ack_block,Some(1));assert_eq!(stats.failed_block,Some(2));
        assert_eq!(stats.retransmissions,3);assert_eq!(stats.ack_timeouts,4);assert_eq!(stats.outcome,Outcome::AckTimeout);assert!(stats.valid());worker.join().unwrap();
    }
    #[test] fn lost_final_empty_ack_does_not_count_as_completion() {
        let server=bind();let target=server.local_addr().unwrap();
        let worker=thread::spawn(move || {
            let mut b=[0;516];let (_,c)=server.recv_from(&mut b).unwrap();server.send_to(&[0,4,0,0],c).unwrap();
            let (n,_)=server.recv_from(&mut b).unwrap();assert_eq!(n,516);server.send_to(&[0,4,0,1],c).unwrap();
            for _ in 0..4 {let (n,_)=server.recv_from(&mut b).unwrap();assert_eq!(&b[..n],&[0,3,0,2]);}
            thread::sleep(Duration::from_millis(200));
        });
        let mut stats=TransferStats::default();assert!(upload("127.0.0.1:0".parse().unwrap(),target,"test.bin",&[42;512],opts(),|_|{},&mut stats).is_err());
        assert_eq!(stats.acknowledged_bytes,512);assert_eq!(stats.last_ack_block,Some(1));assert_eq!(stats.failed_block,Some(2));assert_eq!(stats.outcome,Outcome::AckTimeout);assert!(stats.valid());worker.join().unwrap();
    }
    #[test] fn overall_deadline_bounds_even_an_outstanding_wrq() {
        let server=bind();let target=server.local_addr().unwrap();let start=Instant::now();let mut stats=TransferStats{image_size:1,..TransferStats::default()};
        let opts=Options{timeout:Duration::from_secs(2),attempts:8};
        let result=upload_inner("127.0.0.1:0".parse().unwrap(),target,"test.bin",&[42],opts,|_|{},start+Duration::from_millis(70),&mut stats,|_|Ok(()));
        assert!(result.is_err());assert_eq!(stats.outcome,Outcome::DeadlineExceeded);assert_eq!(stats.failed_block,Some(0));assert_eq!(stats.retransmissions,0);assert!(stats.valid());
        assert!(start.elapsed()<Duration::from_secs(2));
    }
    #[test] fn peer_error_diagnostic_is_numeric_only() {
        let server=bind();let target=server.local_addr().unwrap();let worker=thread::spawn(move || {let mut b=[0;516];let (_,c)=server.recv_from(&mut b).unwrap();server.send_to(b"\0\x05\0\x02private peer message\0",c).unwrap();});
        let mut stats=TransferStats::default();assert!(upload("127.0.0.1:0".parse().unwrap(),target,"test.bin",&[42],opts(),|_|{},&mut stats).is_err());worker.join().unwrap();
        assert_eq!(stats.peer_error_code,Some(2));assert_eq!(stats.outcome,Outcome::PeerError);assert!(stats.valid());
        let json=serde_json::to_string(&stats).unwrap();assert!(!json.contains("private"));assert!(!json.contains("127.0.0.1"));assert!(!json.contains("test.bin"));
    }

}
