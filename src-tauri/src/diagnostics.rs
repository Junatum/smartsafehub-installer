//! Local, opt-in export of bounded categorical events. No tokens, raw errors or addresses.
use serde::{Deserialize, Serialize};
use std::{fs::{self, OpenOptions}, io::Write, time::{SystemTime, UNIX_EPOCH}};
use tauri::Manager;
#[derive(Deserialize, Serialize)]
#[serde(rename_all="snake_case")]
enum Code {
    FirmwareStart,FirmwareReady,FirmwareFailed,AdapterFound,AdapterMissing,AdapterFailed,
    NetworkApply,NetworkApplied,NetworkFailed,RestoreStart,Restored,RestoreFailed,
    ResetIdle,ResetWaitOff,ResetWaitOn,ResetCountdown,ResetDone,ResetTimeout,ResetLedConfirmed,
    ProbeStart,ProbeFound,ProbeFailed,TransferStart,TransferAcked,TransferFailed,
    BootSettling,BootRestoring,BootChecking,BootFailureSettling,BootFailureRestoring,
    WebReady,WebUnconfirmed,IdentityMatch,IdentityMismatch,IdentityUnavailable,Finish,
}
#[derive(Deserialize, Serialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct Event { code:Code, elapsed_ms:u64 }
#[derive(Deserialize, Serialize)]
#[serde(rename_all="snake_case")]
enum Mode { Install, Simulation }
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Report { mode:Mode, model:Option<String>, events:Vec<Event> }
impl Report {
    fn valid(&self)->bool {
        self.model.as_deref().map_or(true,|m|installer_engine::devices::find(m).is_some()) && self.events.len()<=256 && self.events.iter().all(|e|e.elapsed_ms<=86_400_000)
    }
}
pub fn save(app:tauri::AppHandle, report:Report)->Result<String,String>{
    if !report.valid(){return Err("진단 정보 형식이 올바르지 않습니다.".into());}
    let dir=app.path().app_data_dir().map_err(|_|"진단 저장 경로 확인 실패")?.join("diagnostics");
    fs::create_dir_all(&dir).map_err(|_|"진단 저장 폴더 생성 실패")?;
    let timestamp=SystemTime::now().duration_since(UNIX_EPOCH).map_err(|_|"시스템 시간 오류")?.as_nanos();
    let path=dir.join(format!("install-{timestamp}.json"));
    let mut opts=OpenOptions::new();opts.write(true).create_new(true);
    #[cfg(unix)] {use std::os::unix::fs::OpenOptionsExt;opts.mode(0o600);}
    let bytes=serde_json::to_vec_pretty(&serde_json::json!({"schema":1,"version":env!("CARGO_PKG_VERSION"),"platform":std::env::consts::OS,"report":report})).map_err(|_|"진단 직렬화 실패")?;
    let mut file=opts.open(&path).map_err(|_|"진단 파일 생성 실패")?;
    file.write_all(&bytes).and_then(|_|file.sync_all()).map_err(|_|"진단 파일 저장 실패")?;
    Ok(path.to_string_lossy().into_owned())
}
#[cfg(test)] mod tests {
    use super::*;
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
    #[test] fn reject_unknown_diagnostic_fields_and_codes(){
        assert!(serde_json::from_str::<Report>(r#"{"mode":"install","model":null,"events":[{"code":"firmware_start","elapsedMs":1}]}"#).unwrap().valid());
        assert!(serde_json::from_str::<Report>(r#"{"mode":"install","model":null,"events":[{"code":"token","elapsedMs":1}]}"#).is_err());
        assert!(serde_json::from_str::<Report>(r#"{"mode":"install","model":null,"events":[],"password":"secret"}"#).is_err());
    }
}
