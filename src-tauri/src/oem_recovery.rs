//! AX3000SM, AX3000Q and AX3000SE engineering workflow. Fixed OpenWrt failsafe SSH operation only.
//! Physical isolation is required: the ephemeral failsafe host key is not a vendor identity.
use std::{io::{Read, Write}, net::Ipv4Addr, process::Stdio, time::{Duration, Instant}};
use serde::Serialize;

pub const OEM_RESERVED_PEBS: u32 = 265;
pub const MODEL: &str = "iptime-ax3000sm";
const SCRIPT: &str = include_str!("recovery/prepare.sh");
const MAX_REPLY: u64 = 4096;
const DEADLINE: Duration = Duration::from_secs(90);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all="camelCase")]
pub struct Prepared { pub available_pebs: u32, pub released_pebs: u32, pub oem_reserved_pebs: u32, #[serde(skip_serializing)] pub boot_mac: String }

pub fn required_pebs(bytes: usize) -> u32 {
    // Conservative transport-space check only, not OEM format or compatibility validation.
    ((bytes + 126975) / 126976) as u32 + 2
}

pub(crate) fn parse_prepared(stdout: &[u8], minimum: u32) -> Result<Prepared,String> {
    let text = std::str::from_utf8(stdout).map_err(|_| unknown())?;
    let mut fields = text.trim().split_whitespace();
    if fields.next() != Some("PREPARED") { return Err(unknown()); }
    let available_pebs: u32 = fields.next().and_then(|s|s.strip_prefix("available_pebs=")).and_then(|s|s.parse().ok()).ok_or_else(unknown)?;
    let released_pebs: u32 = fields.next().and_then(|s|s.strip_prefix("released_pebs=")).and_then(|s|s.parse().ok()).ok_or_else(unknown)?;
    let next = fields.next().ok_or_else(unknown)?;
    let (oem_reserved_pebs, mac_field) = if let Some(value) = next.strip_prefix("oem_reserved_pebs=") {
        if value != "265" { return Err(unknown()); }
        (OEM_RESERVED_PEBS, fields.next().ok_or_else(unknown)?)
    } else { (0, next) };
    let boot_mac = Some(mac_field).and_then(|s|s.strip_prefix("boot_mac=")).filter(|s|valid_mac(s)).ok_or_else(unknown)?.to_ascii_uppercase();
    if fields.next().is_some() || available_pebs < minimum || available_pebs > 880 || released_pebs == 0 || released_pebs > available_pebs + oem_reserved_pebs || available_pebs + oem_reserved_pebs > 880 { return Err(unknown()); }
    Ok(Prepared { available_pebs, released_pebs, oem_reserved_pebs, boot_mac })
}
pub(crate) fn parse_oem_prepared(stdout: &[u8], minimum: u32) -> Result<Prepared,String> {
    let prepared = parse_prepared(stdout, minimum)?;
    if prepared.oem_reserved_pebs != OEM_RESERVED_PEBS { return Err(unknown()); }
    Ok(prepared)
}
fn valid_mac(s:&str)->bool {
    s.len()==17 && s.bytes().enumerate().all(|(i,b)|if i%3==2 {b==b'-'} else {b.is_ascii_hexdigit()}) &&
        s!="00-00-00-00-00-00" && u8::from_str_radix(&s[..2],16).is_ok_and(|b|b&1==0)
}
fn unknown() -> String { "복원 준비 결과를 확인하지 못했습니다. 공유기 전원 및 연결을 유지하고 상태를 직접 점검하세요. 자동 재시도 또는 전송하지 않습니다.".into() }
pub fn prepare(source: Ipv4Addr, size: usize) -> Result<Prepared,String> {
    let minimum=required_pebs(size);
    let stdout=run_ssh(source, Some(minimum))?;
    let result = parse_prepared(&stdout,minimum)?;
    if result.oem_reserved_pebs != 0 { return Err(unknown()); }
    Ok(result)
}

pub fn verify_failsafe(source: Ipv4Addr) -> Result<(),String> {
    let stdout=run_ssh(source,None).map_err(|e| if e==unknown() { "Failsafe SSH에 연결하거나 상태를 확인하지 못했습니다. LAN1 및 LED 상태를 확인하고 다시 시도하세요. 데이터를 삭제하지 않았습니다.".into() } else { e })?;
    if stdout == b"FAILSAFE_READY\n" { Ok(()) } else { Err("Failsafe 상태 응답을 확인하지 못했습니다. 데이터를 삭제하지 않았습니다.".into()) }
}

// Only fixed entry points; the read-only probe never calls recovery_entry.
fn run_ssh(source: Ipv4Addr, minimum: Option<u32>) -> Result<Vec<u8>,String> {
    let dir=crate::ssh_client::Workspace::new()?;
    run_fixed(&dir,source,minimum,None,"")
}

pub struct QSession {
    dir:crate::ssh_client::Workspace,
    model:&'static str,
    peer:String,
    build:String,
    boot:String,
}

const Q_CHECK:&str=include_str!("recovery/q-check.sh");
const Q_WRITE:&str=include_str!("recovery/q-prepare.sh");
enum QStep<'a> { Inspect, Automatic(&'a str), Recheck, Apply(&'a str) }

// Only a fixed name from the native catalog reaches the inspection script.
fn q_model(code:&str)->Result<&'static str,String>{
    installer_engine::devices::q_device(code).and_then(|d|d.code.strip_prefix("iptime-")).ok_or_else(unknown)
}

impl QSession {
    pub fn inspect(s:&crate::network::FailsafeSession,model:&str,expected:&str,build:&str)->Result<Self,String>{
        let model=q_model(model)?;
        let dir=crate::ssh_client::Workspace::new()?;
        let out=run_fixed(&dir,s.source,None,Some((model,QStep::Inspect)),build).map_err(|_|"Failsafe 인증에 실패했습니다. WPS 진입, LAN1 및 저장공간 구성을 확인하세요.")?;
        let boot=std::str::from_utf8(&out).ok().and_then(|v|v.strip_suffix('\n')).filter(|v|valid_mac(v))
            .ok_or("부트로더 주소 확인 실패")?.to_owned();
        if expected!=boot{return Err("점검한 공유기와 다른 기기입니다.".into());}
        s.verify()?;
        Ok(Self{dir,model,peer:s.peer_mac.clone(),boot,build:build.into()})
    }
    pub fn auto_check(s:&crate::network::FailsafeSession,model:&str,expected:&str,id:&str,build:&str)->Result<Self,String>{
        let model=q_model(model)?;
        let dir=crate::ssh_client::Workspace::new()?;
        let out=run_fixed(&dir,s.source,None,Some((model,QStep::Automatic(id))),build)?;
        if out!=format!("{expected}\n").as_bytes(){return Err(unknown());}
        s.verify()?;
        Ok(Self{dir,model,peer:s.peer_mac.clone(),build:build.into(),boot:expected.into()})
    }
    pub fn recheck(&self,s:&crate::network::FailsafeSession)->Result<(),String>{
        if !self.peer.eq_ignore_ascii_case(&s.peer_mac){return Err("Failsafe 연결 대상 변경".into());}
        s.verify()?;
        let out=run_fixed(&self.dir,s.source,None,Some((self.model,QStep::Recheck)),&self.build)?;
        if out!=format!("{}\n",self.boot).as_bytes(){return Err("Failsafe 재검증 실패".into());}
        s.verify()
    }
    pub fn apply(self,s:&crate::network::FailsafeSession,size:usize)->Result<Prepared,String>{
        let out=run_fixed(&self.dir,s.source,Some(required_pebs(size)),Some((self.model,QStep::Apply(&self.boot))),&self.build)?;
        let p=parse_oem_prepared(&out,required_pebs(size))?;
        if p.available_pebs!=502 || p.released_pebs!=767 || p.boot_mac!=self.boot{return Err(unknown());}
        Ok(p)
    }
}

fn run_fixed(dir:&crate::ssh_client::Workspace,source:Ipv4Addr,minimum:Option<u32>,q:Option<(&'static str,QStep<'_>)>,build:&str)->Result<Vec<u8>,String>{
    // The build is written into the inspection script, so only its exact form is allowed.
    if q.is_some() && !installer_engine::ax3000q::valid_build(build) {return Err(unknown());}
    let build=build.to_owned();
    let (model,q)=q.map_or(("",None),|(model,step)|(model,Some(step)));
    let octets=source.octets();
    if octets[..3] != [192,168,1] || !(2..=254).contains(&octets[3]) { return Err("Failsafe용 PC 주소를 확인하세요.".into()); }
    let strict=if matches!(&q,Some(QStep::Apply(_)|QStep::Recheck)){"StrictHostKeyChecking=yes"}else{"StrictHostKeyChecking=accept-new"};
    let argument=match &q {
        Some(QStep::Automatic(id)) if id.len()==32 && id.bytes().all(|b|b.is_ascii_hexdigit())=>id.to_string(),
        Some(QStep::Automatic(_))=>return Err(unknown()),
        Some(QStep::Apply(mac)) if valid_mac(mac)=>mac.to_string(),
        Some(QStep::Apply(_))=>return Err(unknown()),
        _=>minimum.map(|n|n.to_string()).unwrap_or_default(),
    };
    let entry: &'static [u8]=if minimum.is_some() { b"\nrecovery_lock_dir=/tmp/smartsafehub-oem-recovery.lock\nrecovery_entry \"$@\"\n" } else { b"\nrecovery_verify_entry\n" };
    let write_q=matches!(&q,Some(QStep::Apply(_)));
    let (script,entry):(&'static str,&'static [u8])=match q {
        None=>(SCRIPT,entry),
        Some(QStep::Automatic(_))=>(Q_CHECK,b"\nq_check && [ \"$(cat /tmp/smartsafehub/failsafe-session)\" = \"$1\" ] && echo \"$boot\"\n"),
        Some(QStep::Inspect|QStep::Recheck)=>(Q_CHECK,b"\nq_check && echo \"$boot\"\n"),
        Some(QStep::Apply(_))=>(Q_CHECK,b"\nq_prepare \"$1\"\n"),
    };
    // Fixed local client binary, no user ssh config, passwords, agent, private keys,
    // forwarding, proxy, local commands, arbitrary destinations or persistent host keys.
    // OpenWrt generates a fresh host key for each failsafe boot. TOFU here is restricted
    // to the isolated physical link; the script also checks the exact device tree.
    let mut cmd=dir.command("ssh")?;
    cmd.current_dir(dir.path()).args(["-F","none","-T","-b", &source.to_string(),
        "-o","BatchMode=yes","-o","PreferredAuthentications=none","-o","PubkeyAuthentication=no",
        "-o","PasswordAuthentication=no","-o","KbdInteractiveAuthentication=no","-o","IdentityAgent=none",
        "-o","ClearAllForwardings=yes","-o","PermitLocalCommand=no","-o","ProxyCommand=none",
        "-o","GlobalKnownHostsFile=none","-o","UserKnownHostsFile=./known_hosts",
        "-o",strict,"-o","CheckHostIP=no","-o","UpdateHostKeys=no",
        "-o","ConnectTimeout=5","-o","ConnectionAttempts=1","-o","ServerAliveInterval=3","-o","ServerAliveCountMax=2",
        "-o","LogLevel=ERROR","root@192.168.1.1","sh -s --", &argument]);
    #[cfg(target_os="windows")] { use std::os::windows::process::CommandExt; cmd.creation_flags(0x08000000); }
    let mut child=cmd.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().map_err(|_|unknown())?;
    // Bounded drain on independent readers; never expose raw SSH/remote output in diagnostics.
    let stdout=child.stdout.take().ok_or_else(unknown)?;
    let stderr=child.stderr.take().ok_or_else(unknown)?;
    let out=std::thread::spawn(move || {let mut bytes=Vec::new(); stdout.take(MAX_REPLY+1).read_to_end(&mut bytes).map(|_|bytes)});
    let err=std::thread::spawn(move || {let mut bytes=Vec::new(); stderr.take(MAX_REPLY+1).read_to_end(&mut bytes).map(|_|bytes)});
    let mut input=child.stdin.take().ok_or_else(unknown)?;
    let writer=std::thread::spawn(move || {
        if script==Q_CHECK {
            writeln!(input,"expected_build={build}")?;
            writeln!(input,"q_model={model}")?;
        }
        input.write_all(script.replace("\r\n","\n").as_bytes())?;
        if write_q { input.write_all(Q_WRITE.replace("\r\n","\n").as_bytes())?; }
        input.write_all(entry)
    });
    let deadline=if minimum.is_some() {DEADLINE} else {Duration::from_secs(20)};
    let start=Instant::now();
    let status=loop {
        match child.try_wait() {
            Ok(Some(status))=>break status,
            Ok(None) if start.elapsed()<deadline=>std::thread::sleep(Duration::from_millis(100)),
            _=>{let _=child.kill();let _=child.wait();return Err(unknown());}
        }
    };
    writer.join().map_err(|_|unknown())?.map_err(|_|unknown())?;
    let stdout=out.join().map_err(|_|unknown())?.map_err(|_|unknown())?;
    let stderr=err.join().map_err(|_|unknown())?.map_err(|_|unknown())?;
    if stdout.len()>MAX_REPLY as usize || stderr.len()>MAX_REPLY as usize { return Err(unknown()); }
    if !status.success() {
        // Allowlist exact remote error lines only; all unknown failures remain ambiguous.
        let error=String::from_utf8_lossy(&stderr);
        for (code,message) in [
            ("NOT_AX3000SM_FAILSAFE","AX3000SM의 OpenWrt Failsafe 상태를 확인하지 못했습니다."),
            ("OVERLAY_OR_ROOT_UNSAFE","overlay가 사용 중이거나 읽기 전용 루트가 아닙니다."),
            ("UBIRMVOL_MISSING","현재 펌웨어에 ubirmvol 도구가 없습니다. 복원을 중단합니다."),
            ("BOOT_MAC_UNAVAILABLE","U-Boot 환경의 실제 MAC 주소를 읽기 전용으로 확인하지 못했습니다. 데이터를 삭제하지 않습니다."),
            ("UBI_GEOMETRY","예상한 UBI 저장장치 구조와 다릅니다."),
            ("UBI_LAYOUT","예상한 UBI 볼륨 구조와 다릅니다."),
            ("UNKNOWN_VOLUME","알 수 없는 UBI 볼륨이 발견되었습니다."),
            ("INSUFFICIENT_SPACE","기존 overlay 제거 후에도 필요한 공간을 확보할 수 없습니다."),
        ] { if error.lines().any(|line|line==format!("ERROR: {code}")) {return Err(message.into());} }
        return Err(unknown());
    }
    Ok(stdout)
}

#[cfg(test)] mod tests {
    use super::*;
    #[test] fn inspection_script_gets_only_a_catalog_model() {
        assert_eq!(q_model("iptime-ax3000q").unwrap(),"ax3000q");
        assert_eq!(q_model("iptime-ax3000se").unwrap(),"ax3000se");
        for bad in ["iptime-ax3000sm","ax3000q","iptime-ax3000q;reboot",""] {assert!(q_model(bad).is_err());}
    }
    #[test] fn oem_receipt_requires_exact_reserve_and_net_capacity() {
        let valid=b"PREPARED available_pebs=439 released_pebs=704 oem_reserved_pebs=265 boot_mac=B0-38-6C-02-35-48\n";
        assert_eq!(parse_oem_prepared(valid,177).unwrap().oem_reserved_pebs,265);
        assert!(parse_oem_prepared(valid,440).is_err());
        for bad in [
            "PREPARED available_pebs=439 released_pebs=265 boot_mac=B0-38-6C-02-35-48",
            "PREPARED available_pebs=439 released_pebs=265 oem_reserved_pebs=264 boot_mac=B0-38-6C-02-35-48",
            "PREPARED available_pebs=616 released_pebs=265 oem_reserved_pebs=265 boot_mac=B0-38-6C-02-35-48",
        ] { assert!(parse_oem_prepared(bad.as_bytes(),177).is_err()); }
    }
    #[test] fn receipt_requires_exact_success_and_sufficient_space() {
        assert_eq!(parse_prepared(b"PREPARED available_pebs=767 released_pebs=707 boot_mac=B0-38-6C-02-35-48\n",180).unwrap().available_pebs,767);
        for s in ["PREPARED available_pebs=60 released_pebs=40 boot_mac=B0-38-6C-02-35-48","PREPARED available_pebs=900 released_pebs=707 boot_mac=B0-38-6C-02-35-48","PREPARED available_pebs=767 released_pebs=0 boot_mac=B0-38-6C-02-35-48","PREPARED available_pebs=767 released_pebs=707 boot_mac=01-38-6C-02-35-48","PREPARED available_pebs=767 released_pebs=707","PREPARED available_pebs=767 released_pebs=707 boot_mac=B0-38-6C-02-35-48\nnoise","ERROR: REMOVE_FAILED"] {
            assert!(parse_prepared(s.as_bytes(),180).is_err(),"{s}");
        }
        assert_eq!(required_pebs(126976),3);
        assert_eq!(required_pebs(126977),4);
    }
}
