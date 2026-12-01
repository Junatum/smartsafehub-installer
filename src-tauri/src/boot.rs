//! Post-ACK observation. Never retries a firmware write or changes the router.
use crate::network::{self, Request, RecoverySession};
use installer_engine::boot::{self, Evidence};
use serde::Serialize;
use std::{sync::Mutex, time::{Duration, Instant}};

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
}
#[derive(Clone)]
struct Context { request: Request, mac: String, report: Report }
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
fn remember(request: &Request, mac: &str, report: &Report) {
    if let Ok(mut c)=CONTEXT.lock() { *c=Some(Context{request:request.clone(),mac:mac.into(),report:report.clone()}); }
}
pub fn complete(session: &RecoverySession<'_>, request: &Request, mac: &str,
    info: &installer_engine::firmware::FirmwareInfo,
    progress: impl Fn(&'static str, u64)) -> Report {
    let mut report = Report { expected_version:info.version.clone(), expected_build_id:info.build_id.clone(), expected_model:request.model.clone(), expected_sha256:info.sha256.clone(), peer_mac:mac.into(), network_restored:false, observation:"restore_failed", identity:"unavailable",storage:"unknown", detail:String::new() };
    // The last ACK is not a flash-complete signal. No close, restore or new transfer
    // may occur during this conservative settling interval (network lock is held).
    settle("settling", &progress);
    progress("restoring",0);
    if let Err(error) = session.restore() { report.detail=error; remember(request,mac,&report); return report; }
    report.network_restored = true;
    report.observation = "no_route";
    let start = Instant::now();
    let mut consecutive = 0;
    let mut previous_source = None;
    while start.elapsed() < boot::POLL {
        progress("checking",boot::POLL.saturating_sub(start.elapsed()).as_secs());
        let source = match session.boot_source(mac) {
            Ok(Some(source)) => source,
            Ok(None) => { consecutive=0; std::thread::sleep(Duration::from_secs(3)); continue; },
            Err(error) => { report.detail=error; consecutive=0; std::thread::sleep(Duration::from_secs(3)); continue; }
        };
        let evidence = boot::probe(source);
        if !matches!(session.boot_source(mac),Ok(Some(s)) if s==source) { consecutive=0; std::thread::sleep(Duration::from_secs(3)); continue; }
        match evidence {
            Evidence::SmartSafeHubShell => {
                consecutive=if previous_source==Some(source) { consecutive+1 } else {1};
                previous_source=Some(source);
                if consecutive>=2 {
                    let identity=boot::probe_identity(source,&request.model,&info.build_id);
                    if !matches!(session.boot_source(mac),Ok(Some(s)) if s==source) {consecutive=0;continue;}
                    report.identity=retained_identity(report.identity,identity.identity);
                    report.storage=retained_storage(report.storage,identity.storage);
                    report.observation="shell_ready";
                    report.detail.clear();
                    if request.model=="iptime-ax3000sm" && report.identity!="mismatch" && !matches!(report.storage,"persistent"|"volatile"|"invalid"|"factory_pending") {
                        std::thread::sleep(Duration::from_secs(3)); continue;
                    }
                    report.detail.clear();
                    remember(request,mac,&report);
                    return report;
                }
            },
            other => {
                consecutive=0;
                report.observation=match other { Evidence::NoResponse=>"no_http", Evidence::Redirect=>"redirect", _=>"other_page" };
            }
        }
        std::thread::sleep(Duration::from_secs(3));
    }
    remember(request,mac,&report);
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
        observation:"stock_manual",identity:"unavailable",storage:"unknown",detail:restored.err().unwrap_or_default() }
}

fn retained_identity(previous: &'static str, observed: &'static str) -> &'static str {
    if observed == "unavailable" && previous == "mismatch" { previous } else { observed }
}

fn retained_storage(previous: &'static str, observed: &'static str) -> &'static str {
    if observed=="unknown" && matches!(previous,"volatile"|"invalid") {previous} else {observed}
}

/// Retry only the read-only website check for the last acknowledged image.
/// No firmware, adapter request or URL is accepted from the frontend.
pub fn recheck() -> Result<Report,String> {
    let context = CONTEXT.lock().map_err(|_| "설치 확인 상태 오류")?.clone().ok_or("확인할 설치 결과가 없습니다.")?;
    if !network::check_boot_target(&context.request,&context.mac)? {
        return Err("아직 같은 유선 연결에서 SmartSafeHub 화면을 확인하지 못했습니다. LAN 연결과 PC IP 할당을 확인하세요.".into());
    }
    std::thread::sleep(Duration::from_secs(1));
    if !network::check_boot_target(&context.request,&context.mac)? {
        return Err("SmartSafeHub 화면 응답이 안정적으로 유지되지 않습니다. 잠시 후 다시 확인하세요.".into());
    }
    let mut report=context.report;
    report.network_restored=true;
    let identity=network::check_boot_identity(&context.request,&context.mac,&report.expected_build_id)?;
    // A known mismatch cannot silently become manual success if the endpoint disappears.
    report.identity=retained_identity(report.identity,identity.identity);
    report.storage=retained_storage(report.storage,identity.storage);
    report.observation="shell_ready";
    report.detail.clear();
    remember(&context.request,&context.mac,&report);
    Ok(report)
}

/// No arbitrary URL, credentials or TLS exceptions. Explorer delegates to the
/// existing desktop shell; the operator must explicitly request this action.
pub fn stage_two_report()->Result<Report,String>{
    let report=recheck()?;
    if report.expected_model!="iptime-ax3000sm" || !report.network_restored || report.observation!="shell_ready" || report.identity!="match" || report.storage!="factory_pending" {
        return Err("동일 AX3000SM의 정상적인 Factory 임시 저장공간 상태를 확인하지 못했습니다. 자동 설치하지 않습니다.".into());
    }
    Ok(report)
}
pub fn open() -> Result<(),String> {
    let context = CONTEXT.lock().map_err(|_| "설치 확인 상태 오류")?.clone().ok_or("확인된 공유기 웹사이트가 없습니다.")?;
    // The verified path keeps its original peer and shell checks. For an
    // unconfirmed result, the explicit manual-inspection button may open the
    // fixed candidate address without claiming any identity or changing CONTEXT.
    let safe=if context.report.observation == "shell_ready" {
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
