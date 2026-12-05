//! AX3000SM engineering workflow. Fixed OpenWrt failsafe SSH operation only.
//! Physical isolation is required: the ephemeral failsafe host key is not a vendor identity.
use std::{fs, io::{Read, Write}, net::Ipv4Addr, path::PathBuf, process::{Command, Stdio}, time::{Duration, Instant, SystemTime, UNIX_EPOCH}};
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
fn ssh_path() -> Option<PathBuf> {
    #[cfg(target_os="windows")]
    let path=PathBuf::from(std::env::var_os("SystemRoot")?).join("System32/OpenSSH/ssh.exe");
    #[cfg(not(target_os="windows"))]
    let path=PathBuf::from("/usr/bin/ssh");
    path.is_file().then_some(path)
}
struct TempDir(PathBuf);
impl TempDir {
    fn create() -> Result<Self,String> {
        let id=SystemTime::now().duration_since(UNIX_EPOCH).map_err(|_|unknown())?.as_nanos();
        let path=std::env::temp_dir().join(format!("smartsafehub-failsafe-{}-{id}",std::process::id()));
        let mut builder=fs::DirBuilder::new();
        #[cfg(unix)] {use std::os::unix::fs::DirBuilderExt; builder.mode(0o700);}
        builder.create(&path).map_err(|_| "SSH 임시 디렉터리를 생성하지 못했습니다.".to_string())?;
        Ok(Self(path))
    }
}
impl Drop for TempDir { fn drop(&mut self) { let _=fs::remove_dir_all(&self.0); } }

pub fn prepare(source: Ipv4Addr, size: usize) -> Result<Prepared,String> {
    let minimum=required_pebs(size);
    let stdout=run_ssh(source, Some(minimum))?;
    let result = parse_prepared(&stdout,minimum)?;
    if result.oem_reserved_pebs != 0 { return Err(unknown()); }
    Ok(result)
}

pub fn verify_failsafe(source: Ipv4Addr) -> Result<(),String> {
    let stdout=run_ssh(source,None).map_err(|e| if e==unknown() { "Failsafe SSH에 연결하거나 상태를 확인하지 못했습니다. LAN1, LED, OpenSSH를 확인하고 다시 시도하세요. 데이터를 삭제하지 않았습니다.".into() } else { e })?;
    if stdout == b"FAILSAFE_READY\n" { Ok(()) } else { Err("Failsafe 상태 응답을 확인하지 못했습니다. 데이터를 삭제하지 않았습니다.".into()) }
}

// Only fixed entry points; the read-only probe never calls recovery_entry.
fn run_ssh(source: Ipv4Addr, minimum: Option<u32>) -> Result<Vec<u8>,String> {
    let octets=source.octets();
    if octets[..3] != [192,168,1] || !(2..=254).contains(&octets[3]) { return Err("Failsafe용 PC 주소를 확인하세요.".into()); }
    let ssh=ssh_path().ok_or("시스템 OpenSSH 클라이언트가 없습니다. 설치한 후 다시 진행하세요.")?;
    let dir=TempDir::create()?;
    let argument=minimum.map(|n|n.to_string()).unwrap_or_default();
    let entry: &'static [u8]=if minimum.is_some() { b"\nrecovery_lock_dir=/tmp/smartsafehub-oem-recovery.lock\nrecovery_entry \"$@\"\n" } else { b"\nrecovery_verify_entry\n" };
    // Fixed local system binary, no user ssh config, passwords, agent, private keys,
    // forwarding, proxy, local commands, arbitrary destinations or persistent host keys.
    // OpenWrt generates a fresh host key for each failsafe boot. TOFU here is restricted
    // to the isolated physical link; the script also checks the exact device tree.
    let mut cmd=Command::new(ssh);
    cmd.current_dir(&dir.0).args(["-F","none","-T","-b", &source.to_string(),
        "-o","BatchMode=yes","-o","PreferredAuthentications=none","-o","PubkeyAuthentication=no",
        "-o","PasswordAuthentication=no","-o","KbdInteractiveAuthentication=no","-o","IdentityAgent=none",
        "-o","ClearAllForwardings=yes","-o","PermitLocalCommand=no","-o","ProxyCommand=none",
        "-o","GlobalKnownHostsFile=none","-o","UserKnownHostsFile=./known_hosts",
        "-o","StrictHostKeyChecking=accept-new","-o","CheckHostIP=no","-o","UpdateHostKeys=no",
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
    let writer=std::thread::spawn(move || input.write_all(SCRIPT.as_bytes()).and_then(|_|input.write_all(entry)));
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
