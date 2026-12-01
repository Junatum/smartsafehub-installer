//! Native-only firmware cache. Hub, developer Factory and OEM sources stay distinct.
//! The frontend receives metadata, never bytes or URLs.
use installer_engine::firmware::{self, FirmwareInfo, VerifiedFirmware};
use std::{sync::Mutex, path::{Path, PathBuf}, fs::File, io::Read};
pub enum InstallImage { Hub(VerifiedFirmware), Local(firmware::LocalFactory) }
impl InstallImage {
    pub fn info(&self) -> FirmwareInfo {
        match self { Self::Hub(image) => image.info(), Self::Local(image) => image.info() }
    }
}
static CACHE: Mutex<Option<InstallImage>> = Mutex::new(None);
static COMPANION: Mutex<Option<firmware::Companion>> = Mutex::new(None);
fn clear_companion()->Result<(),String>{
    *COMPANION.try_lock().map_err(|_|"2단계 파일 작업 진행 중")?=None;Ok(())
}
// This export does not flash the router. The caller must independently revalidate
// the native acknowledged Factory boot context, including the missing-volume state.
pub fn export_companion(report:&crate::boot::Report,pick:impl FnOnce(&str)->Result<Option<PathBuf>,String>)->Result<Option<FirmwareInfo>,String>{
    use std::io::Write;
    let slot=COMPANION.try_lock().map_err(|_|"2단계 파일 작업 진행 중")?;
    let companion=slot.as_ref().ok_or("검증된 Sysupgrade 파일이 없습니다.")?;
    let info=companion.info();
    let bytes=companion.bytes_for(&report.expected_sha256,&report.expected_build_id).map_err(|e|e.message().to_string())?;
    let Some(path)=pick(&info.filename)? else{return Ok(None);};
    let current=crate::boot::stage_two_report()?;
    if current.expected_sha256!=report.expected_sha256 || current.expected_build_id!=report.expected_build_id || current.peer_mac!=report.peer_mac {return Err("설치 대상이 변경되었습니다.".into());}
    if path.extension().and_then(|s|s.to_str())!=Some("bin"){return Err("새 .bin 파일로 저장하세요.".into());}
    let mut file=std::fs::OpenOptions::new().write(true).create_new(true).open(&path).map_err(|_|"새 파일을 만들 수 없습니다. 이미 존재하지 않는 파일 이름을 선택하세요.")?;
    if file.write_all(bytes).and_then(|_|file.sync_all()).is_err(){drop(file);let _=std::fs::remove_file(&path);return Err("Sysupgrade 파일 저장 실패".into());}
    Ok(Some(info))
}

pub fn clear() -> Result<(), String> {
    let mut cache = CACHE.try_lock().map_err(|_| "펌웨어 준비 작업이 진행 중입니다.".to_string())?;
    *cache = None;
    clear_companion()?;
    *STOCK.try_lock().map_err(|_| "펌웨어 준비 작업이 진행 중입니다.")? = None;
    Ok(())
}
pub fn prepare(code: &str) -> Result<FirmwareInfo, String> {
    let mut cache = CACHE.try_lock().map_err(|_| "펌웨어 준비 작업이 진행 중입니다.".to_string())?;
    *STOCK.try_lock().map_err(|_| "펌웨어 준비 작업이 진행 중입니다.")? = None;
    *cache = None; // A failed attempt must not leave earlier verified data available.
    clear_companion()?;
    let firmware = if code==firmware::LOCAL_FACTORY_MODEL {
        let (factory,companion)=firmware::prepare_pair().map_err(|e|e.message().to_string())?;
        *COMPANION.try_lock().map_err(|_|"2단계 파일 작업 진행 중")?=Some(companion);
        factory
    }else{firmware::prepare(code).map_err(|e|e.message().to_string())?};
    let info = firmware.info();
    *cache = Some(InstallImage::Hub(firmware));
    Ok(info)
}

/// Consume the verified image before a transfer attempt. No automatic full-image retry.
pub fn take_for_transfer(code: &str, local: bool) -> Result<InstallImage,String> {
    let mut cache = CACHE.try_lock().map_err(|_| "펌웨어 준비 작업이 진행 중입니다.".to_string())?;
    let image = cache.take().ok_or("검증된 펌웨어를 먼저 준비하세요.")?;
    match (&image, local) {
        (InstallImage::Hub(image), false) => image.bytes_for(code),
        (InstallImage::Local(image), true) => image.bytes_for(code),
        _ => return Err("선택한 펌웨어 설치 방식과 준비된 파일이 다릅니다. 다시 준비하세요.".into()),
    }.map_err(|e| e.message().to_string())?;
    Ok(image)
}

// Separate user-selected image type, shared preparation lock. Preparing either kind
// invalidates the other; a transfer can never consume the wrong kind.
struct StockReceipt { request: crate::network::Request, peer_mac: String }
struct StockCache { image: installer_engine::stock::LocalStock, receipt: Option<StockReceipt>, attempted: bool }
static STOCK: Mutex<Option<StockCache>> = Mutex::new(None);
/// Validate the real, selected basename, not extension metadata from the renderer.
fn stock_extension(path:&Path)->Result<(&str,&'static str),String> {
    let name=path.file_name().and_then(|v|v.to_str()).ok_or("펌웨어 파일 이름을 확인하세요.")?;
    if name.chars().any(|c|c.is_control() || c=='/' || c=='\\') {
        return Err("펌웨어 파일 이름을 확인하세요.".into());
    }
    let (stem,suffix)=name.rsplit_once('.').ok_or("지원하지 않는 펌웨어 파일 확장자입니다.")?;
    if stem.is_empty() || !suffix.bytes().all(|v|v.is_ascii_alphabetic()) {
        return Err("지원하지 않는 펌웨어 파일 확장자입니다.".into());
    }
    let extension=installer_engine::stock::STOCK_EXTENSIONS.iter().copied()
        .find(|ext|ext[1..].eq_ignore_ascii_case(suffix)).ok_or("지원하지 않는 펌웨어 파일 확장자입니다.")?;
    Ok((name,extension))
}

fn read_stock_file(path:&Path)->Result<Vec<u8>,String> {
    use installer_engine::tftp::MAX_IMAGE;
    // Reject directories/special files and oversized files before opening/allocating.
    let valid_size=|meta:&std::fs::Metadata|meta.is_file() && meta.len()>0 && meta.len()<=MAX_IMAGE as u64;
    let metadata=std::fs::metadata(path).map_err(|_|"펌웨어 파일에 접근할 수 없습니다.")?;
    if !valid_size(&metadata) {return Err("일반 펌웨어 파일을 선택하세요. 파일이 비어 있거나 TFTP 용량 한도를 초과하면 안 됩니다.".into());}
    let file=File::open(path).map_err(|_|"펌웨어 파일을 열 수 없습니다.")?;
    let metadata=file.metadata().map_err(|_|"펌웨어 파일 상태를 확인할 수 없습니다.")?;
    if !valid_size(&metadata) {return Err("펌웨어 파일의 크기 또는 종류가 변경되었습니다.".into());}
    // Bound the read even if the file grows after metadata was checked.
    let mut bytes=Vec::with_capacity(metadata.len() as usize);
    file.take(MAX_IMAGE as u64+1).read_to_end(&mut bytes).map_err(|_|"펌웨어 파일을 읽을 수 없습니다.")?;
    if bytes.is_empty() || bytes.len()>MAX_IMAGE || bytes.len() as u64!=metadata.len() {return Err("펌웨어 파일의 크기가 변경되었거나 TFTP 용량 한도를 초과합니다.".into());}
    Ok(bytes)
}

pub fn pick_stock(code:&str,confirmed:bool,pick:impl FnOnce()->Result<Option<PathBuf>,String>)->Result<Option<FirmwareInfo>,String> {
    if !confirmed || code!=crate::oem_recovery::MODEL {return Err("지원 모델과 공식 펌웨어 복원 위험을 확인하세요.".into());}
    // Hold both cache locks through the picker, bounded read and publication. Cancel/error
    // must never leave an older image or its one-use recovery receipt available.
    let mut cache=CACHE.try_lock().map_err(|_|"펌웨어 준비 작업이 진행 중입니다.")?;
    let mut stock=STOCK.try_lock().map_err(|_|"펌웨어 준비 작업이 진행 중입니다.")?;
    *cache=None;
    *stock=None;
    clear_companion()?;
    let Some(path)=pick()? else {return Ok(None);};
    let (name,extension)=stock_extension(&path)?;
    let bytes=read_stock_file(&path)?;
    let image=installer_engine::stock::prepare(code,&bytes,confirmed,extension)?;
    let mut info=image.info();
    info.filename=name.to_owned(); // Only basename metadata goes to the renderer.
    *stock=Some(StockCache{image,receipt:None,attempted:false});
    Ok(Some(info))
}
//// Both local files are selected and verified before any transfer is authorized.
pub fn pick_local_pair(code:&str,build:&str,factory_sha:&str,sys_sha:&str,confirmed:bool,
    pick:impl FnOnce()->Result<Option<PathBuf>,String>,pick_sys:impl FnOnce()->Result<Option<PathBuf>,String>)->Result<Option<FirmwareInfo>,String>{
    let mut cache=CACHE.try_lock().map_err(|_|"펌웨어 준비 작업이 진행 중입니다.")?;
    let mut stock=STOCK.try_lock().map_err(|_|"펌웨어 준비 작업이 진행 중입니다.")?;
    *cache=None;*stock=None;clear_companion()?;
    if !firmware::local_factory_metadata(code,build,factory_sha,confirmed) || sys_sha.len()!=64 || !sys_sha.bytes().all(|b|b.is_ascii_hexdigit()){return Err("동일 빌드의 Factory 및 Sysupgrade SHA-256을 입력하세요.".into());}
    let Some(path)=pick()? else{return Ok(None);};
    let name=path.file_name().and_then(|v|v.to_str()).ok_or("Factory 파일 이름 오류")?;
    let factory=firmware::prepare_local_factory(code,name,read_stock_file(&path)?,build,factory_sha,confirmed).map_err(|e|e.message().to_string())?;
    let Some(path)=pick_sys()? else{return Ok(None);};
    let name=path.file_name().and_then(|v|v.to_str()).ok_or("Sysupgrade 파일 이름 오류")?;
    let info=factory.info();
    let companion=firmware::local_companion(&info,name,read_stock_file(&path)?,sys_sha).map_err(|e|e.message().to_string())?;
    factory.bytes_for(code).map_err(|e|e.message().to_string())?;
    *COMPANION.try_lock().map_err(|_|"2단계 파일 작업 진행 중")?=Some(companion);
    *cache=Some(InstallImage::Local(factory));Ok(Some(info))
}
// Called only under the native network operation lock; lock order matches transfer.
pub fn prepare_stock_recovery(req:&crate::network::Request, session:&crate::network::FailsafeSession)->Result<crate::oem_recovery::Prepared,String> {
    let _cache=CACHE.try_lock().map_err(|_|"펌웨어 준비 작업이 진행 중입니다.")?;
    let mut stock=STOCK.try_lock().map_err(|_|"펌웨어 준비 작업이 진행 중입니다.")?;
    let entry=stock.as_mut().ok_or("공식 펌웨어 파일을 먼저 선택하세요.")?;
    if entry.receipt.is_some() || entry.attempted {return Err("이미 복원 준비를 시도했습니다. 일반 부팅하지 말고 상태를 점검하세요.".into());}
    let size=entry.image.bytes_for(&req.model)?.len();
    let prepared=crate::oem_recovery::prepare(session.source,size)?;
    session.verify()?;
    session.restore()?;
    entry.image.bytes_for(&req.model)?; // Never authorize an expired image after deletion.
    entry.receipt=Some(StockReceipt{request:req.clone(),peer_mac:prepared.boot_mac.clone()});
    Ok(prepared)
}

// Automatic path uses the same one-use receipt, image cache and transfer engine.
// The callback is invoked after a read-only ROM inspection, under both native locks.
pub fn prepare_stock_auto(req:&crate::network::Request, session:&crate::network::FailsafeSession,
    password:&crate::recovery_pilot::Password,progress:impl Fn(&'static str),
    approve:impl FnOnce(&crate::oem_recovery::Prepared)->Result<bool,String>) -> Result<Option<crate::oem_recovery::Prepared>,String> {
    let _cache=CACHE.try_lock().map_err(|_|"펌웨어 준비 작업이 진행 중입니다.")?;
    let mut stock=STOCK.try_lock().map_err(|_|"펌웨어 준비 작업이 진행 중입니다.")?;
    let entry=stock.as_mut().ok_or("공식 펌웨어 파일을 먼저 선택하세요.")?;
    if entry.receipt.is_some() || entry.attempted {return Err("이미 복원 준비를 시도했습니다. 상태를 직접 점검하세요.".into());}
    let minimum=crate::oem_recovery::required_pebs(entry.image.bytes_for(&req.model)?.len());
    let attempted=std::cell::Cell::new(false);
    let result=crate::recovery_pilot::run_restore(session,password,minimum,progress,|inspected| {
        let confirmed=approve(inspected)?;
        if confirmed {entry.image.bytes_for(&req.model)?;}
        Ok(confirmed)
    },|| {entry.image.bytes_for(&req.model)?; attempted.set(true); Ok(())});
    entry.attempted=attempted.get();
    let result=result.map_err(|e|if entry.attempted {format!("{e} 삭제가 시작되었을 수 있습니다. 전원을 유지하고 UART로 점검하세요. 자동 재시도·취소·정상 재부팅·수동 전환을 하지 않습니다.")} else {format!("{e} 삭제 명령을 보내지 않았습니다. 위 오류에 따라 연결 또는 정상 부팅 상태를 확인한 후 복원 준비 화면에서 다시 시작하세요.")})?;
    if let Some(prepared)=result {
        session.restore().map_err(|e|format!("{e} 삭제 완료 후 PC 설정 복원 실패. 일반 부팅하지 말고 상태를 점검하세요."))?;
        entry.image.bytes_for(&req.model).map_err(|e|format!("{e} 삭제 완료 후 파일 만료. 일반 부팅하지 말고 상태를 점검하세요."))?;
        entry.receipt=Some(StockReceipt{request:req.clone(),peer_mac:prepared.boot_mac.clone()});
        Ok(Some(prepared))
    } else {session.restore()?; Ok(None)}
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
    #[test] fn actual_basename_must_have_allowed_suffix() {
        for ext in installer_engine::stock::STOCK_EXTENSIONS {
            let name=format!("펌웨어.v1{}",ext.to_ascii_uppercase());
            assert_eq!(stock_extension(Path::new(&name)).unwrap(),(name.as_str(),ext));
        }
        for name in ["firmware","firmware.",".bin","firmware.bin.exe","firmware.zip","firmware.bin ","firmware.bın","firmware.bin\n"] {
            assert!(stock_extension(Path::new(name)).is_err(),"{name:?}");
        }
    }
    static PICKER_TEST: Mutex<()> = Mutex::new(());
    #[test] fn local_pair_cache_is_single_use_and_cancel_clears_both_images() {
        let _guard=PICKER_TEST.lock().unwrap();
        let root=std::env::temp_dir().join(format!("ssh-local-pair-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
        std::fs::create_dir(&root).unwrap();
        let path=root.join("iptime_ax3000sm-squashfs-factory.bin");
        let sys=root.join("iptime_ax3000sm-squashfs-sysupgrade.bin");
        std::fs::write(&path,b"abc").unwrap();std::fs::write(&sys,b"def").unwrap();
        let code=firmware::LOCAL_FACTORY_MODEL;
        let hash="ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
        let sys_hash="cb8379ac2098aa165029e3938a51da0bcecfc008fd6795f401178647f96c5b34";
        let prepare=||pick_local_pair(code,"build-1",hash,sys_hash,true,||Ok(Some(path.clone())),||Ok(Some(sys.clone()))).unwrap().unwrap();
        let info=prepare();assert_eq!(info.filename,"iptime_ax3000sm-squashfs-factory.bin");
        assert!(take_for_transfer(code,false).is_err());assert!(take_for_transfer(code,true).is_err());
        prepare();assert!(matches!(take_for_transfer(code,true).unwrap(),InstallImage::Local(_)));assert!(take_for_transfer(code,true).is_err());
        prepare();assert!(pick_local_pair(code,"build-1",hash,sys_hash,true,||Ok(Some(path.clone())),||Ok(None)).unwrap().is_none());
        assert!(CACHE.lock().unwrap().is_none());assert!(COMPANION.lock().unwrap().is_none());
        assert!(pick_local_pair(code,"build-1",hash,&"0".repeat(64),true,||Ok(Some(path.clone())),||Ok(Some(sys.clone()))).is_err());
        assert!(CACHE.lock().unwrap().is_none());assert!(COMPANION.lock().unwrap().is_none());
        prepare();pick_stock(code,true,||Ok(Some(path.clone()))).unwrap().unwrap();assert!(COMPANION.lock().unwrap().is_none());assert!(CACHE.lock().unwrap().is_none());
        clear().unwrap();std::fs::remove_dir_all(root).unwrap();
    }
    #[test] fn native_picker_cancellation_and_invalid_files_never_keep_old_image() {
        let _guard=PICKER_TEST.lock().unwrap();
        let root=std::env::temp_dir().join(format!("ssh-stock-picker-{}-{:?}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
        std::fs::create_dir(&root).unwrap();
        let image=root.join("firmware.BIN");
        std::fs::write(&image,[1,2,3]).unwrap();
        let code=crate::oem_recovery::MODEL;
        assert!(pick_stock(code,false,||panic!("must not open picker without consent")).is_err());
        assert!(pick_stock("iptime-ax3000se",true,||panic!("must not open picker for unsupported model")).is_err());
        let prepare=||pick_stock(code,true,||Ok(Some(image.clone()))).unwrap().unwrap();
        let info=prepare();
        assert_eq!(info.filename,"firmware.BIN");
        assert_eq!(info.size_bytes,3);
        assert!(pick_stock(code,true,||Ok(None)).unwrap().is_none());
        assert!(STOCK.lock().unwrap().is_none());
        let bad=root.join("firmware.pdf");
        std::fs::write(&bad,[1]).unwrap();
        prepare();
        assert!(pick_stock(code,true,||Ok(Some(bad))).is_err());
        assert!(STOCK.lock().unwrap().is_none());
        let empty=root.join("empty.bin");
        File::create(&empty).unwrap();
        let oversized=root.join("oversized.bin");
        File::create(&oversized).unwrap().set_len(installer_engine::tftp::MAX_IMAGE as u64+1).unwrap();
        let directory=root.join("directory.bin");
        std::fs::create_dir(&directory).unwrap();
        for path in [empty,oversized,directory] {
            prepare();
            assert!(pick_stock(code,true,||Ok(Some(path))).is_err());
            assert!(STOCK.lock().unwrap().is_none());
        }
        std::fs::remove_dir_all(root).unwrap();
    }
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
