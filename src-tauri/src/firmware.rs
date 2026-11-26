//! Native-only firmware cache. The frontend receives metadata, never bytes or URLs.
use installer_engine::firmware::{self, FirmwareInfo, VerifiedFirmware};
use std::sync::Mutex;
static CACHE: Mutex<Option<VerifiedFirmware>> = Mutex::new(None);

pub fn clear() -> Result<(), String> {
    let mut cache = CACHE.try_lock().map_err(|_| "펌웨어 준비 작업이 진행 중입니다.".to_string())?;
    *cache = None;
    Ok(())
}
pub fn prepare(code: &str) -> Result<FirmwareInfo, String> {
    let mut cache = CACHE.try_lock().map_err(|_| "펌웨어 준비 작업이 진행 중입니다.".to_string())?;
    *cache = None; // A failed attempt must not leave earlier verified data available.
    let firmware = firmware::prepare(code).map_err(|e| e.message().to_string())?;
    let info = firmware.info();
    *cache = Some(firmware);
    Ok(info)
}

/// Consume the verified image before a transfer attempt. No automatic full-image retry.
pub fn take_for_transfer(code: &str) -> Result<VerifiedFirmware,String> {
    let mut cache = CACHE.try_lock().map_err(|_| "펌웨어 준비 작업이 진행 중입니다.".to_string())?;
    let image = cache.take().ok_or("검증된 펌웨어를 먼저 준비하세요.")?;
    image.bytes_for(code).map_err(|e| e.message().to_string())?;
    Ok(image)
}
