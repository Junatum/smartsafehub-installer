//! Native-only firmware cache. The frontend receives metadata, never bytes or URLs.
use installer_engine::firmware::{self, FirmwareInfo, VerifiedFirmware};
use std::sync::Mutex;
static CACHE: Mutex<Option<VerifiedFirmware>> = Mutex::new(None);

pub fn clear() -> Result<(), String> {
    let mut cache = CACHE.try_lock().map_err(|_| "펌웨어 준비 작업이 진행 중입니다.".to_string())?;
    *cache = None;
    *STOCK.try_lock().map_err(|_| "펌웨어 준비 작업이 진행 중입니다.")? = None;
    Ok(())
}
pub fn prepare(code: &str) -> Result<FirmwareInfo, String> {
    let mut cache = CACHE.try_lock().map_err(|_| "펌웨어 준비 작업이 진행 중입니다.".to_string())?;
    *STOCK.try_lock().map_err(|_| "펌웨어 준비 작업이 진행 중입니다.")? = None;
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

// Separate user-selected image type, shared preparation lock. Preparing either kind
// invalidates the other; a transfer can never consume the wrong kind.
static STOCK: Mutex<Option<installer_engine::stock::LocalStock>> = Mutex::new(None);
pub fn prepare_stock(code:&str,bytes:&[u8],confirmed:bool)->Result<FirmwareInfo,String> {
    let mut cache=CACHE.try_lock().map_err(|_|"펌웨어 준비 작업이 진행 중입니다.")?;
    let mut stock=STOCK.try_lock().map_err(|_|"펌웨어 준비 작업이 진행 중입니다.")?;
    *cache=None;
    *stock=None;
    let image=installer_engine::stock::prepare(code,bytes,confirmed)?;
    let info=image.info();
    *stock=Some(image);
    Ok(info)
}
pub fn take_stock(code:&str)->Result<installer_engine::stock::LocalStock,String> {
    let _cache=CACHE.try_lock().map_err(|_|"펌웨어 준비 작업이 진행 중입니다.")?;
    let mut stock=STOCK.try_lock().map_err(|_|"펌웨어 준비 작업이 진행 중입니다.")?;
    let image=stock.take().ok_or("공식 펌웨어 파일을 먼저 선택하세요.")?;
    image.bytes_for(code)?;
    Ok(image)
}
