//! Post-ACK observation. Never retries a firmware write or changes the router.
use crate::network::{self, Request, RecoverySession};
use installer_engine::boot::{self, Evidence};
use serde::Serialize;
use std::{net::Ipv4Addr, sync::{Mutex, atomic::{AtomicU64,Ordering}}, time::{Duration, Instant}};

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    pub expected_version: String,
    pub expected_build_id: String,
    pub expected_model: String,
    pub expected_sha256: String,
    pub peer_mac: String,
    pub network_restored: bool,
    pub observation: &'static str,
    pub identity: &'static str,
    pub storage: &'static str,
    pub detail: String,
    pub route_check: &'static str,
    pub identity_check: &'static str,
    pub shell_check: &'static str,
}
#[derive(Clone)]
struct Context { request: Request, mac: String, report: Report, local_factory: bool, generation:u64 }
static GENERATION:AtomicU64=AtomicU64::new(1);
static CONTEXT: Mutex<Option<Context>> = Mutex::new(None);
static STOCK_REQUEST: Mutex<Option<Request>> = Mutex::new(None);

pub fn clear() -> Result<(),String> {
    *CONTEXT.lock().map_err(|_| "설치 확인 상태 오류")? = None;
    *STOCK_REQUEST.lock().map_err(|_| "복원 확인 상태 오류")? = None;
    Ok(())
}
/// Conservative hold used even when the transfer result is ambiguous.
pub fn settle(stage: &'static str, progress: impl Fn(&'static str, u64)) {
    let start = Instant::now();
    while start.elapsed() < boot::SETTLE {
        progress(stage, boot::SETTLE.saturating_sub(start.elapsed()).as_secs());
        std::thread::sleep(Duration::from_secs(1));
    }
}
fn remember(request: &Request, mac: &str, report: &Report, local_factory: bool) {
    if let Ok(mut c)=CONTEXT.lock() { *c=Some(Context{request:request.clone(),mac:mac.into(),report:report.clone(),local_factory,generation:GENERATION.fetch_add(1,Ordering::Relaxed)}); }
}
pub fn complete(session: &RecoverySession<'_>, request: &Request, mac: &str,
    info: &installer_engine::firmware::FirmwareInfo, local_factory: bool,
    progress: impl Fn(&'static str, u64)) -> Report {
    let mut report = Report { expected_version:info.version.clone(), expected_build_id:info.build_id.clone(), expected_model:request.model.clone(), expected_sha256:info.sha256.clone(), peer_mac:mac.into(), network_restored:false, observation:"restore_failed", identity:"unavailable",storage:"unknown", detail:String::new(), route_check:"boot_route_not_checked", identity_check:"boot_http_not_checked", shell_check:"boot_shell_not_checked" };
    // The last ACK is not a flash-complete signal. No close, restore or new transfer
    // may occur during this conservative settling interval (network lock is held).
    settle("settling", &progress);
    progress("restoring",0);
    if let Err(error) = session.restore() { report.detail=error; remember(request,mac,&report,local_factory); return report; }
    report.network_restored = true;
    report.observation = "no_route";
    let start = Instant::now();
    let mut previous = None;
    while start.elapsed() < boot::POLL {
        progress("checking",boot::POLL.saturating_sub(start.elapsed()).as_secs());
        let sample=observe(&request.model,&info.build_id,&mut ||session.boot_source(mac),boot::probe_identity,boot::probe);
        if apply_sample(&mut report,sample,&mut previous) {break;}
        std::thread::sleep(Duration::from_secs(3));
    }
    remember(request,mac,&report,local_factory);
    report
}

/// OEM firmware does not expose the SmartSafeHub identity endpoint. ACK plus
/// settling is not proof of a successful flash; only the operator can confirm.
pub fn complete_stock(session:&RecoverySession<'_>,request:&Request,mac:&str,
    info:&installer_engine::firmware::FirmwareInfo,progress:impl Fn(&'static str,u64))->Report {
    settle("settling",&progress);
    progress("restoring",0);
    let restored=session.restore();
    if let Ok(mut request_slot)=STOCK_REQUEST.lock(){*request_slot=Some(request.clone());}
    Report { expected_version:String::new(),expected_build_id:String::new(),expected_model:request.model.clone(),
        expected_sha256:info.sha256.clone(),peer_mac:mac.into(),network_restored:restored.is_ok(),
        observation:"stock_manual",identity:"unavailable",storage:"unknown",detail:restored.err().unwrap_or_default(), route_check:"boot_route_not_checked", identity_check:"boot_http_not_checked", shell_check:"boot_shell_not_checked" }
}

fn retained_identity(previous: &'static str, observed: &'static str) -> &'static str {
    if observed == "unavailable" && previous == "mismatch" { previous } else { observed }
}

fn retained_storage(previous: &'static str, observed: &'static str) -> &'static str {
    if observed=="unknown" && matches!(previous,"volatile"|"invalid") {previous} else {observed}
}

// Identity is independent of HTML. Both must be obtained only from the same
// guarded source, and two consecutive observations are required for success.
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
struct Sample { source: Ipv4Addr, identity: boot::IdentityProbe, shell: Evidence }
fn observe(model:&str,build:&str,source:&mut dyn FnMut()->Result<Ipv4Addr,&'static str>,
    identity:impl FnOnce(Ipv4Addr,&str,&str)->boot::IdentityProbe,
    shell:impl FnOnce(Ipv4Addr)->Evidence)->Result<Sample,&'static str>{
    let first=source()?;
    let identity=identity(first,model,build);
    let shell=shell(first);
    if source()?!=first {return Err("boot_route_changed");}
    Ok(Sample{source:first,identity,shell})
}
fn apply_sample(report:&mut Report,sample:Result<Sample,&'static str>,previous:&mut Option<Sample>)->bool {
    report.detail.clear();
    // Never retain earlier success across a failed route, response or unstable sample.
    report.identity=retained_identity(report.identity,"unavailable");
    report.storage=retained_storage(report.storage,"unknown");
    report.observation="no_route";
    report.identity_check="boot_http_not_checked";
    report.shell_check="boot_shell_not_checked";
    let current=match sample {Ok(s)=>s,Err(code)=>{report.route_check=code;*previous=None;return false;}};
    report.route_check="boot_route_ok";
    report.identity_check=current.identity.diagnostic;
    report.shell_check=match current.shell {Evidence::SmartSafeHubShell=>"boot_shell_ready",Evidence::NoResponse=>"boot_shell_no_http",Evidence::Redirect=>"boot_shell_redirect",Evidence::OtherPage=>"boot_shell_other"};
    report.observation=match current.shell {Evidence::NoResponse=>"no_http",Evidence::Redirect=>"redirect",_=>"other_page"};
    let observed=current.identity.observation;
    // Record a mismatch immediately; it may never silently become manual success.
    if observed.identity=="mismatch" {report.identity="mismatch";}
    let stable=previous.as_ref().is_some_and(|last| last.source==current.source && last.identity.observation==observed &&
        (observed.identity!="unavailable" || (last.shell==Evidence::SmartSafeHubShell && current.shell==Evidence::SmartSafeHubShell)));
    *previous=Some(current);
    if !stable {return false;}
    report.identity=retained_identity(report.identity,observed.identity);
    report.storage=retained_storage(report.storage,observed.storage);
    if current.shell==Evidence::SmartSafeHubShell {report.observation="shell_ready";}
    else if observed.identity=="match" {report.observation="identity_ready";}
    if report.identity=="mismatch" {return true;}
    if report.expected_model=="iptime-ax3000sm" {
        return report.identity=="match" && matches!(report.storage,"persistent"|"volatile"|"invalid"|"factory_pending");
    }
    matches!(report.observation,"identity_ready"|"shell_ready")
}

/// Retry only read-only verification; no network configuration or firmware write.
fn recheck_context(context:&Context, mac:&str)->Result<Report,String>{
    let mut report=context.report.clone();
    network::with_boot_source(&context.request,mac,|source|{
        let mut previous=None;
        for attempt in 0..2 {
            let sample=observe(&context.request.model,&report.expected_build_id,source,boot::probe_identity,boot::probe);
            if apply_sample(&mut report,sample,&mut previous) {break;}
            if attempt==0 {std::thread::sleep(Duration::from_secs(1));}
        }
    })?;
    // A successful direct-route check implies the backend has no pending journal.
    if report.route_check=="boot_route_ok" {report.network_restored=true;}
    Ok(report)
}
fn update_context(context:&Context,mac:&str,report:&Report)->Result<(),String>{
    let mut slot=CONTEXT.lock().map_err(|_|"설치 확인 상태 오류")?;
    if slot.as_ref().map(|c|c.generation)!=Some(context.generation){return Err("설치 확인 대상이 변경되었습니다. 다시 확인하세요.".into());}
    *slot=Some(Context{request:context.request.clone(),mac:mac.into(),report:report.clone(),local_factory:context.local_factory,generation:GENERATION.fetch_add(1,Ordering::Relaxed)});
    Ok(())
}
pub fn recheck() -> Result<Report,String> {
    let context = CONTEXT.lock().map_err(|_| "설치 확인 상태 오류")?.clone().ok_or("확인할 설치 결과가 없습니다.")?;
    let report=recheck_context(&context,&context.mac)?;
    update_context(&context,&context.mac,&report)?;
    Ok(report)
}

// Only a local developer installation may explicitly bind the booted LAN MAC.
// This is a read-only observation, not a TFTP or OEM authorization. The native
// caller requires a separate operator confirmation after checking the actual LAN MAC.
fn valid_runtime_mac(mac:&str)->bool {
    let b=mac.as_bytes();
    b.len()==17 && b.iter().enumerate().all(|(i,v)|if i%3==2 {*v==b'-'}else{v.is_ascii_hexdigit()}) &&
        u8::from_str_radix(&mac[..2],16).is_ok_and(|n|n&1==0) && mac!="00-00-00-00-00-00"
}
fn local_peer_allowed(local:bool,model:&str,restored:bool,route:&str,current_mac:&str,new_mac:&str)->bool {
    local && model=="iptime-ax3000sm" && restored && route=="boot_route_peer_mismatch" && valid_runtime_mac(new_mac) && !new_mac.eq_ignore_ascii_case(current_mac)
}
pub fn recheck_local_peer(mac:&str,confirm:impl FnOnce(&str)->bool)->Result<Report,String>{
    let context=CONTEXT.lock().map_err(|_|"설치 확인 상태 오류")?.clone().ok_or("확인할 설치 결과가 없습니다.")?;
    let normalized=mac.replace(':',"-").to_ascii_uppercase();
    if !local_peer_allowed(context.local_factory,&context.request.model,context.report.network_restored,context.report.route_check,&context.mac,&normalized) {
        return Err("시험 설치의 LAN MAC 불일치 상태에서만 실제 LAN MAC을 다시 확인할 수 있습니다.".into());
    }
    if !confirm(&normalized){return Err("LAN MAC 재확인을 취소했습니다.".into());}
    let mut report=recheck_context(&context,&normalized)?;
    if report.identity!="match" || !matches!(report.observation,"shell_ready"|"identity_ready") || !matches!(report.storage,"persistent"|"factory_pending") {
        return Err("입력한 LAN MAC에서 동일 모델·빌드 및 저장공간을 두 번 확인하지 못했습니다. 기존 복구 대상을 유지합니다.".into());
    }
    report.peer_mac=normalized.clone();
    update_context(&context,&normalized,&report)?;
    Ok(report)
}

pub fn stage_two_report()->Result<Report,String>{
    let report=recheck()?;
    if report.expected_model!="iptime-ax3000sm" || !report.network_restored || !matches!(report.observation,"shell_ready"|"identity_ready") || report.identity!="match" || report.storage!="factory_pending" {
        return Err("동일 AX3000SM의 정상적인 Factory 임시 저장공간 상태를 확인하지 못했습니다. 자동 설치하지 않습니다.".into());
    }
    Ok(report)
}
/// No arbitrary URL, credentials or TLS exceptions. Explorer delegates to the
/// existing desktop shell; the operator must explicitly request this action.
pub fn open() -> Result<(),String> {
    let context = CONTEXT.lock().map_err(|_| "설치 확인 상태 오류")?.clone().ok_or("확인된 공유기 웹사이트가 없습니다.")?;
    // The verified path keeps its original peer and shell checks. For an
    // unconfirmed result, the explicit manual-inspection button may open the
    // fixed candidate address without claiming any identity or changing CONTEXT.
    let safe=if matches!(context.report.observation,"shell_ready"|"identity_ready") {
        network::check_boot_target(&context.request,&context.mac)?
    } else {
        network::check_manual_browser_target(&context.request)?
    };
    if !safe { return Err("공유기 웹사이트를 안전하게 열 수 없습니다. PC와 대상 공유기의 LAN 직결을 유지하고 IP 할당 및 다른 네트워크와의 주소 충돌을 확인하세요. 기본 주소: http://192.168.1.1/".into()); }
    #[cfg(target_os = "windows")]
    {
        let root=std::env::var_os("SystemRoot").ok_or("Windows 경로 오류")?;
        std::process::Command::new(std::path::PathBuf::from(root).join("explorer.exe"))
            .arg(boot::URL).spawn().map_err(|_| "브라우저 실행 실패: 주소를 직접 입력하세요.".to_string())?;
        Ok(())
    }
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    {
        #[cfg(target_os = "macos")] let opener = "/usr/bin/open";
        #[cfg(target_os = "linux")] let opener = "/usr/bin/xdg-open";
        std::process::Command::new(opener).arg(boot::URL).spawn().map_err(|_| "브라우저 실행 실패: 주소를 직접 입력하세요.".to_string())?;
        Ok(())
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
    Err("현재 운영체제에서는 브라우저 실행을 지원하지 않습니다.".into())
}

/// Open only the fixed OEM candidate after the operator asks, with no change to PC settings.
pub fn open_stock()->Result<(),String>{
    let request=STOCK_REQUEST.lock().map_err(|_|"복원 확인 상태 오류")?.clone().ok_or("확인할 공식 펌웨어 복원 결과가 없습니다.")?;
    let mut ready=false;
    for attempt in 0..5 {
        match network::check_stock_browser_target(&request){Ok(true)=>{ready=true;break;},Ok(false)=>{},Err(_)=>break,}
        if attempt<4 {std::thread::sleep(Duration::from_secs(2));}
    }
    if !ready{return Err("제조사 관리 페이지 연결을 확인하지 못했습니다. DHCP 사용자는 유선 연결과 자동 IP 할당을 확인하세요. 기존 수동 IP는 변경하지 않았습니다. 제조사 대역과 다르면 직접 설정을 조정한 후 다시 확인하세요. 펌웨어 부팅 실패를 의미하지는 않습니다.".into());}
    #[cfg(target_os="windows")]
    let opener=std::path::PathBuf::from(std::env::var_os("SystemRoot").ok_or("Windows 경로 오류")?).join("explorer.exe");
    #[cfg(target_os="macos")] let opener="/usr/bin/open";
    #[cfg(target_os="linux")] let opener="/usr/bin/xdg-open";
    #[cfg(any(target_os="windows",target_os="macos",target_os="linux"))]
    {std::process::Command::new(opener).arg("http://192.168.0.1/").spawn().map_err(|_|"브라우저 실행 실패".to_string())?;Ok(())}
    #[cfg(not(any(target_os="windows",target_os="macos",target_os="linux")))]
    Err("현재 운영체제에서는 브라우저 실행을 지원하지 않습니다.".into())
}
#[cfg(test)]
mod tests {
    fn report()->Report { Report{expected_version:"test".into(),expected_build_id:"build-1".into(),expected_model:"iptime-ax3000sm".into(),expected_sha256:"a".repeat(64),peer_mac:"02-11-22-33-44-55".into(),network_restored:true,observation:"no_route",identity:"unavailable",storage:"unknown",detail:String::new(),route_check:"boot_route_not_checked",identity_check:"boot_http_not_checked",shell_check:"boot_shell_not_checked"} }
    fn sample(identity:&'static str,storage:&'static str,shell:Evidence)->Sample {
        Sample{source:Ipv4Addr::new(192,168,1,100),identity:boot::IdentityProbe{observation:boot::IdentityObservation{identity,storage},diagnostic:"boot_http_schema4"},shell}
    }
    #[test] fn exact_api_match_can_verify_without_login_html_only_after_two_samples(){
        let mut r=report();let mut previous=None;
        let s=sample("match","persistent",Evidence::OtherPage);
        assert!(!apply_sample(&mut r,Ok(s),&mut previous));assert_ne!(r.identity,"match");
        assert!(apply_sample(&mut r,Ok(s),&mut previous));assert_eq!(r.observation,"identity_ready");assert_eq!(r.storage,"persistent");assert_eq!(r.shell_check,"boot_shell_other");
        assert!(!apply_sample(&mut r,Err("boot_route_peer_mismatch"),&mut previous));assert_eq!(r.identity,"unavailable");assert_eq!(r.storage,"unknown");assert!(previous.is_none());
    }
    #[test] fn unstable_source_or_missing_storage_cannot_complete_ax3000sm(){
        let mut r=report();let mut previous=None;
        let mut s=sample("match","persistent",Evidence::Redirect);
        assert!(!apply_sample(&mut r,Ok(s),&mut previous));s.source=Ipv4Addr::new(192,168,1,101);
        assert!(!apply_sample(&mut r,Ok(s),&mut previous));assert_ne!(r.identity,"match");
        let s=sample("match","unknown",Evidence::SmartSafeHubShell);
        assert!(!apply_sample(&mut r,Ok(s),&mut previous));assert!(!apply_sample(&mut r,Ok(s),&mut previous));assert_eq!(r.storage,"unknown");
    }
    #[test] fn mismatch_is_sticky_and_factory_pending_is_not_persistent(){
        let mut r=report();let mut previous=None;
        let mismatch=sample("mismatch","unknown",Evidence::OtherPage);
        assert!(!apply_sample(&mut r,Ok(mismatch),&mut previous));assert_eq!(r.identity,"mismatch");
        let missing=sample("unavailable","unknown",Evidence::SmartSafeHubShell);
        assert!(!apply_sample(&mut r,Ok(missing),&mut previous));assert!(apply_sample(&mut r,Ok(missing),&mut previous));assert_eq!(r.identity,"mismatch");
        let pending=sample("match","factory_pending",Evidence::OtherPage);
        assert!(!apply_sample(&mut r,Ok(pending),&mut previous));assert!(apply_sample(&mut r,Ok(pending),&mut previous));assert_eq!(r.storage,"factory_pending");
    }
    #[test] fn api_probe_runs_without_html_and_route_change_discards_response(){
        let first=Ipv4Addr::new(192,168,1,100);let second=Ipv4Addr::new(192,168,1,101);
        let mut sources=[Ok(first),Ok(second)].into_iter();let mut called=false;
        let result=observe("iptime-ax3000sm","build-1",&mut||sources.next().unwrap(),|ip,model,build|{called=true;assert_eq!(ip,first);assert_eq!(model,"iptime-ax3000sm");assert_eq!(build,"build-1");sample("match","persistent",Evidence::OtherPage).identity},|_|Evidence::OtherPage);
        assert!(called);assert_eq!(result,Err("boot_route_changed"));
        let result=observe("iptime-ax3000sm","build-1",&mut||Err("boot_route_peer_mismatch"),|_,_,_|panic!("must not probe wrong peer"),|_|panic!("must not probe wrong peer"));
        assert_eq!(result,Err("boot_route_peer_mismatch"));
    }
    #[test] fn local_peer_confirmation_is_not_available_to_stable_or_wrong_model(){
        let old="02-11-22-33-44-55";let new="02-11-22-33-44-56";let route="boot_route_peer_mismatch";
        assert!(local_peer_allowed(true,"iptime-ax3000sm",true,route,old,new));
        assert!(!local_peer_allowed(false,"iptime-ax3000sm",true,route,old,new));
        assert!(!local_peer_allowed(true,"iptime-ax3000se",true,route,old,new));
        assert!(!local_peer_allowed(true,"iptime-ax3000sm",false,route,old,new));
        assert!(!local_peer_allowed(true,"iptime-ax3000sm",true,"boot_route_missing",old,new));
        for invalid in [old,"00-00-00-00-00-00","FF-FF-FF-FF-FF-FF","01-11-22-33-44-55","arbitrary string"] {assert!(!local_peer_allowed(true,"iptime-ax3000sm",true,route,old,invalid));}
    }

    use super::*;
    #[test] fn unknown_storage_cannot_erase_a_known_failure_or_preserve_success() {
        assert_eq!(retained_storage("volatile", "unknown"), "volatile");
        assert_eq!(retained_storage("invalid", "unknown"), "invalid");
        assert_eq!(retained_storage("persistent", "unknown"), "unknown");
        assert_eq!(retained_storage("invalid", "persistent"), "persistent");
    }
    #[test] fn known_mismatch_cannot_be_erased_by_missing_identity() {
        for previous in ["match", "mismatch", "unavailable"] {
            for observed in ["match", "mismatch", "unavailable"] {
                let expected = if previous == "mismatch" && observed == "unavailable" { "mismatch" } else { observed };
                assert_eq!(retained_identity(previous, observed), expected);
            }
        }
    }
}
