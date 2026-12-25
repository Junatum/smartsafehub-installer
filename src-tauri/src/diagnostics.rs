//! Local, opt-in export of bounded categorical events and TFTP counters. No tokens, raw errors or addresses.
use serde::{Deserialize, Serialize};
use std::{fs::{self, OpenOptions}, io::Write, path::Path, time::{SystemTime, UNIX_EPOCH}};
use tauri::Manager;
#[derive(Deserialize, Serialize)]
#[serde(rename_all="snake_case")]
enum Code {
    QNetworkFailed,QVerifyFailed,QAutoStart,QAutoReady,QAutoFailed,QDhcpRequired,#[serde(rename="q_before_767_free_0")] QBefore767Free0,#[serde(rename="q_after_265_free_502")] QAfter265Free502,QUpgradeStart,QUpgradeScheduled,QUpgradeVerified,QUpgradeFailed,QOutcomeUnknown,QCheckCompact,QCheckExpanded,QCheckFailed,QOemPresent,FirmwareStart,FirmwareReady,FirmwareFailed,AdapterFound,AdapterMissing,AdapterFailed,
    NetworkApply,NetworkApplied,NetworkFailed,WinFirewallReady,WinFirewallClean,WinFirewallPrepareFailed,WinFirewallCleanupFailed,WinNetworkBootAddress,WinNetworkBootRoute,WinNetworkBootArp,WinNetworkBootNeighbor,WinNetworkAdmin,WinNetworkPending,WinNetworkBaseline,WinNetworkBaselineInterfaceCount,WinNetworkBaselineDhcpMode,WinNetworkBaselineSavedAddress,WinNetworkBaselineSavedRoute,WinNetworkBaselineActiveAddress,WinNetworkBaselineActiveRoute,WinNetworkBaselineStaticIncomplete,WinNetworkBaselineStaticAddress,WinNetworkBaselineStaticRoute,WinNetworkAddressInUse,WinNetworkSubnetConflict,WinNetworkAdapter,WinNetworkSnapshotInterface,WinNetworkSnapshotAddress,WinNetworkSnapshotRoute,WinNetworkSnapshotDns,WinNetworkNetsh,WinNetworkAlias,WinNetworkVerify,WinNetworkPersistent,WinNetworkConfigChanged,WinNetworkOther,WinNetworkRollback,WinNetworkStart,WinNetworkExit,WinNetworkResponse,RestoreStart,Restored,RestoreFailed,
    ResetIdle,ResetWaitOff,ResetWaitOn,ResetBuffer,ResetCountdown,ResetDone,ResetTimeout,ResetLedConfirmed,
    ProbeStart,ProbeFound,ProbeNoResponse,ProbeFailed,TransferStart,TransferAcked,TransferFailed,
    RecoveryRevalidateStart,TransferIoStart,TransferSocketReady,TransferNotStarted,RecoveryRevalidateFailed,TransferPrepareFailed,TransferIoFailed,TransferOutcomeUnknown,
    AuthorizationCancelled,AuthorizationFailed,AuthorizationUnknown,NetworkCommandFailed,ArpRefreshFailed,ProbeArpLookupFailed,ProbePingFailed,ProbeLocalNetworkDenied,
    BootSettling,BootRestoring,BootChecking,BootFailureSettling,BootFailureRestoring,
    WebReady,WebUnconfirmed,IdentityMatch,IdentityMismatch,IdentityUnavailable,StorageFactoryPending,StoragePersistent,StorageVolatile,StorageInvalid,StorageInitializing,StorageUnknown,FailsafeVerifyStart,FailsafeVerified,FailsafeVerifyFailed,StockRecoveryPrepareStart,StockRecoveryPrepared,StockOemVolumePrepared,StockRecoveryPrepareFailed,StockManualRequired,StockManualConfirmed,StockHttpReady,StockHttpUnconfirmed,StockResetConfirmed,StockPersistenceConfirmed,BootCheckingTemporary,BootRestoringVerified,PilotNetworkDhcp,PilotNetworkManual,PilotNetworkUnknown,PilotSupport,PilotArming,PilotReconnecting,PilotInspecting,PilotApproval,PilotPreparing,PilotReady,PilotReturning,PilotLinkDown,PilotRouteGap,PilotAliasLost,PilotConflict,PilotKeySource,PilotKeyTransport,PilotKeyMissing,PilotKeyForbidden,PilotKeyRedirect,PilotKeyHttp,PilotKeyInvalid,PilotInspectConnect,PilotInspectAuth,PilotInspectKex,PilotInspectHostKey,PilotInspectKeyRejected,PilotInspectRetry,PilotWaitingReturn,PilotNormalApiReturned,PilotApprovalExpired,PilotInspectCommand,PilotInspectRemote,Finish,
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
pub struct Report { mode:Mode, model:Option<String>, events:Vec<Event>, #[serde(default,skip_serializing_if="Option::is_none")] tftp:Option<installer_engine::tftp::TransferStats> }
impl Report {
    fn valid(&self)->bool {
        self.model.as_deref().map_or(true,|m|installer_engine::devices::find(m).is_some() || crate::supports_q(m)) && self.events.len()<=256 && self.events.iter().all(|e|e.elapsed_ms<=86_400_000) && self.tftp.as_ref().map_or(true,|t|!matches!(self.mode,Mode::Simulation) && t.valid())
    }
}
pub fn save(app:tauri::AppHandle, report:Report)->Result<String,String>{
    let dir=app.path().download_dir().map_err(|_|"다운로드 폴더를 찾을 수 없습니다.")?;
    let timestamp=SystemTime::now().duration_since(UNIX_EPOCH).map_err(|_|"시스템 시간 오류")?.as_nanos();
    save_to_download_dir(&dir,report,timestamp)
}

// Only the native path resolver chooses the destination. Return a basename, not a home path.
fn save_to_download_dir(dir:&Path, report:Report, timestamp:u128)->Result<String,String>{
    if !report.valid(){return Err("진단 정보 형식이 올바르지 않습니다.".into());}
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
