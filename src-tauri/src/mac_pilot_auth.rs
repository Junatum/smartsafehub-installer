//! macOS journal-bound authorization sessions. Keep one AppleScript invocation alive
//! across the already journaled, fixed network operations; AppleScript normally
//! caches its authorization for five minutes within a single script invocation.
//! The GUI and the IPC file operations remain unprivileged. No router password,
//! arbitrary command string, or user-supplied command argument enters this worker.
use std::{cell::RefCell, fs, io::{Read, Write}, os::unix::fs::{DirBuilderExt, OpenOptionsExt}, path::PathBuf, process::{Child, Command, Stdio}, sync::Mutex, time::{Duration, Instant}};

const ERROR: &str = "macOS 관리자 권한 세션 결과를 확인하지 못했습니다.";
const AUTH_TIMEOUT: Duration = Duration::from_secs(120);
// Rotate only a known-idle worker before the finite AppleScript loop can end.
const RECOVERY_WORKER_AGE: Duration = Duration::from_secs(570);
const SCRIPT: &str = r#"on run argv
set workDir to item 1 of argv
set nic to quoted form of (item 2 of argv)
set dirArg to quoted form of workDir
set ownerPid to quoted form of (item 3 of argv)
set serviceName to quoted form of (item 4 of argv)
set seq to 1
repeat 1200 times
    set req to quoted form of (workDir & "/request-" & seq)
    set verb to do shell script "if ! /bin/kill -0 " & ownerPid & " 2>/dev/null || [ ! -d " & dirArg & " ]; then printf quit; elif [ -f " & req & " ]; then /bin/cat " & req & "; fi"
    if verb is "quit" then return
    if verb is not "" then
        if verb is "add" then
            set cmd to "/sbin/ifconfig " & nic & " inet 192.168.1.100 netmask 255.255.255.0 alias"
        else if verb is "remove" then
            set cmd to "/sbin/ifconfig " & nic & " inet 192.168.1.100 -alias"
        else if verb is "manual" then
            set cmd to "/usr/sbin/networksetup -setmanual " & serviceName & " 192.168.1.101 255.255.255.0 0.0.0.0"
        else if verb is "dhcp" then
            set cmd to "/usr/sbin/networksetup -setdhcp " & serviceName & " Empty"
        else if verb is "arp" then
            set cmd to "/usr/sbin/arp -d 192.168.1.1"
        else if verb is "arp-scoped" then
            set cmd to "/usr/sbin/arp -d 192.168.1.1 ifscope " & nic
        else
            return
        end if
        set cmd to cmd & " >/dev/null 2>&1; printf 'SSHUB_EXIT_%s' \"$?\""
        try
            set answer to do shell script cmd with administrator privileges
        on error number n
            if n is -128 then
                set answer to "SSHUB_AUTH_CANCELLED"
            else if n is -60005 then
                set answer to "SSHUB_AUTH_FAILED"
            else
                set answer to "SSHUB_AUTH_UNKNOWN"
            end if
        end try
        set tmp to quoted form of (workDir & "/reply-" & seq & ".tmp")
        set dest to quoted form of (workDir & "/reply-" & seq)
        -- File I/O is intentionally outside administrator privileges.
        do shell script "/usr/bin/printf '%s' " & quoted form of answer & " > " & tmp & " && /bin/mv " & tmp & " " & dest
        set seq to seq + 1
    end if
    delay 0.5
end repeat
end run"#;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Action { Add, Remove, Arp, ArpScoped, Manual, Dhcp, BootAdd, BootRemove }
impl Action {
    fn verb(self) -> &'static str { match self { Self::Add=>"add",Self::Remove=>"remove",Self::Arp=>"arp",Self::ArpScoped=>"arp-scoped",Self::Manual=>"manual",Self::Dhcp=>"dhcp",Self::BootAdd=>"boot-add",Self::BootRemove=>"boot-remove" } }
}
fn valid_interface(name: &str) -> bool {
    name.len()<16 && name.strip_prefix("en").is_some_and(|n|!n.is_empty() && n.bytes().all(|b|b.is_ascii_digit()))
}
fn action_for(exe: &str, args: &[&str], name: &str, recovery: bool) -> Option<Action> {
    if !valid_interface(name) {return None;}
    let (local,peer)=if recovery {("192.168.0.100","192.168.0.1")} else {("192.168.1.100","192.168.1.1")};
    match (exe,args) {
        ("/sbin/ifconfig",[n,"inet",ip,"netmask","255.255.255.0","alias"]) if *n==name && *ip==local => Some(Action::Add),
        ("/sbin/ifconfig",[n,"inet",ip,"-alias"]) if *n==name && *ip==local => Some(Action::Remove),
        ("/usr/sbin/arp",["-d",ip]) if *ip==peer => Some(Action::Arp),
        ("/usr/sbin/arp",["-d",ip,"ifscope",n]) if *ip==peer && *n==name => Some(Action::ArpScoped),
        _=>None,
    }
}
fn action(exe: &str, args: &[&str], name: &str) -> Option<Action> {action_for(exe,args,name,false)}
// Only the two compiled-in addresses differ. No caller-supplied script or address.
fn recovery_script()->String {SCRIPT.replace("192.168.1.100","192.168.0.100").replace("192.168.1.1","192.168.0.1")
    .replace("else if verb is \"arp\" then",r#"else if verb is "boot-add" then
            set cmd to "/sbin/ifconfig " & nic & " inet 192.168.1.100 netmask 255.255.255.0 alias"
        else if verb is "boot-remove" then
            set cmd to "/sbin/ifconfig " & nic & " inet 192.168.1.100 -alias"
        else if verb is "arp" then"#)}
fn service_action(exe:&str,args:&[&str],service:&str,recovery:bool)->Option<Action>{
    if service.is_empty(){return None;}
    let ip=if recovery{"192.168.0.101"}else{"192.168.1.101"};
    match (exe,args){
        ("/usr/sbin/networksetup",["-setmanual",name,address,"255.255.255.0","0.0.0.0"]) if *name==service && *address==ip=>Some(Action::Manual),
        ("/usr/sbin/networksetup",["-setdhcp",name,"Empty"]) if *name==service=>Some(Action::Dhcp),
        _=>None,
    }
}
fn boot_action(exe:&str,args:&[&str],name:&str)->Option<Action>{
    if !valid_interface(name){return None;}
    match (exe,args){
        ("/sbin/ifconfig",[n,"inet","192.168.1.100","netmask","255.255.255.0","alias"]) if *n==name=>Some(Action::BootAdd),
        ("/sbin/ifconfig",[n,"inet","192.168.1.100","-alias"]) if *n==name=>Some(Action::BootRemove),
        _=>None,
    }
}

struct Broker { dir: PathBuf, child: Option<Child>, name: String, seq: u32, in_flight: bool, started: Instant }
impl Broker {
    fn new(name: &str) -> Result<Self,String> {Self::start(name,SCRIPT)}
    // The production caller always supplies the compiled-in script. Tests can
    // substitute a nonprivileged reply at the authorization boundary.
    fn start(name: &str, script: &str) -> Result<Self,String> {Self::start_service(name,script,"")}
    fn start_service(name: &str, script: &str, service:&str) -> Result<Self,String> {
        if !valid_interface(name) {return Err(ERROR.into());}
        let mut random=[0u8;16]; getrandom::fill(&mut random).map_err(|_|ERROR.to_string())?;
        let suffix=random.iter().map(|b|format!("{b:02x}")).collect::<Vec<_>>().join("");
        let dir=std::env::temp_dir().join(format!("ssh-pilot-auth-{suffix}"));
        fs::DirBuilder::new().mode(0o700).create(&dir).map_err(|_|ERROR.to_string())?;
        let child=Command::new("/usr/bin/osascript").args(["-e",script,"--"]).arg(&dir).arg(name).arg(std::process::id().to_string()).arg(service)
            .stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null())
            .env("LC_ALL","C").env_remove("LD_PRELOAD").env_remove("DYLD_INSERT_LIBRARIES").spawn();
        match child {
            Ok(child)=>Ok(Self{dir,child:Some(child),name:name.into(),seq:1,in_flight:false,started:Instant::now()}),
            Err(_)=>{let _=fs::remove_dir(&dir);Err(ERROR.into())}
        }
    }
    fn recovery_reusable(&mut self)->Result<bool,String>{
        if self.in_flight {return Err(ERROR.into());}
        Ok(self.started.elapsed()<RECOVERY_WORKER_AGE && self.child.as_mut().ok_or(ERROR)?.try_wait().map_err(|_|ERROR.to_string())?.is_none())
    }
    fn call(&mut self, action: Action) -> Result<String,String> {
        if self.in_flight {return Err(ERROR.into());}
        // Publish only a fixed verb, atomically, after the caller has persisted
        // authorization-in-flight. Never retry an ambiguous command.
        self.in_flight=true;
        let request=self.dir.join(format!("request-{}",self.seq));
        let tmp=request.with_extension("tmp");
        fs::OpenOptions::new().write(true).create_new(true).mode(0o600).open(&tmp)
            .and_then(|mut f|f.write_all(action.verb().as_bytes())).and_then(|_|fs::rename(&tmp,&request)).map_err(|_|ERROR.to_string())?;
        let reply=self.dir.join(format!("reply-{}",self.seq));
        let deadline=Instant::now()+AUTH_TIMEOUT;
        loop {
            match fs::File::open(&reply) {
                Ok(file)=>{
                    let mut value=String::new();
                    file.take(65).read_to_string(&mut value).map_err(|_|ERROR.to_string())?;
                    if !valid_reply(&value) {return Err(ERROR.into());}
                    self.seq+=1;
                    self.in_flight=false;
                    return Ok(value);
                }
                Err(e) if e.kind()==std::io::ErrorKind::NotFound=>{},
                Err(_)=>return Err(ERROR.into()),
            }
            if self.child.as_mut().ok_or(ERROR)?.try_wait().map_err(|_|ERROR.to_string())?.is_some() || Instant::now()>=deadline {return Err(ERROR.into());}
            std::thread::sleep(Duration::from_millis(100));
        }
    }
}
fn valid_reply(value: &str) -> bool {
    matches!(value,"SSHUB_AUTH_CANCELLED"|"SSHUB_AUTH_FAILED"|"SSHUB_AUTH_UNKNOWN") || value.strip_prefix("SSHUB_EXIT_").is_some_and(|v|v.parse::<u8>().is_ok_and(|n|n.to_string()==v))
}
impl Drop for Broker {
    fn drop(&mut self) {
        // Revokes future requests. If a command/prompt is still outstanding,
        // do not claim it was cancelled: the existing marker stays on disk.
        let _=fs::remove_dir_all(&self.dir);
        if let Some(mut child)=self.child.take() {
            if !self.in_flight {let _=child.kill();let _=child.wait();}
            else {let _=std::thread::spawn(move || {let _=child.wait();});}
        }
    }
}

#[derive(Default)]
struct Scope { broker: Option<Broker>, service:String, added:bool }
thread_local! { static SESSION: RefCell<Option<Scope>> = const { RefCell::new(None) }; }
struct SessionGuard;
impl Drop for SessionGuard {fn drop(&mut self) {SESSION.with(|slot| {slot.borrow_mut().take();});}}
pub fn scoped<T>(work: impl FnOnce()->Result<T,String>) -> Result<T,String> {
    SESSION.with(|slot| {
        let mut slot=slot.borrow_mut();
        if slot.is_some() {return Err(ERROR.to_string());}
        *slot=Some(Scope::default());
        Ok(())
    })?;
    let _guard=SessionGuard;
    work()
}
pub fn bind_service(name:&str,service:&str)->Result<(),String>{
    SESSION.with(|slot|{let mut slot=slot.borrow_mut();let scope=slot.as_mut().ok_or(ERROR)?;if scope.broker.is_some(){return Err(ERROR.into());}scope.service=service.into();scope.broker=Some(Broker::start_service(name,SCRIPT,service)?);Ok(())})
}
pub fn active()->bool {SESSION.with(|slot|slot.borrow().is_some())}
// Caller holds OPERATION and the durable per-command authorization marker.
pub fn run(exe:&str,args:&[&str])->Result<String,String> {
    SESSION.with(|slot| {
        let mut slot=slot.borrow_mut();let scope=slot.as_mut().ok_or(ERROR)?;
        if scope.broker.is_none() {
            let name=if exe=="/usr/sbin/networksetup" {return Err(ERROR.into());}else{args.first().copied().ok_or(ERROR)?};
            if action(exe,args,name)!=Some(Action::Add) {return Err(ERROR.into());}
            scope.broker=Some(Broker::new(name)?);
        }
        let broker=scope.broker.as_mut().ok_or(ERROR)?;
        let action=action(exe,args,&broker.name).or_else(||service_action(exe,args,&scope.service,false)).ok_or(ERROR)?;
        // Track alias addition independently of the worker sequence, which may
        // reset when a known-idle worker expires. Never replay an unknown result.
        if action==Action::Add && scope.added {return Err(ERROR.into());}
        if !broker.recovery_reusable()? {
            let name=broker.name.clone();
            drop(scope.broker.take());
            scope.broker=Some(Broker::start_service(&name,SCRIPT,&scope.service)?);
        }
        if action==Action::Add {scope.added=true;}
        scope.broker.as_mut().ok_or(ERROR)?.call(action)
    })
}

// Ordinary bootloader setup, discovery, transfer and restoration arrive on
// different spawn_blocking threads. The existing OPERATION lock serializes them;
// this process-wide slot is owned by one journaled adapter, not a thread or the UI.
struct RecoveryScope { name: String, broker: Option<Broker>, service:String }
static RECOVERY: Mutex<Option<RecoveryScope>> = Mutex::new(None);
pub fn begin_recovery(name:&str)->Result<(),String>{begin_recovery_service(name,"")}
pub fn begin_recovery_service(name:&str,service:&str)->Result<(),String>{
    if !valid_interface(name) {return Err(ERROR.into());}
    let mut slot=RECOVERY.lock().map_err(|_|ERROR.to_string())?;
    if slot.is_some() {return Err(ERROR.into());}
    *slot=Some(RecoveryScope{name:name.into(),broker:None,service:service.into()});
    Ok(())
}
pub fn recovery_active()->Result<bool,String>{Ok(RECOVERY.lock().map_err(|_|ERROR.to_string())?.is_some())}
pub fn end_recovery(){
    // Drop also on failed restoration. Any in-flight command retains its marker.
    let mut slot=RECOVERY.lock().unwrap_or_else(|e|e.into_inner());
    drop(slot.take());
}
pub fn run_recovery(exe:&str,args:&[&str],journal_name:&str)->Result<String,String>{
    let mut slot=RECOVERY.lock().map_err(|_|ERROR.to_string())?;
    let scope=slot.as_mut().ok_or(ERROR)?;
    if scope.name!=journal_name {return Err(ERROR.into());}
    let action=action_for(exe,args,&scope.name,true).or_else(||boot_action(exe,args,&scope.name)).or_else(||service_action(exe,args,&scope.service,true)).ok_or(ERROR)?;
    // A missing alias may be re-added only by the existing validated probe path.
    // Replacing an idle, expired worker may require fresh macOS authentication;
    // a command with an unknown result is NEVER replayed.
    if let Some(broker)=scope.broker.as_mut(){
        if !broker.recovery_reusable()? {drop(scope.broker.take());}
    }
    if scope.broker.is_none(){scope.broker=Some(Broker::start_service(&scope.name,&recovery_script(),&scope.service)?);}
    let result=scope.broker.as_mut().ok_or(ERROR)?.call(action);
    match result {
        Ok(value) if value=="SSHUB_AUTH_UNKNOWN"=>{drop(scope.broker.take());Err(ERROR.into())},
        Ok(value) if matches!(value.as_str(),"SSHUB_AUTH_CANCELLED"|"SSHUB_AUTH_FAILED")=>{drop(scope.broker.take());Ok(value)},
        Err(e)=>{drop(scope.broker.take());Err(e)},
        other=>other,
    }
}

#[cfg(test)] mod tests {
    use super::*;
    #[test] fn service_and_boot_actions_are_fixed_and_bound(){
        let service="USB 10/100/1000 LAN";
        assert_eq!(service_action("/usr/sbin/networksetup",&["-setmanual",service,"192.168.1.101","255.255.255.0","0.0.0.0"],service,false),Some(Action::Manual));
        assert_eq!(service_action("/usr/sbin/networksetup",&["-setmanual",service,"192.168.0.101","255.255.255.0","0.0.0.0"],service,true),Some(Action::Manual));
        assert_eq!(service_action("/usr/sbin/networksetup",&["-setdhcp",service,"Empty"],service,true),Some(Action::Dhcp));
        for args in [&["-setdhcp","Wi-Fi","Empty"][..],&["-setdhcp",service,"other"][..],&["-setmanual",service,"192.168.2.101","255.255.255.0","0.0.0.0"][..],&["-setdnsservers",service,"1.1.1.1"][..]] {assert_eq!(service_action("/usr/sbin/networksetup",args,service,true),None);}
        assert_eq!(boot_action("/sbin/ifconfig",&["en5","inet","192.168.1.100","-alias"],"en5"),Some(Action::BootRemove));
        assert_eq!(boot_action("/sbin/ifconfig",&["en6","inet","192.168.1.100","-alias"],"en5"),None);
        assert!(recovery_script().contains("192.168.0.101 255.255.255.0 0.0.0.0"));
    }
    #[test] fn scope_allows_only_fixed_pilot_address_and_interface() {
        assert_eq!(action("/sbin/ifconfig",&["en5","inet","192.168.1.100","netmask","255.255.255.0","alias"],"en5"),Some(Action::Add));
        assert_eq!(action("/sbin/ifconfig",&["en5","inet","192.168.1.100","-alias"],"en5"),Some(Action::Remove));
        assert_eq!(action("/usr/sbin/arp",&["-d","192.168.1.1"],"en5"),Some(Action::Arp));
        assert_eq!(action("/usr/sbin/arp",&["-d","192.168.1.1","ifscope","en5"],"en5"),Some(Action::ArpScoped));
        for args in [&["en6","inet","192.168.1.100","-alias"][..],&["en5","inet","192.168.0.100","-alias"][..],&["en5","down"][..]] {assert_eq!(action("/sbin/ifconfig",args,"en5"),None);}
        assert_eq!(action("/usr/sbin/arp",&["-d","192.168.1.1","ifscope","en6"],"en5"),None);
        assert_eq!(action("/bin/sh",&["-c","id"],"en5"),None);
        assert!(!valid_interface("en5;id"));
    }
    #[test] fn recovery_actions_are_bound_to_one_bootloader_network() {
        let check=|exe:&str,args:&[&str]|action_for(exe,args,"en5",true);
        assert_eq!(check("/sbin/ifconfig",&["en5","inet","192.168.0.100","netmask","255.255.255.0","alias"]),Some(Action::Add));
        assert_eq!(check("/sbin/ifconfig",&["en5","inet","192.168.0.100","-alias"]),Some(Action::Remove));
        assert_eq!(check("/usr/sbin/arp",&["-d","192.168.0.1"]),Some(Action::Arp));
        assert_eq!(check("/usr/sbin/arp",&["-d","192.168.0.1","ifscope","en5"]),Some(Action::ArpScoped));
        for args in [&["en6","inet","192.168.0.100","-alias"][..],&["en5","inet","192.168.1.100","-alias"][..],&["en5","down"][..]] {assert_eq!(check("/sbin/ifconfig",args),None);}
        assert_eq!(check("/usr/sbin/arp",&["-d","192.168.0.1","ifscope","en6"]),None);
        assert_eq!(check("/usr/sbin/arp",&["-d","192.168.1.1"]),None);
        assert_eq!(check("/bin/sh",&["-c","id"]),None);
        let script=recovery_script();
        assert!(script.contains("boot-add"));
        assert!(script.contains("192.168.0.100 netmask 255.255.255.0 alias"));
        assert!(script.contains("arp -d 192.168.0.1 ifscope"));
    }
    #[test] fn recovery_scope_reuses_worker_across_blocking_threads() {
        struct Cleanup;
        impl Drop for Cleanup {fn drop(&mut self){end_recovery();}}
        begin_recovery("en5").unwrap();
        let _cleanup=Cleanup;
        assert!(begin_recovery("en6").is_err());
        let script=recovery_script();
        let mock=script.replace("set answer to do shell script cmd with administrator privileges", "set answer to \"SSHUB_EXIT_0\"");
        let broker=Broker::start("en5",&mock).unwrap();
        let compiled=Command::new("/usr/bin/osacompile").arg("-o").arg(broker.dir.join("check.scpt")).args(["-e",&script]).output().unwrap();
        assert!(compiled.status.success(),"AppleScript compilation failed: {}",String::from_utf8_lossy(&compiled.stderr));
        let pid=broker.child.as_ref().unwrap().id();
        let dir=broker.dir.clone();
        RECOVERY.lock().unwrap().as_mut().unwrap().broker=Some(broker);
        assert!(run_recovery("/sbin/ifconfig",&["en6","inet","192.168.0.100","-alias"],"en6").is_err());
        for (exe,args) in [
            ("/sbin/ifconfig",&["en5","inet","192.168.0.100","netmask","255.255.255.0","alias"][..]),
            ("/sbin/ifconfig",&["en5","inet","192.168.0.100","netmask","255.255.255.0","alias"][..]),
            ("/usr/sbin/arp",&["-d","192.168.0.1","ifscope","en5"][..]),
            ("/usr/sbin/arp",&["-d","192.168.0.1"][..]),
            ("/sbin/ifconfig",&["en5","inet","192.168.0.100","-alias"][..]),
        ] {
            let result=std::thread::spawn(move ||run_recovery(exe,args,"en5")).join().unwrap().unwrap();
            assert_eq!(result,"SSHUB_EXIT_0");
            assert_eq!(RECOVERY.lock().unwrap().as_ref().unwrap().broker.as_ref().unwrap().child.as_ref().unwrap().id(),pid);
        }
        assert_eq!(RECOVERY.lock().unwrap().as_ref().unwrap().broker.as_ref().unwrap().seq,6);
        end_recovery();
        assert!(!recovery_active().unwrap());
        assert!(!dir.exists());
        assert!(run_recovery("/usr/sbin/arp",&["-d","192.168.0.1"],"en5").is_err());
    }
    #[test] fn recovery_worker_is_not_reusable_after_expiration_or_ambiguous_request() {
        let mut broker=Broker::start("en5","on run argv\ndelay 30\nend run").unwrap();
        broker.started=Instant::now()-RECOVERY_WORKER_AGE;
        assert!(!broker.recovery_reusable().unwrap());
        broker.in_flight=true;
        assert!(broker.recovery_reusable().is_err());
        // No command was sent in this test; allow Drop to terminate the mock.
        broker.in_flight=false;
    }
    #[test] fn scope_clears_on_error_and_rejects_nested_session() {
        assert!(!active());
        let result:Result<(),String>=scoped(|| {assert!(active());assert!(scoped(||Ok(())).is_err());Err("test".into())});
        assert!(result.is_err());assert!(!active());
    }
    #[test] fn failsafe_scope_reuses_bound_worker_and_rejects_second_add() {
        let mock=SCRIPT.replace("set answer to do shell script cmd with administrator privileges", "set answer to \"SSHUB_EXIT_0\"");
        scoped(||{
            let broker=Broker::start_service("en5",&mock,"USB LAN")?;
            let pid=broker.child.as_ref().unwrap().id();
            SESSION.with(|slot|{
                let mut slot=slot.borrow_mut();
                let scope=slot.as_mut().unwrap();
                scope.service="USB LAN".into();
                scope.broker=Some(broker);
            });
            assert_eq!(run("/usr/sbin/networksetup",&["-setmanual","USB LAN","192.168.1.101","255.255.255.0","0.0.0.0"])? ,"SSHUB_EXIT_0");
            let add=["en5","inet","192.168.1.100","netmask","255.255.255.0","alias"];
            assert_eq!(run("/sbin/ifconfig",&add)?,"SSHUB_EXIT_0");
            assert!(run("/sbin/ifconfig",&add).is_err());
            assert!(run("/usr/sbin/networksetup",&["-setdhcp","Wi-Fi","Empty"]).is_err());
            assert_eq!(run("/sbin/ifconfig",&["en5","inet","192.168.1.100","-alias"])?,"SSHUB_EXIT_0");
            assert_eq!(run("/usr/sbin/networksetup",&["-setdhcp","USB LAN","Empty"])?,"SSHUB_EXIT_0");
            SESSION.with(|slot|{
                let slot=slot.borrow();let broker=slot.as_ref().unwrap().broker.as_ref().unwrap();
                assert_eq!(broker.child.as_ref().unwrap().id(),pid);assert_eq!(broker.seq,5);
            });
            Ok(())
        }).unwrap();
        assert!(!active());
    }
    #[test] fn applescript_compiles_and_reuses_one_worker_without_network_changes() {
        let mock=SCRIPT.replace("set answer to do shell script cmd with administrator privileges", "set answer to \"SSHUB_EXIT_0\"");
        assert!(!mock.contains("with administrator privileges"));
        let mut broker=Broker::start("en5",&mock).unwrap();
        let compiled=Command::new("/usr/bin/osacompile").arg("-o").arg(broker.dir.join("check.scpt")).args(["-e",SCRIPT]).output().unwrap();
        assert!(compiled.status.success(),"AppleScript compilation failed: {}",String::from_utf8_lossy(&compiled.stderr));
        let pid=broker.child.as_ref().unwrap().id();
        for action in [Action::Add,Action::ArpScoped,Action::Remove] {
            assert_eq!(broker.call(action).unwrap(),"SSHUB_EXIT_0");
            assert_eq!(broker.child.as_ref().unwrap().id(),pid);
        }
        assert_eq!(broker.seq,4);
        let dir=broker.dir.clone();
        drop(broker);
        assert!(!dir.exists());
    }
    #[test] fn exited_worker_leaves_command_unconfirmed() {
        let mut broker=Broker::start("en5","on run argv\nreturn\nend run").unwrap();
        assert!(broker.call(Action::Add).is_err());
        assert!(broker.in_flight);
        assert!(broker.call(Action::Remove).is_err());
    }
    #[test] fn replies_are_exact_and_bounded() {
        for v in ["SSHUB_EXIT_0","SSHUB_EXIT_255","SSHUB_AUTH_CANCELLED","SSHUB_AUTH_FAILED","SSHUB_AUTH_UNKNOWN"] {assert!(valid_reply(v));}
        for v in ["SSHUB_EXIT_256","SSHUB_EXIT_00","SSHUB_EXIT_0\n","SSHUB_EXIT_0 extra","arbitrary output"] {assert!(!valid_reply(v));}
    }
}
