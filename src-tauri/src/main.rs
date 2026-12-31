#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod platform;
mod network;
mod firmware;
mod boot;
mod diagnostics;
mod oem_recovery;
mod failsafe_hint;
mod recovery_pilot;
mod ssh_client;
#[cfg(windows)]
mod firewall;
#[cfg(target_os = "macos")]
mod mac_pilot_auth;
#[cfg(any(target_os = "macos", target_os = "linux"))]
mod unix_network;
use tauri::Emitter;
use serde::Serialize;
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DeviceDto {
    transfer_supported: bool,
    code: &'static str,
    model: &'static str,
    profile: &'static str,
    recovery_verified: bool,
}
#[tauri::command]
fn list_devices() -> Vec<DeviceDto> {
    use installer_engine::devices::{DEVICES, Q_DEVICES};
    DEVICES.iter().chain(Q_DEVICES.iter().filter(|d| supports_q(d.code)))
        .map(|d| DeviceDto {
            transfer_supported: transfer_enabled(d.code),
            code:d.code, model:d.model, profile:d.profile, recovery_verified:d.recovery_verified,
        }).collect()
}
#[tauri::command]
async fn list_adapters() -> Result<Vec<platform::Adapter>, String> {
    tauri::async_runtime::spawn_blocking(platform::list_adapters).await.map_err(|_| "네트워크 조회 작업이 중단되었습니다.".to_string())?
}
// Read-only, exact NIC identity; not a network mutation or recovery authorization.
#[tauri::command]
async fn recovery_link(index:u32,guid:String,mac:String)->&'static str {
    tauri::async_runtime::spawn_blocking(move || platform::recovery_link(index,&guid,&mac)).await.unwrap_or("unknown")
}
#[tauri::command]
fn platform_info() -> &'static str { std::env::consts::OS }
fn beta_requested(args: impl Iterator<Item = std::ffi::OsString>) -> bool {
    args.eq([std::ffi::OsString::from("--beta-test")])
}

#[tauri::command]
fn beta_test_enabled() -> bool {
    beta_requested(std::env::args_os().skip(1))
}

#[cfg(test)]
#[test]
fn only_the_explicit_beta_switch_enables_local_release_installation() {
    let check = |values: &[&str]| beta_requested(values.iter().copied().map(std::ffi::OsString::from));
    assert!(check(&["--beta-test"]));
    assert!(!check(&[]));
    assert!(!check(&["--beta-test=false"]));
    assert!(!check(&["--beta-test", "extra"]));
}

#[tauri::command]
fn openssh_notices() -> String { ssh_client::notices() }
#[tauri::command]
async fn network_status() -> Result<network::Status,String> {
    tauri::async_runtime::spawn_blocking(network::status).await.map_err(|_| "네트워크 상태 조회 중단".to_string())?
}
#[tauri::command]
async fn network_apply(request: network::Request) -> Result<network::Status,String> {
    tauri::async_runtime::spawn_blocking(move || network::apply(request)).await.map_err(|_| "네트워크 변경 중단".to_string())?
}
#[tauri::command]
async fn network_restore() -> Result<network::Status,String> {
    tauri::async_runtime::spawn_blocking(network::restore).await.map_err(|_| "네트워크 복원 중단".to_string())?
}
/// The dialog is the only consent for this permanent change. `None` means cancelled.
#[tauri::command]
async fn network_use_dhcp(window: tauri::WebviewWindow, request: network::Request) -> Result<Option<network::Status>,String> {
    use tauri_plugin_dialog::{DialogExt,MessageDialogButtons,MessageDialogKind};
    if !request.valid() { return Err("올바른 모델과 유선 어댑터를 선택해 주세요.".into()); }
    tauri::async_runtime::spawn_blocking(move || {
        if !window.dialog().message("이 PC의 유선 연결이 주소를 자동으로 받도록 바꿉니다. 직접 입력해 둔 주소가 있으면 지워지고, 설치가 끝나도 되돌리지 않습니다. 회사나 기관에서 받은 주소라면 취소하고 먼저 적어 두세요. Wi-Fi 설정은 바꾸지 않습니다. 바꿀까요?")
            .title("PC 유선 연결 설정 바꾸기").kind(MessageDialogKind::Warning)
            .buttons(MessageDialogButtons::OkCancelCustom("자동으로 바꾸기".into(),"취소".into())).parent(&window).blocking_show() {
            return Ok(None);
        }
        network::use_dhcp(&request).map(Some)
    }).await.map_err(|_| network::USE_DHCP_FAILED.to_string())?
}
#[tauri::command]
async fn firmware_prepare(code: String, confirmed: bool) -> Result<installer_engine::firmware::FirmwareInfo, String> {
    if !confirmed { return Err("설치 전 위험 안내를 확인하세요.".into()); }
    tauri::async_runtime::spawn_blocking(move || { boot::clear()?; firmware::prepare(&code) }).await.map_err(|_| "펌웨어 준비 작업 중단".to_string())?
}
// Developer Factory picker: independent expected build metadata, never arbitrary paths or URLs.
#[tauri::command]
async fn local_factory_prepare(window: tauri::WebviewWindow, code: String, build_id: String, sha256: String, sysupgrade_sha256: String, confirmed: bool) -> Result<Option<installer_engine::firmware::FirmwareInfo>,String> {
    if !cfg!(debug_assertions) && !beta_test_enabled() {
        return Err("시험 펌웨어는 --beta-test 옵션으로 실행하세요.".into());
    }
    use tauri_plugin_dialog::DialogExt;
    if !transfer_enabled(&code) { return Err("지원하지 않는 설치 환경입니다.".into()); }
    tauri::async_runtime::spawn_blocking(move || {
        boot::clear()?;
        firmware::pick_local_pair(&code,&build_id,&sha256,&sysupgrade_sha256,confirmed,|| {
            window.dialog().file().set_title("SmartSafeHub 시험 Factory 펌웨어 선택").set_parent(&window)
                .add_filter("Factory firmware", &["bin"]).blocking_pick_file()
                .map(|file|file.into_path().map_err(|_|"로컬 펌웨어 파일을 선택하세요.".to_string())).transpose()
        },|| {
            window.dialog().file().set_title("동일 빌드의 Sysupgrade 펌웨어 선택").set_parent(&window)
                .add_filter("Sysupgrade firmware", &["bin"]).blocking_pick_file()
                .map(|file|file.into_path().map_err(|_|"로컬 펌웨어 파일을 선택하세요.".to_string())).transpose()
        })
    }).await.map_err(|_|"펌웨어 파일 선택 작업이 중단되었습니다.".to_string())?
}
// Native-only manifest selection; renderer cannot supply a path or URL.
#[tauri::command]
async fn local_manifest_prepare(window:tauri::WebviewWindow,code:String,confirmed:bool)->Result<Option<installer_engine::firmware::FirmwareInfo>,String>{
    if !cfg!(debug_assertions) && !beta_test_enabled() {
        return Err("시험 펌웨어는 --beta-test 옵션으로 실행하세요.".into());
    }
    use tauri_plugin_dialog::DialogExt;
    if !transfer_enabled(&code){return Err("지원하지 않는 설치 환경입니다.".into());}
    tauri::async_runtime::spawn_blocking(move || {
        boot::clear()?;
        firmware::pick_local_manifest(&code,confirmed,|| {
            window.dialog().file().set_title("신뢰할 수 있는 Beta firmware-manifest.json 선택").set_parent(&window)
                .add_filter("Firmware manifest", &["json"]).blocking_pick_file()
                .map(|file|file.into_path().map_err(|_|"로컬 manifest를 선택하세요.".to_string())).transpose()
        })
    }).await.map_err(|_|"manifest 준비 작업 중단".to_string())?
}
// Native dialog only: IPC accepts model and consent, never a caller-supplied path or bytes.
#[tauri::command]
async fn stock_prepare(window: tauri::WebviewWindow, code: String, confirmed: bool) -> Result<Option<installer_engine::firmware::FirmwareInfo>,String> {
    use tauri_plugin_dialog::DialogExt;
    if !confirmed || !stock_model(&code) || !transfer_enabled(&code) {
        return Err("지원 모델과 제조사 펌웨어 복원 위험을 확인하세요.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        boot::clear()?;
        firmware::pick_stock(&code,confirmed,|| {
            let extensions:Vec<&str>=installer_engine::stock::STOCK_EXTENSIONS.iter().map(|ext|ext.trim_start_matches('.')).collect();
            window.dialog().file()
                .set_title("제조사 펌웨어 파일 선택")
                .set_parent(&window)
                .add_filter("Firmware",&extensions)
                .blocking_pick_file()
                .map(|file|file.into_path().map_err(|_|"로컬 펌웨어 파일을 선택하세요.".to_string()))
                .transpose()
        })
    }).await.map_err(|_|"펌웨어 파일 선택 작업이 중단되었습니다.".to_string())?
}
#[tauri::command]
async fn stock_verify_failsafe(request: network::Request, isolated: bool) -> Result<(),String> {
    if isolated && supports_q(&request.model) {
        return tauri::async_runtime::spawn_blocking(move || network::with_failsafe(&request,|s|firmware::inspect_q(&request,s)))
            .await.map_err(|_|"Failsafe 점검 중단".to_string())?;
    }
    if !isolated || request.model!=oem_recovery::MODEL || !transfer_enabled(&request.model) {return Err("AX3000SM과 LAN1 직결을 확인하세요.".into());}
    tauri::async_runtime::spawn_blocking(move || network::with_failsafe(&request,|session| {
        oem_recovery::verify_failsafe(session.source)?;
        session.verify()?;
        session.restore()
    })).await.map_err(|_|"Failsafe 확인 작업이 중단되었습니다. PC 네트워크 상태를 확인하세요.".to_string())?
}
// Non-destructive engineering pilot: never grants a manual verification or OEM receipt.
#[tauri::command]
async fn recovery_pilot_test(app: tauri::AppHandle, request: network::Request, isolated: bool, password: String) -> Result<(),String> {
    let password=recovery_pilot::Password::new(password)?;
    if !isolated || request.model!=oem_recovery::MODEL || !transfer_enabled(&request.model) {return Err("AX3000SM 시험 기기와 LAN1 직결을 확인하세요.".into());}
    tauri::async_runtime::spawn_blocking(move || network::with_failsafe(&request,|session| {
        recovery_pilot::run(session,&password,|stage| {let _=app.emit("pilot-progress",stage);})?;
        session.restore()
    })).await.map_err(|_|"자동 복구 시험이 중단되었습니다. 세션 만료 및 정상 부팅, PC 네트워크 상태를 확인하세요.".to_string())?
}
#[tauri::command]
async fn stock_prepare_auto(window: tauri::WebviewWindow, request: network::Request, isolated: bool, password:String) -> Result<Option<oem_recovery::Prepared>,String> {
    use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
    let password=recovery_pilot::Password::new(password)?;
    if !isolated || request.model!=oem_recovery::MODEL || !transfer_enabled(&request.model) {return Err("AX3000SM 시험 기기와 LAN1 직결을 확인하세요.".into());}
    tauri::async_runtime::spawn_blocking(move || network::with_failsafe(&request,|session| {
        firmware::prepare_stock_auto(&request,session,&password,|stage| {let _=window.emit("pilot-progress",stage);},|inspected| {
            Ok(window.dialog().message(format!("AX3000SM 확인을 마쳤습니다. 계속하면 공유기의 기존 설정·앱·사용자 데이터가 영구 삭제되며, 약 {}MB의 복원 공간을 만듭니다. 4분 안에 선택해 주세요. 삭제한 뒤에는 공유기를 그냥 켜지 말고 바로 RESET 안내를 따라야 합니다. 백업과 제조사 펌웨어를 확인했으며 삭제에 동의합니까?",inspected.available_pebs*124/1024))
                .title("제조사 펌웨어 복원 · 데이터 영구 삭제")
                .kind(MessageDialogKind::Warning).buttons(MessageDialogButtons::OkCancelCustom("데이터 영구 삭제".into(),"취소".into())).parent(&window).blocking_show())
        })
    })).await.map_err(|_|"자동 복원 결과를 확인하지 못했습니다. 전원 및 연결을 유지하고 상태를 직접 점검하세요.".to_string())?
}
#[tauri::command]
async fn failsafe_window_hint(isolated: bool) -> Result<bool,String> {
    if !isolated {return Err("LAN1 직결 및 다른 네트워크 분리를 확인하세요.".into());}
    tauri::async_runtime::spawn_blocking(failsafe_hint::wait).await.map_err(|_|"부팅 신호 감지가 중단되었습니다.".to_string())?
}
#[tauri::command]
async fn stock_prepare_recovery(window:tauri::WebviewWindow, request: network::Request, confirmed: bool) -> Result<oem_recovery::Prepared,String> {
    if confirmed && supports_q(&request.model) {
        use tauri_plugin_dialog::{DialogExt,MessageDialogButtons,MessageDialogKind};
        return tauri::async_runtime::spawn_blocking(move || network::with_failsafe(&request,|s|{
            firmware::reclaim_q(&request,s,||window.dialog()
                .message("공유기의 기존 설정과 앱을 모두 삭제합니다. 삭제한 뒤에는 되돌릴 수 없으니 필요한 설정은 먼저 백업해 주세요. 중간에 전원이나 케이블이 빠지면 공유기가 켜지지 않을 수 있습니다. 끝날 때까지 그대로 두세요. 삭제할까요?")
                .title(format!("{} · 되돌릴 수 없는 삭제",q_name(&request.model)))
                .kind(MessageDialogKind::Warning).buttons(MessageDialogButtons::OkCancelCustom("데이터 영구 삭제".into(),"취소".into()))
                .parent(&window).blocking_show())
        })).await.map_err(|_|"삭제 결과 불명. 전원 유지, 재시도 금지".to_string())?;
    }
    if !confirmed || request.model!=oem_recovery::MODEL || !transfer_enabled(&request.model) {return Err("AX3000SM과 데이터 삭제 동의를 확인하세요.".into());}
    tauri::async_runtime::spawn_blocking(move || network::with_failsafe(&request,|session|firmware::prepare_stock_recovery(&request,session))).await.map_err(|_|"복원 준비 작업 결과를 확인하지 못했습니다. 전원을 유지하고 상태를 점검하세요.".to_string())?
}
#[tauri::command]
fn firmware_clear() -> Result<(), String> { network::end_task(); boot::clear()?; firmware::clear() }
fn stock_model(code:&str)->bool { code==oem_recovery::MODEL || supports_q(code) }

#[tauri::command]
async fn stock_prepare_q(request:network::Request,confirmed:bool,temporary:bool)->Result<Option<oem_recovery::Prepared>,String>{
    if !confirmed || !supports_q(&request.model) || !request.valid(){return Err("지원 환경과 동의를 확인하세요.".into());}
    #[cfg(target_os="macos")]
    if crate::unix_network::address_mode(&request)=="manual"{
        return Err("[Q_DHCP] Mac 유선 IPv4를 DHCP 사용으로 변경한 뒤 읽기 전용 점검을 다시 실행하세요.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        // OEM firmware has no identity CGI and lives on 192.168.0.1. Report it
        // before the temporary address, instead of as an ARP failure.
        if network::q_oem_present(&request)? {
            return Err("[Q_OEM] 이미 제조사 펌웨어가 설치되어 있습니다.".into());
        }
        if temporary {
            #[cfg(windows)]
            return network::with_failsafe(&request, |session| {
                // Same journal, temporary address and peer validation as SM.
                // Only the Q identity CGI is queried. No SSH or reboot here.
                let peer = installer_engine::boot::parse_mac(&session.peer_mac)
                    .ok_or("선택한 공유기의 LAN 주소를 확인하지 못했습니다.")?;
                let route = network::BootRoute { source: session.source, peer };
                firmware::prepare_q(&request, &mut || {
                    session.verify()?;
                    Ok(route)
                }, || session.restore())
            });
            #[cfg(not(windows))]
            return Err("Windows에서만 사용할 수 있는 점검입니다.".into());
        }
        network::with_boot_route_q(&request,|route|firmware::prepare_q(&request,route,||Ok(())))?
    })
        .await.map_err(|_|"읽기 전용 점검 중단".to_string())?
}
#[tauri::command]
async fn q_action(window:tauri::WebviewWindow,request:network::Request,password:String,isolated:bool,upgrade:bool)->Result<(),String>{
    use tauri_plugin_dialog::{DialogExt,MessageDialogButtons,MessageDialogKind};
    let secret=recovery_pilot::Password::new(password)?;
    if !supports_q(&request.model)||!isolated||!request.valid(){return Err("LAN1 직결을 확인하세요.".into());}
    tauri::async_runtime::spawn_blocking(move||{
        // The restart button is the consent for the non-destructive restart. Only the
        // storage expansion, which can lose data, asks again in a native dialog.
        if upgrade && !window.dialog().message("추가 설치를 시작합니다. 설정을 유지하도록 요청하지만 데이터가 사라질 수 있습니다. 백업을 확인하고, 끝날 때까지 전원을 끄지 마세요.")
            .title(q_name(&request.model)).kind(MessageDialogKind::Warning)
            .buttons(MessageDialogButtons::OkCancelCustom("저장공간 넓히기".into(),"취소".into())).parent(&window).blocking_show(){
            return Err("사용자가 취소했습니다.".into());
        }
        let report=if upgrade{Some(boot::stage_two_report(true)?)}else{None};
        let mut started=false;
        let result=network::with_failsafe(&request,|s|{
            started=true;
            match report.as_ref(){
                Some(report)=>firmware::q_upgrade(&request,s,&secret,report),
                None=>firmware::q_auto(&request,s,&secret),
            }
        });
        // Storage expansion is the last stage. Restoration continues with data deletion.
        if upgrade {network::end_task();}
        result.map_err(|message|{
            if !cfg!(target_os="macos") || message.contains("[Q_UNKNOWN]") || message.contains("[Q_DHCP]"){return message;}
            #[cfg(target_os="macos")]
            if let Some(code)=unix_network::diagnostic_code(&message){
                return format!("[Q_NET:{code}] {message}");
            }
            let stage=if started {"Q_VERIFY"} else {"Q_NETWORK"};
            format!("[{stage}] {message}")
        })
    }).await.map_err(|_|"[Q_UNKNOWN] 응답 중단. 전원을 유지하고 상태를 확인하세요.".to_string())?
}
fn q_name(code: &str) -> &'static str {
    installer_engine::devices::q_device(code).map_or("",|d|d.model)
}
// AX3000Q and AX3000SE share one workflow.
fn supports_q(code: &str) -> bool {
    cfg!(any(target_os="macos", target_os="windows")) && installer_engine::devices::is_q(code)
}
fn transfer_enabled(code: &str) -> bool {
    if installer_engine::devices::is_q(code) { return supports_q(code); }
    cfg!(any(target_os = "windows", target_os = "macos", target_os = "linux")) && installer_engine::recovery::transfer_allowed(code)
}
#[derive(Debug, Serialize)]
struct ProbeFailure { message:String, code:&'static str }
impl ProbeFailure {
    fn new(message:String)->Self {
        #[cfg(any(target_os="macos",target_os="linux"))]
        let code=unix_network::diagnostic_code(&message).unwrap_or("probe_failed");
        #[cfg(not(any(target_os="macos",target_os="linux")))]
        let code="probe_failed";
        Self{message,code}
    }
}
#[tauri::command]
async fn recovery_probe(request: network::Request) -> Result<network::Status,ProbeFailure> {
    tauri::async_runtime::spawn_blocking(move || network::probe(&request).map_err(ProbeFailure::new)).await.map_err(|_| ProbeFailure::new("복구 연결 확인 작업이 중단되었습니다.".into()))?
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct TransferProgress { acknowledged: usize, total: usize }
#[derive(Clone, Copy)]
enum TransferPhase { Revalidating, Preparing, Transferring, Unknown }
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct TransferFailure { message: String, code: &'static str, transfer_not_started: bool, #[serde(skip_serializing_if="Option::is_none")] tftp: Option<installer_engine::tftp::TransferStats> }
impl TransferFailure {
    fn new(message:String,phase:TransferPhase)->Self {
        let fallback=match phase {
            TransferPhase::Revalidating=>"recovery_revalidate_failed",
            TransferPhase::Preparing=>"transfer_prepare_failed",
            TransferPhase::Transferring=>"transfer_io_failed",
            TransferPhase::Unknown=>"transfer_outcome_unknown",
        };
        #[cfg(any(target_os="macos",target_os="linux"))]
        let code=if matches!(phase,TransferPhase::Revalidating) {unix_network::diagnostic_code(&message).unwrap_or(fallback)} else {fallback};
        #[cfg(not(any(target_os="macos",target_os="linux")))]
        let code=fallback;
        Self{message,code,transfer_not_started:matches!(phase,TransferPhase::Revalidating|TransferPhase::Preparing),tftp:None}
    }
}
#[tauri::command]
async fn recovery_transfer(app: tauri::AppHandle, request: network::Request, expected_mac: String, confirmed: bool, restore_stock: Option<bool>, stock_direct_boot: Option<bool>, local_factory: Option<bool>) -> Result<boot::Report,TransferFailure> {

    if !confirmed || !transfer_enabled(&request.model) || (restore_stock==Some(true) && local_factory==Some(true)) { return Err(TransferFailure::new("지원되지 않는 기기 또는 환경이거나 설치 확인이 필요합니다.".into(),TransferPhase::Preparing)); }
    tauri::async_runtime::spawn_blocking(move || {
        let mut phase=TransferPhase::Revalidating;
        let mut tftp_summary=None;
        let _=app.emit("boot-progress",BootProgress{stage:"revalidating",remaining:0});
        let result=network::with_recovery(&request,&expected_mac,|session| {
        phase=TransferPhase::Preparing;
        boot::clear()?;
        let (image,stock)=if restore_stock==Some(true) {
            (None,Some(firmware::take_stock(&request,&expected_mac,stock_direct_boot==Some(true))?))
        } else {(Some(firmware::take_for_transfer(&request.model,local_factory==Some(true))?),None)};
        let info=match (&image,&stock) {
            (Some(image),None)=>image.info(),
            (None,Some(stock))=>stock.info(),
            _=>return Err("펌웨어 준비 상태 오류".into()),
        };
        let total = info.size_bytes;
        let mut last = 0;
        // After this point even zero acknowledged bytes cannot prove no data was sent.
        phase=TransferPhase::Transferring;
        let _=app.emit("boot-progress",BootProgress{stage:"transferring",remaining:0});
        let progress=|acknowledged:usize| {
            if acknowledged.saturating_sub(last) >= 65536 || acknowledged == total {
                last=acknowledged;
                let _ = app.emit("recovery-progress", TransferProgress { acknowledged, total });
            }
        };
        let mut stats=installer_engine::tftp::TransferStats::default();
        #[cfg(windows)]
        let mut permit=None;
        #[cfg(windows)]
        let mut firewall_failed=false;
        #[cfg(windows)]
        let mut post_rule_check_failed=false;
        // End the socket setup closure's borrows before Windows permit cleanup.
        let transfer_result={
            let mut setup=|socket:&std::net::UdpSocket|{
                session.configure_transfer_socket(socket)?;
                #[cfg(windows)]
                {
                    match firewall::Permit::open(&request,socket) {
                        Ok(p)=>{permit=Some(p);let _=app.emit("firewall-status","win_firewall_ready");},
                        Err(e)=>{firewall_failed=true;let _=app.emit("firewall-status","win_firewall_prepare_failed");return Err(e);}
                    }
                    // Rule creation can take seconds. Recheck the journal, route and
                    // peer before permitting the first WRQ on this same socket.
                    if let Err(e)=session.revalidate_transfer_peer(&expected_mac) {
                        post_rule_check_failed=true;return Err(e);
                    }
                }
                let _=app.emit("transfer-socket-ready",());
                Ok(())
            };
            match (&image,&stock) {
                (Some(firmware::InstallImage::Hub(image)),None)=>installer_engine::recovery::transfer(&request.model,image,progress,&mut stats,&mut setup),
                (Some(firmware::InstallImage::Local(image)),None)=>installer_engine::recovery::transfer_local_factory(&request.model,image,progress,&mut stats,&mut setup),
                (None,Some(stock))=>installer_engine::recovery::transfer_stock(&request.model,stock,progress,&mut stats,&mut setup),
                _=>unreachable!(),
            }
        };
        #[cfg(windows)]
        if let Some(permit)=permit {
            let code=if permit.finish().is_ok(){"win_firewall_clean"}else{"win_firewall_cleanup_failed"};
            let _=app.emit("firewall-status",code);
        }
        // Publish exact final counters before the safety wait, even on partial transfer.
        // The failure payload also carries the summary if the WebView misses this event.
        if stats.valid() {
            let _=app.emit("recovery-progress",TransferProgress{acknowledged:stats.acknowledged_bytes,total});
            let _=app.emit("tftp-summary",stats.clone());
            tftp_summary=Some(stats);
        }
        if let Err(e) = transfer_result {
            #[cfg(windows)]
            if post_rule_check_failed {
                phase=TransferPhase::Revalidating;
                return Err("방화벽 설정 후 공유기 연결이 달라졌습니다. 기존 설정을 복원한 뒤 다시 연결하세요.".into());
            }
            #[cfg(windows)]
            if firewall_failed {
                // Socket setup failed before the first datagram; no firmware was sent.
                phase=TransferPhase::Preparing;
                return Err("Windows에서 복구용 통신 허용 규칙을 만들지 못했습니다. 관리자 권한과 방화벽 정책을 확인하세요.".into());
            }
            // A missing final ACK does not mean the router is not writing flash.
            boot::settle("failure_settling", |stage,remaining| {
                let _ = app.emit("boot-progress", BootProgress { stage, remaining });
            });
            return Err(format!("TFTP 전송 결과를 확인하지 못했습니다 ({:?}). 전원을 끄지 말고 장치 상태를 확인하세요. 자동 재전송하지 않습니다.",e.kind()));
        }
        drop(image);
        drop(stock);
        if restore_stock==Some(true) {
            return Ok(boot::complete_stock(session,&request,&expected_mac,&info,|stage,remaining| {
                let _=app.emit("boot-progress",BootProgress{stage,remaining});
            }));
        }
        Ok(boot::complete(session,&request,&expected_mac,&info,local_factory==Some(true),|stage,remaining| {
            let _ = app.emit("boot-progress", BootProgress { stage, remaining });
        }))
        }, || { let _ = app.emit("boot-progress", BootProgress { stage:"failure_restoring", remaining:0 }); });
        result.map_err(|message|{let mut failure=TransferFailure::new(message,phase);failure.tftp=tftp_summary;failure})
    }).await.map_err(|_| TransferFailure::new("전송 작업이 중단되었습니다. 전원을 끄지 말고 장치 상태를 확인하세요.".into(),TransferPhase::Unknown))?
}
#[cfg(test)]
mod transfer_failure_tests {
    use super::*;
    #[test] fn only_native_preflight_can_confirm_no_transfer(){
        for (phase,not_started,code) in [(TransferPhase::Revalidating,true,"recovery_revalidate_failed"),(TransferPhase::Preparing,true,"transfer_prepare_failed"),(TransferPhase::Transferring,false,"transfer_io_failed"),(TransferPhase::Unknown,false,"transfer_outcome_unknown")] {
            let error=TransferFailure::new("test".into(),phase);
            assert_eq!(error.transfer_not_started,not_started);
            assert_eq!(error.code,code);
        }
    }
}
#[derive(Clone, Serialize)]
struct BootProgress { stage: &'static str, remaining: u64 }
#[tauri::command]
async fn boot_recheck() -> Result<boot::Report,String> {
    tauri::async_runtime::spawn_blocking(boot::recheck).await.map_err(|_| "웹사이트 확인 작업 중단".to_string())?
}
#[tauri::command]
async fn sysupgrade_export(window:tauri::WebviewWindow,optimization_approved:Option<bool>,expected_allocation:Option<installer_engine::boot::Allocation>)->Result<Option<installer_engine::firmware::FirmwareInfo>,String>{
    use tauri_plugin_dialog::DialogExt;
    tauri::async_runtime::spawn_blocking(move||{
        let approved=optimization_approved.unwrap_or(false);
        let report=boot::stage_two_report(approved)?;
        if approved && (report.storage!="persistent" || expected_allocation.is_none() || report.allocation!=expected_allocation) {
            return Err("저장공간 상태가 변경되었습니다. 웹사이트를 다시 확인한 후 동의해 주세요.".into());
        }
        firmware::export_companion(&report,approved,|name|window.dialog().file().set_parent(&window)
            .set_title("추가 설치 파일 저장").set_file_name(name).add_filter("펌웨어 파일", &["bin"])
            .blocking_save_file().map(|file|file.into_path().map_err(|_|"로컬 파일을 선택하세요.".to_string())).transpose())
    }).await.map_err(|_|"Sysupgrade 파일 저장 작업 중단".to_string())?
}
#[tauri::command]
async fn boot_open() -> Result<(),String> {
    tauri::async_runtime::spawn_blocking(boot::open).await.map_err(|_| "브라우저 실행 작업 중단".to_string())?
}
#[tauri::command]
async fn stock_boot_open()->Result<(),String>{
    tauri::async_runtime::spawn_blocking(boot::open_stock).await.map_err(|_|"제조사 페이지 확인 작업 중단".to_string())?
}
#[tauri::command]
fn diagnostics_save(app: tauri::AppHandle, report: diagnostics::Report)->Result<String,String>{diagnostics::save(app,report)}
// Use the normal CloseRequested path, which checks the operation lock and
// restores networking/cleans the firewall. Never force-destroy or exit here.
#[tauri::command]
async fn close_installer(window: tauri::WebviewWindow) -> Result<(), String> {
    if window.label() != "main" { return Err("지원하지 않는 창입니다.".into()); }
    window.close().map_err(|_| "설치 프로그램을 종료하지 못했습니다.".to_string())
}
fn main() {
    if let Some(code)=recovery_pilot::askpass_entry() {std::process::exit(code);}
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    if unsafe { libc::geteuid() } == 0 { panic!("Run the GUI as a normal user, not root"); }
    #[cfg(any(target_os = "windows", target_os = "macos", target_os = "linux"))]
    let _instance = network::instance_lock().expect("Another installer is running or the recovery directory is inaccessible");
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![list_devices, list_adapters, platform_info, network_status, network_apply, network_restore, network_use_dhcp, firmware_prepare, stock_prepare, stock_verify_failsafe, failsafe_window_hint, stock_prepare_recovery, firmware_clear, recovery_probe, recovery_transfer, boot_open, stock_boot_open, boot_recheck, sysupgrade_export, diagnostics_save, local_factory_prepare, local_manifest_prepare, recovery_pilot_test, stock_prepare_auto, openssh_notices, recovery_link, stock_prepare_q, q_action, close_installer, beta_test_enabled])
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                #[cfg(any(target_os = "windows", target_os = "macos", target_os = "linux"))]
                {
                    // Reject close during an operation; otherwise restore the network.
                    let result = network::close();
                    if let Err(e) = result { api.prevent_close(); let _ = window.emit("network-restore-error", e); }
                }
                #[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
                let _ = (window,api);
            }
        })
        .build(tauri::generate_context!())
        .expect("SmartSafeHub Installer failed to start")
        .run(|app,event| {
            // macOS Cmd+Q and desktop exit paths must not bypass network cleanup.
            #[cfg(any(target_os = "macos", target_os = "linux"))]
            if let tauri::RunEvent::ExitRequested { api, .. } = event {
                if let Err(e)=network::close() { api.prevent_exit(); let _=app.emit("network-restore-error",e); }
            }
            #[cfg(not(any(target_os = "macos", target_os = "linux")))]
            let _=(app,event);
        });
}
