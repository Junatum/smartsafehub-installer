use serde::{Deserialize, Serialize};
use std::sync::{Mutex, atomic::{AtomicBool, Ordering}};

// Serializes UI requests and the normal-close recovery path. The Windows backend
// also holds an exclusive file handle across its entire transaction (including rollback).
static OPERATION: Mutex<()> = Mutex::new(());
static ACTIVE: Mutex<Option<Request>> = Mutex::new(None);
static CLOSING: AtomicBool = AtomicBool::new(false);
#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status { pub pending: bool, pub elevated: bool, pub supported: bool, #[serde(default)] pub peer_mac: Option<String>, #[serde(default)] pub boot_source: Option<String> }

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Request { pub model: String, index: u32, guid: String, mac: String }
impl Request {
    // Keep identity fields private; the Unix backend only needs to compare them.
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    pub(crate) fn matches_adapter(&self, index: u32, guid: &str, mac: &str) -> bool {
        self.index == index && self.guid.eq_ignore_ascii_case(guid) && self.mac.eq_ignore_ascii_case(mac)
    }
    #[cfg(windows)]
    pub(crate) fn firewall_identity(&self)->(u32,&str,&str){(self.index,&self.guid,&self.mac)}
    pub(crate) fn valid(&self) -> bool {
        let guid = self.guid.as_bytes();
        let mac = self.mac.as_bytes();
        self.index > 0 && (installer_engine::devices::find(&self.model).is_some() || crate::supports_q(&self.model)) &&
            guid.len() == 36 && guid.iter().enumerate().all(|(i,b)| if [8,13,18,23].contains(&i) { *b == b'-' } else { b.is_ascii_hexdigit() }) &&
            mac.len() == 17 && mac.iter().enumerate().all(|(i,b)| if i % 3 == 2 { *b == b'-' } else { b.is_ascii_hexdigit() })
    }
}
fn serialized(op: &str, req: Option<&Request>) -> Result<Status,String> {
    let _guard = OPERATION.lock().map_err(|_| "네트워크 작업 잠금 오류".to_string())?;
    if op == "apply" && CLOSING.load(Ordering::SeqCst) { return Err("프로그램 종료 중입니다.".into()); }
    #[cfg(windows)]
    if op=="apply" {crate::firewall::ensure_clean()?;}
    #[cfg(windows)]
    if op=="status" {let _=crate::firewall::ensure_clean();}
    let result = backend(op,req);
    // A successful native restoration revokes the old transfer authorization even
    // if the independent firewall cleanup below fails.
    if result.as_ref().is_ok_and(|s|op=="restore"&&!s.pending) {
        *ACTIVE.lock().map_err(|_| "설치 세션 잠금 오류".to_string())?=None;
    }
    #[cfg(windows)]
    let result = if op=="restore" {
        // Restore network even if firewall cleanup fails, and vice versa.
        let cleanup=crate::firewall::ensure_clean();
        result.and_then(|s|cleanup.map(|_|s))
    } else if op=="status" {result.map(|mut s|{s.pending|=crate::firewall::pending();s})} else {result};
    if result.is_ok() && op=="apply" {
        *ACTIVE.lock().map_err(|_| "설치 세션 잠금 오류".to_string())? = req.cloned();
    }
    result
}
pub fn status() -> Result<Status,String> { serialized("status",None) }
pub fn apply(req: Request) -> Result<Status,String> {
    if !req.valid() { return Err("올바른 모델과 유선 어댑터를 선택해 주세요.".into()); }
    serialized("apply",Some(&req))
}
pub fn restore() -> Result<Status,String> { serialized("restore",None) }
pub(crate) const USE_DHCP_FAILED: &str = "유선 연결의 자동 설정 변경을 확인하지 못했습니다.";
/// Change the selected wired adapter to DHCP permanently. The caller must have the
/// operator's native confirmation. Each backend rejects a pending recovery journal.
pub fn use_dhcp(req: &Request) -> Result<Status,String> {
    if !req.valid() { return Err("올바른 모델과 유선 어댑터를 선택해 주세요.".into()); }
    let _guard = OPERATION.try_lock().map_err(|_| "다른 네트워크 작업이 진행 중입니다.".to_string())?;
    if CLOSING.load(Ordering::SeqCst) { return Err("프로그램 종료 중입니다.".into()); }
    backend("use_dhcp",Some(req))
}

fn check_session(req: &Request) -> Result<(),String> {
    if ACTIVE.lock().map_err(|_| "설치 세션 잠금 오류".to_string())?.as_ref() != Some(req) { return Err("현재 실행에서 임시 IP를 다시 적용하세요. 이전 복구 기록은 먼저 복원해야 합니다.".into()); }
    Ok(())
}
pub fn probe(req: &Request) -> Result<Status,String> {
    if !req.valid() { return Err("잘못된 어댑터 또는 모델입니다.".into()); }
    let _guard = OPERATION.lock().map_err(|_| "네트워크 작업 잠금 오류".to_string())?;
    if CLOSING.load(Ordering::SeqCst) { return Err("프로그램 종료 중입니다.".into()); }
    check_session(req)?;
    #[cfg(target_os="macos")]
    backend("probe_prepare",Some(req))?;
    probe_recovery(req,false)
}

// Reuse the bounded discovery sequence for the final transfer check as well.
// The caller holds OPERATION and has validated the active session.
fn probe_recovery(req:&Request,final_check:bool)->Result<Status,String>{
    let attempts=if cfg!(target_os="macos") {10} else if final_check {1} else {5};
    probe_attempts(attempts,|attempt| {
        // macOS: invalidate an existing dynamic neighbor once, then poll for
        // the response without repeatedly deleting the new incomplete entry.
        // Each backend call still validates the journal, adapter and route.
        let op = if cfg!(target_os="macos") && attempt > 0 { "probe_wait" } else { "probe" };
        backend(op,Some(req))
    }, || std::thread::sleep(std::time::Duration::from_millis(750)))
}
fn probe_attempts(attempts:usize,mut probe:impl FnMut(usize)->Result<Status,String>,mut pause:impl FnMut())->Result<Status,String>{
    assert!(attempts>0);
    for attempt in 0..attempts {
        let result=probe(attempt)?;
        if !result.pending || !result.supported || !result.elevated || result.peer_mac.is_some() || attempt+1==attempts {return Ok(result);}
        pause();
    }
    unreachable!()
}
// Only these read-only macOS route observations can settle without a mutation.
// A different adapter, blocked route, invalid journal or changed MAC is fatal.
#[cfg(any(target_os="macos",test))]
pub(crate) const FAILSAFE_ROUTE_MISSING: &str = "복구 대상의 직접 연결 경로가 아직 없습니다.";
#[cfg(any(target_os="macos",test))]
pub(crate) const FAILSAFE_LINK_DOWN: &str = "선택한 유선 연결이 일시적으로 끊어졌습니다.";
#[cfg(any(target_os="macos",test))]
pub(crate) const FAILSAFE_ROUTE_GATEWAY: &str = "선택한 유선 어댑터에 직접 연결 경로가 없고 게이트웨이 경로만 있습니다.";
fn transient_failsafe_route(e:&str)->bool {
    #[cfg(any(target_os="macos",test))]
    {matches!(e,FAILSAFE_ROUTE_MISSING|FAILSAFE_ROUTE_GATEWAY|FAILSAFE_LINK_DOWN)}
    #[cfg(not(any(target_os="macos",test)))]
    {let _=e;false}
}
/// A distinct, journaled 192.168.1.100 transaction before the ordinary
/// 192.168.0.100 bootloader transaction. Never mix their probes or journals.
pub struct FailsafeSession<'a> { request: &'a Request, pub source: std::net::Ipv4Addr, pub peer_mac: String }
impl FailsafeSession<'_> {
    // A preinit interface can have a different MAC. Rebind only within the same
    // network journal. The caller also verifies the ROM, boot MAC and one-shot token.
    pub fn q_reconnect(&self)->Result<FailsafeSession<'_>,String>{
        let (source,peer_mac)=failsafe_target(self.request,"failsafe_probe")?;
        Ok(FailsafeSession{request:self.request,source,peer_mac})
    }
    pub fn address_mode(&self)->&'static str{
        #[cfg(target_os="macos")]
        {crate::unix_network::address_mode(self.request)}
        #[cfg(not(target_os="macos"))]
        {"unknown"}
    }
    pub fn verify(&self) -> Result<(),String> {
        // macOS can temporarily lose the direct route as its DHCP state changes.
        // Poll only the read-only verifier, never the SSH command or deletion.
        let attempts=if cfg!(target_os="macos") {10} else {1};
        verify_failsafe_attempts(self.source,&self.peer_mac,attempts,
            || backend("failsafe_verify",Some(self.request)),
            || std::thread::sleep(std::time::Duration::from_millis(750)))
    }
    // Retry only within the same journal and operation lock; a different peer is fatal.
    pub fn pilot_peer(&self) -> Result<bool,String> {
        let status=match backend("failsafe_verify",Some(self.request)) {
            Ok(status)=>status,
            Err(e) if transient_failsafe_route(&e)=>return Ok(false),
            Err(e) if !cfg!(target_os="macos")=>{let _=e;return Ok(false);},
            Err(e)=>return Err(e),
        };
        if !status.pending || !status.supported || !status.elevated {return Err("복구 네트워크 작업 상태가 변경되었습니다.".into());}
        let Some(mac)=status.peer_mac else {return Ok(false);};
        if !mac.eq_ignore_ascii_case(&self.peer_mac) || status.boot_source.as_deref()!=Some("192.168.1.100") {return Err("선택한 공유기의 연결 대상이 변경되었습니다.".into());}
        Ok(true)
    }
    pub fn restore(&self) -> Result<(),String> {
        if backend("restore",None)?.pending {return Err("Failsafe 임시 IP 복구 기록이 남아 있습니다.".into());}
        Ok(())
    }
}
// Retry only a missing neighbor or an explicitly classified macOS route gap.
// Every attempt checks the same journal, adapter, source and peer. No packet is
// sent while the backend cannot confirm a direct route. Other errors are fatal.
fn verify_failsafe_attempts(source:std::net::Ipv4Addr,expected_mac:&str,attempts:usize,
    mut probe:impl FnMut()->Result<Status,String>,mut pause:impl FnMut())->Result<(),String>{
    let source=source.to_string();
    for attempt in 0..attempts {
        let status=match probe() {
            Ok(status)=>status,
            Err(e) if transient_failsafe_route(&e) && attempt+1<attempts=>{pause();continue;},
            Err(e)=>return Err(e),
        };
        if !status.pending || !status.supported || !status.elevated {
            return Err("복구 네트워크 작업 상태가 변경되었습니다.".into());
        }
        match (status.peer_mac.as_deref(),status.boot_source.as_deref()) {
            (Some(mac),Some(ip)) if mac.eq_ignore_ascii_case(expected_mac) && ip==source.as_str()=>return Ok(()),
            (None,None)=>{},
            _=>return Err("Failsafe 연결 대상 또는 임시 IP가 변경되었습니다. 복원 결과를 직접 확인하세요.".into()),
        }
        if attempt+1<attempts {pause();}
    }
    Err("선택한 유선 어댑터에서 Failsafe 대상 MAC을 다시 확인하지 못했습니다 (ARP 응답 없음).".into())
}
fn failsafe_target(req:&Request, op:&str)->Result<(std::net::Ipv4Addr,String),String> {
    let mut s=backend(op,Some(req))?;
    // The fresh probe already invalidated the cache. Never repeat its privileged
    // operation. Wait only for a missing neighbor in the same active journal.
    if cfg!(target_os="macos") && installer_engine::devices::is_q(&req.model) && op=="failsafe_probe" {
        for _ in 0..2 {
            if !s.pending || !s.supported || !s.elevated || s.peer_mac.is_some() || s.boot_source.is_some(){break;}
            std::thread::sleep(std::time::Duration::from_millis(500));
            s=backend("failsafe_verify",Some(req))?;
        }
    }
    if cfg!(windows) && installer_engine::devices::is_q(&req.model) && s.pending && s.supported && s.elevated && s.peer_mac.is_none() && s.boot_source.is_none() {
        return Err("[win_network_boot_arp] LAN1에서 192.168.1.1의 응답을 확인하지 못했습니다. 공유기와 케이블 연결을 확인하세요.".into());
    }
    if !s.pending || !s.supported || !s.elevated || s.boot_source.as_deref()!=Some("192.168.1.100") {
        return Err("선택한 유선 어댑터에서 Failsafe 주소를 확인하지 못했습니다. 연결과 LED 상태를 확인하세요.".into());
    }
    let mac=s.peer_mac.filter(|m|m.len()==17 && m.bytes().enumerate().all(|(i,b)|if i%3==2 {b==b'-'} else {b.is_ascii_hexdigit()})).ok_or("Failsafe 대상 MAC을 확인하지 못했습니다.")?;
    Ok((std::net::Ipv4Addr::new(192,168,1,100),mac))
}
// All Failsafe transactions (manual verification, manual preparation and automatic
// recovery) share a bounded macOS authorization invocation. No authorization is
// requested until the operation lock is held and the network journal is saved.
pub fn with_failsafe<T>(req:&Request, work:impl FnOnce(&FailsafeSession)->Result<T,String>)->Result<T,String> {
    #[cfg(target_os="macos")]
    { crate::mac_pilot_auth::scoped(||with_failsafe_inner(req,work)) }
    #[cfg(not(target_os="macos"))]
    { with_failsafe_inner(req,work) }
}
fn with_failsafe_inner<T>(req:&Request, work:impl FnOnce(&FailsafeSession)->Result<T,String>)->Result<T,String> {
    if !req.valid() || !crate::stock_model(&req.model) {return Err("지원하지 않는 복원 모델 또는 어댑터입니다.".into());}
    let _guard=OPERATION.try_lock().map_err(|_|"다른 네트워크 작업이 진행 중입니다.")?;
    if CLOSING.load(Ordering::SeqCst) {return Err("프로그램 종료 중입니다.".into());}
    #[cfg(windows)]
    crate::firewall::ensure_clean()?;
    if backend("status",None)?.pending {return Err("이전 네트워크 설정을 먼저 복원하세요.".into());}
    backend("failsafe_apply",Some(req))?;
    // A failed peer check or SSH command restores only this transaction.
    finish_recovery(|| {
        let (source,peer_mac)=failsafe_target(req,"failsafe_probe")?;
        work(&FailsafeSession{request:req,source,peer_mac})
    },|| {},|| {
        if backend("restore",None)?.pending {return Err("복구 기록이 남아 있습니다.".into());}
        Ok(())
    })
}

/// Keep the same operation lock from the final native probe through post-ACK settling, restore and observation.
/// Restore/apply cannot run concurrently with transfer.
pub fn with_recovery<T>(req: &Request, expected_mac: &str, work: impl FnOnce(&RecoverySession)->Result<T,String>, on_failure_restore: impl FnOnce()) -> Result<T,String> {
    if !req.valid() { return Err("잘못된 어댑터 또는 모델입니다.".into()); }
    let _guard = OPERATION.lock().map_err(|_| "네트워크 작업 잠금 오류".to_string())?;
    if CLOSING.load(Ordering::SeqCst) { return Err("프로그램 종료 중입니다.".into()); }
    check_session(req)?;
    let session = RecoverySession { request:req };
    // Only restore this validated active session, under the same operation lock.
    finish_recovery(|| {
        let s = probe_recovery(req,true)?;
        if !recovery_peer_matches(&s, expected_mac) {
            return Err("복구 대상 연결이 달라졌습니다. 다시 확인하세요.".into());
        }
        work(&session)
    }, on_failure_restore, || session.restore())
}

fn recovery_peer_matches(status: &Status, expected_mac: &str) -> bool {
    status.pending && status.elevated && status.supported && status.peer_mac.as_deref().is_some_and(|m| m.eq_ignore_ascii_case(expected_mac))
}

// The caller holds OPERATION for this entire sequence, including rollback.
fn finish_recovery<T>(work: impl FnOnce()->Result<T,String>, on_failure_restore: impl FnOnce(), restore: impl FnOnce()->Result<(),String>) -> Result<T,String> {
    match work() {
        Ok(value) => Ok(value),
        Err(error) => {
            on_failure_restore();
            Err(failure_restore_message(error, restore))
        }
    }
}

fn failure_restore_message(error: String, restore: impl FnOnce()->Result<(),String>) -> String {
    match restore() {
        Ok(()) => format!("{error} 기존 PC 네트워크 설정을 자동 복원했습니다."),
        Err(restore_error) => format!("{error} 자동 복원 실패: {restore_error} 복구 기록을 유지하므로 기존 설정 복원을 다시 실행하세요."),
    }
}

/// Only constructed within with_recovery, so callers cannot restore or probe outside the lock.
pub struct RecoverySession<'a> { request: &'a Request }
impl RecoverySession<'_> {
    #[cfg(windows)]
    pub fn revalidate_transfer_peer(&self,expected_mac:&str)->std::io::Result<()> {
        let status=probe_recovery(self.request,true).map_err(std::io::Error::other)?;
        if !recovery_peer_matches(&status,expected_mac){return Err(std::io::Error::other("recovery peer changed"));}
        Ok(())
    }
    pub fn configure_transfer_socket(&self,socket:&std::net::UdpSocket)->std::io::Result<()> {
        #[cfg(target_os="macos")]
        {
            use std::os::fd::AsRawFd;
            // The native request identity was revalidated under OPERATION immediately
            // before transfer. Bind the entire TFTP exchange to that interface.
            crate::unix_network::verify_mac_transfer_interface(self.request).map_err(std::io::Error::other)?;
            let index:libc::c_uint=self.request.index;
            if index==0 {return Err(std::io::Error::new(std::io::ErrorKind::InvalidInput,"invalid recovery interface"));}
            let result=unsafe {libc::setsockopt(socket.as_raw_fd(),libc::IPPROTO_IP,libc::IP_BOUND_IF,(&index as *const libc::c_uint).cast(),std::mem::size_of_val(&index) as libc::socklen_t)};
            if result!=0 {return Err(std::io::Error::last_os_error());}
        }
        #[cfg(target_os="windows")]
        {
            use std::os::windows::io::AsRawSocket;
            use windows_sys::Win32::Networking::WinSock::{setsockopt, WSAGetLastError, IPPROTO_IP, IP_UNICAST_IF, SOCKET_ERROR};
            // Keep the existing journal/route/MAC preflight. Pin outbound traffic
            // to the selected NIC in addition to the fixed local IPv4 bind.
            if crate::platform::recovery_link(self.request.index,&self.request.guid,&self.request.mac)!="up" {
                return Err(std::io::Error::other("recovery interface unavailable"));
            }
            let index=self.request.index.to_be(); // Winsock expects network byte order.
            let result=unsafe {setsockopt(socket.as_raw_socket() as usize,IPPROTO_IP,IP_UNICAST_IF,(&index as *const u32).cast(),std::mem::size_of_val(&index) as i32)};
            if result==SOCKET_ERROR {return Err(std::io::Error::from_raw_os_error(unsafe {WSAGetLastError()}));}
        }
        #[cfg(not(any(target_os="macos",target_os="windows")))]
        let _=socket;
        Ok(())
    }
    pub fn restore(&self) -> Result<(),String> {
        let result = backend("restore",None);
        #[cfg(windows)]
        let cleanup=crate::firewall::ensure_clean();
        let result=result?;
        if result.pending { return Err("복구 기록이 남아 있습니다.".into()); }
        *ACTIVE.lock().map_err(|_| "설치 세션 잠금 오류".to_string())? = None;
        #[cfg(windows)]
        cleanup?;
        Ok(())
    }
    pub fn prepare_boot_access(&self)->Result<bool,String>{
        #[cfg(target_os="macos")]
        if installer_engine::devices::local_model(&self.request.model) {backend("boot_prepare",Some(self.request))?;return Ok(true);}
        #[cfg(target_os="windows")]
        if crate::stock_model(&self.request.model) {
            // Finish the .0 transaction before opening a separate, journaled .1
            // transaction. Never stack two journals or assume DHCP has renewed.
            self.restore()?;
            if boot_route(self.request).is_ok() {return Ok(false);}
            backend("failsafe_apply",Some(self.request))?;
            return Ok(true);
        }
        Ok(false)
    }
    pub fn boot_route(&self)->Result<BootRoute,&'static str>{
        #[cfg(target_os="macos")]
        if installer_engine::devices::local_model(&self.request.model) && backend("status",None).map_err(|_|"boot_route_error")?.pending {
            let mut s=backend("boot_pending",Some(self.request)).map_err(|_|"boot_route_error")?;
            // Only this lock-held, journal-bound read-only observation can use an active transaction.
            s.pending=false;return checked_boot_route(&s);
        }
        #[cfg(target_os="windows")]
        if crate::stock_model(&self.request.model) && backend("status",None).map_err(|_|"boot_route_error")?.pending {
            let mut s=backend("failsafe_verify",Some(self.request)).map_err(|_|"boot_route_error")?;
            // Exact .1 journal and physical adapter validated by the backend.
            if !s.pending {return Err("boot_route_pending");}
            s.pending=false;return checked_boot_route(&s);
        }
        boot_route(self.request)
    }
    pub fn handoff_stock(&self)->Result<bool,String>{
        #[cfg(any(target_os="macos",target_os="windows"))]
        if crate::stock_model(&self.request.model) {
            #[cfg(windows)]
            crate::firewall::ensure_clean()?;
            backend("stock_handoff",Some(self.request))?;
            *ACTIVE.lock().map_err(|_|"설치 세션 잠금 오류")?=None;
            return Ok(true);
        }
        Ok(false)
    }
    pub fn stock_page(&self)->bool {stock_page(self.request).unwrap_or(false)}
    pub fn boot_source(&self, expected_mac: &str) -> Result<std::net::Ipv4Addr,&'static str> {
        boot_source(self.request,expected_mac)
    }
}
// The caller holds OPERATION. Never trust a source without the same physical
// adapter, restored settings, direct route and the expected neighbor MAC.
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
pub struct BootRoute {pub source:std::net::Ipv4Addr,pub peer:installer_engine::boot::Mac}
fn checked_boot_route(s:&Status)->Result<BootRoute,&'static str>{
    if s.pending { return Err("boot_route_pending"); }
    if !s.supported || !s.elevated { return Err("boot_route_unavailable"); }
    let source: std::net::Ipv4Addr = s.boot_source.as_deref().and_then(|ip| ip.parse().ok()).ok_or("boot_route_missing")?;
    if source.octets()[..3] != [192,168,1] || matches!(source.octets()[3],0|1|255) {return Err("boot_route_missing");}
    let peer=s.peer_mac.as_deref().and_then(installer_engine::boot::parse_mac).ok_or("boot_route_missing")?;
    Ok(BootRoute{source,peer})
}
fn checked_boot_source(s:&Status,expected_mac:&str)->Result<std::net::Ipv4Addr,&'static str>{
    let route=checked_boot_route(s)?;
    if Some(route.peer)!=installer_engine::boot::parse_mac(expected_mac){return Err("boot_route_peer_mismatch");}
    Ok(route.source)
}
fn boot_status(req:&Request)->Result<Status,&'static str>{
    backend("boot",Some(req)).map_err(|_error|{
        #[cfg(any(target_os="macos",target_os="linux"))]
        match crate::unix_network::diagnostic_code(&_error) {
            Some("probe_local_network_denied")=>return "boot_route_permission",
            Some("probe_arp_lookup_failed")=>return "boot_route_neighbor",
            Some("probe_ping_failed")=>return "boot_route_ping",
            _=>{},
        }
        "boot_route_error"
    })
}
fn boot_route(req:&Request)->Result<BootRoute,&'static str>{checked_boot_route(&boot_status(req)?)}
fn boot_source(req:&Request,expected_mac:&str)->Result<std::net::Ipv4Addr,&'static str>{checked_boot_source(&boot_status(req)?,expected_mac)}
pub fn with_boot_route<T>(req:&Request,check:impl FnOnce(&mut dyn FnMut()->Result<BootRoute,&'static str>)->T)->Result<T,String>{
    let _guard=OPERATION.try_lock().map_err(|_|"다른 네트워크 작업이 진행 중입니다.".to_string())?;
    if CLOSING.load(Ordering::SeqCst){return Err("프로그램 종료 중입니다.".into());}
    Ok(check(&mut ||boot_route(req)))
}
// Keep the fixed Windows error category for the read-only Q preflight.
// Both observations share the normal operation lock and must match.
pub fn with_boot_route_q<T>(req:&Request, check:impl FnOnce(&mut dyn FnMut()->Result<BootRoute,String>)->T)->Result<T,String>{
    let _guard=OPERATION.try_lock().map_err(|_|"다른 네트워크 작업이 진행 중입니다.".to_string())?;
    if CLOSING.load(Ordering::SeqCst){return Err("프로그램 종료 중입니다.".into());}
    Ok(check(&mut ||{
        #[cfg(windows)]
        let status=backend("q_check",Some(req))?;
        #[cfg(not(windows))]
        let status=backend("boot",Some(req))?;
        checked_boot_route(&status).map_err(|_|format!("{}선택한 LAN1 연결과 공유기 주소를 확인할 수 없습니다.",if cfg!(windows){"[win_network_boot_neighbor] "}else{""}))
    }))
}
/// Keep the same adapter/route/peer checks across the entire read-only probe.
pub fn with_boot_source<T>(req: &Request, mac: &str, check: impl FnOnce(&mut dyn FnMut()->Result<std::net::Ipv4Addr,&'static str>)->T) -> Result<T,String> {
    let _guard=OPERATION.try_lock().map_err(|_| "다른 네트워크 작업이 진행 중입니다.".to_string())?;
    if CLOSING.load(Ordering::SeqCst) { return Err("프로그램 종료 중입니다.".into()); }
    Ok(check(&mut ||boot_source(req,mac)))
}
/// Browser navigation is not installation verification. For the verified path,
/// still require the same peer and route; the browser may render a new HTML shell.
pub fn check_boot_target(req: &Request, mac: &str) -> Result<bool,String> {
    with_boot_source(req,mac,|source| match source() { Ok(first)=>source()==Ok(first), Err(_)=>false })
}

/// Manual browser navigation is not installation verification. Require the original
/// selected adapter, a direct non-overlapping route and a responding neighbor,
/// but allow a different boot-time MAC or web shell for explicit manual inspection.
pub fn check_manual_browser_target(req: &Request) -> Result<bool,String> {
    let _guard=OPERATION.try_lock().map_err(|_| "다른 네트워크 작업이 진행 중입니다.".to_string())?;
    if CLOSING.load(Ordering::SeqCst) { return Ok(false); }
    let s=backend("boot",Some(req))?;
    Ok(!s.pending && s.supported && s.elevated && s.peer_mac.is_some() &&
        s.boot_source.as_deref().and_then(|ip| ip.parse::<std::net::Ipv4Addr>().ok()).is_some())
}

/// OEM browser navigation is manual inspection, not an identity assertion.
fn stock_route(req:&Request)->Result<Option<(std::net::Ipv4Addr,String)>,String>{
    let pending=backend("status",None)?.pending;
    #[cfg(not(any(target_os="macos",target_os="windows")))]
    if pending{return Ok(None);}
    // A pending Windows stock read is allowed only after handoff revoked the
    // active transfer session. The boot module additionally holds STOCK_REQUEST.
    #[cfg(target_os="windows")]
    if pending && ACTIVE.lock().map_err(|_|"설치 세션 잠금 오류")?.is_some(){return Ok(None);}
    let s=backend(if pending{"stock_pending"}else{"stock_boot"},Some(req))?;
    if s.pending!=pending||!s.supported||!s.elevated{return Ok(None);}
    Ok(s.boot_source.and_then(|ip|ip.parse().ok()).zip(s.peer_mac))
}
fn stock_page(req:&Request)->Result<bool,String>{
    let Some(first)=stock_route(req)? else{return Ok(false);};
    let seen=installer_engine::boot::probe_stock_page(first.0);
    Ok(seen && stock_route(req)?==Some(first))
}
// Read-only observation before the AX3000Q/SE restore check. No journal, address or
// firewall change; any uncertainty is false so the normal check still decides.
pub fn q_oem_present(req:&Request)->Result<bool,String>{
    let _guard=OPERATION.try_lock().map_err(|_|"다른 네트워크 작업이 진행 중입니다.")?;
    if CLOSING.load(Ordering::SeqCst){return Err("프로그램 종료 중입니다.".into());}
    if !req.valid()||!crate::supports_q(&req.model)||backend("status",None)?.pending{return Ok(false);}
    let Ok(Some(first))=stock_route(req) else{return Ok(false);};
    Ok(installer_engine::boot::probe_oem_q(first.0,&req.model) && stock_route(req).is_ok_and(|again|again==Some(first)))
}
pub fn check_stock_browser_target(req:&Request)->Result<bool,String>{
    let _guard=OPERATION.try_lock().map_err(|_|"다른 네트워크 작업이 진행 중입니다.")?;
    if CLOSING.load(Ordering::SeqCst)||!crate::stock_model(&req.model){return Ok(false);}
    stock_page(req)
}
#[cfg(any(target_os = "windows", target_os = "macos", target_os = "linux"))]
pub fn close() -> Result<(),String> {
    let _guard = OPERATION.try_lock().map_err(|_| "네트워크 또는 펌웨어 전송이 진행 중입니다. 완료될 때까지 기다려 주세요.".to_string())?;
    CLOSING.store(true,Ordering::SeqCst);
    let result = backend("status",None).and_then(|s| {
        if s.pending && s.elevated { backend("restore",None).map(|_| ()) }
        else if s.pending && cfg!(any(target_os = "macos", target_os = "linux")) { Err("복구 기록이 남아 있습니다. 인증 도구를 확인하고 복원하세요.".into()) }
        else { Ok(()) }
    });
    #[cfg(windows)]
    let result={let cleanup=crate::firewall::ensure_clean();result.and(cleanup)};
    if result.is_err() { CLOSING.store(false,Ordering::SeqCst); }
    #[cfg(target_os="macos")]
    if result.is_ok() {crate::mac_pilot_auth::finish();}
    result
}
/// End the macOS task authorization when the user leaves the task. An active
/// operation or a pending restoration keeps it.
pub fn end_task() {
    #[cfg(target_os="macos")]
    if let Ok(_guard)=OPERATION.try_lock() {
        if crate::mac_pilot_auth::recovery_active()==Ok(false) {crate::mac_pilot_auth::finish();}
    }
}

// Holding this handle for the entire GUI lifetime prevents another instance from
// restoring an active session. The PS operation lock covers orphaned child processes.
#[cfg(target_os = "windows")]
pub fn instance_lock() -> std::io::Result<std::fs::File> {
    use std::os::windows::fs::OpenOptionsExt;
    let dir = std::path::PathBuf::from(std::env::var_os("LOCALAPPDATA").ok_or_else(|| std::io::Error::new(std::io::ErrorKind::NotFound,"LOCALAPPDATA"))?).join("SmartSafeHub/Installer");
    std::fs::create_dir_all(&dir)?;
    std::fs::OpenOptions::new().create(true).truncate(false).read(true).write(true).share_mode(0).open(dir.join("instance.lock"))
}
#[cfg(target_os = "windows")]
fn backend(op: &str, req: Option<&Request>) -> Result<Status,String> {
    use std::{os::windows::process::CommandExt, path::PathBuf, process::Command};
    let root = std::env::var_os("SystemRoot").ok_or("Windows 경로 오류")?;
    let exe = PathBuf::from(root.as_os_str()).join("System32/WindowsPowerShell/v1.0/powershell.exe");
    let mut cmd = Command::new(exe);
    // Leave room for Windows argument quoting and the executable path.
    let script = concat!(include_str!("windows/adapters.ps1"), "\n", include_str!("windows/network.ps1"))
        .lines().filter(|line| !line.trim_start().starts_with('#')).collect::<Vec<_>>().join("\n");
    cmd.args(["-NoLogo","-NoProfile","-NonInteractive","-Command",script.as_str()]).env("PSModulePath", PathBuf::from(root.as_os_str()).join("System32/WindowsPowerShell/v1.0/Modules")).creation_flags(0x08000000)
        .env("SSHUB_OPERATION",op).env_remove("SSHUB_MODEL").env_remove("SSHUB_INDEX").env_remove("SSHUB_GUID").env_remove("SSHUB_MAC");
    if let Some(r) = req { cmd.env("SSHUB_MODEL",&r.model).env("SSHUB_INDEX",r.index.to_string()).env("SSHUB_GUID",&r.guid).env("SSHUB_MAC",&r.mac); }
    let out = cmd.output().map_err(|_| "[win_network_start] Windows 네트워크 작업을 시작할 수 없습니다.".to_string())?;
    if !out.status.success() { return Err("[win_network_exit] Windows 네트워크 작업이 중단되었습니다. 복구 상태를 확인하세요.".into()); }
    decode(&out.stdout)
}
#[cfg(any(target_os = "macos", target_os = "linux"))]
pub fn instance_lock() -> std::io::Result<std::fs::File> { crate::unix_network::instance_lock() }
#[cfg(any(target_os = "macos", target_os = "linux"))]
fn backend(op: &str, req: Option<&Request>) -> Result<Status,String> { crate::unix_network::backend(op,req) }
#[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
fn backend(op: &str, _: Option<&Request>) -> Result<Status,String> {
    if op == "status" { Ok(Status { pending:false, elevated:false, supported:false, peer_mac:None, boot_source:None }) }
    else { Err("현재 운영체제에서는 실제 네트워크 변경을 지원하지 않습니다.".into()) }
}
#[cfg(any(target_os = "windows",test))]
fn decode(bytes: &[u8]) -> Result<Status,String> {
    let v: serde_json::Value = serde_json::from_slice(bytes).map_err(|_| "[win_network_response] 네트워크 작업 결과를 확인할 수 없습니다. 복구 상태를 다시 확인하세요.".to_string())?;
    if let Some(code) = v.get("error").and_then(|x| x.as_str()) {
        let reason = if matches!(code,"APPLY_ROLLED_BACK"|"ROLLBACK_FAILED") {
            v.get("cause").and_then(|x|x.as_str()).unwrap_or(code)
        } else { code };
        let category = match reason {
            "BOOT_ADDRESS" => "win_network_boot_address",
            "BOOT_ROUTE" => "win_network_boot_route",
            "BOOT_ARP" => "win_network_boot_arp",
            "BOOT_NEIGHBOR" => "win_network_boot_neighbor",
            "ADMIN_REQUIRED" => "win_network_admin",
            "PENDING_REQUIRED"|"PENDING_RESTORE" => "win_network_pending",
            "UNSUPPORTED_CONFIG" => "win_network_baseline",
            "BASELINE_INTERFACE_COUNT" => "win_network_baseline_interface_count",
            "BASELINE_DHCP_MODE" => "win_network_baseline_dhcp_mode",
            "BASELINE_SAVED_ADDRESS" => "win_network_baseline_saved_address",
            "BASELINE_SAVED_ROUTE" => "win_network_baseline_saved_route",
            "BASELINE_ACTIVE_ADDRESS" => "win_network_baseline_active_address",
            "BASELINE_ACTIVE_ROUTE" => "win_network_baseline_active_route",
            "BASELINE_STATIC_INCOMPLETE" => "win_network_baseline_static_incomplete",
            "BASELINE_STATIC_ADDRESS" => "win_network_baseline_static_address",
            "BASELINE_STATIC_ROUTE" => "win_network_baseline_static_route",
            "ADDRESS_IN_USE" => "win_network_address_in_use",
            "SUBNET_CONFLICT" => "win_network_subnet_conflict",
            "ADAPTER_CHANGED"|"ADAPTER_MISSING"|"BAD_IDENTITY" => "win_network_adapter",
            "SNAPSHOT_INTERFACE_FAILED" => "win_network_snapshot_interface",
            "SNAPSHOT_ADDRESS_FAILED" => "win_network_snapshot_address",
            "SNAPSHOT_ROUTE_FAILED" => "win_network_snapshot_route",
            "SNAPSHOT_DNS_FAILED" => "win_network_snapshot_dns",
            "NETSH_FAILED" => "win_network_netsh",
            "DHCP_FAILED" => "win_network_dhcp",
            "ALIAS_APPLY_FAILED" => "win_network_alias",
            "APPLY_VERIFY_FAILED" => "win_network_verify",
            "PERSISTENT_CHANGED" => "win_network_persistent",
            "CONFIG_CHANGED"|"BAD_JOURNAL" => "win_network_config_changed",
            _ => "win_network_other",
        };
        let message = match code {
            "BOOT_ADDRESS" => "선택한 유선 어댑터에 사용 가능한 192.168.1.x/24 주소가 없습니다. IPv4를 자동(DHCP)으로 설정하고 주소를 받은 뒤 다시 점검하세요.",
            "BOOT_ROUTE" => "192.168.1.1로 가는 직접 경로가 선택한 어댑터와 일치하지 않습니다. Wi-Fi와 VPN을 끄고 LAN1에 연결된 어댑터를 다시 선택하세요.",
            "BOOT_ARP" => "192.168.1.1에서 ARP 응답을 확인하지 못했습니다. 공유기 정상 부팅과 LAN1 연결을 확인하세요.",
            "BOOT_NEIGHBOR" => "Windows에서 같은 공유기의 연결 상태를 확인하지 못했습니다. 다른 연결을 해제한 뒤 다시 점검하세요.",
            "ADMIN_REQUIRED" => "Windows 관리자 권한이 필요합니다. 개발 모드는 관리자 PowerShell에서 npm run tauri -- dev로 다시 실행하세요. 배포용 EXE는 UAC 요청을 승인하세요.",
            "PENDING_REQUIRED" => "설치용 임시 IP를 먼저 적용하세요.",
            "DHCP_FAILED" => USE_DHCP_FAILED,
            "BAD_PEER" => "복구 대상의 네트워크 주소를 확인하지 못했습니다.",
            "PENDING_RESTORE" => "이전 네트워크 설정을 먼저 복원해 주세요.",
            "UNSUPPORTED_CONFIG" => "일반 DHCP 또는 활성·영구 설정이 일치하는 고정 IP 유선 연결만 지원합니다. 특수 경로 및 혼합 설정은 변경하지 않습니다.",
            "BASELINE_INTERFACE_COUNT" => "인터페이스 설정을 하나로 확인하지 못했습니다. 안전을 위해 변경하지 않았습니다.",
            "BASELINE_DHCP_MODE" => "현재 IP 할당 방식을 확인하지 못했거나 기존 설정이 충돌합니다. 안전을 위해 변경하지 않았습니다.",
            "BASELINE_SAVED_ADDRESS" => "자동 IP 설정에 별도로 저장된 IP 주소가 있습니다. 안전을 위해 변경하지 않았습니다.",
            "BASELINE_SAVED_ROUTE" => "자동 IP 설정에 별도로 저장된 네트워크 경로가 있습니다. 안전을 위해 변경하지 않았습니다.",
            "BASELINE_ACTIVE_ADDRESS" => "현재 IP 주소에 자동 할당 이외의 설정이 있습니다. 안전을 위해 변경하지 않았습니다.",
            "BASELINE_ACTIVE_ROUTE" => "현재 네트워크에 자동 경로 이외의 설정이 있습니다. 안전을 위해 변경하지 않았습니다.",
            "BASELINE_STATIC_INCOMPLETE" => "고정 IP 설정의 일부 정보를 확인하지 못했습니다. 안전을 위해 변경하지 않았습니다.",
            "BASELINE_STATIC_ADDRESS" => "현재 고정 IP 주소와 저장된 주소가 일치하지 않습니다. 안전을 위해 변경하지 않았습니다.",
            "BASELINE_STATIC_ROUTE" => "고정 IP의 네트워크 경로가 지원 범위와 일치하지 않습니다. 안전을 위해 변경하지 않았습니다.",
            "ADDRESS_IN_USE" => "임시 IP가 이미 사용 중입니다. 다른 어댑터와 선택한 유선 어댑터의 수동 IP 설정을 확인하세요.",
            "SUBNET_CONFLICT" => "테스트 IP 또는 대역이 이미 사용 중입니다. 다른 네트워크 연결을 확인하세요.",
            "ADAPTER_CHANGED" | "ADAPTER_MISSING" | "BAD_IDENTITY" => "유선 어댑터가 변경되었거나 연결되지 않았습니다. 같은 어댑터를 다시 연결하세요.",
            "CONFIG_CHANGED" | "BAD_JOURNAL" => "기존 설정과 복구 기록이 일치하지 않아 자동 복원을 중단했습니다. 수동 확인이 필요합니다.",
            "SNAPSHOT_INTERFACE_FAILED" | "SNAPSHOT_ADDRESS_FAILED" | "SNAPSHOT_ROUTE_FAILED" | "SNAPSHOT_DNS_FAILED" => "Windows의 기존 네트워크 설정을 읽지 못했습니다. 안전을 위해 변경을 중단했습니다.",
            "APPLY_ROLLED_BACK" => "임시 IP 적용에 실패하여 기존 네트워크 설정으로 복원했습니다.",
            "ROLLBACK_FAILED" | "RESTORE_VERIFY_FAILED" => "복원을 확인하지 못했습니다. 복구 기록은 유지됩니다. 다시 복원해 주세요.",
            _ => "네트워크 작업에 실패했습니다. 복구 상태를 확인해 주세요.",
        };
        let detail = match category {
            "win_network_netsh" => " Windows IP 변경 명령 실패.",
            "win_network_alias" => " 임시 보조 주소 추가 실패.",
            "win_network_verify" => " 임시 IP 확인 실패.",
            "win_network_persistent" => " 영구 설정 변경 감지.",
            _ => "",
        };
        // Never forward arbitrary PowerShell text, identifiers, paths or addresses.
        let rollback = if code == "ROLLBACK_FAILED" { " [win_network_rollback]" } else { "" };
        return Err(format!("[{category}] {message}{detail}{rollback}"));
    }
    serde_json::from_value(v).map_err(|_| "[win_network_response] 네트워크 상태 응답이 올바르지 않습니다.".into())
}
#[cfg(test)]
mod tests {
    #[test] fn boot_source_distinguishes_route_and_peer_failures() {
        let mac="02-11-22-33-44-55";
        let mut status=Status{pending:false,elevated:true,supported:true,peer_mac:Some(mac.into()),boot_source:Some("192.168.1.100".into())};
        assert_eq!(checked_boot_source(&status,mac),Ok("192.168.1.100".parse().unwrap()));
        assert_eq!(checked_boot_source(&status,"02-11-22-33-44-56"),Err("boot_route_peer_mismatch"));
        status.pending=true; assert_eq!(checked_boot_source(&status,mac),Err("boot_route_pending"));
        status.pending=false;status.elevated=false;assert_eq!(checked_boot_source(&status,mac),Err("boot_route_unavailable"));
        status.elevated=true;status.boot_source=None;assert_eq!(checked_boot_source(&status,mac),Err("boot_route_missing"));
        status.boot_source=Some("192.168.0.100".into());assert_eq!(checked_boot_source(&status,mac),Err("boot_route_missing"));
    }

    use super::*;
    #[test] fn discovery_retries_only_valid_pending_sessions_and_stops_on_error(){
        let status=|peer_mac:Option<String>| Status{pending:true,supported:true,elevated:true,peer_mac,boot_source:None};
        let mut calls=Vec::new();let mut pauses=0;
        let result=probe_attempts(5,|attempt| {calls.push(attempt);Ok(status((attempt==2).then(||"02-11-22-33-44-55".into())))},||pauses+=1).unwrap();
        assert!(result.peer_mac.is_some());assert_eq!(calls,vec![0,1,2]);assert_eq!(pauses,2);
        let mut calls=0;
        let result=probe_attempts(5,|_|{calls+=1;Ok(status(None))},||{}).unwrap();
        assert!(result.peer_mac.is_none());assert_eq!(calls,5);
        let mut calls=0;
        let result=probe_attempts(10,|attempt| {calls+=1;Ok(status((attempt==8).then(||"02-11-22-33-44-55".into())))},||{}).unwrap();
        assert!(result.peer_mac.is_some());assert_eq!(calls,9);
        let mut calls=0;
        assert_eq!(probe_attempts(5,|_|{calls+=1;Err("authorization cancelled".into())},||panic!("must not retry")).unwrap_err(),"authorization cancelled");assert_eq!(calls,1);
        let result=probe_attempts(5,|_|{let mut s=status(None);s.pending=false;Ok(s)},||panic!("must not retry without a journal")).unwrap();assert!(!result.pending);
    }
    #[test] fn failsafe_verify_retries_only_missing_neighbor_and_requires_same_identity(){
        let source=std::net::Ipv4Addr::new(192,168,1,100);
        let mac="02-11-22-33-44-55";
        let missing=||Status{pending:true,supported:true,elevated:true,peer_mac:None,boot_source:None};
        let found=||Status{peer_mac:Some(mac.into()),boot_source:Some(source.to_string()),..missing()};
        let mut calls=0;let mut pauses=0;
        assert!(verify_failsafe_attempts(source,mac,5,||{calls+=1;Ok(if calls==3 {found()} else {missing()})},||pauses+=1).is_ok());
        assert_eq!((calls,pauses),(3,2));
        let mut calls=0;let mut pauses=0;
        assert!(verify_failsafe_attempts(source,mac,5,||{calls+=1;Ok(missing())},||pauses+=1).unwrap_err().contains("ARP"));
        assert_eq!((calls,pauses),(5,4));
        for status in [Status{pending:false,..missing()},Status{supported:false,..missing()},Status{elevated:false,..missing()},
            Status{peer_mac:Some("02-11-22-33-44-56".into()),..found()},Status{boot_source:Some("192.168.1.101".into()),..found()},
            Status{boot_source:Some(source.to_string()),..missing()},Status{boot_source:None,..found()}] {
            let mut status=Some(status);
            assert!(verify_failsafe_attempts(source,mac,5,||Ok(status.take().expect("must not retry")),||panic!("must not retry")).is_err());
        }
        assert_eq!(verify_failsafe_attempts(source,mac,5,||Err("route changed".into()),||panic!("must not retry")).unwrap_err(),"route changed");
    }
    #[test] fn failsafe_verify_retries_only_classified_route_gaps(){
        let source=std::net::Ipv4Addr::new(192,168,1,100);
        let mac="02-11-22-33-44-55";
        let found=||Status{pending:true,supported:true,elevated:true,peer_mac:Some(mac.into()),boot_source:Some(source.to_string())};
        let mut calls=0;let mut pauses=0;
        assert!(verify_failsafe_attempts(source,mac,10,||{
            calls+=1;match calls {1=>Err(FAILSAFE_ROUTE_MISSING.into()),2=>Err(FAILSAFE_ROUTE_GATEWAY.into()),_=>Ok(found())}
        },||pauses+=1).is_ok());
        assert_eq!((calls,pauses),(3,2));
        for error in [FAILSAFE_ROUTE_MISSING,FAILSAFE_ROUTE_GATEWAY,FAILSAFE_LINK_DOWN] {
            let mut calls=0;let mut pauses=0;
            assert_eq!(verify_failsafe_attempts(source,mac,10,||{calls+=1;Err(error.into())},||pauses+=1).unwrap_err(),error);
            assert_eq!((calls,pauses),(10,9));
        }
        for error in ["wrong adapter","blocked route","malformed route","authorization failed"] {
            assert_eq!(verify_failsafe_attempts(source,mac,10,||Err(error.into()),||panic!("must not retry")).unwrap_err(),error);
        }
        let mut calls=0;
        assert!(verify_failsafe_attempts(source,mac,10,||{
            calls+=1;if calls==1 {Err(FAILSAFE_ROUTE_MISSING.into())} else {Ok(Status{peer_mac:Some("02-11-22-33-44-56".into()),..found()})}
        },||{}).is_err());
        assert_eq!(calls,2);
    }
    #[test] fn reject_invalid_requests() {
        let mut r = Request { model:"iptime-ax3000sm".into(), index:4, guid:"11111111-2222-3333-4444-555555555555".into(), mac:"00-11-22-33-44-55".into() };
        assert!(r.valid()); r.index=0; assert!(!r.valid()); r.index=4;
        r.model="iptime-a3004t".into(); assert!(!r.valid()); r.model="iptime-ax3000sm".into();
        r.guid="; whoami".into(); assert!(!r.valid());
    }
    #[test] fn orphaned_session_cannot_probe() {
        let r = Request { model:"iptime-ax3000sm".into(), index:4, guid:"11111111-2222-3333-4444-555555555555".into(), mac:"00-11-22-33-44-55".into() };
        assert!(check_session(&r).is_err());
        assert!(with_recovery(&r,"02-22-33-44-55-66",|_| -> Result<(),String> { panic!("must not run") }, || panic!("must not restore another session")).is_err());
    }
    #[test] fn failure_cleanup_preserves_original_error_and_reports_restore_outcome() {
        let calls = std::cell::Cell::new(0);
        let message = failure_restore_message("전송 실패".into(), || { calls.set(calls.get()+1); Ok(()) });
        assert_eq!(calls.get(),1); assert!(message.contains("전송 실패")); assert!(message.contains("자동 복원했습니다"));
        let message = failure_restore_message("전송 실패".into(), || Err("인증 취소".into()));
        assert!(message.contains("전송 실패")); assert!(message.contains("인증 취소")); assert!(message.contains("복구 기록"));
    }
    #[test] fn transfer_peer_requires_pending_authorized_supported_session_and_same_mac() {
        let mut status = Status { pending:true, elevated:true, supported:true, peer_mac:Some("02-AA-33-44-55-66".into()), boot_source:None };
        let expected = "02-aa-33-44-55-66";
        assert!(recovery_peer_matches(&status, expected));
        assert!(!recovery_peer_matches(&status, "02-aa-33-44-55-67"));
        status.pending=false; assert!(!recovery_peer_matches(&status, expected)); status.pending=true;
        status.elevated=false; assert!(!recovery_peer_matches(&status, expected)); status.elevated=true;
        status.supported=false; assert!(!recovery_peer_matches(&status, expected)); status.supported=true;
        status.peer_mac=None; assert!(!recovery_peer_matches(&status, expected));
    }
    #[test] fn failed_work_notifies_before_restoring_once_and_preserves_error() {
        use std::cell::RefCell;
        for restore_fails in [false,true] {
            let calls=RefCell::new(Vec::new());
            let result: Result<(),String> = finish_recovery(
                || {calls.borrow_mut().push("work"); Err("전송 실패".into())},
                || calls.borrow_mut().push("notify"),
                || {calls.borrow_mut().push("restore"); if restore_fails {Err("인증 취소".into())} else {Ok(())}},
            );
            assert_eq!(*calls.borrow(),vec!["work","notify","restore"]);
            let error=result.unwrap_err(); assert!(error.contains("전송 실패"));
            if restore_fails {assert!(error.contains("인증 취소"));assert!(error.contains("복구 기록"));}
            else {assert!(error.contains("자동 복원했습니다"));}
        }
        assert_eq!(finish_recovery(|| Ok(42), || panic!("success must not notify failure"), || panic!("success must not restore again")),Ok(42));
    }
    #[test] fn windows_failure_preserves_only_allowlisted_cause() {
        let error=decode(br#"{"error":"APPLY_ROLLED_BACK","cause":"NETSH_FAILED"}"#).unwrap_err();
        assert!(error.starts_with("[win_network_netsh]"));
        assert!(error.contains("복원했습니다"));
        let error=decode(br#"{"error":"ROLLBACK_FAILED","cause":"APPLY_VERIFY_FAILED"}"#).unwrap_err();
        assert!(error.starts_with("[win_network_verify]"));
        assert!(error.ends_with("[win_network_rollback]"));
        let error=decode(br#"{"error":"APPLY_ROLLED_BACK","cause":"private 192.168.0.100"}"#).unwrap_err();
        assert!(error.starts_with("[win_network_other]"));
        assert!(!error.contains("192.168"));
    }
    #[test] fn windows_dhcp_change_failure_has_its_own_code() {
        let error=decode(br#"{"error":"DHCP_FAILED","cause":null,"private":"192.168.0.100"}"#).unwrap_err();
        assert_eq!(error,format!("[win_network_dhcp] {USE_DHCP_FAILED}"));
    }
    #[test] fn windows_baseline_reports_fixed_reason_without_private_data() {
        for (reason,category) in [("DHCP_MODE","dhcp_mode"),("SAVED_ADDRESS","saved_address"),("SAVED_ROUTE","saved_route"),("ACTIVE_ADDRESS","active_address"),("ACTIVE_ROUTE","active_route"),("STATIC_ADDRESS","static_address"),("STATIC_ROUTE","static_route"),("STATIC_INCOMPLETE","static_incomplete"),("INTERFACE_COUNT","interface_count")] {
            let payload=serde_json::json!({"error":format!("BASELINE_{reason}"),"private":"192.168.0.100"});
            let error=decode(payload.to_string().as_bytes()).unwrap_err();
            assert!(error.starts_with(&format!("[win_network_baseline_{category}]")));
            assert!(!error.contains("192.168.0.100"));
        }
    }
    #[test] fn decode_fails_closed() {
        assert!(decode(b"{}").is_err()); assert!(decode(b"not json").is_err());
        assert!(decode(br#"{"error":"ADMIN_REQUIRED"}"#).unwrap_err().contains("관리자"));
        assert!(decode(br#"{"pending":true,"elevated":true,"supported":true}"#).unwrap().pending);
    }
}
