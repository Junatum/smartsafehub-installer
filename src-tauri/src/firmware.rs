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
struct StockReceipt { request: crate::network::Request, peer_mac: String }
struct StockCache { image: installer_engine::stock::LocalStock, receipt: Option<StockReceipt> }
static STOCK: Mutex<Option<StockCache>> = Mutex::new(None);
pub fn prepare_stock(code:&str,bytes:&[u8],confirmed:bool)->Result<FirmwareInfo,String> {
    let mut cache=CACHE.try_lock().map_err(|_|"펌웨어 준비 작업이 진행 중입니다.")?;
    let mut stock=STOCK.try_lock().map_err(|_|"펌웨어 준비 작업이 진행 중입니다.")?;
    *cache=None;
    *stock=None;
    if code!=crate::oem_recovery::MODEL {return Err("공식 펌웨어 복원 준비는 AX3000SM 시험 기기만 지원합니다.".into());}
    let image=installer_engine::stock::prepare(code,bytes,confirmed)?;
    let info=image.info();
    *stock=Some(StockCache{image,receipt:None});
    Ok(info)
}
// Called only under the native network operation lock; lock order matches transfer.
pub fn prepare_stock_recovery(req:&crate::network::Request, session:&crate::network::FailsafeSession)->Result<crate::oem_recovery::Prepared,String> {
    let _cache=CACHE.try_lock().map_err(|_|"펌웨어 준비 작업이 진행 중입니다.")?;
    let mut stock=STOCK.try_lock().map_err(|_|"펌웨어 준비 작업이 진행 중입니다.")?;
    let entry=stock.as_mut().ok_or("공식 펌웨어 파일을 먼저 선택하세요.")?;
    if entry.receipt.is_some() {return Err("이미 복원 준비를 완료했습니다. 일반 부팅하지 말고 복구 모드로 진입하세요.".into());}
    let size=entry.image.bytes_for(&req.model)?.len();
    let prepared=crate::oem_recovery::prepare(session.source,size)?;
    session.verify()?;
    session.restore()?;
    entry.image.bytes_for(&req.model)?; // Never authorize an expired image after deletion.
    entry.receipt=Some(StockReceipt{request:req.clone(),peer_mac:prepared.boot_mac.clone()});
    Ok(prepared)
}

fn receipt_matches(receipt:Option<&StockReceipt>, req:&crate::network::Request, peer:&str)->bool {
    req.model==crate::oem_recovery::MODEL && receipt.is_some_and(|r|r.request==*req && r.peer_mac.eq_ignore_ascii_case(peer))
}

pub fn take_stock(req:&crate::network::Request, peer:&str, direct_boot:bool)->Result<installer_engine::stock::LocalStock,String> {
    let _cache=CACHE.try_lock().map_err(|_|"펌웨어 준비 작업이 진행 중입니다.")?;
    let mut stock=STOCK.try_lock().map_err(|_|"펌웨어 준비 작업이 진행 중입니다.")?;
    let entry=stock.take().ok_or("공식 펌웨어 파일을 먼저 선택하세요.")?;
    if !direct_boot || !receipt_matches(entry.receipt.as_ref(),req,peer) {
        return Err("현재 파일·어댑터와 일치하는 Failsafe 복원 준비 결과 또는 동일한 복구 MAC을 확인하지 못했습니다. 공식 펌웨어 전송을 중단합니다.".into());
    }
    entry.image.bytes_for(&req.model)?;
    Ok(entry.image)
}

#[cfg(test)] mod stock_recovery_tests {
    use super::*;
    use crate::network::Request;
    fn req(model:&str,index:u32)->Request {serde_json::from_value(serde_json::json!({"model":model,"index":index,"guid":"11111111-2222-3333-4444-555555555555","mac":"02-11-22-33-44-55"})).unwrap()}
    #[test] fn receipt_requires_exact_request_and_peer() {
        let r=req(crate::oem_recovery::MODEL,4);
        let receipt=StockReceipt{request:r.clone(),peer_mac:"02-AA-BB-CC-DD-EE".into()};
        assert!(!receipt_matches(None,&r,"02-AA-BB-CC-DD-EE"));
        assert!(receipt_matches(Some(&receipt),&r,"02-aa-bb-cc-dd-ee"));
        assert!(!receipt_matches(Some(&receipt),&r,"02-AA-BB-CC-DD-EF"));
        assert!(!receipt_matches(Some(&receipt),&req(crate::oem_recovery::MODEL,5),"02-AA-BB-CC-DD-EE"));
        assert!(!receipt_matches(Some(&receipt),&req("iptime-ax3000se",4),"02-AA-BB-CC-DD-EE"));
    }
}
