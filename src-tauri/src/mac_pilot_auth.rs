//! macOS task authorization. One administrator prompt starts a small root helper
//! that serves the already journaled, fixed network operations until the task ends.
//! The helper accepts fixed verbs only. The network interface, network service and
//! owner process are bound when it starts. It ends when the owner process or the
//! private request directory disappears, and after one hour at the latest.
//! The GUI remains unprivileged. No password, arbitrary command string, or
//! caller-supplied command argument enters the helper.
use std::{cell::RefCell, fs, io::{Read, Write}, os::unix::fs::{DirBuilderExt, OpenOptionsExt}, path::PathBuf, process::{Child, Command, Stdio}, sync::Mutex, time::{Duration, Instant}};

const ERROR: &str = "macOS 관리자 권한 세션 결과를 확인하지 못했습니다.";
const AUTH_TIMEOUT: Duration = Duration::from_secs(120);
// Replace a known-idle helper before its own one-hour limit can end it.
const WORKER_AGE: Duration = Duration::from_secs(3300);
// Root-owned parent. Root must never write replies into a user-writable directory,
// where another process of the same user could redirect them with a link.
const REPLY_ROOT: &str = "/private/var/run";
const HELPER: &str = r#"umask 022
work=$1 nic=$2 owner=$3 service=$4 out=$5
[ -d "$work" ] || exit 0
/bin/mkdir -m 755 "$out" || exit 0
trap '/bin/rm -rf "$out"' EXIT
trap 'exit 0' HUP INT TERM
seq=1
ticks=0
while [ "$ticks" -lt 12000 ] && [ -d "$work" ] && /bin/kill -0 "$owner" 2>/dev/null; do
  req="$work/request-$seq"
  if [ -f "$req" ] && [ ! -L "$req" ]; then
    verb=$(/usr/bin/head -c 16 "$req" 2>/dev/null)
    case "$verb" in
      router-add) set -- /sbin/ifconfig "$nic" inet 192.168.1.100 netmask 255.255.255.0 alias ;;
      router-remove) set -- /sbin/ifconfig "$nic" inet 192.168.1.100 -alias ;;
      router-manual) set -- /usr/sbin/networksetup -setmanual "$service" 192.168.1.101 255.255.255.0 0.0.0.0 ;;
      router-arp) set -- /usr/sbin/arp -d 192.168.1.1 ;;
      router-arp-nic) set -- /usr/sbin/arp -d 192.168.1.1 ifscope "$nic" ;;
      boot-add) set -- /sbin/ifconfig "$nic" inet 192.168.0.100 netmask 255.255.255.0 alias ;;
      boot-remove) set -- /sbin/ifconfig "$nic" inet 192.168.0.100 -alias ;;
      boot-manual) set -- /usr/sbin/networksetup -setmanual "$service" 192.168.0.101 255.255.255.0 0.0.0.0 ;;
      boot-arp) set -- /usr/sbin/arp -d 192.168.0.1 ;;
      boot-arp-nic) set -- /usr/sbin/arp -d 192.168.0.1 ifscope "$nic" ;;
      dhcp) set -- /usr/sbin/networksetup -setdhcp "$service" Empty ;;
      *) exit 0 ;;
    esac
    case "$verb" in *-manual|dhcp) [ -n "$service" ] || exit 0 ;; esac
    "$@" >/dev/null 2>&1
    printf 'SSHUB_EXIT_%s' "$?" > "$out/reply-$seq.tmp" && /bin/mv "$out/reply-$seq.tmp" "$out/reply-$seq" || exit 0
    seq=$((seq+1))
  fi
  ticks=$((ticks+1))
  /bin/sleep 0.3
done"#;
// Prefix the fixed helper with its quoted arguments. A failed or cancelled prompt
// is reported by an unprivileged step; the helper itself never ran in that case.
const SCRIPT: &str = r#"on run argv
set args to ""
repeat with a in (items 2 thru 6 of argv)
set args to args & " " & quoted form of (contents of a)
end repeat
set cmd to "set --" & args & linefeed & (item 1 of argv)
set failure to ""
try
do shell script cmd with administrator privileges
on error number n
if n is -128 then
set failure to "SSHUB_AUTH_CANCELLED"
else if n is -60005 then
set failure to "SSHUB_AUTH_FAILED"
else
set failure to "SSHUB_AUTH_UNKNOWN"
end if
end try
if failure is not "" then
set dest to item 2 of argv & "/auth"
do shell script "/usr/bin/printf '%s' " & quoted form of failure & " > " & quoted form of (dest & ".tmp") & " && /bin/mv " & quoted form of (dest & ".tmp") & " " & quoted form of dest
end if
end run"#;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Action { RouterAdd, RouterRemove, RouterManual, RouterArp, RouterArpNic, BootAdd, BootRemove, BootManual, BootArp, BootArpNic, Dhcp }
impl Action {
    fn verb(self) -> &'static str { match self {
        Self::RouterAdd=>"router-add",Self::RouterRemove=>"router-remove",Self::RouterManual=>"router-manual",Self::RouterArp=>"router-arp",Self::RouterArpNic=>"router-arp-nic",
        Self::BootAdd=>"boot-add",Self::BootRemove=>"boot-remove",Self::BootManual=>"boot-manual",Self::BootArp=>"boot-arp",Self::BootArpNic=>"boot-arp-nic",Self::Dhcp=>"dhcp",
    } }
}
fn valid_interface(name: &str) -> bool {
    name.len()<16 && name.strip_prefix("en").is_some_and(|n|!n.is_empty() && n.bytes().all(|b|b.is_ascii_digit()))
}
// Map the complete expected command to one verb. The router network (192.168.1.x)
// serves Failsafe and the boot check; the bootloader network is 192.168.0.x.
fn action(exe: &str, args: &[&str], name: &str, service: &str) -> Option<Action> {
    if !valid_interface(name) {return None;}
    match (exe,args) {
        ("/sbin/ifconfig",[n,"inet",ip,"netmask","255.255.255.0","alias"]) if *n==name => match *ip {"192.168.1.100"=>Some(Action::RouterAdd),"192.168.0.100"=>Some(Action::BootAdd),_=>None},
        ("/sbin/ifconfig",[n,"inet",ip,"-alias"]) if *n==name => match *ip {"192.168.1.100"=>Some(Action::RouterRemove),"192.168.0.100"=>Some(Action::BootRemove),_=>None},
        ("/usr/sbin/arp",["-d",ip]) => match *ip {"192.168.1.1"=>Some(Action::RouterArp),"192.168.0.1"=>Some(Action::BootArp),_=>None},
        ("/usr/sbin/arp",["-d",ip,"ifscope",n]) if *n==name => match *ip {"192.168.1.1"=>Some(Action::RouterArpNic),"192.168.0.1"=>Some(Action::BootArpNic),_=>None},
        ("/usr/sbin/networksetup",["-setmanual",target,ip,"255.255.255.0","0.0.0.0"]) if !service.is_empty() && *target==service => match *ip {"192.168.1.101"=>Some(Action::RouterManual),"192.168.0.101"=>Some(Action::BootManual),_=>None},
        ("/usr/sbin/networksetup",["-setdhcp",target,"Empty"]) if !service.is_empty() && *target==service => Some(Action::Dhcp),
        _=>None,
    }
}
// A Failsafe transaction stays on the router network. A bootloader transaction may
// also use the router alias for the boot check, but never the other fixed address.
fn failsafe_action(exe:&str,args:&[&str],name:&str,service:&str)->Option<Action>{
    action(exe,args,name,service).filter(|a|matches!(a,Action::RouterAdd|Action::RouterRemove|Action::RouterManual|Action::RouterArp|Action::RouterArpNic|Action::Dhcp))
}
fn recovery_action(exe:&str,args:&[&str],name:&str,service:&str)->Option<Action>{
    action(exe,args,name,service).filter(|a|!matches!(a,Action::RouterManual|Action::RouterArp|Action::RouterArpNic))
}

struct Broker { dir: PathBuf, out: PathBuf, child: Option<Child>, name: String, service: String, seq: u32, in_flight: bool, started: Instant }
impl Broker {
    fn new(name: &str, service: &str) -> Result<Self,String> {Self::start(name,service,SCRIPT,HELPER,REPLY_ROOT.into())}
    // The production caller always supplies the compiled-in scripts and root-owned
    // parent. Tests substitute unprivileged ones that change nothing.
    fn start(name: &str, service: &str, script: &str, helper: &str, reply_root: PathBuf) -> Result<Self,String> {
        if !valid_interface(name) {return Err(ERROR.into());}
        let mut random=[0u8;16]; getrandom::fill(&mut random).map_err(|_|ERROR.to_string())?;
        let suffix=random.iter().map(|b|format!("{b:02x}")).collect::<Vec<_>>().join("");
        let dir=std::env::temp_dir().join(format!("ssh-pilot-auth-{suffix}"));
        let out=reply_root.join(format!("smartsafehub-installer-{suffix}"));
        fs::DirBuilder::new().mode(0o700).create(&dir).map_err(|_|ERROR.to_string())?;
        let child=Command::new("/usr/bin/osascript").args(["-e",script,"--",helper]).arg(&dir).arg(name).arg(std::process::id().to_string()).arg(service).arg(&out)
            .stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null())
            .env("LC_ALL","C").env_remove("LD_PRELOAD").env_remove("DYLD_INSERT_LIBRARIES").spawn();
        match child {
            Ok(child)=>Ok(Self{dir,out,child:Some(child),name:name.into(),service:service.into(),seq:1,in_flight:false,started:Instant::now()}),
            Err(_)=>{let _=fs::remove_dir(&dir);Err(ERROR.into())}
        }
    }
    fn reusable(&mut self)->Result<bool,String>{
        if self.in_flight {return Err(ERROR.into());}
        Ok(self.started.elapsed()<WORKER_AGE && self.child.as_mut().ok_or(ERROR)?.try_wait().map_err(|_|ERROR.to_string())?.is_none())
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
        let replies=[self.out.join(format!("reply-{}",self.seq)),self.dir.join("auth")];
        let deadline=Instant::now()+AUTH_TIMEOUT;
        loop {
            // Check the process first, so a reply written just before exit is still read.
            let ended=self.child.as_mut().ok_or(ERROR)?.try_wait().map_err(|_|ERROR.to_string())?.is_some();
            for reply in &replies {
                match fs::File::open(reply) {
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
            }
            if ended || Instant::now()>=deadline {return Err(ERROR.into());}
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

// One helper serves the whole task: router preparation, data deletion, the
// bootloader transaction and the final restoration. Only a scope below may send a
// verb, and every scope requires the operation lock and a saved journal.
static WORKER: Mutex<Option<Broker>> = Mutex::new(None);
fn call_worker(name:&str,service:&str,action:Action)->Result<String,String>{
    let mut slot=WORKER.lock().map_err(|_|ERROR.to_string())?;
    let usable=match slot.as_mut(){Some(w)=>w.name==name && w.service==service && w.reusable()?,None=>false};
    if !usable {drop(slot.take());*slot=Some(Broker::new(name,service)?);}
    let result=slot.as_mut().ok_or(ERROR)?.call(action);
    // Keep only a helper with a confirmed command result. A cancelled prompt, an
    // unknown result or a missing reply NEVER leads to a replay on the same helper.
    if !result.as_ref().is_ok_and(|v|v.starts_with("SSHUB_EXIT_")) {drop(slot.take());}
    result
}
/// End the task authorization. The caller holds the operation lock.
pub fn finish(){
    let mut slot=WORKER.lock().unwrap_or_else(|e|e.into_inner());
    drop(slot.take());
}

#[derive(Default)]
struct Scope { name:Option<String>, service:String, added:bool }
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
    if !valid_interface(name) {return Err(ERROR.into());}
    SESSION.with(|slot|{let mut slot=slot.borrow_mut();let scope=slot.as_mut().ok_or(ERROR)?;if scope.name.is_some(){return Err(ERROR.into());}scope.name=Some(name.into());scope.service=service.into();Ok(())})
}
pub fn active()->bool {SESSION.with(|slot|slot.borrow().is_some())}
// Caller holds OPERATION and the durable per-command authorization marker.
pub fn run(exe:&str,args:&[&str])->Result<String,String> {
    SESSION.with(|slot| {
        let mut slot=slot.borrow_mut();let scope=slot.as_mut().ok_or(ERROR)?;
        let name=scope.name.clone().ok_or(ERROR)?;
        let action=failsafe_action(exe,args,&name,&scope.service).ok_or(ERROR)?;
        // Track alias addition independently of the helper, which may be replaced
        // when a known-idle one expires. Never replay an unknown result.
        if action==Action::RouterAdd {
            if scope.added {return Err(ERROR.into());}
            scope.added=true;
        }
        call_worker(&name,&scope.service,action)
    })
}

// Ordinary bootloader setup, discovery, transfer and restoration arrive on
// different spawn_blocking threads. The existing OPERATION lock serializes them;
// this process-wide slot is owned by one journaled adapter, not a thread or the UI.
struct RecoveryScope { name: String, service:String }
static RECOVERY: Mutex<Option<RecoveryScope>> = Mutex::new(None);
pub fn begin_recovery(name:&str)->Result<(),String>{begin_recovery_service(name,"")}
pub fn begin_recovery_service(name:&str,service:&str)->Result<(),String>{
    if !valid_interface(name) {return Err(ERROR.into());}
    let mut slot=RECOVERY.lock().map_err(|_|ERROR.to_string())?;
    if slot.is_some() {return Err(ERROR.into());}
    *slot=Some(RecoveryScope{name:name.into(),service:service.into()});
    Ok(())
}
pub fn recovery_active()->Result<bool,String>{Ok(RECOVERY.lock().map_err(|_|ERROR.to_string())?.is_some())}
pub fn end_recovery(){
    // Drop also on failed restoration. Any in-flight command retains its marker.
    let mut slot=RECOVERY.lock().unwrap_or_else(|e|e.into_inner());
    drop(slot.take());
}
pub fn run_recovery(exe:&str,args:&[&str],journal_name:&str)->Result<String,String>{
    let slot=RECOVERY.lock().map_err(|_|ERROR.to_string())?;
    let scope=slot.as_ref().ok_or(ERROR)?;
    if scope.name!=journal_name {return Err(ERROR.into());}
    // A missing alias may be re-added only by the existing validated probe path.
    let action=recovery_action(exe,args,&scope.name,&scope.service).ok_or(ERROR)?;
    match call_worker(&scope.name,&scope.service,action)? {
        value if value=="SSHUB_AUTH_UNKNOWN"=>Err(ERROR.into()),
        value=>Ok(value),
    }
}

#[cfg(test)] mod tests {
    use super::*;
    // The worker slot is process-wide, so tests that use it run one at a time.
    static SERIAL: Mutex<()> = Mutex::new(());
    struct Cleanup;
    impl Drop for Cleanup {fn drop(&mut self){end_recovery();finish();}}
    const RUN: &str = "\"$@\" >/dev/null 2>&1";
    // Same scripts without administrator privileges. Commands are recorded, never run.
    fn mock(name:&str,service:&str)->Broker {
        let script=SCRIPT.replace(" with administrator privileges","");
        assert!(!script.contains("administrator"));
        assert_eq!(HELPER.matches(RUN).count(),1);
        let helper=HELPER.replace(RUN,"printf '%s\\n' \"$*\" >> \"$work/log\"");
        Broker::start(name,service,&script,&helper,std::env::temp_dir()).unwrap()
    }
    fn wait_until(mut done:impl FnMut()->bool)->bool {
        for _ in 0..100 {if done() {return true;} std::thread::sleep(Duration::from_millis(50));}
        done()
    }
    #[test] fn commands_are_fixed_and_bound_to_the_network() {
        let service="USB 10/100/1000 LAN";
        let manual=|ip:&'static str|["-setmanual",service,ip,"255.255.255.0","0.0.0.0"];
        let ns="/usr/sbin/networksetup";
        assert_eq!(failsafe_action(ns,&manual("192.168.1.101"),"en5",service),Some(Action::RouterManual));
        assert_eq!(failsafe_action(ns,&manual("192.168.0.101"),"en5",service),None);
        assert_eq!(recovery_action(ns,&manual("192.168.0.101"),"en5",service),Some(Action::BootManual));
        assert_eq!(recovery_action(ns,&manual("192.168.1.101"),"en5",service),None);
        for scope in [failsafe_action,recovery_action] {
            assert_eq!(scope(ns,&["-setdhcp",service,"Empty"],"en5",service),Some(Action::Dhcp));
            assert_eq!(scope(ns,&["-setdhcp","","Empty"],"en5",""),None);
            for args in [&["-setdhcp","Wi-Fi","Empty"][..],&["-setdhcp",service,"other"][..],&["-setmanual",service,"192.168.2.101","255.255.255.0","0.0.0.0"][..],&["-setdnsservers",service,"1.1.1.1"][..]] {assert_eq!(scope(ns,args,"en5",service),None);}
            for args in [&["en6","inet","192.168.1.100","-alias"][..],&["en6","inet","192.168.0.100","-alias"][..],&["en5","inet","192.168.2.100","-alias"][..],&["en5","down"][..]] {assert_eq!(scope("/sbin/ifconfig",args,"en5",service),None);}
            assert_eq!(scope("/bin/sh",&["-c","id"],"en5",service),None);
        }
        let add=|ip:&'static str|["en5","inet",ip,"netmask","255.255.255.0","alias"];
        assert_eq!(failsafe_action("/sbin/ifconfig",&add("192.168.1.100"),"en5",""),Some(Action::RouterAdd));
        assert_eq!(failsafe_action("/sbin/ifconfig",&add("192.168.0.100"),"en5",""),None);
        assert_eq!(failsafe_action("/usr/sbin/arp",&["-d","192.168.1.1","ifscope","en5"],"en5",""),Some(Action::RouterArpNic));
        assert_eq!(failsafe_action("/usr/sbin/arp",&["-d","192.168.1.1","ifscope","en6"],"en5",""),None);
        assert_eq!(failsafe_action("/usr/sbin/arp",&["-d","192.168.0.1"],"en5",""),None);
        assert_eq!(recovery_action("/sbin/ifconfig",&add("192.168.0.100"),"en5",""),Some(Action::BootAdd));
        assert_eq!(recovery_action("/sbin/ifconfig",&add("192.168.1.100"),"en5",""),Some(Action::RouterAdd));
        assert_eq!(recovery_action("/usr/sbin/arp",&["-d","192.168.0.1"],"en5",""),Some(Action::BootArp));
        assert_eq!(recovery_action("/usr/sbin/arp",&["-d","192.168.1.1"],"en5",""),None);
        assert!(!valid_interface("en5;id"));
    }
    #[test] fn helper_runs_the_exact_command_for_every_verb_once() {
        let service="USB LAN's \"$(id)\" `x`";
        let mut broker=mock("en5",service);
        let compiled=Command::new("/usr/bin/osacompile").arg("-o").arg(broker.dir.join("check.scpt")).args(["-e",SCRIPT]).output().unwrap();
        assert!(compiled.status.success(),"AppleScript compilation failed: {}",String::from_utf8_lossy(&compiled.stderr));
        let set=format!("/usr/sbin/networksetup -setmanual {service} 192.168");
        let expected=[
            (Action::RouterAdd,"/sbin/ifconfig en5 inet 192.168.1.100 netmask 255.255.255.0 alias".to_string()),
            (Action::RouterRemove,"/sbin/ifconfig en5 inet 192.168.1.100 -alias".into()),
            (Action::RouterManual,format!("{set}.1.101 255.255.255.0 0.0.0.0")),
            (Action::RouterArp,"/usr/sbin/arp -d 192.168.1.1".into()),
            (Action::RouterArpNic,"/usr/sbin/arp -d 192.168.1.1 ifscope en5".into()),
            (Action::BootAdd,"/sbin/ifconfig en5 inet 192.168.0.100 netmask 255.255.255.0 alias".into()),
            (Action::BootRemove,"/sbin/ifconfig en5 inet 192.168.0.100 -alias".into()),
            (Action::BootManual,format!("{set}.0.101 255.255.255.0 0.0.0.0")),
            (Action::BootArp,"/usr/sbin/arp -d 192.168.0.1".into()),
            (Action::BootArpNic,"/usr/sbin/arp -d 192.168.0.1 ifscope en5".into()),
            (Action::Dhcp,format!("/usr/sbin/networksetup -setdhcp {service} Empty")),
        ];
        let pid=broker.child.as_ref().unwrap().id();
        for (action,_) in &expected {assert_eq!(broker.call(*action).unwrap(),"SSHUB_EXIT_0");}
        assert_eq!(broker.child.as_ref().unwrap().id(),pid);
        let log=fs::read_to_string(broker.dir.join("log")).unwrap();
        assert_eq!(log.lines().collect::<Vec<_>>(),expected.iter().map(|(_,c)|c.as_str()).collect::<Vec<_>>());
        // Dropping the broker ends the helper, which then removes its own directory.
        let (dir,out)=(broker.dir.clone(),broker.out.clone());
        assert!(out.is_dir());
        drop(broker);
        assert!(!dir.exists());
        assert!(wait_until(||!out.exists()));
    }
    #[test] fn helper_stops_on_unknown_verbs_links_and_missing_service() {
        // Unknown verb and a service command without a bound service.
        for text in ["id","router-add; id","dhcp"] {
            let mut broker=mock("en5","");
            assert!(wait_until(||broker.out.is_dir()));
            fs::write(broker.dir.join("request-1"),text).unwrap();
            assert!(wait_until(||!broker.reusable().unwrap()),"{text}");
            assert!(!broker.dir.join("log").exists());
        }
        // A link is never read.
        let mut broker=mock("en5","");
        assert!(wait_until(||broker.out.is_dir()));
        fs::write(broker.dir.join("target"),"router-add").unwrap();
        std::os::unix::fs::symlink(broker.dir.join("target"),broker.dir.join("request-1")).unwrap();
        std::thread::sleep(Duration::from_millis(900));
        assert!(broker.reusable().unwrap());
        assert!(!broker.dir.join("log").exists());
    }
    #[test] fn helper_does_nothing_when_the_task_ended_before_approval() {
        let mut broker=mock("en5","");
        let _=fs::remove_dir_all(&broker.dir);
        assert!(wait_until(||!broker.reusable().unwrap()));
        assert!(wait_until(||!broker.out.exists()));
    }
    #[test] fn one_worker_serves_every_stage_until_the_task_ends() {
        let _serial=SERIAL.lock().unwrap_or_else(|e|e.into_inner());let _cleanup=Cleanup;
        let service="USB LAN";
        *WORKER.lock().unwrap()=Some(mock("en5",service));
        let state=||{let slot=WORKER.lock().unwrap();let w=slot.as_ref().unwrap();(w.child.as_ref().unwrap().id(),w.seq)};
        let pid=state().0;
        let manual=["-setmanual",service,"192.168.1.101","255.255.255.0","0.0.0.0"];
        let add=["en5","inet","192.168.1.100","netmask","255.255.255.0","alias"];
        // Router preparation and data deletion are two separate Failsafe scopes.
        for _ in 0..2 {
            scoped(||{
                bind_service("en5",service)?;
                assert!(bind_service("en5",service).is_err());
                assert_eq!(run("/usr/sbin/networksetup",&manual)?,"SSHUB_EXIT_0");
                assert_eq!(run("/sbin/ifconfig",&add)?,"SSHUB_EXIT_0");
                assert!(run("/sbin/ifconfig",&add).is_err());
                assert!(run("/usr/sbin/networksetup",&["-setdhcp","Wi-Fi","Empty"]).is_err());
                assert_eq!(run("/sbin/ifconfig",&["en5","inet","192.168.1.100","-alias"])?,"SSHUB_EXIT_0");
                assert_eq!(run("/usr/sbin/networksetup",&["-setdhcp",service,"Empty"])?,"SSHUB_EXIT_0");
                Ok(())
            }).unwrap();
            assert!(!active());
        }
        assert!(run("/sbin/ifconfig",&add).is_err());
        // The bootloader transaction runs on other threads.
        begin_recovery_service("en5",service).unwrap();
        assert!(begin_recovery("en6").is_err());
        assert!(run_recovery("/sbin/ifconfig",&["en6","inet","192.168.0.100","-alias"],"en6").is_err());
        for (exe,args) in [
            ("/usr/sbin/networksetup",&["-setmanual",service,"192.168.0.101","255.255.255.0","0.0.0.0"][..]),
            ("/sbin/ifconfig",&["en5","inet","192.168.0.100","netmask","255.255.255.0","alias"][..]),
            ("/usr/sbin/arp",&["-d","192.168.0.1","ifscope","en5"][..]),
            ("/sbin/ifconfig",&["en5","inet","192.168.0.100","-alias"][..]),
            ("/usr/sbin/networksetup",&["-setdhcp",service,"Empty"][..]),
        ] {assert_eq!(std::thread::scope(|t|t.spawn(||run_recovery(exe,args,"en5")).join().unwrap()).unwrap(),"SSHUB_EXIT_0");}
        assert_eq!(state(),(pid,14));
        end_recovery();
        assert!(run_recovery("/usr/sbin/arp",&["-d","192.168.0.1"],"en5").is_err());
        let dir=WORKER.lock().unwrap().as_ref().unwrap().dir.clone();
        finish();
        assert!(WORKER.lock().unwrap().is_none() && !dir.exists());
    }
    #[test] fn worker_is_not_reusable_after_expiration_or_ambiguous_request() {
        let mut broker=mock("en5","");
        assert!(broker.reusable().unwrap());
        broker.started=Instant::now()-WORKER_AGE;
        assert!(!broker.reusable().unwrap());
        broker.in_flight=true;
        assert!(broker.reusable().is_err());
        assert!(broker.call(Action::RouterAdd).is_err());
        // No command was sent in this test; allow Drop to terminate the mock.
        broker.in_flight=false;
        // The helper's own limit is longer than the replacement age.
        assert!(HELPER.contains("-lt 12000") && HELPER.contains("sleep 0.3") && WORKER_AGE.as_secs()<3600);
    }
    #[test] fn cancelled_or_unknown_result_ends_the_worker_without_replay() {
        let _serial=SERIAL.lock().unwrap_or_else(|e|e.into_inner());let _cleanup=Cleanup;
        let start=|script:&str|Broker::start("en5","",script,HELPER,std::env::temp_dir()).unwrap();
        for (code,answer) in [(-128,"SSHUB_AUTH_CANCELLED"),(-60005,"SSHUB_AUTH_FAILED"),(-50,"SSHUB_AUTH_UNKNOWN")] {
            let script=SCRIPT.replace("do shell script cmd with administrator privileges",&format!("error number {code}"));
            assert!(!script.contains("administrator"));
            *WORKER.lock().unwrap()=Some(start(&script));
            scoped(||{
                bind_service("en5","")?;
                assert_eq!(run("/sbin/ifconfig",&["en5","inet","192.168.1.100","netmask","255.255.255.0","alias"])?,answer);
                Ok(())
            }).unwrap();
            assert!(WORKER.lock().unwrap().is_none());
        }
        // A helper that ended without a reply leaves the command unconfirmed.
        *WORKER.lock().unwrap()=Some(start("on run argv\ndelay 1\nend run"));
        begin_recovery("en5").unwrap();
        assert!(run_recovery("/usr/sbin/arp",&["-d","192.168.0.1"],"en5").is_err());
        assert!(WORKER.lock().unwrap().is_none());
    }
    #[test] fn scope_clears_on_error_and_rejects_nested_session() {
        assert!(!active());
        let result:Result<(),String>=scoped(|| {assert!(active());assert!(scoped(||Ok(())).is_err());Err("test".into())});
        assert!(result.is_err());assert!(!active());
    }
    #[test] fn replies_are_exact_and_bounded() {
        for v in ["SSHUB_EXIT_0","SSHUB_EXIT_255","SSHUB_AUTH_CANCELLED","SSHUB_AUTH_FAILED","SSHUB_AUTH_UNKNOWN"] {assert!(valid_reply(v));}
        for v in ["SSHUB_EXIT_256","SSHUB_EXIT_00","SSHUB_EXIT_0\n","SSHUB_EXIT_0 extra","arbitrary output"] {assert!(!valid_reply(v));}
    }
}
