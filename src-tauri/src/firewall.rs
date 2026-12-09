//! Windows-only, transfer-scoped receive permission. No firewall profile changes.
use std::{io::{self, BufRead, BufReader}, net::{Ipv4Addr,UdpSocket}, os::windows::process::CommandExt,
    process::{Child, Command, Stdio}, sync::{atomic::{AtomicBool,Ordering},mpsc::{self,Receiver}}, time::{Duration,Instant}};
use crate::network::Request;
// Initial cleanup removes any orphan from a previous terminated worker. A failed
// cleanup is kept visible and blocks another transfer until explicitly resolved.
static DIRTY: AtomicBool = AtomicBool::new(true);
const LIMIT:Duration=Duration::from_secs(30);
const SCRIPT:&str=concat!(include_str!("windows/adapters.ps1"),"\n",include_str!("windows/firewall.ps1"));
const ERROR:&str="Windows 임시 방화벽 설정을 준비하거나 정리하지 못했습니다. 기존 설정 복원을 다시 실행하세요.";
pub fn pending()->bool {DIRTY.load(Ordering::SeqCst)}
struct Worker { child:Child, lines:Receiver<String> }
impl Worker {
    fn start(mode:&str, request:Option<(&Request,u16)>)->io::Result<Self>{
        let system=crate::ssh_client::windows_system_dir().map_err(io::Error::other)?;
        let exe=system.join("WindowsPowerShell/v1.0/powershell.exe");
        let mut cmd=Command::new(exe);
        cmd.args(["-NoLogo","-NoProfile","-NonInteractive","-Command",SCRIPT])
            .current_dir(&system).env("PATH",&system)
            .env("PSModulePath",system.join("WindowsPowerShell/v1.0/Modules"))
            .creation_flags(0x08000000).env("SSHUB_FW_MODE",mode)
            .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
        for key in ["SSHUB_FW_INDEX","SSHUB_FW_GUID","SSHUB_FW_MAC","SSHUB_FW_PORT","SSHUB_FW_PROGRAM"] {cmd.env_remove(key);}
        if let Some((r,port))=request {
            let (index,guid,mac)=r.firewall_identity();
            cmd.env("SSHUB_FW_INDEX",index.to_string()).env("SSHUB_FW_GUID",guid).env("SSHUB_FW_MAC",mac)
                .env("SSHUB_FW_PORT",port.to_string()).env("SSHUB_FW_PROGRAM",std::env::current_exe()?);
        }
        let mut child=cmd.spawn()?;
        let stdout=child.stdout.take().expect("piped firewall stdout");
        let (tx,lines)=mpsc::channel();
        std::thread::spawn(move||{
            for line in BufReader::new(stdout).lines(){
                match line {Ok(line)=>{if tx.send(line).is_err(){break;}},Err(_)=>break}
            }
        });
        Ok(Self{child,lines})
    }
    fn expect(&self, expected:&str)->io::Result<()> {
        if matches!(self.lines.recv_timeout(LIMIT),Ok(line) if line==expected) {Ok(())}
        else {Err(io::Error::new(io::ErrorKind::PermissionDenied,ERROR))}
    }
    fn finish(&mut self)->io::Result<()> {
        drop(self.child.stdin.take());
        self.expect("CLEAN")?;
        let start=Instant::now();
        loop {
            if let Some(status)=self.child.try_wait()? {return if status.success(){Ok(())}else{Err(io::Error::other(ERROR))};}
            if start.elapsed()>=LIMIT {return Err(io::Error::new(io::ErrorKind::TimedOut,ERROR));}
            std::thread::sleep(Duration::from_millis(25));
        }
    }
}
impl Drop for Worker {
    fn drop(&mut self){
        drop(self.child.stdin.take());
        if !matches!(self.child.try_wait(),Ok(Some(_))){let _=self.child.kill();let _=self.child.wait();}
    }
}
pub fn ensure_clean()->Result<(),String>{
    if !pending(){return Ok(());}
    let result=Worker::start("cleanup",None).and_then(|mut w|w.finish());
    if result.is_ok(){DIRTY.store(false,Ordering::SeqCst);Ok(())}else{Err(ERROR.into())}
}
pub struct Permit(Option<Worker>);
impl Permit {
    pub fn open(request:&Request,socket:&UdpSocket)->io::Result<Self>{
        let addr=socket.local_addr()?;
        if addr.ip()!=std::net::IpAddr::V4(Ipv4Addr::new(192,168,0,100))||addr.port()==0||!request.valid() {return Err(io::Error::new(io::ErrorKind::InvalidInput,ERROR));}
        DIRTY.store(true,Ordering::SeqCst);
        let mut worker=Worker::start("open",Some((request,addr.port())))?;
        if let Err(error)=worker.expect("READY") {
            // Close the pipe first; even failed creation may have created a rule.
            drop(worker.child.stdin.take());
            drop(worker);
            let _=ensure_clean();
            return Err(error);
        }
        Ok(Self(Some(worker)))
    }
    pub fn finish(mut self)->Result<(),String>{self.close()}
    fn close(&mut self)->Result<(),String>{
        if let Some(mut worker)=self.0.take(){
            let result=worker.finish();drop(worker);
            if result.is_ok(){DIRTY.store(false,Ordering::SeqCst);return Ok(());}
            return ensure_clean();
        }
        Ok(())
    }
}
impl Drop for Permit {fn drop(&mut self){let _=self.close();}}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn firewall_uses_complete_network_request_identity() {
        let request: Request = serde_json::from_value(serde_json::json!({
            "model": "iptime-ax3000sm",
            "index": 8,
            "guid": "11111111-2222-3333-4444-555555555555",
            "mac": "02-11-22-33-44-55"
        })).unwrap();
        assert!(request.valid());
        assert_eq!(request.firewall_identity(), (
            8, "11111111-2222-3333-4444-555555555555", "02-11-22-33-44-55"
        ));
    }
}
