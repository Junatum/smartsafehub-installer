//! macOS/Linux network backend. Journaled IPv4 aliases; AX3000SM macOS can temporarily switch plain DHCP to manual. GUI stays unprivileged.
use crate::{network::{Request, Status}, platform::Adapter};
use serde::{Deserialize, Serialize};
use std::{fs::{self, File, OpenOptions}, io::{self, Write}, net::Ipv4Addr, os::unix::{fs::{OpenOptionsExt, PermissionsExt, MetadataExt, DirBuilderExt}, io::AsRawFd}, path::{Path, PathBuf}, process::{Command, Output}};
const LOCAL: Ipv4Addr = Ipv4Addr::new(192,168,0,100);
const REMOTE: Ipv4Addr = Ipv4Addr::new(192,168,0,1);
const FAILSAFE_LOCAL: Ipv4Addr = Ipv4Addr::new(192,168,1,100);
const BOOT: Ipv4Addr = installer_engine::boot::TARGET;
const PREFIX: u8 = 24;
#[cfg(target_os = "macos")]
const IFCONFIG: &str = "/sbin/ifconfig";
#[cfg(target_os = "macos")]
const ARP: &str = "/usr/sbin/arp";
#[cfg(target_os = "linux")]
const IP_PATHS: &[&str] = &["/usr/sbin/ip", "/sbin/ip", "/usr/bin/ip", "/bin/ip"];
#[cfg(target_os = "linux")]
const PING_PATHS: &[&str] = &["/usr/bin/ping", "/bin/ping"];
fn err(s: &str) -> String { s.into() }
#[cfg(target_os = "linux")]
fn tool(paths: &[&'static str]) -> Result<&'static str,String> { paths.iter().copied().find(|p| Path::new(p).is_file()).ok_or_else(|| err("필요한 시스템 네트워크 도구가 없습니다.")) }
fn command(exe: &str, args: &[&str]) -> Result<Output,String> {
    Command::new(exe).args(args).env("LC_ALL","C").env_remove("LD_PRELOAD").env_remove("DYLD_INSERT_LIBRARIES").output().map_err(|_| err("시스템 네트워크 명령을 실행하지 못했습니다."))
}
fn read(exe: &str, args: &[&str]) -> Result<String,String> {
    let o=command(exe,args)?;
    if !o.status.success() { return Err(err("시스템 네트워크 조회에 실패했습니다.")); }
    String::from_utf8(o.stdout).map_err(|_| err("네트워크 조회 결과를 읽을 수 없습니다."))
}
fn safe_name(s: &str) -> bool { !s.is_empty() && s.len()<16 && s.as_bytes()[0].is_ascii_alphabetic() && s.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b,b'_'|b'-'|b'.')) }
#[cfg(any(target_os = "macos", test))]
fn mac_name(s: &str) -> bool { s.strip_prefix("en").is_some_and(|n| !n.is_empty() && n.bytes().all(|b|b.is_ascii_digit())) }
fn normalize_mac(s: &str) -> Option<String> {
    let bytes: Vec<u8> = s.split([':', '-']).map(|p| if p.is_empty() || p.len()>2 { None } else { u8::from_str_radix(p,16).ok() }).collect::<Option<_>>()?;
    if bytes.len()!=6 || bytes[0]&1!=0 || bytes.iter().all(|b|*b==0) { return None; }
    Some(bytes.iter().map(|b|format!("{b:02X}")).collect::<Vec<_>>().join("-"))
}
fn identity(index:u32, mac:&str)->String { format!("00000000-0000-0000-{:04x}-{}",index & 0xffff,mac.replace('-',"").to_ascii_lowercase()) }
#[cfg(target_os = "macos")]
fn if_index(name:&str)->u32 { std::ffi::CString::new(name).ok().map(|n| unsafe { libc::if_nametoindex(n.as_ptr()) }).unwrap_or(0) }
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
struct Address { ip: Ipv4Addr, prefix: u8 }
#[derive(Debug)]
struct Nic { name:String, index:u32, mac:String, up:bool, ethernet:bool, addresses:Vec<Address> }
impl Nic { fn dto(&self)->Adapter { Adapter { index:self.index, name:self.name.clone(), description:format!("Ethernet ({})",self.name), status:if self.up {"Up"} else {"Down"}.into(), mac:self.mac.clone(), guid:identity(self.index,&self.mac) } } }
fn contains(a:&Address, ip:Ipv4Addr)->bool { let mask=if a.prefix==0 {0} else {u32::MAX << (32-a.prefix.min(32))}; u32::from(a.ip)&mask == u32::from(ip)&mask }
fn overlaps(a:&Address, ip:Ipv4Addr)->bool { contains(a,ip) || contains(&Address{ip,prefix:PREFIX},a.ip) }
#[cfg(any(target_os = "macos", test))]
fn mask_prefix(s:&str)->Option<u8> { let n=u32::from_str_radix(s.strip_prefix("0x")?,16).ok()?; let p=n.count_ones() as u8; let expected=if p==0 {0} else {u32::MAX<<(32-p)}; (n==expected).then_some(p) }
#[cfg(any(target_os = "macos", test))]
fn mac_ports(text:&str)->Vec<String> {
    text.split("\n\n").filter_map(|block| {
        let port=block.lines().find_map(|l|l.trim().strip_prefix("Hardware Port: "))?.to_ascii_lowercase();
        let name=block.lines().find_map(|l|l.trim().strip_prefix("Device: "))?;
        (mac_name(name) && (port.contains("ethernet") || port.contains("lan")) && !["wi-fi","wifi","wireless","airport","wlan","bridge","bluetooth"].iter().any(|s|port.contains(*s))).then(||name.to_owned())
    }).collect()
}
#[cfg(any(target_os = "macos", test))]
fn mac_ifconfig(text:&str, ports:&[String], index:impl Fn(&str)->u32)->Result<Vec<Nic>,String> {
    let mut nics:Vec<Nic>=vec![];
    for l in text.lines() {
        if !l.chars().next().is_some_and(char::is_whitespace) {
            if let Some((name,_))=l.split_once(':') { nics.push(Nic{name:name.into(),index:index(name),mac:String::new(),up:false,ethernet:ports.iter().any(|p|p==name),addresses:vec![]}); }
            continue;
        }
        let Some(n)=nics.last_mut() else {continue};
        let t:Vec<_>=l.split_whitespace().collect();
        match t.as_slice() {
            ["ether", m,..] => n.mac=normalize_mac(m).unwrap_or_default(),
            ["status:", "active",..] => n.up=true,
            ["inet",ip,"netmask",mask,..] => n.addresses.push(Address{ip:ip.parse().map_err(|_|err("IPv4 주소 형식 오류"))?,prefix:mask_prefix(mask).ok_or("IPv4 마스크 형식 오류")?}),
            ["inet",..] => return Err(err("IPv4 조회 형식 오류")),
            _=>{}
        }
    }
    Ok(nics)
}
#[cfg(any(target_os = "linux", test))]
fn linux_ifconfig(text:&str, physical:impl Fn(&str)->bool)->Result<Vec<Nic>,String> {
    let values:Vec<serde_json::Value>=serde_json::from_str(text).map_err(|_|err("iproute2 JSON 조회 오류"))?;
    values.iter().map(|v| {
        let name=v["ifname"].as_str().ok_or("인터페이스 이름 오류")?;
        let index=u32::try_from(v["ifindex"].as_u64().ok_or("인터페이스 인덱스 오류")?).map_err(|_|err("인터페이스 인덱스 오류"))?;
        let mut addresses=vec![];
        if let Some(items)=v["addr_info"].as_array() { for a in items { if a["family"]=="inet" {
            let ip=a["local"].as_str().ok_or("IPv4 주소 오류")?.parse().map_err(|_|err("IPv4 주소 오류"))?;
            let prefix=a["prefixlen"].as_u64().filter(|p|*p<=32).ok_or("IPv4 마스크 오류")? as u8;
            addresses.push(Address{ip,prefix});
        } } }
        let up=v["operstate"]=="UP" && v["flags"].as_array().is_some_and(|a|a.iter().any(|s|s=="LOWER_UP"));
        Ok(Nic{name:name.into(),index,mac:v["address"].as_str().and_then(normalize_mac).unwrap_or_default(),up,ethernet:safe_name(name)&&v["link_type"]=="ether"&&v.get("master").is_none()&&physical(name),addresses})
    }).collect()
}
#[cfg(target_os = "linux")]
fn linux_physical(name:&str)->bool {
    let base=Path::new("/sys/class/net").join(name);
    base.join("device").exists() && !base.join("wireless").exists() && !base.join("phy80211").exists() && !base.join("master").exists() && fs::read_to_string(base.join("type")).is_ok_and(|v|v.trim()=="1")
}
fn nics()->Result<Vec<Nic>,String> {
    #[cfg(target_os="macos")] { let ports=mac_ports(&read("/usr/sbin/networksetup",&["-listallhardwareports"])?); mac_ifconfig(&read(IFCONFIG,&["-a"])?,&ports,if_index) }
    #[cfg(target_os="linux")] { linux_ifconfig(&read(tool(IP_PATHS)?,&["-j","address","show"])?,linux_physical) }
}
fn eligible(n:&Nic)->bool { n.ethernet && safe_name(&n.name) && n.index!=0 && !n.mac.is_empty() }
pub fn list_adapters()->Result<Vec<Adapter>,String> { Ok(nics()?.iter().filter(|n|eligible(n)).map(Nic::dto).collect()) }
fn selected<'a>(all:&'a[Nic],r:&Request)->Result<&'a Nic,String> {
    all.iter().find(|n|eligible(n)&&r.matches_adapter(n.index,&identity(n.index,&n.mac),&n.mac)).ok_or_else(||err("같은 물리 유선 어댑터를 다시 연결하세요."))
}
fn original_safe_for(a:&Address, allow_same_subnet:bool, local:Ipv4Addr)->bool {
    a.prefix<=32 && (!overlaps(a,local) || (allow_same_subnet && a.prefix==PREFIX && a.ip!=local))
}
#[cfg(test)] fn original_safe(a:&Address, allow_same_subnet:bool)->bool {original_safe_for(a,allow_same_subnet,LOCAL)}
fn preflight_for(all:&[Nic], selected_name:&str, local:Ipv4Addr)->Result<(),String> {
    // macOS can safely remove a single exact IPv4 alias from an existing /24.
    // Linux keeps this case locked: deleting a primary address can remove secondary addresses.
    if all.iter().any(|n|n.addresses.iter().any(|a|!original_safe_for(a,cfg!(target_os="macos")&&n.name==selected_name,local))) { return Err(err("임시 IP 대역 또는 겹치는 주소가 이미 사용 중입니다. Wi-Fi/VPN 등 충돌 연결을 분리하세요.")); }
    Ok(())
}
#[cfg(test)] fn preflight(all:&[Nic], selected_name:&str)->Result<(),String> {preflight_for(all,selected_name,LOCAL)}
fn auth_available()->bool {
    #[cfg(target_os="macos")] { ["/usr/bin/osascript",IFCONFIG,ARP,"/sbin/route","/sbin/ping","/usr/sbin/networksetup","/usr/sbin/ipconfig"].iter().all(|p|Path::new(p).is_file()) }
    #[cfg(target_os="linux")] { Path::new("/usr/bin/pkexec").is_file() && tool(IP_PATHS).is_ok() && tool(PING_PATHS).is_ok() }
}
// Only fixed system binaries and validated ASCII tokens. No user-supplied shell or scripts.
fn sync_dir(path:&Path)->io::Result<()> {
    match File::open(path)?.sync_all() {
        // Some macOS filesystems do not support fsync on directories. The record itself is synced.
        #[cfg(target_os="macos")]
        Err(e) if matches!(e.raw_os_error(),Some(libc::EINVAL) | Some(libc::ENOTSUP))=>Ok(()),
        other=>other,
    }
}
fn auth_marker()->Result<PathBuf,String>{Ok(directory().map_err(|_|err("복구 디렉터리 접근 오류"))?.join("authorization-in-flight"))}
fn check_auth_marker()->Result<(),String>{
    let p=auth_marker()?;
    match fs::symlink_metadata(p){Err(e) if e.kind()==io::ErrorKind::NotFound=>Ok(()),_=>Err(err("이전 관리자 권한 요청이 중단되었을 수 있습니다. 인증 창을 모두 닫고 docs/PLATFORMS.md의 복구 절차를 따르세요. 복구 기록은 유지됩니다."))}
}
fn with_auth_marker<T>(work:impl FnOnce()->Result<T,String>)->Result<T,String>{
    let p=auth_marker()?;
    let mut f=OpenOptions::new().create_new(true).write(true).mode(0o600).open(&p).map_err(|_|err("이전 관리자 권한 요청 확인이 필요합니다."))?;
    f.write_all(b"Authorization may still be running. See docs/PLATFORMS.md.\n").and_then(|_|f.sync_all()).and_then(|_|sync_dir(p.parent().unwrap())).map_err(|_|err("인증 기록 저장 실패"))?;
    let result=work()?;
    // Only clear after a completed command result. A killed GUI or ambiguous
    // worker failure leaves the marker for review.
    fs::remove_file(p).map_err(|_|err("인증 기록 정리 실패"))?;Ok(result)
}
#[cfg(target_os="linux")]
fn auth_command(exe:&str,args:&[&str])->Result<Output,String>{
    with_auth_marker(||command(exe,args))
}
// Stable, redacted messages also serve as the diagnostic category boundary.
const AUTH_CANCELLED: &str = "관리자 인증을 취소했습니다.";
const AUTH_FAILED: &str = "관리자 인증에 실패했습니다.";
const AUTH_UNKNOWN: &str = "관리자 인증 요청 결과를 확인하지 못했습니다.";
const COMMAND_FAILED: &str = "관리자 인증 후 시스템 네트워크 명령이 실패했습니다.";
const ARP_FAILED: &str = "복구 대상 ARP 캐시를 안전하게 갱신하지 못했습니다.";
const ARP_LOOKUP_FAILED: &str = "복구 대상 ARP 항목이 충돌하거나 조회 결과가 올바르지 않습니다. 다른 네트워크 연결을 분리하세요.";
const PROBE_PING_FAILED: &str = "복구 연결 확인용 ping 명령을 실행하지 못했습니다. 유선 어댑터와 임시 IP를 확인하세요.";
const PROBE_LOCAL_NETWORK_DENIED: &str = "네트워크 탐색 권한이 거부되었습니다. 운영체제의 로컬 네트워크 접근 및 실행 권한을 확인하세요.";
pub(crate) fn diagnostic_code(message: &str) -> Option<&'static str> {
    [(AUTH_CANCELLED,"authorization_cancelled"),(AUTH_FAILED,"authorization_failed"),
     (AUTH_UNKNOWN,"authorization_unknown"),(COMMAND_FAILED,"network_command_failed"),
     (ARP_FAILED,"arp_refresh_failed"),(ARP_LOOKUP_FAILED,"probe_arp_lookup_failed"),
     (PROBE_PING_FAILED,"probe_ping_failed"),(PROBE_LOCAL_NETWORK_DENIED,"probe_local_network_denied")].into_iter().find_map(|(prefix,code)|message.starts_with(prefix).then_some(code))
}
#[cfg(any(target_os = "macos", test))]
fn mac_auth_result(success:bool, stdout:&str)->Result<(),String> {
    if !success {return Err(err(AUTH_UNKNOWN));}
    match stdout.trim() {
        "SSHUB_EXIT_0"=>Ok(()),
        "SSHUB_AUTH_CANCELLED"=>Err(err(AUTH_CANCELLED)),
        "SSHUB_AUTH_FAILED"=>Err(err(AUTH_FAILED)),
        value if value.strip_prefix("SSHUB_EXIT_").and_then(|v|v.parse::<u8>().ok()).is_some_and(|v|v!=0)=>Err(err(COMMAND_FAILED)),
        _=>Err(err(AUTH_UNKNOWN)),
    }
}
fn privileged(exe:&str,args:&[&str])->Result<(),String> {
    if unsafe { libc::geteuid() }==0 { return Err(err("GUI를 root로 실행하지 마세요.")); }
    #[cfg(target_os="macos")] {
        if exe!="/usr/sbin/networksetup" && (![IFCONFIG,ARP].contains(&exe) || !args.iter().all(|a|!a.is_empty()&&a.bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'.'|b'_'|b'-'|b'/')))) { return Err(err("허용되지 않은 네트워크 명령")); }
        if exe=="/usr/sbin/networksetup" {
            let j=journal()?.ok_or("DHCP 복구 기록 없음")?;
            let service=j.dhcp.as_ref().ok_or("DHCP 복구 기록 없음")?;
            let ip=manual_ip(j.local()).to_string();
            if args!=["-setmanual",service.name.as_str(),ip.as_str(),"255.255.255.0","0.0.0.0"] && args!=["-setdhcp",service.name.as_str(),"Empty"] {return Err(err("허용되지 않은 DHCP 명령"));}
            validate_mac_service(&j,service)?;
        }
        if crate::mac_pilot_auth::active() {
            let result=with_auth_marker(||{let result=crate::mac_pilot_auth::run(exe,args)?;if result=="SSHUB_AUTH_UNKNOWN"{return Err(err(AUTH_UNKNOWN));}Ok(result)})?;
            return mac_auth_result(true,&result);
        }
        if crate::mac_pilot_auth::recovery_active()? {
            let j=journal()?.ok_or("임시 IP 복구 기록이 없습니다.")?;
            if j.failsafe {return Err(err("복구 인증 세션이 일치하지 않습니다."));}
            let result=with_auth_marker(||crate::mac_pilot_auth::run_recovery(exe,args,&j.name))?;
            return mac_auth_result(true,&result);
        }
        // Quoted fixed tokens only. A fixed shell suffix reports the actual command exit
        // separately from authorization; never return raw stderr or user/network data.
        const SCRIPT:&str=r#"on run argv
set cmd to ""
repeat with a in argv
set cmd to cmd & " " & quoted form of (contents of a)
end repeat
set cmd to cmd & " >/dev/null 2>&1; printf 'SSHUB_EXIT_%s' \"$?\""
try
return do shell script cmd with administrator privileges
on error number n
if n is -128 then return "SSHUB_AUTH_CANCELLED"
if n is -60005 then return "SSHUB_AUTH_FAILED"
return "SSHUB_AUTH_UNKNOWN"
end try
end run"#;
        let mut argv=vec!["-e",SCRIPT,"--",exe]; argv.extend_from_slice(args);
        with_auth_marker(||{
            let o=command("/usr/bin/osascript",&argv)?;
            let result=mac_auth_result(o.status.success(),&String::from_utf8_lossy(&o.stdout));
            if result.as_ref().is_err_and(|e|e==AUTH_UNKNOWN){return Err(err(AUTH_UNKNOWN));}
            Ok(result)
        })?
    }
    #[cfg(target_os="linux")] {
        if !IP_PATHS.contains(&exe) {return Err(err("허용되지 않은 네트워크 명령"));}
        let mut argv=vec!["--disable-internal-agent",exe];argv.extend_from_slice(args);
        let o=auth_command("/usr/bin/pkexec",&argv)?;
        match o.status.code(){Some(0)=>Ok(()),Some(126)=>Err(err(AUTH_CANCELLED)),Some(127)|None=>Err(err(AUTH_UNKNOWN)),_=>Err(err(COMMAND_FAILED))}
    }
}
fn alias(name:&str,add:bool,local:Ipv4Addr)->Result<(),String> {
    if ![LOCAL,FAILSAFE_LOCAL].contains(&local) {return Err(err("허용되지 않은 임시 IP"));}
    let address=local.to_string();
    if !safe_name(name) {return Err(err("인터페이스 이름 오류"));}
    #[cfg(target_os="macos")] { if !mac_name(name){return Err(err("인터페이스 이름 오류"));} if add {privileged(IFCONFIG,&[name,"inet",&address,"netmask","255.255.255.0","alias"])} else {privileged(IFCONFIG,&[name,"inet",&address,"-alias"])} }
    #[cfg(target_os="linux")] { privileged(tool(IP_PATHS)?,&["address",if add{"add"}else{"del"},&format!("{address}/24"),"dev",name]) }
}
fn directory()->io::Result<PathBuf> {
    // Per-user recovery records, never stored in a privileged directory.
    let home=std::env::var_os("HOME").ok_or_else(||io::Error::new(io::ErrorKind::NotFound,"HOME"))?;
    let dir=PathBuf::from(home).join(".smartsafehub-installer");
    match fs::DirBuilder::new().mode(0o700).create(&dir) {Ok(())=>{},Err(e) if e.kind()==io::ErrorKind::AlreadyExists=>{},Err(e)=>return Err(e)}
    let m=fs::symlink_metadata(&dir)?;
    if !m.is_dir() || m.uid()!=unsafe{libc::geteuid()} || m.permissions().mode()&0o077!=0 {return Err(io::Error::new(io::ErrorKind::PermissionDenied,"unsafe recovery directory"));}
    Ok(dir)
}
pub fn instance_lock()->io::Result<File> {
    let f=OpenOptions::new().create(true).truncate(false).read(true).write(true).mode(0o600).custom_flags(libc::O_NOFOLLOW).open(directory()?.join("instance.lock"))?;
    if unsafe{libc::flock(f.as_raw_fd(),libc::LOCK_EX|libc::LOCK_NB)}!=0 {return Err(io::Error::last_os_error());} Ok(f)
}
#[derive(Serialize,Deserialize)]
#[serde(deny_unknown_fields)]
struct Journal { schema:u8, request:Request, name:String, original:Vec<Address>, #[serde(default)] failsafe:bool,
    #[serde(default)] dhcp:Option<MacDhcp>, #[serde(default)] boot_alias:bool, #[serde(default)] stock_access:bool }
#[derive(Clone,Serialize,Deserialize)]
#[serde(deny_unknown_fields)]
struct MacDhcp { name:String, location:String }
#[cfg(any(target_os="macos",test))]
fn manual_ip(local:Ipv4Addr)->Ipv4Addr {let [a,b,c,_]=local.octets();Ipv4Addr::new(a,b,c,101)}
impl Journal {fn local(&self)->Ipv4Addr {if self.failsafe {FAILSAFE_LOCAL} else {LOCAL}}}
fn journal_path()->Result<PathBuf,String>{Ok(directory().map_err(|_|err("복구 디렉터리 접근 오류"))?.join("network-recovery.json"))}
fn journal()->Result<Option<Journal>,String>{
    let p=journal_path()?;
    match fs::symlink_metadata(&p) {Err(e) if e.kind()==io::ErrorKind::NotFound=>return Ok(None),Ok(m) if m.is_file()&&m.len()<65536=>{},_=>return Err(err("복구 기록 형식 오류"))}
    let j:Journal=serde_json::from_slice(&fs::read(p).map_err(|_|err("복구 기록 읽기 오류"))?).map_err(|_|err("복구 기록 형식 오류"))?;
    if !matches!(j.schema,1|2)||!j.request.valid()||!safe_name(&j.name)||(j.failsafe&&!crate::stock_model(&j.request.model))||j.original.iter().any(|a|!original_safe_for(a,cfg!(target_os="macos"),j.local())){return Err(err("복구 기록 검증 실패"));}
    if (j.dhcp.is_some()||j.boot_alias||j.stock_access) && (j.schema!=2||!cfg!(target_os="macos")||!installer_engine::devices::local_model(&j.request.model)||j.stock_access&&(j.failsafe||!crate::stock_model(&j.request.model))||j.boot_alias&&(j.failsafe||j.original.iter().any(|a|a.ip==FAILSAFE_LOCAL))){return Err(err("확장 복구 기록 검증 실패"));} Ok(Some(j))
}
fn save(j:&Journal)->Result<(),String>{
    let path=journal_path()?;
    let bytes=serde_json::to_vec(j).map_err(|_|err("복구 기록 생성 오류"))?;
    let tmp=path.with_extension("tmp");
    // No privilege yet; persist before requesting the mutation.
    let mut f=OpenOptions::new().create_new(true).write(true).mode(0o600).open(&tmp).map_err(|_|err("복구 임시 기록이 이미 있거나 생성에 실패했습니다."))?;
    let result=(||->io::Result<()>{f.write_all(&bytes)?;f.sync_all()?;fs::hard_link(&tmp,&path)?;sync_dir(path.parent().unwrap())?;Ok(())})();
    let _=fs::remove_file(tmp);result.map_err(|_|err("복구 기록 저장 실패"))
}
#[cfg(target_os="macos")]
fn update_journal(j:&Journal)->Result<(),String>{
    let path=journal_path()?;let tmp=path.with_extension("update");
    let mut f=OpenOptions::new().create_new(true).write(true).mode(0o600).open(&tmp).map_err(|_|err("복구 기록 갱신 실패"))?;
    let data=serde_json::to_vec(j).map_err(|_|err("복구 기록 생성 오류"))?;
    let result=(||->io::Result<()>{f.write_all(&data)?;f.sync_all()?;fs::rename(&tmp,&path)?;sync_dir(path.parent().unwrap())})();
    let _=fs::remove_file(tmp);result.map_err(|_|err("복구 기록 갱신 실패"))
}
fn local_alias_for(n:&Nic,local:Ipv4Addr)->Result<bool,String>{
    let a:Vec<_>=n.addresses.iter().filter(|a|a.ip==local).collect();
    match a.as_slice(){[]=>Ok(false),[a] if a.prefix==PREFIX=>Ok(true),_=>Err(err("설치용 IP가 수동 변경되어 자동 처리를 중단했습니다."))}
}
fn removal_safe_for(n:&Nic, linux:bool,local:Ipv4Addr)->bool {
    !linux || !n.addresses.iter().any(|a|a.ip!=local&&overlaps(a,local))
}
#[cfg(test)] fn local_alias(n:&Nic)->Result<bool,String>{local_alias_for(n,LOCAL)}
#[cfg(test)] fn removal_safe(n:&Nic,linux:bool)->bool{removal_safe_for(n,linux,LOCAL)}
#[cfg(any(target_os="macos",test))]
fn mac_service_for_device(text:&str,name:&str)->Option<String>{
    let mut service=None;
    let mut matches=Vec::new();
    for line in text.lines().map(str::trim) {
        if let Some((index,label))=line.strip_prefix('(').and_then(|l|l.split_once(") ")) {
            service=if !index.is_empty()&&index.bytes().all(|b|b.is_ascii_digit()) {Some(label.trim().to_owned())} else {None};
        } else if line.starts_with("(Hardware Port: ") && line.ends_with(&format!(", Device: {name})")) {
            if let Some(label)=service.take(){matches.push(label);}
        }
    }
    match matches.as_slice(){[label] if !label.is_empty()=>Some(label.clone()),_=>None}
}
#[cfg(any(target_os="macos",test))]
fn mac_config_mode(info:&str)->&'static str{
    match info.lines().next().map(str::trim){Some("DHCP Configuration")=>"dhcp",Some("Manual Configuration")=>"manual",_=>"unknown"}
}
#[cfg(any(target_os="macos",test))]
fn plain_dhcp(info:&str)->bool{
    mac_config_mode(info)=="dhcp" && info.lines().any(|l|l.trim()=="Client ID:")
}
#[cfg(target_os="macos")]
fn mac_service_info(name:&str)->Result<(MacDhcp,String),String>{
    let order=read("/usr/sbin/networksetup",&["-listnetworkserviceorder"])?;
    let service=mac_service_for_device(&order,name).ok_or("유선 네트워크 서비스 확인 실패")?;
    let location=read("/usr/sbin/networksetup",&["-getcurrentlocation"])?.trim().to_owned();
    if service.starts_with('-')||service.chars().any(char::is_control)||location.is_empty(){return Err(err("유선 서비스 식별 실패"));}
    let info=read("/usr/sbin/networksetup",&["-getinfo",&service])?;
    Ok((MacDhcp{name:service,location},info))
}
#[cfg(target_os="macos")]
fn validate_mac_service(j:&Journal,expected:&MacDhcp)->Result<String,String>{
    let all=nics()?;let n=selected(&all,&j.request)?;
    if n.name!=j.name{return Err(err("유선 어댑터 변경"));}
    let (service,info)=mac_service_info(&n.name)?;
    if service.name!=expected.name||service.location!=expected.location{return Err(err("네트워크 서비스 또는 위치가 변경되었습니다. 자동 복원을 중단합니다."));}
    Ok(info)
}
#[cfg(any(target_os="macos",test))]
fn temporary_manual(info:&str,local:Ipv4Addr)->bool{
    mac_config_mode(info)=="manual" && info.lines().any(|l|l.trim()==format!("IP address: {}",manual_ip(local))) && info.lines().any(|l|l.trim()=="Subnet mask: 255.255.255.0") && info.lines().any(|l|matches!(l.trim(),"Router:"|"Router: 0.0.0.0"|"Router: none"|"Router: (null)"))
}
// configd can still report the previous state after networksetup exits.
// Only poll reads. Do not repeat a privileged command or accept another service.
#[cfg(any(target_os="macos",test))]
fn wait_for_mac_state(mut check:impl FnMut()->Result<bool,String>,mut pause:impl FnMut(),timeout:&str)->Result<(),String>{
    for attempt in 0..20 {
        if check()? {return Ok(());}
        if attempt<19 {pause();}
    }
    Err(timeout.into())
}

#[cfg(target_os="macos")]
fn check_q_route(j:&Journal)->Result<(),String>{
    wait_for_mac_state(||{
        let all=nics()?;
        let n=selected(&all,&j.request)?;
        if n.name!=j.name || all.iter().any(|other|other.name!=n.name &&
            other.addresses.iter().any(|a|overlaps(a,FAILSAFE_LOCAL))) {
            return Err(err("임시 IP 또는 어댑터 충돌"));
        }
        if !local_alias_for(n,FAILSAFE_LOCAL)? {return Ok(false);}
        match route_ok(n,FAILSAFE_LOCAL,BOOT) {
            Err(e) if e==crate::network::FAILSAFE_ROUTE_MISSING || e==crate::network::FAILSAFE_ROUTE_GATEWAY=>Ok(false),
            result=>result,
        }
    },||std::thread::sleep(std::time::Duration::from_millis(250)),crate::network::FAILSAFE_ROUTE_MISSING)
}

#[cfg(target_os="macos")]
fn switch_dhcp(j:&Journal,restore:bool)->Result<(),String>{
    let Some(service)=&j.dhcp else{return Ok(())};
    let info=validate_mac_service(j,service)?;
    if restore {
        if !plain_dhcp(&info){
            if !temporary_manual(&info,j.local()){return Err(err("임시 수동 설정이 변경되었습니다. 직접 기존 DHCP 설정을 복원하세요."));}
            privileged("/usr/sbin/networksetup",&["-setdhcp",&service.name,"Empty"])?;
        }
        if !plain_dhcp(&validate_mac_service(j,service)?){return Err(err("DHCP 설정 복원을 확인하지 못했습니다."));}
        // A new lease is not required, but the installer's fixed IP must no longer
        // be active unless the DHCP server actually assigned that address.
        for _ in 0..20 {
            let all=nics()?;let n=selected(&all,&j.request)?;
            if !n.addresses.iter().any(|a|a.ip==manual_ip(j.local())){return Ok(());}
            let lease=command("/usr/sbin/ipconfig",&["getpacket",&n.name])?;
            if lease.status.success()&&mac_lease_address(&String::from_utf8_lossy(&lease.stdout))==Some(manual_ip(j.local())){return Ok(());}
            std::thread::sleep(std::time::Duration::from_millis(250));
        }
        return Err(err("임시 고정 IP 제거를 확인하지 못했습니다. DHCP 설정 및 복구 기록을 확인하세요."));
    } else {
        if !plain_dhcp(&info){return Err(err("기존 DHCP 설정이 변경되었습니다."));}
        privileged("/usr/sbin/networksetup",&["-setmanual",&service.name,&manual_ip(j.local()).to_string(),"255.255.255.0","0.0.0.0"])?;
        if j.failsafe && installer_engine::devices::is_q(&j.request.model) {
            wait_for_mac_state(||{
                let info=validate_mac_service(j,service)?;
                if temporary_manual(&info,j.local()){return Ok(true);}
                if plain_dhcp(&info){return Ok(false);}
                Err(err("임시 고정 IP 설정이 변경되었습니다."))
            },||std::thread::sleep(std::time::Duration::from_millis(250)),"임시 고정 IP 설정을 확인하지 못했습니다.")?;
        } else if !temporary_manual(&validate_mac_service(j,service)?,j.local()){return Err(err("임시 고정 IP 설정을 확인하지 못했습니다."));}
        // configd applies the service asynchronously.
        for _ in 0..20 {let all=nics()?;let n=selected(&all,&j.request)?;if n.addresses.iter().any(|a|a.ip==manual_ip(j.local())&&a.prefix==PREFIX){return Ok(());}std::thread::sleep(std::time::Duration::from_millis(250));}
        Err(err("임시 고정 IP가 활성화되지 않았습니다."))
    }
}
// Called only after a native confirmation. This becomes the Mac's own setting, so there
// is no journal. DNS, Wi-Fi and addresses added outside the network service are not changed.
#[cfg(target_os="macos")]
fn use_dhcp(req:&Request,n:&Nic)->Result<(),String>{
    use crate::network::USE_DHCP_FAILED;
    if unsafe { libc::geteuid() }==0 {return Err(err("GUI를 root로 실행하지 마세요."));}
    let (service,info)=mac_service_info(&n.name)?;
    if !plain_dhcp(&info) {
        let reply=crate::mac_pilot_auth::scoped(||{
            crate::mac_pilot_auth::bind_service(&n.name,&service.name)?;
            with_auth_marker(||{
                let reply=crate::mac_pilot_auth::run("/usr/sbin/networksetup",&["-setdhcp",&service.name,"Empty"])?;
                if reply=="SSHUB_AUTH_UNKNOWN"{return Err(err(AUTH_UNKNOWN));}
                Ok(reply)
            })
        })?;
        mac_auth_result(true,&reply)?;
    }
    let pause=||std::thread::sleep(std::time::Duration::from_millis(250));
    wait_for_mac_state(||{
        let all=nics()?;let now=selected(&all,req)?;
        let (current,info)=mac_service_info(&now.name)?;
        if now.name!=n.name||current.name!=service.name||current.location!=service.location{return Err(err(USE_DHCP_FAILED));}
        Ok(plain_dhcp(&info))
    },pause,USE_DHCP_FAILED)?;
    // A lease may be absent, so wait for it only briefly and never fail without one.
    for _ in 0..40 {
        let lease=command("/usr/sbin/ipconfig",&["getpacket",&n.name])?;
        if let Some(ip)=mac_lease_address(&String::from_utf8_lossy(&lease.stdout)) {
            if selected(&nics()?,req)?.addresses.iter().any(|a|a.ip==ip){break;}
        }
        pause();
    }
    Ok(())
}
#[cfg(target_os="macos")]
pub(crate) fn address_mode(req:&Request)->&'static str{
    let result=(||->Result<&'static str,String>{
        if journal()?.is_some_and(|j|j.request==*req&&j.dhcp.is_some()){return Ok("dhcp");}
        let all=nics()?;let n=selected(&all,req)?;
        let order=read("/usr/sbin/networksetup",&["-listnetworkserviceorder"])?;
        let service=mac_service_for_device(&order,&n.name).ok_or("유선 네트워크 서비스 확인 실패")?;
        let info=read("/usr/sbin/networksetup",&["-getinfo",&service])?;
        Ok(mac_config_mode(&info))
    })();
    result.unwrap_or("unknown")
}
#[cfg(any(target_os="macos",test))]
fn mac_lease_address(packet:&str)->Option<Ipv4Addr>{
    packet.lines().find_map(|line|line.trim().strip_prefix("yiaddr = ").and_then(|ip|ip.trim().parse().ok()))
}
#[cfg(target_os="macos")]
fn check_alias_not_dhcp(n:&Nic,local:Ipv4Addr)->Result<(),String>{
    let output=command("/usr/sbin/ipconfig",&["getpacket",&n.name])?;
    if output.status.success() {
        let raw=std::str::from_utf8(&output.stdout).map_err(|_|err("DHCP 상태를 확인하지 못했습니다."))?;
        if mac_lease_address(raw)==Some(local){return Err(err("임시 IP와 DHCP 할당 주소가 충돌합니다. 자동 제거하지 않았습니다."));}
    }
    Ok(())
}
fn restore()->Result<(),String>{
    // A Failsafe transaction is one stage of a longer task and keeps the task
    // authorization. Every other restoration ends the task.
    #[cfg(target_os="macos")]
    let stage=crate::mac_pilot_auth::active();
    #[cfg(target_os="macos")]
    let result=restore_mac();
    #[cfg(not(target_os="macos"))]
    let result=restore_inner();
    #[cfg(target_os="macos")]
    {crate::mac_pilot_auth::end_recovery();if !stage {crate::mac_pilot_auth::finish();}}
    result
}
// After a relaunch or a failed transaction, reuse one authorization invocation
// for the exact journaled rollback instead of prompting for each mutation.
#[cfg(target_os="macos")]
fn restore_mac()->Result<(),String>{
    check_auth_marker()?;
    if crate::mac_pilot_auth::active() || crate::mac_pilot_auth::recovery_active()? {return restore_inner();}
    let Some(j)=journal()? else{return Ok(())};
    let all=nics()?;let n=selected(&all,&j.request)?;
    if n.name!=j.name{return Err(err("어댑터 이름이 변경되었습니다."));}
    let service=j.dhcp.as_ref().map_or("",|service|service.name.as_str());
    if j.failsafe {
        crate::mac_pilot_auth::scoped(||{
            crate::mac_pilot_auth::bind_service(&j.name,service)?;
            restore_inner()
        })
    }else{
        crate::mac_pilot_auth::begin_recovery_service(&j.name,service)?;
        restore_inner()
    }
}
fn restore_inner()->Result<(),String>{
    check_auth_marker()?;
    let Some(j)=journal()? else{return Ok(())};
    let all=nics()?; let n=selected(&all,&j.request)?;
    if n.name!=j.name{return Err(err("어댑터 이름이 변경되었습니다."));}
    let local=j.local();
    #[cfg(target_os="macos")]
    {
        if let Some(service)=&j.dhcp {let info=validate_mac_service(&j,service)?;if !plain_dhcp(&info)&&!temporary_manual(&info,local){return Err(err("기존 네트워크 설정이 변경되었습니다. 복구 기록을 유지합니다."));}}
        if j.boot_alias&&local_alias_for(n,FAILSAFE_LOCAL)? {check_alias_not_dhcp(n,FAILSAFE_LOCAL)?;alias(&n.name,false,FAILSAFE_LOCAL)?;}
    }
    if local_alias_for(n,local)? {
        #[cfg(target_os="macos")]
        check_alias_not_dhcp(n,local)?;
        // On Linux never delete an alias if new addresses appeared in that subnet.
        if !removal_safe_for(n,cfg!(target_os="linux"),local){return Err(err("같은 대역의 다른 주소가 추가되어 자동 제거를 중단했습니다."));}
        alias(&n.name,false,local)?;
    }
    let all=nics()?;let n=selected(&all,&j.request)?;
    if local_alias_for(n,local)? {return Err(err("임시 IP 제거를 확인하지 못했습니다."));}
    #[cfg(target_os="macos")]
    {if j.boot_alias&&local_alias_for(n,FAILSAFE_LOCAL)?{return Err(err("부팅 확인용 IP 제거 실패"));}switch_dhcp(&j,true)?;}
    fs::remove_file(journal_path()?).map_err(|_|err("복구 기록을 정리하지 못했습니다."))?; Ok(())
}
// Parse either direct route lookup. SSH callers use the ordinary route; only
// interface-bound bootloader traffic may use the scoped lookup. Never accept
// a gateway, rejected route or a different NIC.
#[cfg(any(target_os="macos",test))]
fn mac_failsafe_route_result(success:bool,stdout:&str,stderr:&str,name:&str)->Result<(),String>{
    use crate::network::{FAILSAFE_ROUTE_MISSING,FAILSAFE_ROUTE_GATEWAY};
    if !success || stdout.trim().is_empty() {
        let detail=format!("{stdout}\n{stderr}").to_ascii_lowercase();
        if ["not in table","network is unreachable","no route to host"].iter().any(|s|detail.contains(*s)){
            return Err(err(FAILSAFE_ROUTE_MISSING));
        }
        return Err(err("macOS 복구 라우팅 조회 명령에 실패했습니다."));
    }
    let mut interfaces=stdout.lines().filter_map(|l|l.trim().strip_prefix("interface:").map(str::trim));
    let interface=interfaces.next().ok_or("macOS 복구 라우팅 결과에 어댑터 정보가 없습니다.")?;
    if interfaces.next().is_some()||interface.is_empty(){return Err(err("macOS 복구 라우팅 결과가 불명확합니다."));}
    if interface!=name{return Err(err("복구 대상의 경로가 선택한 유선 어댑터와 다릅니다. Wi-Fi/VPN 및 다른 연결을 확인하세요."));}
    let mut fields=stdout.lines().filter_map(|l|l.trim().strip_prefix("flags:").map(str::trim));
    let flags=fields.next().and_then(|v|v.strip_prefix('<')).and_then(|v|v.strip_suffix('>')).ok_or("macOS 복구 라우팅 플래그를 확인하지 못했습니다.")?;
    if fields.next().is_some()||flags.is_empty(){return Err(err("macOS 복구 라우팅 플래그가 불명확합니다."));}
    let flags:Vec<_>=flags.split(',').collect();
    if flags.iter().any(|f|matches!(*f,"REJECT"|"BLACKHOLE")){return Err(err("macOS에서 복구 대상 경로가 차단되었습니다."));}
    if !flags.contains(&"UP"){return Err(err(FAILSAFE_ROUTE_MISSING));}
    if flags.contains(&"GATEWAY"){return Err(err(FAILSAFE_ROUTE_GATEWAY));}
    Ok(())
}
#[cfg(target_os="macos")]
fn mac_direct_route(n:&Nic,target:Ipv4Addr,scoped:bool)->Result<bool,String>{
    let target=target.to_string();
    let o=if scoped {command("/sbin/route",&["-n","get","-ifscope",&n.name,&target])?} else {command("/sbin/route",&["-n","get",&target])?};
    let stdout=std::str::from_utf8(&o.stdout).map_err(|_|err("macOS 복구 라우팅 결과 형식 오류"))?;
    let stderr=std::str::from_utf8(&o.stderr).map_err(|_|err("macOS 복구 라우팅 결과 형식 오류"))?;
    mac_failsafe_route_result(o.status.success(),stdout,stderr,&n.name)?;
    Ok(true)
}
fn route_ok(n:&Nic,source:Ipv4Addr,target:Ipv4Addr)->Result<bool,String>{
    if !n.up||!n.addresses.iter().any(|a|a.ip==source&&contains(a,target)){return Ok(false);}
    #[cfg(target_os="macos")]
    {
        // SSH has no interface binding: it still requires an ordinary route.
        if source==FAILSAFE_LOCAL&&target==BOOT {return mac_direct_route(n,target,false);}
        // Recovery ping and TFTP both bind the selected Ethernet interface.
        if source==LOCAL&&target==REMOTE {return mac_direct_route(n,target,true);}
    }
    let target=target.to_string();
    #[cfg(target_os="macos")] {
        let route=read("/sbin/route",&["-n","get",&target])?;
        Ok(route.lines().any(|l|l.trim().strip_prefix("interface:").is_some_and(|v|v.trim()==n.name))&&!route.lines().any(|l|l.trim().starts_with("flags:")&&l.contains("GATEWAY")))
    }
    #[cfg(target_os="linux")] {
        let ip=tool(IP_PATHS)?;
        let source=source.to_string();
        for args in [vec!["-j","route","get",&target],vec!["-j","route","get",&target,"from",&source]] {
            let rows:Vec<serde_json::Value>=serde_json::from_str(&read(ip,&args)?).map_err(|_|err("라우팅 조회 오류"))?;
            if rows.len()!=1||rows[0]["dev"].as_str()!=Some(n.name.as_str())||rows[0].get("gateway").is_some()||rows[0].get("via").is_some(){return Ok(false);}
        } Ok(true)
    }
}
#[cfg(any(target_os = "macos", test))]
#[derive(Debug,PartialEq,Eq)]
struct MacNeighbor { mac:Option<String>, scoped:bool }
#[cfg(any(target_os = "macos", test))]
fn mac_entry(text:&str,name:&str,target:&str)->Result<Option<MacNeighbor>,String>{
    let mut entry=None;
    for line in text.lines(){
        let p:Vec<_>=line.split_whitespace().collect();
        if p.get(1).and_then(|v|v.strip_prefix('(')).and_then(|v|v.strip_suffix(')'))!=Some(target){continue;}
        // Never delete another interface's entry, a static/proxy entry, or an
        // ambiguous pair of scoped/unscoped records. Incomplete entries have no usable MAC.
        if p.len()<6 || p[2]!="at" || p[4]!="on" || p[5]!=name || entry.is_some()
            || p[6..].iter().any(|v|matches!(*v,"permanent"|"static"|"published"|"proxy"|"reject"|"blackhole")) {return Err(err(ARP_FAILED));}
        let mac=normalize_mac(p[3]);
        if mac.is_none() && p[3]!="(incomplete)" {return Err(err(ARP_FAILED));}
        entry=Some(MacNeighbor{mac,scoped:p[6..].contains(&"ifscope")});
    }
    Ok(entry)
}
#[cfg(any(target_os = "macos", test))]
fn mac_neighbor(text:&str,name:&str,target:&str)->Result<Option<String>,String>{
    Ok(mac_entry(text,name,target).map_err(|_|err(ARP_LOOKUP_FAILED))?.and_then(|e|e.mac))
}
#[cfg(target_os="macos")]
fn mac_snapshot()->Result<String,String>{read(ARP,&["-n","-a"]).map_err(|_|err(ARP_FAILED))}
#[cfg(any(target_os="macos",test))]
fn clear_mac_neighbor(name:&str,target:&str,mut snapshot:impl FnMut()->Result<String,String>,delete:impl FnOnce(&[&str])->Result<(),String>)->Result<(),String>{
    let Some(entry)=mac_entry(&snapshot()?,name,target)? else {return Ok(());};
    // An incomplete entry has no usable MAC to invalidate. Repeatedly deleting
    // it prompts for credentials and interrupts the OS's ongoing resolution.
    if entry.mac.is_none(){return Ok(());}
    let mut args=vec!["-d",target];
    if entry.scoped {args.extend_from_slice(&["ifscope",name]);}
    let result=delete(&args);
    // Only an executed command failure can be a disappearance race. Never
    // treat cancelled/unknown authorization or a failed lookup as an empty cache.
    if let Err(ref e)=result {if e.as_str()!=COMMAND_FAILED{return result;}}
    // Resolution can already have started again; an incomplete entry cannot
    // carry the old MAC. A resolved entry still fails closed.
    if mac_entry(&snapshot()?,name,target)?.is_some_and(|entry|entry.mac.is_some()){return Err(err(ARP_FAILED));}
    Ok(())
}
fn neighbor(n:&Nic,target:Ipv4Addr)->Result<Option<String>,String>{
    let t=target.to_string();
    #[cfg(target_os="macos")] { mac_neighbor(&mac_snapshot().map_err(|_|err(ARP_LOOKUP_FAILED))?,&n.name,&t) }
    #[cfg(target_os="linux")] {
        let rows:Vec<serde_json::Value>=serde_json::from_str(&read(tool(IP_PATHS)?,&["-j","neigh","show","to",&t,"dev",&n.name])?).map_err(|_|err("ARP 조회 오류"))?;
        Ok(rows.iter().find_map(|v|{if v["dst"].as_str()!=Some(t.as_str())||!v["state"].as_array().is_some_and(|s|s.iter().any(|a|matches!(a.as_str(),Some("REACHABLE"|"STALE"|"DELAY"|"PROBE")))){return None;}v["lladdr"].as_str().and_then(normalize_mac)}))
    }
}
// Keep command failure separate from a successful ARP trigger with no ICMP reply.
// macOS ping exit 2 is ordinary no-reply; Linux iputils uses exit 1.
fn ping_result(code:Option<i32>,stderr:&[u8],macos:bool)->Result<bool,String>{
    let detail=String::from_utf8_lossy(stderr).to_ascii_lowercase();
    if ["operation not permitted","permission denied","local network prohibited","local network access denied"].iter().any(|text|detail.contains(*text)){
        return Err(err(PROBE_LOCAL_NETWORK_DENIED));
    }
    match code {
        Some(0)=>Ok(true),
        Some(code) if code==(if macos {2} else {1})=>Ok(false),
        _=>Err(err(PROBE_PING_FAILED)),
    }
}
fn ping(n:&Nic,source:Ipv4Addr,target:Ipv4Addr)->Result<bool,String>{
    let s=source.to_string();let t=target.to_string();
    // -S alone selects the address, not the interface. Bind both after checking
    // the normal route, so discovery does not escape to another network.
    #[cfg(target_os="macos")] let o=command("/sbin/ping",&["-n","-b",&n.name,"-c","2","-W","1000","-t","3","-S",&s,&t]);
    #[cfg(target_os="linux")] let o={let _=n;command(tool(PING_PATHS)?,&["-n","-c","1","-W","1","-w","2","-I",&s,&t])};
    let o=o.map_err(|_|err(PROBE_PING_FAILED))?;
    ping_result(o.status.code(),&o.stderr,cfg!(target_os="macos"))
}
fn current_route(n:&Nic,source:Ipv4Addr,target:Ipv4Addr)->Result<bool,String>{
    #[cfg(target_os="macos")]
    if (source==FAILSAFE_LOCAL && target==BOOT) || (source==LOCAL && target==REMOTE && journal()?.is_some()) {
        let all=nics()?;
        let current=all.iter().find(|a|a.name==n.name && a.index==n.index && a.mac==n.mac && eligible(a)).ok_or("같은 물리 유선 어댑터를 다시 연결하세요.")?;
        check_alias_not_dhcp(current,source)?;
        if !local_alias_for(current,source)? {return Err(err("복구 중 임시 IP가 유실되었습니다. 기존 PC 설정 복원 후 다시 시작하세요."));}
        if all.iter().any(|a|a.addresses.iter().any(|addr|!original_safe_for(addr,a.name==current.name,source) && !(a.name==current.name && addr.ip==source && addr.prefix==PREFIX))) {return Err(err("복구 중 주소 충돌이 발생했습니다."));}
        if !current.up {return Err(err(crate::network::FAILSAFE_LINK_DOWN));}
        return route_ok(current,source,target);
    }
    route_ok(n,source,target)
}
fn peer(n:&Nic,source:Ipv4Addr,target:Ipv4Addr,fresh:bool,require_route:bool)->Result<Option<String>,String>{
    // A fresh probe must actually invalidate the old neighbor before any
    // read-only retry can use a later response. Fail closed on route changes.
    let strict_route=fresh||require_route||target==REMOTE;
    if !current_route(n,source,target)?{return if strict_route {Err(err("복구 대상의 유선 경로를 확인하지 못했습니다."))} else {Ok(None)};}
    // A cached entry is insufficient for recovery. Clear only the exact entry.
    #[cfg(target_os="macos")]
    if fresh {clear_mac_neighbor(&n.name,&target.to_string(),mac_snapshot,|args|privileged(ARP,args))?;}
    #[cfg(target_os="linux")]
    if fresh&&neighbor(n,target)?.is_some(){
        let t=target.to_string();
        privileged(tool(IP_PATHS)?,&["neigh","del",&t,"dev",&n.name])?;
        if neighbor(n,target)?.is_some(){return Ok(None);}
    }
    if !current_route(n,source,target)?{return if strict_route {Err(err("복구 대상의 유선 경로가 변경되었습니다."))} else {Ok(None)};}
    let ping_result=ping(n,source,target); // ARP-only bootloaders need not answer ICMP.
    if ping_result.is_err(){current_route(n,source,target)?;}
    ping_result?;
    if !current_route(n,source,target)?{return if strict_route {Err(err("복구 대상의 유선 경로가 변경되었습니다."))} else {Ok(None)};}
    Ok(neighbor(n,target)?.filter(|m|!m.eq_ignore_ascii_case(&n.mac)))
}
// Called only by the LED-confirmed discovery command, not final transfer or SSH.
#[cfg(any(target_os="macos",test))]
fn recovery_alias_missing(n:&Nic,all:&[Nic],j:&Journal,r:&Request)->Result<bool,String>{
    if j.failsafe || j.stock_access || j.request!=*r || j.name!=n.name || j.original.iter().any(|a|a.ip==LOCAL) || !n.up {
        return Err(err("기존 복구 세션 또는 유선 연결을 확인하세요."));
    }
    if n.addresses.iter().filter(|a|a.ip!=LOCAL).any(|a|!original_safe_for(a,true,LOCAL)) || all.iter().filter(|a|a.name!=n.name).any(|a|a.addresses.iter().any(|addr|overlaps(addr,LOCAL))) {
        return Err(err("복구 중 주소 충돌이 발생했습니다. Wi-Fi/VPN 등 충돌 연결을 확인하세요."));
    }
    Ok(!local_alias_for(n,LOCAL)?)
}
// Final socket setup performs a fresh read-only check under the recovery lock.
#[cfg(target_os="macos")]
pub(crate) fn verify_mac_transfer_interface(r:&Request)->Result<(),String>{
    check_auth_marker()?;
    let j=journal()?.ok_or("임시 IP를 먼저 적용하세요.")?;
    let all=nics()?;let n=selected(&all,r)?;
    if let Some(service)=&j.dhcp{if !temporary_manual(&validate_mac_service(&j,service)?,j.local()){return Err(err("전송 전 임시 고정 IP 설정이 변경되었습니다."));}}
    if recovery_alias_missing(n,&all,&j,r)? {return Err(err("전송 전 임시 IP가 유실되었습니다."));}
    check_alias_not_dhcp(n,LOCAL)?;
    if !route_ok(n,LOCAL,REMOTE)? {return Err(err("전송 전 유선 경로를 확인하지 못했습니다."));}
    Ok(())
}
#[cfg(target_os="macos")]
fn prepare_mac_recovery_probe(r:&Request,j:&Journal)->Result<(),String>{
    let all=nics()?;let n=selected(&all,r)?;
    let missing=recovery_alias_missing(n,&all,j,r)?;
    check_alias_not_dhcp(n,LOCAL)?;
    if missing {alias(&n.name,true,LOCAL)?;}
    // The link and route may settle after RESET/DHCP. Re-read every attempt;
    // never modify again or accept a different adapter, gateway or blocked route.
    for attempt in 0..10 {
        let all=nics()?;let n=selected(&all,r)?;
        if recovery_alias_missing(n,&all,j,r)? {return Err(err("복구 중 임시 IP가 유실되었습니다. 기존 PC 설정 복원 후 다시 시작하세요."));}
        check_alias_not_dhcp(n,LOCAL)?;
        match route_ok(n,LOCAL,REMOTE) {
            Ok(true)=>return Ok(()),
            Ok(false)=>{},
            Err(e) if e==crate::network::FAILSAFE_ROUTE_MISSING || e==crate::network::FAILSAFE_ROUTE_GATEWAY=>{},
            Err(e)=>return Err(e),
        }
        if attempt<9 {std::thread::sleep(std::time::Duration::from_millis(750));}
    }
    Err(err("선택한 유선 어댑터의 임시 IP는 확인했지만 직접 연결 경로가 준비되지 않았습니다. LAN 연결을 확인하세요."))
}
pub fn backend(op:&str,req:Option<&Request>)->Result<Status,String>{
    let mut s=Status{pending:journal()?.is_some() || check_auth_marker().is_err(),elevated:auth_available(),supported:auth_available(),peer_mac:None,boot_source:None};
    if op=="status" {return Ok(s);}
    check_auth_marker()?;
    if !s.supported {return Err(err("관리자 인증 도구가 필요합니다 (macOS osascript / Linux polkit)."));}
    if op=="restore"{restore()?;s.pending=false;return Ok(s);}
    let r=req.ok_or("어댑터 요청 없음")?;
    let all=nics()?;let n=selected(&all,r)?;
    if !n.up {
        #[cfg(target_os="macos")]
        if op=="failsafe_verify" {return Err(err(crate::network::FAILSAFE_LINK_DOWN));}
        return Err(err("유선 연결을 확인하세요."));
    }
    #[cfg(target_os="macos")]
    if let Some(j)=journal()?{if let Some(service)=&j.dhcp{if j.request!=*r||!temporary_manual(&validate_mac_service(&j,service)?,j.local()){return Err(err("임시 고정 IP 설정이 변경되었습니다."));}}}
    match op {
        #[cfg(target_os="macos")]
        "probe_prepare"=>{
            let j=journal()?.ok_or("임시 IP를 먼저 적용하세요.")?;
            prepare_mac_recovery_probe(r,&j)?;
        },
        #[cfg(target_os="macos")]
        "use_dhcp"=>{
            if s.pending{return Err(err("이전 복구 기록을 먼저 복원하세요."));}
            use_dhcp(r,n)?;
        },
        "apply"|"failsafe_apply"=>{
            let failsafe=op=="failsafe_apply";
            if failsafe && !crate::stock_model(&r.model){return Err(err("지원하지 않는 복원 모델"));}
            #[cfg(target_os="macos")]
            if installer_engine::devices::is_q(&r.model) && !plain_dhcp(&mac_service_info(&n.name)?.1) {
                return Err(err("[Q_DHCP] Mac 시스템 설정 → 네트워크 → USB LAN → 세부사항 → TCP/IP에서 DHCP 사용을 선택하고 추가 IP와 DHCP 클라이언트 ID를 지우세요."));
            }
            let (local,remote)=if failsafe {(FAILSAFE_LOCAL,BOOT)} else {(LOCAL,REMOTE)};
            if s.pending{return Err(err("이전 복구 기록을 먼저 복원하세요."));}preflight_for(&all,&n.name,local)?;
            #[cfg(target_os="macos")]
            check_alias_not_dhcp(n,local)?;
            #[cfg(target_os="macos")]
            let dhcp=if installer_engine::devices::local_model(&r.model) {
                let (service,info)=mac_service_info(&n.name)?;
                match mac_config_mode(&info){
                    "manual"=>None,
                    "dhcp" if plain_dhcp(&info)=>{preflight_for(&all,&n.name,manual_ip(local))?;if n.addresses.iter().any(|a|a.ip==manual_ip(local))||n.addresses.len()>1{return Err(err("기존 DHCP 주소 또는 추가 IPv4 주소를 안전하게 보존할 수 없습니다. 수동 IP로 설정하세요."));}Some(service)},
                    _=>return Err(err("IPv4 설정 또는 DHCP Client ID를 안전하게 복원할 수 없습니다. 수동 IP로 설정하세요.")),
                }
            }else{None};
            #[cfg(not(target_os="macos"))] let dhcp=None;
            let j=Journal{schema:2,request:r.clone(),name:n.name.clone(),original:n.addresses.clone(),failsafe,dhcp,boot_alias:false,stock_access:false};
            save(&j)?;
            let start=(||->Result<(),String>{
                #[cfg(target_os="macos")]
                {
                    if !failsafe {if let Some(service)=&j.dhcp{crate::mac_pilot_auth::begin_recovery_service(&n.name,&service.name)?;}else{crate::mac_pilot_auth::begin_recovery(&n.name)?;}}
                    else if crate::mac_pilot_auth::active(){crate::mac_pilot_auth::bind_service(&n.name,j.dhcp.as_ref().map_or("",|service|service.name.as_str()))?;}
                    switch_dhcp(&j,false)?;
                }
                Ok(())
            })();
            let changed=start.and_then(|_|alias(&n.name,true,local)).and_then(|_|{
                #[cfg(target_os="macos")]
                if failsafe && installer_engine::devices::is_q(&r.model) {return check_q_route(&j);}
                let all=nics()?;let n=selected(&all,r)?;if !local_alias_for(n,local)?||all.iter().filter(|x|x.name!=n.name).any(|x|x.addresses.iter().any(|a|overlaps(a,local)))||!route_ok(n,local,remote)?{return Err(err("임시 IP 또는 경로 검증 실패"));}Ok(())});
            if let Err(e)=changed{if restore().is_err(){return Err(format!("{e} 복구 기록을 유지했습니다. 기존 설정 복원을 실행하세요."));}return Err(e);}s.pending=true;
        },
        "probe"|"probe_wait"|"failsafe_probe"|"failsafe_verify"=>{
            let failsafe=matches!(op,"failsafe_probe"|"failsafe_verify");
            let (local,remote)=if failsafe {(FAILSAFE_LOCAL,BOOT)} else {(LOCAL,REMOTE)};
            let j=journal()?.ok_or("임시 IP를 먼저 적용하세요.")?;
            if j.stock_access||j.failsafe!=failsafe||j.request!=*r||j.name!=n.name||n.addresses.iter().filter(|a|a.ip!=local).any(|a|!original_safe_for(a,cfg!(target_os="macos"),local))||all.iter().filter(|x|x.name!=n.name).any(|x|x.addresses.iter().any(|a|overlaps(a,local))){return Err(err("복구 대상 주소 또는 어댑터가 변경되었습니다. Wi-Fi/VPN 등 충돌 연결을 확인하세요."));}
            if !local_alias_for(n,local)?{return Err(err("전원 재연결 후 임시 IP를 찾지 못했습니다. 기존 PC 설정 복원 후 임시 IP를 다시 적용하세요."));}
            s.peer_mac=peer(n,local,remote,matches!(op,"probe"|"failsafe_probe"),op=="failsafe_verify")?;
            if failsafe&&s.peer_mac.is_some(){s.boot_source=Some(local.to_string());}
        },
        #[cfg(target_os="macos")]
        "boot_prepare"=>{
            let mut j=journal()?.ok_or("부팅 확인용 복구 기록 없음")?;
            if j.failsafe||j.request!=*r||j.name!=n.name||!installer_engine::devices::local_model(&r.model){return Err(err("부팅 확인 세션 불일치"));}
            let sources:Vec<_>=n.addresses.iter().filter(|a|a.ip!=BOOT&&a.ip.octets()[..3]==BOOT.octets()[..3]&&contains(a,BOOT)).collect();
            if sources.len()>1{return Err(err("부팅 확인용 주소 충돌"));}
            if sources.is_empty(){
                preflight_for(&all,&n.name,FAILSAFE_LOCAL)?;
                if j.original.iter().any(|a|a.ip==FAILSAFE_LOCAL)||j.boot_alias{return Err(err("부팅 확인용 주소가 변경되었습니다."));}
                j.boot_alias=true;update_journal(&j)?;
                alias(&n.name,true,FAILSAFE_LOCAL)?;
            }
        },
        #[cfg(target_os="macos")]
        "stock_handoff"=>{
            let mut j=journal()?.ok_or("복원 확인 기록 없음")?;
            if j.failsafe||j.request!=*r||j.name!=n.name||!crate::stock_model(&r.model){return Err(err("복원 확인 세션 불일치"));}
            j.stock_access=true;update_journal(&j)?;
        },
        "boot"|"stock_boot"|"boot_pending"|"stock_pending"=>{
            let pending=matches!(op,"boot_pending"|"stock_pending");
            if pending {
                if !cfg!(target_os="macos")||!installer_engine::devices::local_model(&r.model){return Ok(s);}
                let j=journal()?.ok_or("부팅 확인 세션 없음")?;
                if j.failsafe||j.request!=*r||j.name!=n.name||j.stock_access!=(op=="stock_pending"){return Err(err("부팅 확인 세션 불일치"));}
            }else if s.pending{return Ok(s);}
            let target=if matches!(op,"stock_boot"|"stock_pending") {if !crate::stock_model(&r.model){return Err(err("지원하지 않는 복원 모델"));} REMOTE} else {BOOT};
            let sources:Vec<_>=n.addresses.iter().filter(|a|a.ip!=target&&contains(a,target)&&a.ip.octets()[..3]==target.octets()[..3]&&(!matches!(op,"stock_boot"|"stock_pending")||a.prefix==24)).collect();
            // The manual DHCP replacement has an additional .100 alias. Prefer the
            // fixed journaled source for stock while holding the original transaction.
            let sources:Vec<_>=if op=="stock_pending" {sources.into_iter().filter(|a|a.ip==LOCAL).collect()}else{sources};
            if sources.len()!=1||all.iter().filter(|x|x.name!=n.name).any(|x|x.addresses.iter().any(|a|overlaps(a,target))){return Ok(s);}
            let source=sources[0].ip;
            if matches!(op,"stock_boot"|"stock_pending") {
                if !route_ok(n,source,target)? {return Ok(s);}
                #[cfg(target_os="macos")]
                {
                    let output=command("/sbin/route",&["-n","get",&target.to_string()])?;
                    mac_failsafe_route_result(output.status.success(),std::str::from_utf8(&output.stdout).map_err(|_|err("제조사 경로 형식 오류"))?,std::str::from_utf8(&output.stderr).map_err(|_|err("제조사 경로 형식 오류"))?,&n.name)?;
                }
            }
            s.peer_mac=peer(n,source,target,false,false)?;if s.peer_mac.is_some(){s.boot_source=Some(source.to_string());}
        },
        _=>return Err(err("지원하지 않는 네트워크 작업")),
    } Ok(s)
}
#[cfg(test)]
mod tests {
    #[test] fn dhcp_mode_and_temporary_manual_match_are_exact(){
        assert!(plain_dhcp("DHCP Configuration\nIP address: 192.168.0.2\nClient ID: "));
        for info in ["DHCP Configuration\nClient ID: custom", "DHCP Configuration", "Manual Configuration\nClient ID:"]{assert!(!plain_dhcp(info));}
        let info="Manual Configuration\nIP address: 192.168.1.101\nSubnet mask: 255.255.255.0\nRouter: 0.0.0.0";
        assert!(temporary_manual(info,FAILSAFE_LOCAL));assert!(!temporary_manual(info,LOCAL));
        assert!(!temporary_manual(&info.replace("Router: 0.0.0.0","Router: 192.168.1.1"),FAILSAFE_LOCAL));
        assert!(!temporary_manual(&info.replace("255.255.255.0","255.255.0.0"),FAILSAFE_LOCAL));
    }

    use super::*;
    #[test] fn mac_adapters_and_addresses(){let ports=mac_ports("Hardware Port: Wi-Fi\nDevice: en0\nEthernet Address: 00:11:22:33:44:55\n\nHardware Port: USB 10/100/1000 LAN\nDevice: en5\nEthernet Address: 02:11:22:33:44:55\n");assert_eq!(ports,vec!["en5"]);let n=mac_ifconfig("en0: flags=1\n\tether 00:11:22:33:44:55\n\tinet 192.168.0.4 netmask 0xffffff00 broadcast 192.168.0.255\n\tstatus: active\nen5: flags=1\n\tether 02:11:22:33:44:55\n\tstatus: active\n",&ports,|s|if s=="en5"{5}else{1}).unwrap();assert!(!eligible(&n[0]));assert!(eligible(&n[1]));assert!(preflight(&n,"en5").is_err());}
    #[test] fn linux_physical_only(){let n=linux_ifconfig(r#"[{"ifname":"eth0","ifindex":2,"link_type":"ether","operstate":"UP","flags":["LOWER_UP"],"address":"02:11:22:33:44:55","addr_info":[{"family":"inet","local":"10.0.0.3","prefixlen":24}]},{"ifname":"wlan0","ifindex":3,"link_type":"ether","address":"02:11:22:33:44:56"}]"#,|s|s=="eth0").unwrap();assert!(eligible(&n[0]));assert!(!eligible(&n[1]));assert!(preflight(&n,"eth0").is_ok());}
    #[test] fn overlap_and_mac(){assert!(overlaps(&Address{ip:"192.168.2.1".parse().unwrap(),prefix:16},LOCAL));assert!(!overlaps(&Address{ip:"192.168.1.1".parse().unwrap(),prefix:24},LOCAL));assert_eq!(normalize_mac("2:1:2:3:4:5").as_deref(),Some("02-01-02-03-04-05"));assert!(normalize_mac("ff:ff:ff:ff:ff:ff").is_none());assert!(mask_prefix("0xff00ff00").is_none());assert!(!safe_name("en0;id"));}
    #[test] fn alias_removal_never_deletes_primary_or_unexpected_prefix(){
        let mut n=Nic{name:"en5".into(),index:5,mac:"02-11-22-33-44-55".into(),up:true,ethernet:true,addresses:vec![Address{ip:LOCAL,prefix:24}]};
        assert!(local_alias(&n).unwrap());assert!(removal_safe(&n,true));
        n.addresses.push(Address{ip:"192.168.0.7".parse().unwrap(),prefix:24});
        assert!(!removal_safe(&n,true));assert!(removal_safe(&n,false));
        n.addresses[0].prefix=16;assert!(local_alias(&n).is_err());
        n.addresses.remove(0);assert!(!local_alias(&n).unwrap());
        assert!(original_safe(&n.addresses[0],true));assert!(!original_safe(&n.addresses[0],false));
        assert!(!original_safe(&Address{ip:LOCAL,prefix:24},true));
    }
    #[test] fn selected_requires_all_identity_fields_and_eligible_ethernet() {
        let nic=Nic{name:"en5".into(),index:5,mac:"02-AB-22-33-44-55".into(),up:true,ethernet:true,addresses:vec![]};
        let guid=identity(nic.index,&nic.mac);
        let all=[nic];
        let request=|index:u32,guid:&str,mac:&str| -> Request {
            serde_json::from_value(serde_json::json!({"model":"iptime-ax3000sm","index":index,"guid":guid,"mac":mac})).unwrap()
        };
        let valid=request(5,&guid.to_ascii_uppercase(),"02-ab-22-33-44-55");
        assert!(valid.valid());
        assert_eq!(selected(&all,&valid).unwrap().name,"en5");
        assert!(selected(&all,&request(6,&guid,"02-ab-22-33-44-55")).is_err());
        assert!(selected(&all,&request(5,"00000000-0000-0000-0006-02ab22334455","02-ab-22-33-44-55")).is_err());
        assert!(selected(&all,&request(5,&guid,"02-ab-22-33-44-56")).is_err());
        let [mut nic]=all;
        nic.ethernet=false;
        assert!(selected(&[nic],&valid).is_err());
    }
    #[test] fn mac_recovery_alias_repair_only_when_missing_and_owned_by_session(){
        let nic=|name:&str,index:u32,addresses:Vec<Address>|Nic{name:name.into(),index,mac:"02-11-22-33-44-55".into(),up:true,ethernet:true,addresses};
        let original=Address{ip:"169.254.137.182".parse().unwrap(),prefix:16};
        let request:Request=serde_json::from_value(serde_json::json!({"model":"iptime-ax3000sm","index":5,"guid":identity(5,"02-11-22-33-44-55"),"mac":"02-11-22-33-44-55"})).unwrap();
        let mut j=Journal{schema:1,request:request.clone(),name:"en5".into(),original:vec![original.clone()],failsafe:false,dhcp:None,boot_alias:false,stock_access:false};
        let mut all=vec![nic("en5",5,vec![original])];
        assert_eq!(recovery_alias_missing(&all[0],&all,&j,&request),Ok(true));
        all[0].addresses.push(Address{ip:LOCAL,prefix:24});
        assert_eq!(recovery_alias_missing(&all[0],&all,&j,&request),Ok(false));
        all[0].addresses[1].prefix=16;
        assert!(recovery_alias_missing(&all[0],&all,&j,&request).is_err());
        all[0].addresses.pop();
        all.push(nic("en6",6,vec![Address{ip:"192.168.0.7".parse().unwrap(),prefix:24}]));
        assert!(recovery_alias_missing(&all[0],&all,&j,&request).is_err());
        all.pop();
        j.failsafe=true;
        assert!(recovery_alias_missing(&all[0],&all,&j,&request).is_err());
        j.failsafe=false;j.name="en6".into();
        assert!(recovery_alias_missing(&all[0],&all,&j,&request).is_err());
        j.name="en5".into();j.original.push(Address{ip:LOCAL,prefix:24});
        assert!(recovery_alias_missing(&all[0],&all,&j,&request).is_err());
    }
    #[test] fn mac_q_settles_only_pending_reads(){
        let mut waiting=0;
        let mut observations=[Ok(false),Ok(false),Ok(true)].into_iter();
        assert!(wait_for_mac_state(||observations.next().unwrap(),||waiting+=1,"timeout").is_ok());
        assert_eq!(waiting,2);
        assert_eq!(wait_for_mac_state(||Err("changed".into()),||panic!(),"timeout"),Err("changed".into()));
        let mut pauses=0;
        assert_eq!(wait_for_mac_state(||Ok(false),||pauses+=1,"timeout"),Err("timeout".into()));
        assert_eq!(pauses,19);
    }
    #[test] fn mac_failsafe_route_distinguishes_direct_gap_and_unsafe_paths(){
        use crate::network::{FAILSAFE_ROUTE_MISSING,FAILSAFE_ROUTE_GATEWAY};
        let direct="   route to: 192.168.1.1\n  interface: en7\n      flags: <UP,HOST,DONE,LLINFO,IFSCOPE,IFREF>\n";
        assert_eq!(mac_failsafe_route_result(true,direct,"","en7"),Ok(()));
        assert_eq!(mac_failsafe_route_result(true,&direct.replace("UP,HOST","UP,GATEWAY,HOST"),"","en7"),Err(err(FAILSAFE_ROUTE_GATEWAY)));
        assert_eq!(mac_failsafe_route_result(false,"","route: writing to routing socket: not in table","en7"),Err(err(FAILSAFE_ROUTE_MISSING)));
        assert_eq!(mac_failsafe_route_result(true,"","route: writing to routing socket: not in table","en7"),Err(err(FAILSAFE_ROUTE_MISSING)));
        assert_eq!(mac_failsafe_route_result(true,&direct.replace("UP,HOST","HOST"),"","en7"),Err(err(FAILSAFE_ROUTE_MISSING)));
        for invalid in [direct.replace("en7","en0"),direct.replace("en7","utun4"),direct.replace("UP,HOST","UP,REJECT,HOST"),direct.replace("UP,HOST","UP,BLACKHOLE,HOST"),direct.replace("flags:","unknown:"),format!("{direct}interface: en7\n"),format!("{direct}flags: <UP>\n")] {
            let e=mac_failsafe_route_result(true,&invalid,"","en7").unwrap_err();
            assert_ne!(e,FAILSAFE_ROUTE_MISSING);assert_ne!(e,FAILSAFE_ROUTE_GATEWAY);
        }
        assert!(mac_failsafe_route_result(false,"","permission denied","en7").is_err());
        assert_ne!(mac_failsafe_route_result(false,"","permission denied","en7").unwrap_err(),FAILSAFE_ROUTE_MISSING);
    }
    #[test] fn mac_network_service_mode_is_exact_and_never_guesses(){
        let order="(1) Ethernet\n(Hardware Port: Ethernet, Device: en5)\n(2) Wi-Fi\n(Hardware Port: Wi-Fi, Device: en0)";
        assert_eq!(mac_service_for_device(order,"en5").as_deref(),Some("Ethernet"));
        assert_eq!(mac_service_for_device(order,"en"),None);
        assert_eq!(mac_service_for_device(&format!("{order}\n(3) Other\n(Hardware Port: Ethernet, Device: en5)"),"en5"),None);
        assert_eq!(mac_config_mode("DHCP Configuration\nIP address: none"),"dhcp");
        assert_eq!(mac_config_mode("Manual Configuration\nIP address: 192.168.1.101"),"manual");
        assert_eq!(mac_config_mode("BOOTP Configuration"),"unknown");
    }
    #[test] fn mac_dhcp_lease_parser_only_reads_assigned_address(){
        assert_eq!(mac_lease_address("op = BOOTREPLY\nyiaddr = 192.168.1.100\nserver_identifier = 192.168.1.1"),Some(FAILSAFE_LOCAL));
        assert_eq!(mac_lease_address("server_identifier = 192.168.1.100"),None);
        assert_eq!(mac_lease_address("yiaddr = invalid"),None);
    }
    #[test] fn mac_failsafe_static_primary_address_does_not_conflict_with_alias(){
        let a=Address{ip:"192.168.1.101".parse().unwrap(),prefix:24};
        assert!(original_safe_for(&a,true,FAILSAFE_LOCAL));
        assert!(!original_safe_for(&a,false,FAILSAFE_LOCAL));
        assert!(!original_safe_for(&Address{ip:FAILSAFE_LOCAL,prefix:24},true,FAILSAFE_LOCAL));
    }
    #[test] fn scoped_dynamic_neighbor(){let s="? (192.168.0.1) at 2:11:22:33:44:55 on en5 ifscope [ethernet]";assert_eq!(mac_neighbor(s,"en5","192.168.0.1").unwrap().as_deref(),Some("02-11-22-33-44-55"));assert!(mac_neighbor(s,"en0","192.168.0.1").is_err());assert!(mac_neighbor(&format!("{s} permanent"),"en5","192.168.0.1").is_err());}
    #[test] fn mac_delete_scope_and_disappearance(){
        let target="192.168.0.1";
        for (suffix,expected) in [(" ifscope",vec!["-d",target,"ifscope","en5"]),("",vec!["-d",target])] {
            let line=format!("? ({target}) at 2:11:22:33:44:55 on en5{suffix} [ethernet]");
            for result in [Ok(()),Err(err(COMMAND_FAILED))] {
                let mut snapshots=vec![line.clone(),String::new()].into_iter();
                assert!(clear_mac_neighbor("en5",target,||Ok(snapshots.next().unwrap()),|args|{assert_eq!(args,expected.as_slice());result}).is_ok());
            }
            assert!(clear_mac_neighbor("en5",target,||Ok(line.clone()),|_|Ok(())).is_err());
            for auth in [AUTH_CANCELLED,AUTH_FAILED,AUTH_UNKNOWN] {
                let mut snapshots=vec![line.clone(),String::new()].into_iter();
                assert_eq!(clear_mac_neighbor("en5",target,||Ok(snapshots.next().unwrap()),|_|Err(err(auth))),Err(err(auth)));
            }
        }
        assert!(clear_mac_neighbor("en5",target,||Ok(String::new()),|_|panic!("no authorization needed")).is_ok());
    }
    #[test] fn mac_incomplete_neighbor_needs_no_authorization_and_can_reappear_after_delete(){
        let target="192.168.0.1";
        let incomplete="? (192.168.0.1) at (incomplete) on en5 ifscope [ethernet]";
        let resolved="? (192.168.0.1) at 2:11:22:33:44:55 on en5 ifscope [ethernet]";
        assert!(clear_mac_neighbor("en5",target,||Ok(incomplete.into()),|_|panic!("incomplete has no cached MAC")).is_ok());
        for result in [Ok(()),Err(err(COMMAND_FAILED))] {
            let mut snapshots=[resolved,incomplete].into_iter();
            assert!(clear_mac_neighbor("en5",target,||Ok(snapshots.next().unwrap().into()),|_|result).is_ok());
        }
        let mut snapshots=[resolved,incomplete].into_iter();
        assert_eq!(clear_mac_neighbor("en5",target,||Ok(snapshots.next().unwrap().into()),|_|Err(err(AUTH_CANCELLED))),Err(err(AUTH_CANCELLED)));
        assert!(mac_neighbor(incomplete,"en5",target).unwrap().is_none());
    }
    #[test] fn mac_rejects_unsafe_entries_and_lookup_failure(){
        let target="192.168.0.1";
        let line="? (192.168.0.1) at 2:11:22:33:44:55 on en5";
        for text in [line.replace("en5","en0"),format!("{line} permanent"),format!("{line} published"),format!("{line}\n{line} ifscope")] {
            assert!(clear_mac_neighbor("en5",target,||Ok(text.clone()),|_|panic!("unsafe deletion")).is_err());
        }
        assert!(mac_entry("? (192.168.0.1) at (incomplete) on en5 ifscope [ethernet]","en5",target).unwrap().unwrap().mac.is_none());
        let mut snapshots=vec![Ok(line.into()),Err(err(ARP_FAILED))].into_iter();
        assert!(clear_mac_neighbor("en5",target,||snapshots.next().unwrap(),|_|Err(err(COMMAND_FAILED))).is_err());
    }
    #[test] fn ping_distinguishes_no_reply_from_command_and_permission_errors(){
        assert_eq!(ping_result(Some(0),b"",true),Ok(true));
        assert_eq!(ping_result(Some(2),b"",true),Ok(false));
        assert_eq!(ping_result(Some(1),b"",false),Ok(false));
        assert_eq!(ping_result(Some(71),b"raw private error",true),Err(err(PROBE_PING_FAILED)));
        assert_eq!(ping_result(Some(2),b"ping: sendto: Operation not permitted",true),Err(err(PROBE_LOCAL_NETWORK_DENIED)));
        assert_eq!(ping_result(Some(1),b"Permission denied",false),Err(err(PROBE_LOCAL_NETWORK_DENIED)));
        assert_eq!(ping_result(None,b"",true),Err(err(PROBE_PING_FAILED)));
    }
    #[test] fn mac_lookup_distinguishes_missing_incomplete_and_conflicting_entries(){
        let target="192.168.0.1";
        let line="? (192.168.0.1) at 2:11:22:33:44:55 on en5 ifscope [ethernet]";
        assert_eq!(mac_neighbor("","en5",target),Ok(None));
        assert_eq!(mac_neighbor("? (192.168.0.1) at (incomplete) on en5 ifscope [ethernet]","en5",target),Ok(None));
        assert_eq!(mac_neighbor(&format!("{line}\n{line}"),"en5",target),Err(err(ARP_LOOKUP_FAILED)));
    }
    #[test] fn mac_authorization_result_is_redacted_and_distinct(){
        for (success,output,expected) in [(true,"SSHUB_EXIT_0",None),(true,"SSHUB_EXIT_1",Some(COMMAND_FAILED)),(true,"SSHUB_AUTH_CANCELLED",Some(AUTH_CANCELLED)),(true,"SSHUB_AUTH_FAILED",Some(AUTH_FAILED)),(false,"SSHUB_EXIT_0",Some(AUTH_UNKNOWN)),(true,"raw private data",Some(AUTH_UNKNOWN))] {
            assert_eq!(mac_auth_result(success,output).err().as_deref(),expected);
        }
    }

}
