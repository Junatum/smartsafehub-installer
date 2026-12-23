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
    pub actual_build_id: Option<String>,
    pub expected_model: String,
    pub expected_sha256: String,
    pub peer_mac: String,
    pub recovery_mac: String,
    pub network_restored: bool,
    pub observation: &'static str,
    pub identity: &'static str,
    pub storage: &'static str,
    pub detail: String,
    pub route_check: &'static str,
    pub identity_check: &'static str,
    pub allocation: Option<boot::Allocation>,
    pub overlay_metadata: &'static str,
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
fn initial_report(request:&Request,mac:&str,info:&installer_engine::firmware::FirmwareInfo)->Report {
    Report { expected_version:info.version.clone(), expected_build_id:info.build_id.clone(), actual_build_id:None, expected_model:request.model.clone(), expected_sha256:info.sha256.clone(), peer_mac:mac.into(), recovery_mac:mac.into(), network_restored:false, observation:"restore_failed", identity:"unavailable",storage:"unknown", detail:String::new(), route_check:"boot_route_not_checked", identity_check:"boot_http_not_checked", allocation:None, overlay_metadata:"unknown", shell_check:"boot_shell_not_checked" }
}

// Read-only reacquisition on an isolated LAN. Never create an OEM receipt.
pub fn resume_q(request:&Request,local:bool,info:&installer_engine::firmware::FirmwareInfo,
    route:&mut dyn FnMut()->Result<network::BootRoute,&'static str>)->Result<Report,String>{
    let first=route().map_err(|_|"DHCP와 LAN1 직결 상태를 확인하세요.")?;
    let boot::QRestore::Compact(addr)=boot::probe_q_restore(first.source,first.peer)? else{
        return Err("이미 확장된 저장공간입니다. 추가 설치를 진행하지 않습니다.".into());
    };
    let mac=boot::format_mac(addr);
    let mut report=initial_report(request,&mac,info);
    let mut previous=None;
    let mut pinned_route=||route().and_then(|r|if r==first{Ok(r)}else{Err("boot_route_changed")});
    for attempt in 0..2 {
        if attempt==1 {std::thread::sleep(Duration::from_secs(1));}
        let sample=observe_ax(&request.model,&info.build_id,&mac,&mut pinned_route,boot::probe_peer_identity,boot::probe);
        if apply_sample(&mut report,sample,&mut previous){break;}
    }
    report.network_restored=true;
    if !compact_q(&report) || report.actual_build_id.as_deref()!=Some(info.build_id.as_str()) || pinned_route()!=Ok(first){
        return Err("선택한 빌드와 공유기 정보, LAN1 연결 또는 저장공간이 일치하지 않습니다.".into());
    }
    remember(request,&mac,&report,local);
    Ok(report)
}

pub fn complete(session: &RecoverySession<'_>, request: &Request, mac: &str,
    info: &installer_engine::firmware::FirmwareInfo, local_factory: bool,
    progress: impl Fn(&'static str, u64)) -> Report {
    let mut report=initial_report(request,mac,info);
    // The last ACK is not a flash-complete signal. No close, restore or new transfer
    // may occur during this conservative settling interval (network lock is held).
    settle("settling", &progress);
    // AX3000SM: use a guarded temporary LAN if required for verified boot.
    let temporary=match session.prepare_boot_access(){Ok(value)=>value,Err(error)=>{
        report.detail=error;progress("restoring",0);
        match session.restore(){Ok(())=>report.network_restored=true,Err(e)=>report.detail=format!("{} · {e}",report.detail)}
        remember(request,mac,&report,local_factory);return report;
    }};
    if !temporary {
        progress("restoring",0);
        if let Err(error) = session.restore() { report.detail=error; remember(request,mac,&report,local_factory); return report; }
        report.network_restored = true;
    }
    report.observation = "no_route";
    let start = Instant::now();
    let mut previous = None;
    while start.elapsed() < boot::POLL {
        progress(if temporary{"checking_temporary"}else{"checking"},boot::POLL.saturating_sub(start.elapsed()).as_secs());
        let sample=if installer_engine::devices::local_model(&request.model){
            observe_ax(&request.model,&info.build_id,mac,&mut ||session.boot_route(),boot::probe_peer_identity,boot::probe)
        }else{observe(&request.model,&info.build_id,&mut ||session.boot_source(mac),boot::probe_identity,boot::probe)};
        if apply_sample(&mut report,sample,&mut previous) {break;}
        std::thread::sleep(Duration::from_secs(3));
    }
    if temporary {
        progress("restoring_verified",0);
        match session.restore(){Ok(())=>report.network_restored=true,Err(e)=>report.detail=e}
    }
    remember(request,mac,&report,local_factory);
    report
}

/// OEM firmware does not expose the SmartSafeHub identity endpoint. ACK plus
/// settling is not proof of a successful flash; only the operator can confirm.
pub fn complete_stock(session:&RecoverySession<'_>,request:&Request,mac:&str,
    info:&installer_engine::firmware::FirmwareInfo,progress:impl Fn(&'static str,u64))->Report {
    settle("settling",&progress);
    // Keep the selected macOS/Windows adapter on the OEM subnet until explicit reset and
    // persistence confirmation. Revoke the transfer session before returning to UI.
    let (restored,held)=match session.handoff_stock(){
        Ok(true)=>(Ok(()),true),
        Ok(false)=>{progress("restoring",0);(session.restore(),false)},
        Err(error)=>{progress("restoring",0);(session.restore().and(Err(error)),false)},
    };
    let mut page=false;
    if restored.is_ok(){
        for attempt in 0..5 {
            if session.stock_page(){page=true;break;}
            if attempt<4{std::thread::sleep(Duration::from_secs(2));}
        }
    }
    if let Ok(mut request_slot)=STOCK_REQUEST.lock(){*request_slot=Some(request.clone());}
    Report { expected_version:String::new(),expected_build_id:String::new(),actual_build_id:None,expected_model:request.model.clone(),
        expected_sha256:info.sha256.clone(),peer_mac:mac.into(),recovery_mac:mac.into(),network_restored:restored.is_ok()&&!held,
        observation:"stock_manual",identity:"unavailable",storage:"unknown",detail:restored.err().unwrap_or_default(), route_check:if page{"boot_route_ok"}else{"boot_route_not_checked"}, identity_check:"boot_http_not_checked", allocation:None, overlay_metadata:"unknown", shell_check:if page{"boot_shell_other"}else{"boot_shell_no_http"} }
}

fn retained_identity(previous: &'static str, observed: &'static str) -> &'static str {
    if observed == "unavailable" && previous == "mismatch" { previous } else { observed }
}

fn retained_storage(previous: &'static str, observed: &'static str) -> &'static str {
    if observed=="unknown" && matches!(previous,"volatile"|"invalid") {previous} else {observed}
}

// Identity is independent of HTML. Both must be obtained only from the same
// guarded source, and two consecutive observations are required for success.
#[derive(Clone,Debug,PartialEq,Eq)]
struct Sample { source: Ipv4Addr, peer:Option<boot::Mac>, identity: boot::IdentityProbe, shell: Evidence }
fn observe(model:&str,build:&str,source:&mut dyn FnMut()->Result<Ipv4Addr,&'static str>,
    identity:impl FnOnce(Ipv4Addr,&str,&str)->boot::IdentityProbe,
    shell:impl FnOnce(Ipv4Addr)->Evidence)->Result<Sample,&'static str>{
    let first=source()?;
    let identity=identity(first,model,build);
    let shell=shell(first);
    if source()?!=first {return Err("boot_route_changed");}
    Ok(Sample{source:first,peer:None,identity,shell})
}
// On AX3000SM, query only a guarded direct route. A different neighbor is
// not trusted until its reported boot MAC matches the original TFTP peer and
// its LAN MAC matches the observed neighbor, before and after the HTTP probe.
fn observe_ax(model:&str,build:&str,original:&str,route:&mut dyn FnMut()->Result<network::BootRoute,&'static str>,
    identity:impl FnOnce(Ipv4Addr,&str,&str,boot::Mac,boot::Mac)->boot::IdentityProbe,
    shell:impl FnOnce(Ipv4Addr)->Evidence)->Result<Sample,&'static str>{
    let expected=boot::parse_mac(original).ok_or("boot_route_peer_mismatch")?;
    let first=route()?;
    let identity=identity(first.source,model,build,expected,first.peer);
    // No HTML probe of an unverified different peer; no credentials or writes.
    let shell=if identity.observation.identity=="match"{shell(first.source)}else{Evidence::NoResponse};
    if route()?!=first{return Err("boot_route_changed");}
    Ok(Sample{source:first.source,peer:Some(first.peer),identity,shell})
}
fn apply_sample(report:&mut Report,sample:Result<Sample,&'static str>,previous:&mut Option<Sample>)->bool {
    report.detail.clear();
    // Never retain earlier success across a failed route, response or unstable sample.
    report.identity=retained_identity(report.identity,"unavailable");
    report.storage=retained_storage(report.storage,"unknown");
    report.observation="no_route";
    report.identity_check="boot_http_not_checked";
    report.shell_check="boot_shell_not_checked";
    report.overlay_metadata="unknown";
    report.allocation=None;
    report.actual_build_id=None;
    let current=match sample {Ok(s)=>s,Err(code)=>{report.route_check=code;*previous=None;return false;}};
    report.route_check="boot_route_ok";
    report.identity_check=current.identity.diagnostic;
    report.shell_check=if current.peer.is_some() && current.identity.observation.identity!="match" {"boot_shell_not_checked"}else{match current.shell {Evidence::SmartSafeHubShell=>"boot_shell_ready",Evidence::NoResponse=>"boot_shell_no_http",Evidence::Redirect=>"boot_shell_redirect",Evidence::OtherPage=>"boot_shell_other"}};
    report.observation=match current.shell {Evidence::NoResponse=>"no_http",Evidence::Redirect=>"redirect",_=>"other_page"};
    if current.identity.diagnostic=="boot_http_peer_mismatch" {
        report.route_check="boot_route_peer_mismatch";*previous=None;return true;
    }
    if current.identity.diagnostic=="boot_http_schema5_unsupported" {
        let stable=previous.as_ref().is_some_and(|last|last.source==current.source && last.peer==current.peer && last.identity==current.identity);
        *previous=Some(current);
        return stable;
    }
    let observed=current.identity.observation;
    report.actual_build_id=current.identity.actual_build_id.clone();
    // Record a mismatch immediately; it may never silently become manual success.
    if observed.identity=="mismatch" {report.identity="mismatch";}
    let stable=previous.as_ref().is_some_and(|last| last.source==current.source && last.peer==current.peer && last.identity==current.identity &&
        (observed.identity!="unavailable" || (last.shell==Evidence::SmartSafeHubShell && current.shell==Evidence::SmartSafeHubShell)));
    *previous=Some(current.clone());
    if !stable {return false;}
    report.identity=retained_identity(report.identity,observed.identity);
    report.storage=retained_storage(report.storage,observed.storage);
    if observed.identity=="match" {
        report.overlay_metadata=current.identity.overlay_metadata;
        report.allocation=current.identity.allocation;
        if let Some(peer)=current.peer {report.peer_mac=boot::format_mac(peer);}
    }
    if current.shell==Evidence::SmartSafeHubShell {report.observation="shell_ready";}
    else if observed.identity=="match" {report.observation="identity_ready";}
    if report.identity=="mismatch" {return true;}
    if installer_engine::devices::local_model(&report.expected_model) {
        return report.identity=="match" && matches!(report.storage,"persistent"|"volatile"|"invalid"|"factory_pending");
    }
    matches!(report.observation,"identity_ready"|"shell_ready")
}

/// Retry only read-only verification; no network configuration or firmware write.
fn recheck_context(context:&Context, mac:&str)->Result<Report,String>{
    let mut report=context.report.clone();
    if installer_engine::devices::local_model(&context.request.model) {
        network::with_boot_route(&context.request,|route|{
            let mut previous=None;
            for attempt in 0..2 {
                let sample=observe_ax(&context.request.model,&report.expected_build_id,mac,route,boot::probe_peer_identity,boot::probe);
                if apply_sample(&mut report,sample,&mut previous){break;}
                if attempt==0{std::thread::sleep(Duration::from_secs(1));}
            }
        })?;
    } else {network::with_boot_source(&context.request,mac,|source|{
        let mut previous=None;
        for attempt in 0..2 {
            let sample=observe(&context.request.model,&report.expected_build_id,source,boot::probe_identity,boot::probe);
            if apply_sample(&mut report,sample,&mut previous) {break;}
            if attempt==0 {std::thread::sleep(Duration::from_secs(1));}
        }
    })?;}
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

pub fn same_q_request(request:&Request,report:&Report)->bool {
    CONTEXT.lock().is_ok_and(|c|c.as_ref().is_some_and(|ctx|ctx.request==*request &&
        ctx.report.expected_sha256==report.expected_sha256 && ctx.report.peer_mac==report.peer_mac))
}
fn compact_q(report:&Report)->bool {
    report.expected_model==installer_engine::devices::Q &&
        report.network_restored && matches!(report.observation,"shell_ready"|"identity_ready") &&
        report.identity=="match" && report.storage=="persistent" && report.overlay_metadata=="matches" &&
        report.allocation.is_some_and(|a|(a.overlay_lebs,a.available_lebs,a.overlay_total_kib)==(265,502,28440))
}

pub fn stage_two_report(optimization_approved:bool)->Result<Report,String>{
    let report=recheck()?;
    if optimization_approved && compact_q(&report) &&
        (report.expected_build_id==installer_engine::ax3000q::MANUAL || boot::q_pin_for(&report.expected_build_id).is_some()) {
        return Ok(report);
    }
    if report.expected_model!="iptime-ax3000sm" || !report.network_restored || !matches!(report.observation,"shell_ready"|"identity_ready") || report.identity!="match" || (report.storage!="factory_pending" && !(optimization_approved && report.storage=="persistent" && report.overlay_metadata=="matches" && report.allocation.is_some_and(|a|a.optimization_available()))) {
        return Err("동일 AX3000SM의 추가 설치 또는 저장공간 최적화 조건을 확인하지 못했습니다. 자동 설치하지 않습니다.".into());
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
        network::check_boot_target(&context.request,&context.report.peer_mac)?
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
    let request=STOCK_REQUEST.lock().map_err(|_|"복원 확인 상태 오류")?.clone().ok_or("확인할 제조사 펌웨어 복원 결과가 없습니다.")?;
    let mut ready=false;
    for attempt in 0..5 {
        match network::check_stock_browser_target(&request){Ok(true)=>{ready=true;break;},Ok(false)=>{},Err(_)=>break,}
        if attempt<4 {std::thread::sleep(Duration::from_secs(2));}
    }
    if !ready{return Err("제조사 관리 페이지 연결을 확인하지 못했습니다. DHCP 사용자는 유선 연결과 자동 IP 할당을 확인하세요. 임시 네트워크 또는 제조사 대역과 다른 기존 수동 IP를 확인한 후 다시 시도하세요. 펌웨어 부팅 실패를 의미하지는 않습니다.".into());}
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
    fn report()->Report { Report{expected_version:"test".into(),expected_build_id:"build-1".into(),actual_build_id:None,expected_model:"iptime-ax3000sm".into(),expected_sha256:"a".repeat(64),peer_mac:"02-11-22-33-44-55".into(),recovery_mac:"02-11-22-33-44-55".into(),network_restored:true,observation:"no_route",identity:"unavailable",storage:"unknown",detail:String::new(),route_check:"boot_route_not_checked",identity_check:"boot_http_not_checked",allocation:None, overlay_metadata:"unknown", shell_check:"boot_shell_not_checked"} }
    fn sample(identity:&'static str,storage:&'static str,shell:Evidence)->Sample {
        Sample{source:Ipv4Addr::new(192,168,1,100),peer:None,identity:boot::IdentityProbe{observation:boot::IdentityObservation{identity,storage},allocation:None, overlay_metadata:"unknown",diagnostic:"boot_http_schema4",actual_build_id:None},shell}
    }
    #[test] fn exact_api_match_can_verify_without_login_html_only_after_two_samples(){
        let mut r=report();let mut previous=None;
        let s=sample("match","persistent",Evidence::OtherPage);
        assert!(!apply_sample(&mut r,Ok(s.clone()),&mut previous));assert_ne!(r.identity,"match");
        assert!(apply_sample(&mut r,Ok(s.clone()),&mut previous));assert_eq!(r.observation,"identity_ready");assert_eq!(r.storage,"persistent");assert_eq!(r.shell_check,"boot_shell_other");
        assert!(!apply_sample(&mut r,Err("boot_route_peer_mismatch"),&mut previous));assert_eq!(r.identity,"unavailable");assert_eq!(r.storage,"unknown");assert!(previous.is_none());
    }
    #[test] fn unstable_source_or_missing_storage_cannot_complete_ax3000sm(){
        let mut r=report();let mut previous=None;
        let mut s=sample("match","persistent",Evidence::Redirect);
        assert!(!apply_sample(&mut r,Ok(s.clone()),&mut previous));s.source=Ipv4Addr::new(192,168,1,101);
        assert!(!apply_sample(&mut r,Ok(s.clone()),&mut previous));assert_ne!(r.identity,"match");
        let s=sample("match","unknown",Evidence::SmartSafeHubShell);
        assert!(!apply_sample(&mut r,Ok(s.clone()),&mut previous));assert!(!apply_sample(&mut r,Ok(s.clone()),&mut previous));assert_eq!(r.storage,"unknown");
    }
    #[test] fn mismatch_is_sticky_and_factory_pending_is_not_persistent(){
        let mut r=report();let mut previous=None;
        let mismatch=sample("mismatch","unknown",Evidence::OtherPage);
        assert!(!apply_sample(&mut r,Ok(mismatch),&mut previous));assert_eq!(r.identity,"mismatch");
        let missing=sample("unavailable","unknown",Evidence::SmartSafeHubShell);
        assert!(!apply_sample(&mut r,Ok(missing.clone()),&mut previous));assert!(apply_sample(&mut r,Ok(missing.clone()),&mut previous));assert_eq!(r.identity,"mismatch");
        let pending=sample("match","factory_pending",Evidence::OtherPage);
        assert!(!apply_sample(&mut r,Ok(pending.clone()),&mut previous));assert!(apply_sample(&mut r,Ok(pending.clone()),&mut previous));assert_eq!(r.storage,"factory_pending");
    }
    #[test] fn api_probe_runs_without_html_and_route_change_discards_response(){
        let first=Ipv4Addr::new(192,168,1,100);let second=Ipv4Addr::new(192,168,1,101);
        let mut sources=[Ok(first),Ok(second)].into_iter();let mut called=false;
        let result=observe("iptime-ax3000sm","build-1",&mut||sources.next().unwrap(),|ip,model,build|{called=true;assert_eq!(ip,first);assert_eq!(model,"iptime-ax3000sm");assert_eq!(build,"build-1");sample("match","persistent",Evidence::OtherPage).identity},|_|Evidence::OtherPage);
        assert!(called);assert_eq!(result,Err("boot_route_changed"));
        let result=observe("iptime-ax3000sm","build-1",&mut||Err("boot_route_peer_mismatch"),|_,_,_|panic!("must not probe wrong peer"),|_|panic!("must not probe wrong peer"));
        assert_eq!(result,Err("boot_route_peer_mismatch"));
    }
    #[test] fn ax_route_change_or_unmatched_boot_mac_never_verifies(){
        let original="B0-38-6C-02-35-48";
        let first=network::BootRoute{source:Ipv4Addr::new(192,168,1,100),peer:boot::parse_mac("B0-38-6C-02-35-4B").unwrap()};
        let second=network::BootRoute{peer:boot::parse_mac("B0-38-6C-02-35-4C").unwrap(),..first};
        let mut routes=[Ok(first),Ok(second)].into_iter();
        let result=observe_ax("iptime-ax3000sm","build-1",original,&mut||routes.next().unwrap(),|_,_,_,boot_mac,lan_mac|{
            assert_eq!(boot_mac,boot::parse_mac(original).unwrap());assert_eq!(lan_mac,first.peer);
            sample("match","persistent",Evidence::OtherPage).identity
        },|_|Evidence::OtherPage);
        assert_eq!(result,Err("boot_route_changed"));
        let mut r=report();let mut previous=None;
        let rejected=Sample{source:first.source,peer:Some(first.peer),identity:boot::IdentityProbe::failed("boot_http_peer_mismatch"),shell:Evidence::NoResponse};
        assert!(apply_sample(&mut r,Ok(rejected),&mut previous));assert_ne!(r.identity,"match");assert_eq!(r.route_check,"boot_route_peer_mismatch");
        let mut good=sample("match","persistent",Evidence::OtherPage);good.peer=Some(first.peer);good.identity.overlay_metadata="stale";
        assert!(!apply_sample(&mut r,Ok(good.clone()),&mut previous));assert!(apply_sample(&mut r,Ok(good.clone()),&mut previous));
        assert_eq!(r.peer_mac,"B0-38-6C-02-35-4B");assert_eq!(r.overlay_metadata,"stale");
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
