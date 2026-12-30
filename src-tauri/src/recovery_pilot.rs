//! Pinned AX3000SM SSH transport, with separate pilot and opt-in ROM restore sessions.
use std::{fs, io::{BufRead, BufReader, Read, Write}, net::{TcpListener, TcpStream}, process::{Command, Stdio, ExitStatus}, sync::{Arc, atomic::{AtomicU8, Ordering}}, time::{Duration, Instant}};
use crate::network::FailsafeSession;

const TARGET: &str = "root@192.168.1.1";
const CONTROL: &str = "/usr/libexec/smartsafehub-recovery";
const SUPPORT: &str = "RECOVERY_PILOT_SUPPORTED schema=1 model=iptime,ax3000sm host=ssh-ed25519 ";
const LIMIT: u64 = 4096;
const WAIT: Duration = Duration::from_secs(90);
const COMMAND_TIMEOUT: Duration = Duration::from_secs(15);
const INSPECT_TIMEOUT: Duration = Duration::from_secs(30);
const INSPECT_TRACE_LIMIT: u64 = 16_384;
const INSPECT_ATTEMPTS: usize = 3;
// Local conservative approval deadline; the ROM independently enforces its own TTL.
const APPROVAL_WINDOW: Duration = Duration::from_secs(240);
const RETURN_WINDOW: Duration = Duration::from_secs(330);

// Only fixed categories leave the native process. SSH debug lines may contain
// addresses, keys and command arguments and must never enter the report.
fn inspect_stage(line: &[u8]) -> u8 {
    let line=String::from_utf8_lossy(line);
    if line.starts_with("debug1: Sending command:") {4}
    else if line.starts_with("Authenticated to ") || line.starts_with("debug1: Authenticated to ") || line.starts_with("debug1: Authentication succeeded") {3}
    else if line.starts_with("debug1: SSH2_MSG_NEWKEYS received") || line.starts_with("debug1: Offering public key:") || line.starts_with("debug1: Server accepts key:") || line.starts_with("debug1: Authentications that can continue:") {2}
    else if line.starts_with("debug1: Connection established.") {1}
    else {0}
}
fn inspect_timeout(stage:u8)->String {
    match stage {
        0=>error("[RECOVERY_INSPECT_CONNECT] 복원 공간 검사 SSH 연결 시간 초과"),
        1=>error("[RECOVERY_INSPECT_KEX] 복원 공간 검사 SSH 키 교환 시간 초과"),
        2=>error("[RECOVERY_INSPECT_AUTH] 복원 공간 검사 SSH 공개키 인증 시간 초과"),
        _=>error("[RECOVERY_INSPECT_COMMAND] 복원 공간 검사 SSH 명령 응답 시간 초과"),
    }
}
const ASK_ADDR: &str = "SSHUB_PILOT_ASK_ADDR";
const ASK_TOKEN: &str = "SSHUB_PILOT_ASK_TOKEN";

fn error(message: &str) -> String { message.to_string() }
fn valid_key(key: &str) -> bool {
    key.len() == 68 && key.starts_with("AAAAC3NzaC1lZDI1NTE5AAAAI") && key.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'+' || b == b'/')
}
fn random_hex() -> Result<String, String> {
    let mut bytes = [0u8;16];
    getrandom::fill(&mut bytes).map_err(|_| error("보안 난수 생성 실패"))?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect::<Vec<_>>().join(""))
}
use crate::ssh_client::Workspace as WorkDir;

// Best-effort clearing of the native password buffer. No password is written to a file,
// process argument, environment variable, diagnostic event, or remote command.
pub struct Password(Vec<u8>);
impl Password {
    pub fn new(value: String) -> Result<Self,String> {
        let secret = Self(value.into_bytes());
        if secret.0.is_empty() || secret.0.len()>512 || secret.0.iter().any(|b| matches!(*b, 0|b'\r'|b'\n')) { return Err(error("관리자 비밀번호 형식을 확인하세요.")); }
        Ok(secret)
    }
}
impl Drop for Password { fn drop(&mut self) { self.0.fill(0); } }

// The same executable is invoked by OpenSSH as an askpass helper. Only a fixed
// password prompt is accepted. A per-process random capability authenticates the
// one-shot loopback exchange; neither the capability nor the password is logged.
// Local processes running as the same OS user are within the trust boundary.
pub fn askpass_entry() -> Option<i32> {
    let address = std::env::var(ASK_ADDR).ok();
    let token = std::env::var(ASK_TOKEN).ok();
    if address.is_none() && token.is_none() { return None; }
    let result = (|| -> Result<(),()> {
        let address: std::net::SocketAddr = address.ok_or(())?.parse().map_err(|_| ())?;
        if !address.ip().is_loopback() { return Err(()); }
        let token = token.ok_or(())?;
        if token.len()!=32 || !token.bytes().all(|b| b.is_ascii_hexdigit()) { return Err(()); }
        let mut args = std::env::args_os().skip(1);
        let prompt = args.next().ok_or(())?;
        if args.next().is_some() || prompt.to_str().map(str::trim) != Some("root@192.168.1.1's password:") { return Err(()); }
        let mut socket = TcpStream::connect_timeout(&address, Duration::from_secs(2)).map_err(|_| ())?;
        socket.set_read_timeout(Some(Duration::from_secs(2))).map_err(|_| ())?;
        socket.set_write_timeout(Some(Duration::from_secs(2))).map_err(|_| ())?;
        socket.write_all(token.as_bytes()).map_err(|_| ())?;
        let mut password = Vec::new();
        let read = socket.take(513).read_to_end(&mut password);
        let valid = read.is_ok() && !password.is_empty() && password.len()<=512 && !password.iter().any(|b| matches!(*b, 0|b'\r'|b'\n'));
        let result = if valid { let mut out=std::io::stdout().lock(); out.write_all(&password).and_then(|_|out.write_all(b"\n")).and_then(|_|out.flush()).map_err(|_| ()) } else { Err(()) };
        password.fill(0);
        result
    })();
    Some(if result.is_ok() {0} else {1})
}
struct Askpass<'a> { listener: TcpListener, token: String, password: &'a Password, sent: bool }
impl<'a> Askpass<'a> {
    fn new(password: &'a Password, cmd: &mut Command) -> Result<Self,String> {
        let listener = TcpListener::bind((std::net::Ipv4Addr::LOCALHOST,0)).map_err(|_| error("로컬 SSH 인증 채널 생성 실패"))?;
        listener.set_nonblocking(true).map_err(|_| error("SSH 인증 채널 설정 실패"))?;
        let token = random_hex()?;
        let exe = std::env::current_exe().map_err(|_| error("SSH 인증 도우미 경로 확인 실패"))?;
        cmd.env("SSH_ASKPASS",exe).env("SSH_ASKPASS_REQUIRE","force").env("DISPLAY","ssh-pilot:0")
            .env(ASK_ADDR,listener.local_addr().map_err(|_| error("SSH 인증 채널 확인 실패"))?.to_string()).env(ASK_TOKEN,&token);
        Ok(Self {listener,token,password,sent:false})
    }
    fn service(&mut self) {
        if self.sent { return; }
        if let Ok((mut socket,peer)) = self.listener.accept() {
            if !peer.ip().is_loopback() || socket.set_nonblocking(false).is_err() {return;}
            if socket.set_read_timeout(Some(Duration::from_millis(250))).is_err() || socket.set_write_timeout(Some(Duration::from_millis(250))).is_err() {return;}
            let mut token = [0u8;32];
            if socket.read_exact(&mut token).is_ok() && token.as_slice()==self.token.as_bytes() {
                self.sent=true;
                let _=socket.write_all(&self.password.0);
            }
        }
    }
}
struct Reply { status: ExitStatus, out: Vec<u8>, err: Vec<u8> }
impl Reply {
    fn exact(&self, expected: &str) -> bool { self.status.success() && self.out.as_slice()==expected.as_bytes() }
    fn transient(&self) -> bool {
        if self.status.success() || !self.out.is_empty() { return false; }
        let err=String::from_utf8_lossy(&self.err);
        ["Network is unreachable","Connection refused","Operation timed out","Connection timed out","No route to host","Connection reset by peer","Connection closed by"].iter().any(|s|err.contains(*s)) && !err.contains("Host key verification failed") && !err.contains("Permission denied")
    }
    fn cancel_reply_may_have_arrived(&self)->bool {
        self.out.as_slice()==b"RECOVERY_PILOT_CANCELLED\n" || self.transient()
    }
    fn safe_error(&self) -> String {
        let err=String::from_utf8_lossy(&self.err);
        if err.contains("Host key verification failed") || err.contains("REMOTE HOST IDENTIFICATION HAS CHANGED") {return error("공유기의 보안 연결 정보가 일치하지 않습니다. 연결을 중단했습니다.");}
        if err.contains("Permission denied") {return error("공유기 인증 실패. 관리자 비밀번호와 정상 부팅 상태를 확인하세요.");}
        for code in ["ROM_UNSUPPORTED","LOCAL_SSH_REQUIRED","LAN1_REQUIRED","PASSWORD_NOT_CONFIGURED","UBI_LAYOUT","OVERLAY_UNSUPPORTED","UPPER_UNSUPPORTED","HOST_KEY","HOST_KEY_NOT_IN_UPPER","PENDING","BUSY","COMMAND_DENIED"] {
            let line=format!("RECOVERY_ERROR {code}");
            if self.out.as_slice()==format!("{line}\n").as_bytes() || err.lines().any(|s|s==line.as_str()) {
                if code=="LAN1_REQUIRED" {return error("공유기 LAN1 직결 연결을 다시 확인할 수 없습니다. 케이블과 다른 네트워크 분리 상태를 확인하세요.");}
                return format!("자동 복구 지원 검사 실패 ({code})");
            }
        }
        error("자동 복구 SSH 응답을 검증하지 못했습니다.")
    }
}
// Only explicit pre-command transport failures may repeat the one-use inspection.
// A successful authentication, sent command, remote reply or security rejection is fatal.
fn inspect_retryable(reply:&Reply)->bool {
    if reply.status.success() || !reply.out.is_empty() {return false;}
    let detail=String::from_utf8_lossy(&reply.err);
    if ["Host key verification failed", "REMOTE HOST IDENTIFICATION HAS CHANGED", "Permission denied", "RECOVERY_INSPECT_ERROR", "RECOVERY_ERROR"].iter().any(|s|detail.contains(*s)){return false;}
    let stage=detail.lines().map(|line|inspect_stage(line.as_bytes())).max().unwrap_or(0);
    if stage>=2 {return false;}
    if stage==0 {return detail.lines().any(|line|line.starts_with("ssh: connect to host ")) && ["Connection refused", "Network is unreachable", "No route to host", "Connection timed out", "Operation timed out"].iter().any(|s|detail.contains(*s));}
    // Only an explicitly reported key-exchange disconnect, not a generic closed socket.
    detail.contains("kex_exchange_identification:") && reply.transient()
}
fn inspect_with_retry(dir:&WorkDir,session:&FailsafeSession,id:&str,minimum:u32,progress:&impl Fn(&'static str))->Result<Reply,String>{
    let deadline=Instant::now()+WAIT;
    for attempt in 0..INSPECT_ATTEMPTS {
        wait_peer(session,deadline)?;
        if Instant::now()>=deadline {return Err(error("[RECOVERY_INSPECT_CONNECT] 복구 연결 대기 시간 초과"));}
        let reply=ssh(dir,&format!("inspect {id} {minimum}"),None)?;
        if !inspect_retryable(&reply) || attempt+1==INSPECT_ATTEMPTS {return Ok(reply);}
        progress("inspect_retry");
        std::thread::sleep(Duration::from_secs(2));
    }
    unreachable!()
}
// After a known non-destructive failure only, observe the normal boot API on the
// same guarded peer. No SSH password, arm, cancel, reboot or write is sent.
fn observe_return(session:&FailsafeSession,pin:&str,armed_at:Instant,progress:&impl Fn(&'static str))->bool {
    progress("waiting_return");
    while armed_at.elapsed()<RETURN_WINDOW {
        match session.pilot_peer() {
            Ok(true)=>match installer_engine::boot::recovery_key(session.source) {
                Ok(key) if key==pin=>{
                    if session.verify().is_ok(){progress("normal_api_returned");return true;}
                    return false;
                },
                Ok(_)=>return false,
                Err(_)=>{},
            },
            Ok(false)=>{},
            Err(_)=>return false,
        }
        std::thread::sleep(Duration::from_secs(5));
    }
    false
}
fn execute(cmd: Command, password: Option<&Password>, timeout: Duration) -> Result<Reply,String> {
    execute_inner(cmd,password,timeout,false)
}
fn execute_inner(cmd: Command, password: Option<&Password>, timeout: Duration, inspect:bool) -> Result<Reply,String> {
    execute_data(cmd,password,timeout,inspect,None)
}
fn execute_data(mut cmd:Command,password:Option<&Password>,timeout:Duration,inspect:bool,data:Option<Vec<u8>>)->Result<Reply,String>{
    let mut ask = password.map(|p|Askpass::new(p,&mut cmd)).transpose()?;
    #[cfg(target_os="windows")] { use std::os::windows::process::CommandExt; cmd.creation_flags(0x08000000); }
    let mut child=cmd.stdin(if data.is_some(){Stdio::piped()}else{Stdio::null()}).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().map_err(|_| error("OpenSSH 실행 실패"))?;
    let writer=if let Some(bytes)=data {
        let mut stdin=child.stdin.take().ok_or("전송 채널 없음")?;
        Some(std::thread::spawn(move||stdin.write_all(&bytes)))
    }else{None};
    let out=child.stdout.take().ok_or("SSH 출력 채널 없음")?;
    let err=child.stderr.take().ok_or("SSH 오류 채널 없음")?;
    let reader=|mut pipe: Box<dyn Read+Send>| std::thread::spawn(move || { let mut bytes=Vec::new(); (&mut pipe).take(LIMIT+1).read_to_end(&mut bytes).map(|_|bytes) });
    let output=reader(Box::new(out));
    let stage=Arc::new(AtomicU8::new(0));
    let errors=if inspect {
        let stage=Arc::clone(&stage);
        std::thread::spawn(move || {
            let mut input=BufReader::new(err.take(INSPECT_TRACE_LIMIT+1));
            let mut bytes=Vec::new(); let mut line=Vec::new();
            loop {
                line.clear();
                if input.read_until(b'\n',&mut line)?==0 {break;}
                stage.fetch_max(inspect_stage(&line),Ordering::Relaxed);
                bytes.extend_from_slice(&line);
            }
            Ok(bytes)
        })
    } else {reader(Box::new(err))};
    let start=Instant::now();
    let status=loop {
        if let Some(ask)=ask.as_mut() {ask.service();}
        match child.try_wait() {
            Ok(Some(status))=>break status,
            Ok(None) if start.elapsed()<timeout=>std::thread::sleep(Duration::from_millis(50)),
            Ok(None)=>{let _=child.kill();let _=child.wait();return Err(if inspect {inspect_timeout(stage.load(Ordering::Relaxed))} else {error("SSH 작업 시간 초과 또는 종료 실패")});}
            Err(_)=>{let _=child.kill();let _=child.wait();return Err(error("SSH 작업 시간 초과 또는 종료 실패"));}
        }
    };
    if let Some(task)=writer {task.join().map_err(|_|error("전송 중단"))?.map_err(|_|error("파일 전송 중단"))?;}
    let out=output.join().map_err(|_| error("SSH 출력 읽기 실패"))?.map_err(|_| error("SSH 출력 읽기 실패"))?;
    let err=errors.join().map_err(|_| error("SSH 오류 읽기 실패"))?.map_err(|_| error("SSH 오류 읽기 실패"))?;
    if out.len()>LIMIT as usize || err.len()>(if inspect {INSPECT_TRACE_LIMIT} else {LIMIT}) as usize { return Err(error("SSH 응답 크기 초과")); }
    if status.success() && ask.as_ref().is_some_and(|a| !a.sent) {return Err(error("관리자 비밀번호 인증을 확인하지 못했습니다."));}
    Ok(Reply{status,out,err})
}
fn ssh(dir: &WorkDir, command: &str, password: Option<&Password>) -> Result<Reply,String> {
    ssh_payload(dir,command,password,None)
}
fn ssh_payload(dir:&WorkDir,command:&str,password:Option<&Password>,data:Option<Vec<u8>>)->Result<Reply,String>{
    let mut cmd=dir.command("ssh")?;
    cmd.current_dir(dir.path()).env_remove(ASK_ADDR).env_remove(ASK_TOKEN).env_remove("SSH_ASKPASS").env_remove("SSH_ASKPASS_REQUIRE").env("LC_ALL","C")
        .args(["-F","none","-T","-b","192.168.1.100","-o","StrictHostKeyChecking=yes","-o","HostKeyAlgorithms=ssh-ed25519","-o","GlobalKnownHostsFile=none","-o","UserKnownHostsFile=./known_hosts","-o","CheckHostIP=no","-o","UpdateHostKeys=no","-o","IdentitiesOnly=yes","-o","IdentityAgent=none","-o","ClearAllForwardings=yes","-o","PermitLocalCommand=no","-o","ProxyCommand=none","-o","ControlMaster=no","-o","ConnectTimeout=5","-o","ConnectionAttempts=1","-o","NumberOfPasswordPrompts=1","-o","KbdInteractiveAuthentication=no"]);
    if password.is_some() {cmd.args(["-o","BatchMode=no","-o","PreferredAuthentications=password","-o","PubkeyAuthentication=no","-o","PasswordAuthentication=yes"]);}
    else {cmd.args(["-o","BatchMode=yes","-o","PreferredAuthentications=publickey","-o","PasswordAuthentication=no","-i","./client"]);}
    let inspect=command.starts_with("inspect ");
    if inspect {cmd.arg("-v");}
    cmd.args([TARGET,command]);
    let timeout=if inspect {INSPECT_TIMEOUT} else if command.starts_with("prepare ") {Duration::from_secs(90)} else {COMMAND_TIMEOUT};
    if data.is_some(){return execute_data(cmd,password,Duration::from_secs(120),false,data);}
    execute_inner(cmd,password,timeout,inspect)
}
fn wait_peer(session: &FailsafeSession, deadline: Instant) -> Result<(),String> {
    while Instant::now()<deadline {
        if session.pilot_peer()? {return Ok(());}
        std::thread::sleep(Duration::from_secs(2));
    }
    Err(error("재부팅 후 선택한 공유기 연결을 확인하지 못했습니다."))
}
fn ready(dir: &WorkDir, session: &FailsafeSession, id: &str) -> Result<(),String> {
    let deadline=Instant::now()+WAIT;
    let expected=format!("RECOVERY_PILOT_READY schema=1 model=iptime,ax3000sm session={id} root=ro-squashfs overlay=unmounted\n");
    while Instant::now()<deadline {
        wait_peer(session,deadline)?;
        let reply=ssh(dir,&format!("status {id}"),None)?;
        if reply.exact(&expected) {session.verify()?; return Ok(());}
        if !reply.transient() {return Err(reply.safe_error());}
        std::thread::sleep(Duration::from_secs(2));
    }
    Err(error("자동 복구 환경 재접속 시간 초과"))
}
pub fn run(session: &FailsafeSession, password: &Password, progress: impl Fn(&'static str)) -> Result<(),String> {
    run_mode(session,password,progress,None,||false,|_,_,_,_|Ok(None)).map(|_|())
}

pub fn run_restore(session: &FailsafeSession, password: &Password, minimum:u32,
    progress: impl Fn(&'static str), approve: impl FnOnce(&crate::oem_recovery::Prepared)->Result<bool,String>,
    mark_attempted: impl FnOnce()->Result<(),String>) -> Result<Option<crate::oem_recovery::Prepared>,String> {
    let destructive=std::cell::Cell::new(false);
    run_mode(session,password,&progress,Some(minimum),||destructive.get(),|dir,id,session,armed_at| {
        progress("inspecting");
        let reply=inspect_with_retry(dir,session,id,minimum,&progress)?;
        if !reply.status.success() {
            let detail=String::from_utf8_lossy(&reply.err);
            for (code,message) in [("STATE","복구 상태"),("TOOLS","복원 도구"),("LAYOUT","UBI 구성"),("SPACE","복원 공간"),("BOOT_MAC","부트로더 MAC 조회"),("RAM","임시 검사 정보")] {
                if detail.lines().any(|line|line==format!("RECOVERY_INSPECT_ERROR {code}")) {
                    return Err(format!("[RECOVERY_INSPECT_REMOTE] {message} 검사 실패 ({code})"));
                }
            }
            if detail.contains("Host key verification failed") || detail.contains("REMOTE HOST IDENTIFICATION HAS CHANGED") {
                return Err(format!("[RECOVERY_INSPECT_HOST_KEY] {}",reply.safe_error()));
            }
            if detail.contains("Permission denied") {
                return Err(format!("[RECOVERY_INSPECT_KEY_REJECTED] {}",reply.safe_error()));
            }
            if reply.transient() {
                let stage=detail.lines().map(|line|inspect_stage(line.as_bytes())).max().unwrap_or(0);
                return Err(match stage {
                    0=>error("[RECOVERY_INSPECT_CONNECT] 복원 공간 검사 SSH 연결 실패"),
                    1=>error("[RECOVERY_INSPECT_KEX] 복원 공간 검사 SSH 키 교환 중 연결 종료"),
                    2=>error("[RECOVERY_INSPECT_AUTH] 복원 공간 검사 SSH 공개키 인증 중 연결 종료"),
                    _=>error("[RECOVERY_INSPECT_COMMAND] 복원 공간 검사 명령 실행 중 연결 종료"),
                });
            }
            return Err(format!("[RECOVERY_INSPECT_COMMAND] {}",reply.safe_error()));
        }
        let prefix=format!("RECOVERY_RESTORE_READY session={id} ");
        let expected=reply.out.strip_prefix(prefix.as_bytes()).ok_or_else(||error("[RECOVERY_INSPECT_COMMAND] 복원 공간 검사 응답 형식 오류"))?;
        let inspected=crate::oem_recovery::parse_oem_prepared(expected,minimum).map_err(|_|error("[RECOVERY_INSPECT_COMMAND] 복원 공간 검사 응답을 검증하지 못했습니다."))?;
        session.verify()?;
        if armed_at.elapsed()>=APPROVAL_WINDOW {return Err(error("[RECOVERY_APPROVAL_EXPIRED] 복원 승인 유효 시간이 지났습니다. 삭제 명령을 보내지 않습니다."));}
        progress("approval");
        if !approve(&inspected)? {return Ok(None);}
        if armed_at.elapsed()>=APPROVAL_WINDOW {return Err(error("[RECOVERY_APPROVAL_EXPIRED] 복원 승인 유효 시간이 지났습니다. 삭제 명령을 보내지 않습니다."));}
        // Same pinned host, session key, peer and ROM mode after user approval.
        session.verify().map_err(|e|format!("삭제 승인 직후 네트워크 확인: {e}"))?;
        let status=ssh(dir,&format!("status {id}"),None)?;
        if !status.exact(&format!("RECOVERY_PILOT_READY schema=1 model=iptime,ax3000sm session={id} root=ro-squashfs overlay=unmounted\n")) {return Err(status.safe_error());}
        session.verify().map_err(|e|format!("삭제 명령 직전 네트워크 확인: {e}"))?;
        if armed_at.elapsed()>=APPROVAL_WINDOW {return Err(error("[RECOVERY_APPROVAL_EXPIRED] 복원 승인 유효 시간이 지났습니다. 삭제 명령을 보내지 않습니다."));}
        mark_attempted()?;
        destructive.set(true);
        progress("preparing");
        // Exactly one destructive request; never retry or send cancel afterwards.
        let reply=ssh(dir,&format!("prepare {id} {minimum}"),None)?;
        if !reply.status.success() {return Err(reply.safe_error());}
        let prepared=crate::oem_recovery::parse_oem_prepared(&reply.out,minimum)?;
        if prepared.boot_mac!=inspected.boot_mac || prepared.released_pebs!=inspected.released_pebs || prepared.oem_reserved_pebs!=inspected.oem_reserved_pebs || prepared.available_pebs<inspected.available_pebs {return Err(error("복원 준비 결과가 사전 검사와 다릅니다."));}
        session.verify().map_err(|e|format!("삭제 결과 수신 후 네트워크 확인: {e}"))?;
        Ok(Some(prepared))
    })
}

fn run_mode(session: &FailsafeSession, password: &Password, progress: impl Fn(&'static str),
    restore:Option<u32>, destructive:impl Fn()->bool, on_ready:impl FnOnce(&WorkDir,&str,&FailsafeSession,Instant)->Result<Option<crate::oem_recovery::Prepared>,String>) -> Result<Option<crate::oem_recovery::Prepared>,String> {
    progress("security_check");
    session.verify()?;
    let pin=installer_engine::boot::recovery_key(session.source).map_err(|e| {
        use installer_engine::boot::RecoveryKeyError::*;
        let message=match e {
            Missing=>"공유기에 자동 보안 연결 API가 없습니다. 지원 펌웨어(LuCI r8 이상 및 복구 ROM 표식)를 확인하세요.",
            Forbidden=>"공유기가 자동 보안 연결 API 접근을 거부했습니다. LAN1 직결, 지원 ROM 및 공유기 관리자 비밀번호가 실제로 설정되어 있는지 확인하세요.",
            Redirect=>"자동 보안 연결 API가 다른 페이지로 이동하도록 응답했습니다. 지원 펌웨어와 HTTP 설정을 확인하세요.",
            Invalid=>"자동 보안 연결 API 응답 형식 또는 모델이 일치하지 않습니다.",
            Transport=>"자동 보안 연결 API에 접속하지 못했거나 응답 시간이 초과되었습니다. 공유기 웹 서버와 유선 연결을 확인하세요.",
            Source=>"자동 보안 연결에 필요한 임시 IP가 올바르지 않습니다.",
            Http=>"자동 보안 연결 API가 정상 HTTP 응답을 반환하지 않았습니다.",
        };
        format!("[{}] {message} 비밀번호를 공유기에 보내지 않았습니다.",e.code())
    })?;
    if !valid_key(&pin) {return Err(error("[RECOVERY_KEY_INVALID] 자동 보안 연결 키 형식이 올바르지 않습니다. 비밀번호를 공유기에 보내지 않았습니다."));}
    session.verify()?;
    let dir=WorkDir::new()?;
    fs::write(dir.path().join("known_hosts"),format!("192.168.1.1 ssh-ed25519 {pin}\n")).map_err(|_| error("보안 연결 정보 준비 실패"))?;
    let id=random_hex()?;
    let mut keygen=dir.command("ssh-keygen")?;
    keygen.current_dir(dir.path()).args(["-q","-t","ed25519","-N","","-f","client"]);
    if !execute(keygen,None,COMMAND_TIMEOUT)?.status.success() {return Err(error("임시 SSH 키 생성 실패"));}
    let public=fs::read_to_string(dir.path().join("client.pub")).map_err(|_| error("임시 보안 연결 정보 읽기 실패"))?;
    let mut fields=public.split_whitespace();
    if fields.next()!=Some("ssh-ed25519") {return Err(error("임시 키 형식 오류"));}
    let client=fields.next().filter(|k|valid_key(k)).ok_or("임시 키 형식 오류")?;
    let (support_command,arm_command,support)=if let Some(minimum)=restore {
        if !(1..=880).contains(&minimum) {return Err(error("복원 공간 한도 오류"));}
        ("restore-support","arm-restore",format!("RECOVERY_RESTORE_SUPPORTED schema=2 model=iptime,ax3000sm host=ssh-ed25519 {pin}\n"))
    } else {("support","arm",format!("{SUPPORT}{pin}\n"))};
    progress(match session.address_mode(){"dhcp"=>"network_dhcp","manual"=>"network_manual",_=>"network_unknown"});
    progress("support");
    session.verify()?;
    let reply=ssh(&dir,&format!("{CONTROL} {support_command}"),Some(password))?;
    if !reply.exact(&support) {return Err(if restore.is_some() && reply.status.success() { error("OEM 저장공간 복원 계약 2를 지원하는 승인된 Beta ROM이 필요합니다. 자동 복구 요청을 보내지 않았습니다.") } else { reply.safe_error() });}
    session.verify()?;
    progress("arming");
    // From here on, an ambiguous error may mean a durable arm request exists.
    // Never retry arm or fall back to an unauthenticated session automatically.
    let mut armed_at=None;
    let outcome=(|| {
        let reply=ssh(&dir,&format!("{CONTROL} {arm_command} {id} {client} {pin}"),Some(password))?;
        if !reply.exact(&format!("RECOVERY_PILOT_ARMED session={id}\n")) {return Err(reply.safe_error());}
        let armed=Instant::now();
        armed_at=Some(armed);
        progress("reconnecting");
        // Avoid treating the previous normal SSH service as the recovery server.
        std::thread::sleep(Duration::from_secs(15));
        // Restore inspect independently verifies the ROM, session and unmounted overlay.
        // Keep status for the non-destructive pilot only.
        if restore.is_none(){ready(&dir,session,&id)?;}
        if let Some(prepared)=on_ready(&dir,&id,session,armed)? {return Ok(Some(prepared));}
        progress("ready");
        session.verify().map_err(|e|format!("취소 직전 네트워크 확인: {e}"))?;
        let reply=ssh(&dir,&format!("cancel {id}"),None)?;
        // The RAM server may close the link before SSH reports its exit status.
        // Do not retry cancel; only authenticate the normal boot afterwards.
        if !reply.cancel_reply_may_have_arrived() {return Err(reply.safe_error());}
        progress("returning");
        std::thread::sleep(Duration::from_secs(20));
        let deadline=Instant::now()+WAIT;
        loop {
            wait_peer(session,deadline)?;
            let reply=ssh(&dir,&format!("{CONTROL} {support_command}"),Some(password))?;
            if reply.exact(&support) {session.verify()?;break;}
            if !reply.transient() {return Err(reply.safe_error());}
            if Instant::now()>=deadline {return Err(error("정상 부팅 확인 시간 초과"));}
            std::thread::sleep(Duration::from_secs(2));
        }
        Ok(None)
    })();
    outcome.map_err(|e| {
        if destructive(){return e;}
        // Never wait/reconnect after a host-key or explicit key rejection, nor if
        // arm was ambiguous. Only a confirmed arm and a classified inspection
        // failure can trigger a read-only normal-boot observation.
        let observed=restore.is_some() && ["[RECOVERY_INSPECT_CONNECT]","[RECOVERY_INSPECT_KEX]","[RECOVERY_INSPECT_AUTH]","[RECOVERY_INSPECT_COMMAND]","[RECOVERY_INSPECT_REMOTE]","[RECOVERY_APPROVAL_EXPIRED]"].iter().any(|prefix|e.starts_with(prefix)) && armed_at.is_some_and(|armed|observe_return(session,&pin,armed,&progress));
        if observed {format!("{e} 정상 부팅 API와 기존 Host Key 일치를 확인했습니다. 삭제를 시작하지 않았습니다. 웹사이트에서 정상 부팅을 직접 확인하세요. 자동 요청을 반복하지 않습니다.")}
        else {format!("{e} 자동 복구 요청 이후의 오류입니다. 전원을 유지하고 최대 5분의 세션 만료 및 정상 부팅을 직접 확인하세요. 자동 요청을 반복하지 마세요.")}
    })
}

#[cfg(test)] mod tests {
    use super::*;
    #[test] fn inspect_trace_is_categorical_and_timeout_is_bounded() {
        assert_eq!(INSPECT_TIMEOUT,Duration::from_secs(30));
        assert_eq!(COMMAND_TIMEOUT,Duration::from_secs(15));
        assert_eq!(inspect_stage(b"debug1: Connection established.\n"),1);
        assert_eq!(inspect_stage(b"Authenticated to private-host using publickey."),3);
        assert_eq!(inspect_stage(b"debug1: SSH2_MSG_NEWKEYS received"),2);
        assert_eq!(inspect_stage(b"debug1: Sending command: inspect secret 180"),4);
        assert_eq!(inspect_stage(b"private-data"),0);
        for (stage,code) in [(0,"CONNECT"),(1,"KEX"),(2,"AUTH"),(3,"COMMAND"),(4,"COMMAND")] {
            assert!(inspect_timeout(stage).starts_with(&format!("[RECOVERY_INSPECT_{code}]")));
        }
    }
    #[cfg(unix)]
    #[test] fn inspect_timeout_reports_observed_stage_without_private_trace() {
        for (trace,category) in [("private-data","CONNECT"),("debug1: Connection established.","KEX"),("debug1: Sending command: inspect secret 180","COMMAND")] {
            let mut command=Command::new("/bin/sh");
            command.args(["-c","printf '%s\\n' \"$1\" >&2; exec sleep 5","test",trace]);
            let failure=execute_inner(command,None,Duration::from_millis(500),true).err().expect("synthetic command must time out");
            assert!(failure.starts_with(&format!("[RECOVERY_INSPECT_{category}]")));
            assert!(!failure.contains("private-data") && !failure.contains("secret"));
        }
    }
    #[cfg(unix)]
    #[test] fn inspection_retries_only_unambiguous_pre_command_transport() {
        use std::os::unix::process::ExitStatusExt;
        let reply=|out:&str,err:&str|Reply{status:ExitStatus::from_raw(255<<8),out:out.as_bytes().to_vec(),err:err.as_bytes().to_vec()};
        assert!(inspect_retryable(&reply("","ssh: connect to host private port 22: Connection refused")));
        assert!(inspect_retryable(&reply("","debug1: Connection established.\nkex_exchange_identification: Connection closed by remote host")));
        for trace in ["Connection closed by remote host","debug1: Connection established.\nConnection reset by peer","debug1: SSH2_MSG_NEWKEYS received\nkex_exchange_identification: Connection closed by remote host","debug1: Offering public key: private\nConnection reset by peer","Authenticated to private\nConnection reset by peer","debug1: Sending command: inspect secret 180\nConnection reset by peer","Host key verification failed.","Permission denied (publickey).","RECOVERY_INSPECT_ERROR RAM"] {
            assert!(!inspect_retryable(&reply("",trace)),"{trace}");
        }
        assert!(!inspect_retryable(&reply("partial","ssh: connect to host private port 22: Connection refused")));
    }
    #[cfg(unix)]
    #[test] fn exact_protocol_rejects_extra_output_and_failed_exit() {
        use std::os::unix::process::ExitStatusExt;
        let expected="RECOVERY_PILOT_CANCELLED\n";
        let reply=|status, out: &str, err: &str|Reply{status:ExitStatus::from_raw(status),out:out.as_bytes().to_vec(),err:err.as_bytes().to_vec()};
        assert!(reply(0,expected,"").exact(expected));
        assert!(!reply(256,expected,"").exact(expected));
        assert!(reply(256,expected,"").cancel_reply_may_have_arrived());
        assert!(!reply(256,"","Permission denied (publickey).").cancel_reply_may_have_arrived());
        assert!(!reply(0,&format!("{expected}extra\n"),"").cancel_reply_may_have_arrived());
        assert!(!reply(0,&format!("{expected}extra\n"),"").exact(expected));
        assert!(reply(256,"","ssh: connect to host 192.168.1.1 port 22: Network is unreachable").transient());
        assert!(!reply(256,"","Permission denied (publickey).").transient());
        assert!(!reply(256,"","Host key verification failed.").transient());
    }
    #[test] fn one_shot_askpass_rejects_wrong_token() {
        let password=Password::new("synthetic-test-password".into()).unwrap();
        let mut command=Command::new("unused");
        let mut helper=Askpass::new(&password,&mut command).unwrap();
        let address=helper.listener.local_addr().unwrap();
        let exchange=|helper: &mut Askpass<'_>, token: String| {
            let client=std::thread::spawn(move || {
                let mut stream=TcpStream::connect(address).unwrap();
                stream.set_read_timeout(Some(Duration::from_secs(2))).unwrap();
                stream.write_all(token.as_bytes()).unwrap();
                let mut out=Vec::new(); stream.read_to_end(&mut out).unwrap();out
            });
            let deadline=Instant::now()+Duration::from_secs(2);
            while !client.is_finished() && Instant::now()<deadline {helper.service();std::thread::sleep(Duration::from_millis(10));}
            client.join().unwrap()
        };
        let wrong=if helper.token=="0".repeat(32) {"1".repeat(32)} else {"0".repeat(32)};
        assert!(exchange(&mut helper,wrong).is_empty());
        assert!(!helper.sent);
        let token=helper.token.clone();
        assert_eq!(exchange(&mut helper,token).as_slice(),b"synthetic-test-password");
        assert!(helper.sent);
    }
    #[test] fn pilot_pin_requires_exact_base64_format() {
        let key="AAAAC3NzaC1lZDI1NTE5AAAAIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
        assert!(valid_key(key));
        for wrong in ["", "ssh-ed25519", "a;reboot", &format!("{key}\n")] {assert!(!valid_key(wrong));}
        assert_eq!(random_hex().unwrap().len(),32);
        assert!(Password::new("bad\npassword".into()).is_err());
    }
}

// Only the authenticated Q ROM controller can request a one-shot reboot.
// No arbitrary command, filename or payload can originate in the renderer.
pub fn q_request(s:&FailsafeSession,password:&Password,model:&str,build:&str,boot:&str,lan:&str,
    image:Option<(Vec<u8>,&str)>,before_send:impl FnOnce()->Result<(),String>)->Result<String,String>{
    use installer_engine::boot::{parse_mac,probe_peer_identity,q_key};
    // Both values become arguments of the fixed ROM controller command below.
    if !installer_engine::devices::is_q(model) || !installer_engine::ax3000q::valid_build(build) || image.as_ref().is_some_and(|(_,digest)|
        digest.len()!=64 || !digest.bytes().all(|b|b.is_ascii_digit()||matches!(b,b'a'..=b'f'))) {
        return Err("펌웨어의 빌드 정보를 확인하세요.".into());
    }
    let expected=parse_mac(boot).ok_or("부트 주소 오류")?;
    let peer=parse_mac(lan).ok_or("LAN 주소 오류")?;
    let verify=||->Result<(),String>{
        s.verify()?;
        if parse_mac(&s.peer_mac)!=Some(peer){return Err("LAN 대상 변경".into());}
        let read=||probe_peer_identity(s.source,model,build,expected,peer);
        let mut identity=read();
        // Only repeat read-only probes on the same verified wired route.
        if cfg!(target_os="macos") && matches!(identity.diagnostic,"boot_http_timeout"|"boot_http_connect") {
            s.verify()?;
            identity=read();
        }
        let a=identity.allocation.ok_or_else(||format!("[Q_IDENTITY:{}] 공유기 응답과 설치된 빌드를 확인하세요. 재부팅 요청을 보내지 않았습니다.",identity.diagnostic))?;
        if if image.is_some(){(a.overlay_lebs,a.available_lebs,a.overlay_total_kib)!=(265,502,28440)}
            else{(a.overlay_lebs,a.available_lebs)!=(767,0)} {return Err("저장공간 변경".into());}
        s.verify()
    };
    verify()?;
    let mut key=q_key(s.source,model);
    if cfg!(target_os="macos") && key==Err(installer_engine::boot::RecoveryKeyError::Transport) {
        s.verify()?;
        key=q_key(s.source,model);
    }
    let key=key.map_err(|e|format!("[{}] 보안 연결을 확인하지 못했습니다. LAN1과 관리자 비밀번호 설정을 확인하세요. 요청을 전송하지 않았습니다.", e.code()))?;
    if !valid_key(&key){return Err("호스트 키 오류".into());}
    let dir=WorkDir::new()?;
    fs::write(dir.path().join("known_hosts"),format!("192.168.1.1 ssh-ed25519 {key}\n")).map_err(|_|"호스트 확인 준비 실패")?;
    let id=random_hex()?;
    let (command,expected_reply)=match &image {
        Some((bytes,digest))=>(format!("/rom/usr/libexec/smartsafehub-recovery expand {build} {digest} {}",bytes.len()),format!("RECOVERY_EXPAND_SCHEDULED sha256={digest}\n")),
        None=>(format!("/rom/usr/libexec/smartsafehub-recovery arm-failsafe {build} {id}"),format!("RECOVERY_FAILSAFE_ARMED session={id}\n")),
    };
    verify()?;
    before_send()?;
    let unknown="[Q_UNKNOWN] 요청 결과를 확인할 수 없습니다. 전원을 유지하고 재시도 없이 부팅 상태를 확인하세요.";
    let reply=ssh_payload(&dir,&command,Some(password),image.map(|(bytes,_)|bytes)).map_err(|_|unknown)?;
    if !reply.exact(&expected_reply){
        // Never infer that a failed or truncated SSH exchange is safe to repeat.
        return Err(format!("{unknown} {}",reply.safe_error()));
    }
    Ok(id)
}
