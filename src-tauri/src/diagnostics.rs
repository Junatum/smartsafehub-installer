//! Local, opt-in export of bounded events, TFTP counters, firmware identity and redacted error text.
//! Addresses, paths, file names and long tokens are hidden here, whatever the UI sends.
use serde::{Deserialize, Serialize};
use std::{fs::{self, OpenOptions}, io::Write, path::Path, time::{SystemTime, UNIX_EPOCH}};
use tauri::Manager;
#[derive(Deserialize, Serialize)]
#[serde(rename_all="snake_case")]
enum Code {
    QNetworkFailed,QVerifyFailed,QAutoStart,QAutoReady,QAutoFailed,QDhcpRequired,#[serde(rename="q_before_767_free_0")] QBefore767Free0,#[serde(rename="q_after_265_free_502")] QAfter265Free502,QUpgradeStart,QUpgradeScheduled,QUpgradeVerified,QUpgradeFailed,QOutcomeUnknown,QCheckCompact,QCheckExpanded,QCheckFailed,QOemPresent,FirmwareStart,FirmwareReady,FirmwareFailed,AdapterFound,AdapterMissing,AdapterFailed,
    NetworkApply,NetworkApplied,NetworkFailed,WinFirewallReady,WinFirewallClean,WinFirewallPrepareFailed,WinFirewallCleanupFailed,WinNetworkBootAddress,WinNetworkBootRoute,WinNetworkBootArp,WinNetworkBootNeighbor,WinNetworkAdmin,WinNetworkPending,WinNetworkBaseline,WinNetworkBaselineInterfaceCount,WinNetworkBaselineDhcpMode,WinNetworkBaselineSavedAddress,WinNetworkBaselineSavedRoute,WinNetworkBaselineActiveAddress,WinNetworkBaselineActiveRoute,WinNetworkBaselineStaticIncomplete,WinNetworkBaselineStaticAddress,WinNetworkBaselineStaticRoute,WinNetworkAddressInUse,WinNetworkSubnetConflict,WinNetworkAdapter,WinNetworkSnapshotInterface,WinNetworkSnapshotAddress,WinNetworkSnapshotRoute,WinNetworkSnapshotDns,WinNetworkNetsh,WinNetworkDhcp,AddressAutoStart,AddressAutoDone,AddressAutoCancelled,AddressAutoFailed,WinNetworkAlias,WinNetworkVerify,WinNetworkPersistent,WinNetworkConfigChanged,WinNetworkOther,WinNetworkRollback,WinNetworkStart,WinNetworkExit,WinNetworkResponse,RestoreStart,Restored,RestoreFailed,
    ResetIdle,ResetWaitOff,ResetWaitOn,ResetBuffer,ResetCountdown,ResetDone,ResetTimeout,ResetLedConfirmed,
    ProbeStart,ProbeFound,ProbeNoResponse,ProbeFailed,TransferStart,TransferAcked,TransferFailed,
    RecoveryRevalidateStart,TransferIoStart,TransferSocketReady,TransferNotStarted,RecoveryRevalidateFailed,TransferPrepareFailed,TransferIoFailed,TransferOutcomeUnknown,
    AuthorizationCancelled,AuthorizationFailed,AuthorizationUnknown,NetworkCommandFailed,ArpRefreshFailed,ProbeArpLookupFailed,ProbePingFailed,ProbeLocalNetworkDenied,
    BootSettling,BootRestoring,BootChecking,BootFailureSettling,BootFailureRestoring,
    WebReady,WebUnconfirmed,IdentityMatch,IdentityMismatch,IdentityUnavailable,StorageFactoryPending,StoragePersistent,StorageVolatile,StorageInvalid,StorageInitializing,StorageUnknown,FailsafeVerifyStart,FailsafeVerified,FailsafeVerifyFailed,StockRecoveryPrepareStart,StockRecoveryPrepared,StockOemVolumePrepared,StockRecoveryPrepareFailed,StockManualRequired,StockManualConfirmed,StockHttpReady,StockHttpUnconfirmed,StockResetConfirmed,BootCheckingTemporary,BootRestoringVerified,PilotNetworkDhcp,PilotNetworkManual,PilotNetworkUnknown,PilotSupport,PilotArming,PilotReconnecting,PilotInspecting,PilotApproval,PilotPreparing,PilotReady,PilotReturning,PilotLinkDown,PilotRouteGap,PilotAliasLost,PilotConflict,PilotKeySource,PilotKeyTransport,PilotKeyMissing,PilotKeyForbidden,PilotKeyRedirect,PilotKeyHttp,PilotKeyInvalid,PilotInspectConnect,PilotInspectAuth,PilotInspectKex,PilotInspectHostKey,PilotInspectKeyRejected,PilotInspectRetry,PilotWaitingReturn,PilotNormalApiReturned,PilotApprovalExpired,PilotInspectCommand,PilotInspectRemote,Finish,
    BootRouteNotChecked,BootRoutePending,BootRouteUnavailable,BootRouteMissing,BootRoutePeerMismatch,BootRouteError,BootRoutePermission,BootRouteNeighbor,BootRoutePing,BootRouteChanged,BootRouteOk,BootHttpNotChecked,BootHttpSource,BootHttpClient,BootHttpTimeout,BootHttpConnect,BootHttpTransport,BootHttpRedirect,BootHttpForbidden,BootHttpMissing,BootHttpUnavailable,BootHttpStatus,BootHttpFormat,BootHttpBody,BootHttpJson,BootHttpSchema2,BootHttpSchema3,BootHttpSchema4,BootHttpSchema6,BootHttpSchema5,BootHttpSchema5Unsupported,BootHttpPeerMismatch,BootShellNotChecked,BootShellReady,BootShellNoHttp,BootShellRedirect,BootShellOther,StageTwoRequired,StageTwoNotRequired,StageTwoUnverified,StorageOptimizationAvailable,StorageOptimizationExported,StorageOptimizationExpanded,StageTwoExported,StageTwoStorageReady,OverlayMetadataStale,
}
#[derive(Deserialize, Serialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct Event { code:Code, elapsed_ms:u64 }
#[derive(Deserialize, Serialize)]
#[serde(rename_all="snake_case")]
enum Mode { Install, Restore, Simulation }
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Report { mode:Mode, model:Option<String>, events:Vec<Event>, #[serde(default,skip_serializing_if="Option::is_none")] tftp:Option<installer_engine::tftp::TransferStats>, #[serde(default,skip_serializing_if="Vec::is_empty")] notes:Vec<Note>, #[serde(default,skip_serializing_if="Option::is_none")] installed:Option<Installed> }
#[derive(Deserialize, Serialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct Note { elapsed_ms:u64, text:String }
#[derive(Deserialize, Serialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct Installed { expected_version:Option<String>, expected_build_id:Option<String>, actual_build_id:Option<String>, expected_sha256:Option<String>, storage:Option<String>, same_mac:bool }
impl Installed {
    fn valid(&self)->bool {
        [&self.expected_version,&self.expected_build_id,&self.actual_build_id,&self.expected_sha256,&self.storage].into_iter().flatten()
            .all(|v|!v.is_empty() && v.len()<=128 && v.bytes().all(|b|b.is_ascii_alphanumeric()||b"._+-".contains(&b)))
    }
}
// Error text is mostly fixed native wording. Replace any ASCII word that could identify a PC, router or file.
fn redact(text:&str)->String {
    fn hide(word:&str)->Option<&'static str> {
        if !word.bytes().any(|b|b.is_ascii_alphanumeric()) {return None;}
        let core=word.trim_matches(|c:char|".,:;-_".contains(c));
        let hex=|s:&str|!s.is_empty() && s.bytes().all(|b|b.is_ascii_hexdigit());
        let lower=core.to_ascii_lowercase();
        if word.contains('\\') || word.starts_with('/') || word.starts_with('~') || word.contains("://") || word.matches('/').count()>1 {return Some("[경로]");}
        if word.contains('@') {return Some("[주소]");}
        let host=core.split('/').next().unwrap_or(core);
        let quad=|s:&str|{let p:Vec<_>=s.split('.').collect();p.len()==4 && p.iter().all(|n|!n.is_empty() && n.len()<=3 && n.bytes().all(|b|b.is_ascii_digit()))};
        if quad(host) || quad(host.split(':').next().unwrap_or(host)) {return Some("[주소]");}
        for separator in [':','-'] {
            let parts:Vec<_>=core.split(separator).collect();
            if parts.len()==6 && parts.iter().all(|p|p.len()<=2 && hex(p)) {return Some("[주소]");}
        }
        if core.matches(':').count()>1 && core.split(':').all(|p|p.is_empty()||hex(p)) {return Some("[주소]");}
        if core.len()==12 && hex(core) && core.bytes().any(|b|b.is_ascii_digit()) {return Some("[주소]");}
        if [".bin",".img",".itb",".trx",".json",".exe",".key",".pub",".txt",".log"].iter().any(|e|lower.ends_with(e) && lower.len()>e.len()) {return Some("[파일]");}
        if core.len()>=32 && core.bytes().any(|b|b.is_ascii_digit()) && core.bytes().all(|b|b.is_ascii_alphanumeric()||b"+/=_-".contains(&b)) {return Some("[값]");}
        None
    }
    let ascii=|c:char|c.is_ascii_alphanumeric()||"._:/\\~%@+=?&#-".contains(c);
    let (mut out,mut word)=(String::new(),String::new());
    for c in text.chars().map(|c|if c.is_control(){' '}else{c}).chain(std::iter::once('\0')) {
        if ascii(c) {word.push(c);continue;}
        if !word.is_empty() {out.push_str(hide(&word).unwrap_or(&word));word.clear();}
        if c!='\0' {out.push(c);}
    }
    out
}
impl Report {
    fn valid(&self)->bool {
        self.model.as_deref().map_or(true,|m|installer_engine::devices::find(m).is_some() || crate::supports_q(m)) && self.events.len()<=256 && self.events.iter().all(|e|e.elapsed_ms<=86_400_000) && self.tftp.as_ref().map_or(true,|t|!matches!(self.mode,Mode::Simulation) && t.valid())
            && self.notes.len()<=20 && self.notes.iter().all(|n|n.elapsed_ms<=86_400_000 && !n.text.is_empty() && n.text.chars().count()<=400)
            && self.installed.as_ref().map_or(true,Installed::valid)
            && !(matches!(self.mode,Mode::Simulation) && (!self.notes.is_empty() || self.installed.is_some()))
    }
}
pub fn save(app:tauri::AppHandle, report:Report)->Result<String,String>{
    let dir=app.path().download_dir().map_err(|_|"다운로드 폴더를 찾을 수 없습니다.")?;
    let timestamp=SystemTime::now().duration_since(UNIX_EPOCH).map_err(|_|"시스템 시간 오류")?.as_nanos();
    save_to_download_dir(&dir,report,timestamp)
}

// Only the native path resolver chooses the destination. Return a basename, not a home path.
fn save_to_download_dir(dir:&Path, mut report:Report, timestamp:u128)->Result<String,String>{
    if !report.valid(){return Err("진단 정보 형식이 올바르지 않습니다.".into());}
    for note in &mut report.notes {note.text=redact(&note.text);}
    let filename=format!("smartsafehub-diagnostics-{timestamp}.json");
    let path=dir.join(&filename);
    let bytes=serde_json::to_vec_pretty(&serde_json::json!({"schema":1,"version":env!("CARGO_PKG_VERSION"),"platform":std::env::consts::OS,"report":report})).map_err(|_|"진단 직렬화 실패")?;
    fs::create_dir_all(dir).map_err(|_|"다운로드 폴더 생성 실패")?;
    let mut opts=OpenOptions::new();opts.write(true).create_new(true);
    #[cfg(unix)] {use std::os::unix::fs::OpenOptionsExt;opts.mode(0o600);}
    let mut file=opts.open(&path).map_err(|_|"진단 파일 생성 실패")?;
    if file.write_all(&bytes).and_then(|_|file.sync_all()).is_err(){
        drop(file);
        let _=fs::remove_file(&path);
        return Err("진단 파일 저장 실패".into());
    }
    Ok(filename)
}
#[cfg(test)] mod tests {
    use super::*;
    #[test] fn error_text_hides_addresses_paths_and_names_but_keeps_the_cause(){
        for (raw,shown) in [
            ("[win_network_boot_arp] LAN1 연결을 확인하지 못했습니다.","[win_network_boot_arp] LAN1 연결을 확인하지 못했습니다."),
            ("[Q_IDENTITY:boot_http_schema6] 16.01.8 또는 15.36.6 원본 .bin과","[Q_IDENTITY:boot_http_schema6] 16.01.8 또는 15.36.6 원본 .bin과"),
            ("192.168.0.101은 사용 중, 10.0.0.1/24, 192.168.1.1:80.","[주소]은 사용 중, [주소], [주소]"),
            ("MAC 70:5D:CC:01:02:03 / 70-5d-cc-01-02-03 / 705dcc010203 / fe80::1","MAC [주소] / [주소] / [주소] / [주소]"),
            (r"C:\Users\kim\a.log 및 /Users/kim/b, https://hub.example/x?token=1","[경로] 및 [경로], [경로]"),
            ("n704_kim.bin 파일 kim@example.com","[파일] 파일 [주소]"),
            ("0123456789abcdef0123456789abcdef","[값]"),
        ] {assert_eq!(redact(raw),shown,"{raw}");}
    }
    #[test] fn notes_and_firmware_identity_are_bounded_and_redacted_in_the_file(){
        let base=serde_json::json!({"mode":"install","model":"iptime-ax3000sm","events":[],"notes":[{"elapsedMs":5,"text":"192.168.0.7 응답 없음"}],
            "installed":{"expectedVersion":"1.1.0","expectedBuildId":"r2-abc","actualBuildId":null,"expectedSha256":"ab12","storage":"persistent","sameMac":true}});
        let parse=|v:&serde_json::Value|serde_json::from_value::<Report>(v.clone());
        let dir=std::env::temp_dir().join(format!("ssh-notes-{}-{}",std::process::id(),SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()));
        let name=save_to_download_dir(&dir,parse(&base).unwrap(),1).unwrap();
        let saved=fs::read_to_string(dir.join(name)).unwrap();fs::remove_dir_all(dir).unwrap();
        assert!(saved.contains("[주소] 응답 없음") && !saved.contains("192.168") && saved.contains("r2-abc"));
        let mut v=base.clone();v["mode"]=serde_json::json!("simulation");assert!(!parse(&v).unwrap().valid());
        let mut v=base.clone();v["notes"][0]["text"]=serde_json::json!("가나".repeat(201));assert!(!parse(&v).unwrap().valid());
        let mut v=base.clone();v["notes"]=serde_json::json!(vec![serde_json::json!({"elapsedMs":1,"text":"x"});21]);assert!(!parse(&v).unwrap().valid());
        let mut v=base.clone();v["installed"]["actualBuildId"]=serde_json::json!("192.168.0.1 /x");assert!(!parse(&v).unwrap().valid());
        for key in ["peerMac","address","password"] {let mut v=base.clone();v["installed"][key]=serde_json::json!("x");assert!(parse(&v).is_err());}
    }
    #[test] fn download_export_returns_filename_and_never_overwrites(){
        let temp=std::env::temp_dir().join(format!("ssh-diagnostics-{}-{}",std::process::id(),SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()));
        let dir=temp.join("Downloads with spaces");
        let report=||serde_json::from_str::<Report>(r#"{"mode":"install","model":null,"events":[{"code":"firmware_start","elapsedMs":1}]}"#).unwrap();
        let name=save_to_download_dir(&dir,report(),123).unwrap();
        assert_eq!(name,"smartsafehub-diagnostics-123.json");
        let path=dir.join(&name);
        let original=fs::read(&path).unwrap();
        let json:serde_json::Value=serde_json::from_slice(&original).unwrap();
        assert_eq!(json["schema"],1);
        assert_eq!(json["version"],env!("CARGO_PKG_VERSION"));
        assert_eq!(json["report"]["events"][0]["code"],"firmware_start");
        #[cfg(unix)] {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(fs::metadata(&path).unwrap().permissions().mode()&0o077,0);
        }
        assert!(save_to_download_dir(&dir,report(),123).is_err());
        assert_eq!(fs::read(&path).unwrap(),original);
        let second=save_to_download_dir(&dir,report(),124).unwrap();
        assert_ne!(name,second);
        assert!(dir.join(second).is_file());
        // A non-directory destination must fail rather than write somewhere else.
        assert!(save_to_download_dir(&path,report(),125).is_err());
        assert_eq!(fs::read(&path).unwrap(),original);
        fs::remove_dir_all(temp).unwrap();
    }
    #[test] fn diagnostic_limits_reject_invalid_reports() {
        let event = serde_json::json!({"code":"firmware_start","elapsedMs":86_400_000});
        for (model, count, elapsed, valid) in [
            ("iptime-ax3000sm", 256, 86_400_000, true),
            ("iptime-ax3000sm", 257, 86_400_000, false),
            ("iptime-ax3000se", 1, 86_400_001, false),
            ("unknown-model", 1, 0, false),
        ] {
            let mut events = vec![event.clone(); count];
            events[0]["elapsedMs"] = serde_json::json!(elapsed);
            let report: Report = serde_json::from_value(serde_json::json!({"mode":"simulation","model":model,"events":events})).unwrap();
            assert_eq!(report.valid(), valid);
        }
        for field in ["token", "address", "rawError"] {
            let mut event = event.clone();
            event[field] = serde_json::json!("private");
            assert!(serde_json::from_value::<Report>(serde_json::json!({"mode":"install","model":null,"events":[event]})).is_err());
        }
    }
    #[test] fn transfer_categories_are_serializable_without_raw_details(){
        for code in ["q_auto_start","q_auto_ready","q_auto_failed","q_dhcp_required","q_before_767_free_0","q_after_265_free_502","q_upgrade_start","q_upgrade_scheduled","q_upgrade_verified","q_upgrade_failed","q_outcome_unknown","recovery_revalidate_start","transfer_io_start","transfer_not_started","recovery_revalidate_failed","transfer_prepare_failed","transfer_io_failed","transfer_outcome_unknown","authorization_cancelled","authorization_failed","authorization_unknown","network_command_failed","arp_refresh_failed"] {
            let report:Report=serde_json::from_value(serde_json::json!({"mode":"install","model":"iptime-ax3000sm","events":[{"code":code,"elapsedMs":1}]})).unwrap();
            assert!(report.valid());
            assert_eq!(serde_json::to_value(report).unwrap()["events"][0]["code"].as_str(),Some(code));
        }
    }
    #[test] fn reset_buffer_is_serializable(){
        let report:Report=serde_json::from_str(r#"{"mode":"install","model":null,"events":[{"code":"reset_buffer","elapsedMs":1}]}"#).unwrap();
        assert!(report.valid());
        assert_eq!(serde_json::to_value(report).unwrap()["events"][0]["code"],"reset_buffer");
    }
    #[test] fn reject_unknown_diagnostic_fields_and_codes(){
        assert!(serde_json::from_str::<Report>(r#"{"mode":"install","model":null,"events":[{"code":"firmware_start","elapsedMs":1}]}"#).unwrap().valid());
        assert!(serde_json::from_str::<Report>(r#"{"mode":"install","model":null,"events":[{"code":"token","elapsedMs":1}]}"#).is_err());
        assert!(serde_json::from_str::<Report>(r#"{"mode":"install","model":null,"events":[],"password":"secret"}"#).is_err());
    }
    #[test] fn tftp_summary_is_optional_bounded_and_rejects_private_fields(){
        let tftp=serde_json::json!({"imageSize":513,"acknowledgedBytes":512,"lastAckBlock":1,"failedBlock":2,"retransmissions":7,"ackTimeouts":8,"sendTimeouts":0,"duplicateAcks":0,"ignoredPackets":0,"interruptedIo":0,"elapsedMs":16000,"outcome":"ack_timeout","peerErrorCode":null,"ioErrorKind":"timed_out"});
        let mut value=serde_json::json!({"mode":"install","model":"iptime-ax3000sm","events":[],"tftp":tftp});
        let report:Report=serde_json::from_value(value.clone()).unwrap();assert!(report.valid());
        assert_eq!(serde_json::to_value(report).unwrap()["tftp"]["failedBlock"],2);
        for key in ["address","filename","rawError","token"] {let mut invalid=value.clone();invalid["tftp"][key]=serde_json::json!("private");assert!(serde_json::from_value::<Report>(invalid).is_err());}
        value["mode"]=serde_json::json!("simulation");assert!(!serde_json::from_value::<Report>(value.clone()).unwrap().valid());
        value["mode"]=serde_json::json!("install");value["tftp"]["acknowledgedBytes"]=serde_json::json!(513);assert!(!serde_json::from_value::<Report>(value).unwrap().valid());
    }

}
