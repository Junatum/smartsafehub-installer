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
// the native acknowledged Factory boot context and either required storage setup or optional capacity optimization.
pub fn export_companion(report:&crate::boot::Report,optimization_approved:bool,pick:impl FnOnce(&str)->Result<Option<PathBuf>,String>)->Result<Option<FirmwareInfo>,String>{
    use std::io::Write;
    let slot=COMPANION.try_lock().map_err(|_|"2단계 파일 작업 진행 중")?;
    let companion=slot.as_ref().ok_or("검증된 Sysupgrade 파일이 없습니다.")?;
    let info=companion.info();
    if report.expected_model==installer_engine::devices::Q && (info.device_code!=report.expected_model ||
        remaining(info.expires_at)==0 || !((report.expected_build_id=="20261222T135926Z-252b729f6060" && info.sha256=="463564362540d81276c8186ab6c956f4c4479bce5f83ac88deb1df8ff3f84e09") ||
        installer_engine::boot::q_pin_for(&report.expected_build_id)==Some((&report.expected_build_id,&report.expected_sha256,&info.sha256)))){return Err("AX3000Q 추가 이미지 검증 실패".into());}
    let bytes=companion.bytes_for(&report.expected_sha256,&report.expected_build_id).map_err(|e|e.message().to_string())?;
    let Some(path)=pick(&info.filename)? else{return Ok(None);};
    let current=crate::boot::stage_two_report(optimization_approved)?;
    if current.expected_sha256!=report.expected_sha256 || current.expected_build_id!=report.expected_build_id || current.peer_mac!=report.peer_mac || current.storage!=report.storage || current.allocation!=report.allocation {return Err("설치 대상이 변경되었습니다.".into());}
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
    let firmware = if installer_engine::devices::local_model(code) {
        let (factory,companion)=firmware::prepare_pair(code).map_err(|e|e.message().to_string())?;
        let info=factory.info();
        if code==installer_engine::devices::Q &&
            !(matches!(installer_engine::boot::q_release(&info.build_id), Some(("stable",_)))
              && installer_engine::boot::q_pair(&info,&companion.info())) {
            return Err("AX3000Q의 승인된 Stable 이미지 쌍이 없습니다. 현재 펌웨어는 변경되지 않았습니다.".into());
        }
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
struct QPending {
    build:Option<&'static str>, automatic:bool, armed:bool, lan:String,
    request: crate::network::Request,
    boot_mac: String,
    verified: Option<crate::oem_recovery::QSession>,
}
struct StockCache { pending_q:Option<QPending>, image: installer_engine::stock::LocalStock, receipt: Option<StockReceipt>, attempted: bool }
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
    if !confirmed || !crate::stock_model(code) {return Err("지원 모델과 제조사 펌웨어 복원 위험을 확인하세요.".into());}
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
    *stock=Some(StockCache{pending_q:None,image,receipt:None,attempted:false});
    Ok(Some(info))
}
//// Both local files are selected and verified before any transfer is authorized.
pub fn pick_local_pair(code:&str,build:&str,factory_sha:&str,sys_sha:&str,confirmed:bool,
    pick:impl FnOnce()->Result<Option<PathBuf>,String>,pick_sys:impl FnOnce()->Result<Option<PathBuf>,String>)->Result<Option<FirmwareInfo>,String>{
    let mut cache=CACHE.try_lock().map_err(|_|"펌웨어 준비 작업이 진행 중입니다.")?;
    let mut stock=STOCK.try_lock().map_err(|_|"펌웨어 준비 작업이 진행 중입니다.")?;
    *cache=None;*stock=None;clear_companion()?;
    if !firmware::local_factory_metadata(code,build,factory_sha,confirmed) || code!=firmware::LOCAL_FACTORY_MODEL || !full_build_id(build) || sys_sha.len()!=64 || !sys_sha.bytes().all(|b|b.is_ascii_hexdigit()){return Err("동일 빌드의 Factory 및 Sysupgrade SHA-256을 입력하세요.".into());}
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
// This is the local build pipeline manifest, NOT the Hub's signed/online
// release protocol. Trust is explicitly granted by the developer selecting it.
const LOCAL_MANIFEST_MAX:u64=1024*1024;
#[derive(serde::Deserialize)]
struct LocalBuildManifest {
    artifact_type:String, build_status:String, channel:String, branch:String,
    #[serde(default)] profile:String,
    #[serde(default)] release_status:String,
    #[serde(default)] target:String,
    #[serde(default)] package_arch:String,
    region:String, regulatory:serde_json::Value,
    device_code:String, build_id:String, openwrt_git_sha:String, openwrt_git_short_sha:String,
    files:Vec<LocalBuildFile>,
}
#[derive(serde::Deserialize)]
struct LocalBuildFile {file_type:String, filename:String, size_bytes:u64, sha256:String}
fn full_build_id(id:&str)->bool {
    let Some((stamp,sha))=id.split_once('-') else{return false;};
    let b=stamp.as_bytes();
    b.len()==16 && b[8]==b'T' && b[15]==b'Z' && b.iter().enumerate().all(|(i,c)|i==8||i==15||c.is_ascii_digit()) &&
        (7..=40).contains(&sha.len()) && sha.bytes().all(|b|b.is_ascii_digit()||matches!(b,b'a'..=b'f'))
}
fn parse_local_manifest(raw:&[u8],code:&str)->Result<(LocalBuildManifest,usize,usize),String>{
    if raw.len() as u64>LOCAL_MANIFEST_MAX {return Err("펌웨어 manifest 크기 한도 초과".into());}
    let m:LocalBuildManifest=serde_json::from_slice(raw).map_err(|_|"펌웨어 manifest JSON 형식 오류")?;
    let q = code == installer_engine::devices::Q;
    if q && (m.profile!="iptime_ax3000q" || !(m.release_status=="local_test_only" || (m.release_status=="review_requested" &&
        installer_engine::boot::q_release(&m.build_id).is_some_and(|(ch,_)|ch=="beta"))) ||
        m.target!="mediatek/filogic" || m.package_arch!="aarch64_cortex-a53") {
        return Err("AX3000Q 전용 로컬 시험 빌드를 선택하세요.".into());
    }
    if m.region!=firmware::INSTALL_REGION || m.regulatory!=serde_json::json!({"schema":1,"region":firmware::INSTALL_REGION,"country":firmware::INSTALL_REGION}) || !installer_engine::devices::local_model(code) || m.device_code!=code || m.artifact_type!="firmware" || m.build_status!="success" || m.channel!="beta" || m.branch!="develop" || !full_build_id(&m.build_id) ||
        m.openwrt_git_sha.len()!=40 || !m.openwrt_git_sha.bytes().all(|b|b.is_ascii_digit()||matches!(b,b'a'..=b'f')) ||
        !m.openwrt_git_sha.starts_with(m.openwrt_git_short_sha.as_str()) || m.build_id.split_once('-').map(|(_,s)|s)!=Some(m.openwrt_git_short_sha.as_str()) {
        return Err("선택한 모델의 성공한 Beta 빌드의 전체 ROM build_id 및 manifest를 확인하세요.".into());
    }
    let find=|kind:&str|->Result<usize,String>{
        let mut matches=m.files.iter().enumerate().filter(|(_,f)|f.file_type==kind);
        let (i,f)=matches.next().ok_or("manifest에 Factory 또는 Sysupgrade가 없습니다.")?;
        if matches.next().is_some() || f.filename.len()>200 || !f.filename.bytes().all(|b|b.is_ascii_alphanumeric()||b"._-".contains(&b)) || !(if q { f.filename==format!("openwrt-mediatek-filogic-iptime_ax3000q-squashfs-{kind}.bin") } else { f.filename.ends_with(format!("iptime_ax3000sm-squashfs-{kind}.bin").as_str()) }) || f.filename.contains("initramfs") || f.size_bytes==0 || f.size_bytes>installer_engine::tftp::MAX_IMAGE as u64 || f.sha256.len()!=64 || !f.sha256.bytes().all(|b|b.is_ascii_hexdigit()) || m.files.iter().filter(|other|other.filename.eq_ignore_ascii_case(&f.filename)).count()!=1 {
            return Err("manifest 펌웨어 종류·파일명·크기 또는 SHA-256 오류".into());
        }
        Ok(i)
    };
    let f=find("factory")?;let u=find("sysupgrade")?;
    if m.files[f].sha256.eq_ignore_ascii_case(&m.files[u].sha256){return Err("Factory와 Sysupgrade는 서로 다른 이미지여야 합니다.".into());}
    Ok((m,f,u))
}
fn read_local_manifest(path:&Path)->Result<Vec<u8>,String>{
    if path.file_name().and_then(|s|s.to_str())!=Some("firmware-manifest.json") {return Err("firmware-manifest.json을 선택하세요.".into());}
    let meta=std::fs::symlink_metadata(path).map_err(|_|"manifest에 접근할 수 없습니다.")?;
    if !meta.is_file() || meta.len()==0 || meta.len()>LOCAL_MANIFEST_MAX{return Err("일반 manifest 파일을 선택하세요.".into());}
    let file=File::open(path).map_err(|_|"manifest 열기 실패")?;
    let mut raw=Vec::new();file.take(LOCAL_MANIFEST_MAX+1).read_to_end(&mut raw).map_err(|_|"manifest 읽기 실패")?;
    if raw.len() as u64!=meta.len(){return Err("manifest 크기가 변경되었습니다.".into());}
    Ok(raw)
}
fn read_manifest_image(dir:&Path,entry:&LocalBuildFile)->Result<Vec<u8>,String>{
    // Only the validated basename, never the manifest relative_path or a URL.
    let path=dir.join(&entry.filename);
    let meta=std::fs::symlink_metadata(&path).map_err(|_|"manifest와 동일한 폴더에 펌웨어 파일이 없습니다.")?;
    if !meta.is_file() || meta.len()!=entry.size_bytes{return Err("펌웨어 파일 종류 또는 manifest 크기 불일치".into());}
    let bytes=read_stock_file(&path)?;
    if bytes.len() as u64!=entry.size_bytes{return Err("펌웨어 크기 불일치".into());}
    Ok(bytes)
}
pub fn pick_local_manifest(code:&str,confirmed:bool,pick:impl FnOnce()->Result<Option<PathBuf>,String>)->Result<Option<FirmwareInfo>,String>{
    let mut cache=CACHE.try_lock().map_err(|_|"펌웨어 준비 작업이 진행 중입니다.")?;
    let mut stock=STOCK.try_lock().map_err(|_|"펌웨어 준비 작업이 진행 중입니다.")?;
    *cache=None;*stock=None;clear_companion()?;
    if !confirmed || !installer_engine::devices::local_model(code){return Err("시험 기기와 로컬 빌드 사용 동의를 확인하세요.".into());}
    let Some(path)=pick()? else{return Ok(None);};
    let raw=read_local_manifest(&path)?;
    let (m,f,u)=parse_local_manifest(&raw,code)?;
    if code==installer_engine::devices::Q && m.files.iter().any(|f|f.filename=="q6.pin") &&
        installer_engine::boot::q_pin_for(&m.build_id).is_none() {
        return Err("Q6 빌드가 등록되지 않았습니다. pin.mjs로 해당 이미지 쌍을 확인하고 Installer를 다시 빌드하세요.".into());
    }
    let dir=path.parent().ok_or("manifest 폴더 확인 실패")?;
    let (f,u)=(&m.files[f],&m.files[u]);
    let factory=firmware::prepare_local_factory(code,&f.filename,read_manifest_image(dir,f)?,&m.build_id,&f.sha256,confirmed).map_err(|e|e.message().to_string())?;
    let info=factory.info();
    let companion=firmware::local_companion(&info,&u.filename,read_manifest_image(dir,u)?,&u.sha256).map_err(|e|e.message().to_string())?;
    if code==installer_engine::devices::Q && installer_engine::boot::q_release(&info.build_id).is_some_and(|(ch,_)|ch!="beta" || !installer_engine::boot::q_pair(&info,&companion.info())){
        return Err("Q6 빌드의 이미지 쌍이 승인된 값과 일치하지 않습니다.".into());
    }
    factory.bytes_for(code).map_err(|e|e.message().to_string())?;
    *COMPANION.try_lock().map_err(|_|"2단계 파일 작업 진행 중")?=Some(companion);
    *cache=Some(InstallImage::Local(factory));Ok(Some(info))
}
// Called only under the native network operation lock; lock order matches transfer.
pub fn prepare_stock_recovery(req:&crate::network::Request, session:&crate::network::FailsafeSession)->Result<crate::oem_recovery::Prepared,String> {
    let _cache=CACHE.try_lock().map_err(|_|"펌웨어 준비 작업이 진행 중입니다.")?;
    let mut stock=STOCK.try_lock().map_err(|_|"펌웨어 준비 작업이 진행 중입니다.")?;
    let entry=stock.as_mut().ok_or("제조사 펌웨어 파일을 먼저 선택하세요.")?;
    if entry.receipt.is_some() || entry.attempted {return Err("이미 복원 준비를 시도했습니다. 일반 부팅하지 말고 상태를 점검하세요.".into());}
    let size=entry.image.bytes_for(&req.model)?.len();
    entry.attempted=true; // A lost reply must never allow another destructive request.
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
    let entry=stock.as_mut().ok_or("제조사 펌웨어 파일을 먼저 선택하세요.")?;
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

// Read-only Q trial. No Failsafe session, SSH, erase or volume allocation.
pub fn prepare_q(req:&crate::network::Request,route:&mut dyn FnMut()->Result<crate::network::BootRoute,&'static str>)->Result<(Option<crate::oem_recovery::Prepared>,bool),String>{
    if !crate::q_lab(&req.model) || !req.valid(){return Err("지원하지 않는 시험 환경입니다.".into());}
    let _cache=CACHE.try_lock().map_err(|_|"펌웨어 준비 작업이 진행 중입니다.")?;
    let mut stock=STOCK.try_lock().map_err(|_|"펌웨어 준비 작업이 진행 중입니다.")?;
    let entry=stock.as_mut().ok_or("제조사 펌웨어 파일을 먼저 선택하세요.")?;
    if entry.receipt.is_some() || entry.attempted {return Err("파일을 다시 선택하세요.".into());}
    entry.image.bytes_for(&req.model)?;
    entry.pending_q=None;
    let first=route().map_err(|_|"LAN1 직결 및 192.168.1.x 주소를 확인하세요.")?;
    let mac=installer_engine::boot::probe_q_restore(first.source,first.peer)?;
    if route()!=Ok(first){return Err("유선 경로가 변경되었습니다.".into());}
    entry.image.bytes_for(&req.model)?;
    let boot_mac=match mac {
        installer_engine::boot::QRestore::Compact(addr)=>installer_engine::boot::format_mac(addr),
        installer_engine::boot::QRestore::Expanded(addr)|installer_engine::boot::QRestore::Automatic(addr,_)=>{
            let build=match mac{installer_engine::boot::QRestore::Automatic(_,id)=>Some(id),_=>None};
            let automatic=build.is_some();
            entry.pending_q=Some(QPending{build,automatic,armed:false,lan:installer_engine::boot::format_mac(first.peer),request:req.clone(),boot_mac:installer_engine::boot::format_mac(addr),verified:None});
            return Ok((None,automatic));
        }
    };
    entry.attempted=true;
    entry.receipt=Some(StockReceipt{request:req.clone(),peer_mac:boot_mac.clone()});
    Ok((Some(crate::oem_recovery::Prepared{available_pebs:502,released_pebs:0,oem_reserved_pebs:0,boot_mac}),false))
}

// Compact Failsafe inspection never produces a transfer receipt. An expanded plan
// is bound to the original HTTP peer evidence, adapter, cached image and SSH host.
pub fn inspect_q(req:&crate::network::Request,s:&crate::network::FailsafeSession)->Result<(),String>{
    let _cache=CACHE.try_lock().map_err(|_|"펌웨어 준비 중")?;
    let mut stock=STOCK.try_lock().map_err(|_|"펌웨어 준비 중")?;
    let entry=stock.as_mut().ok_or("복원 파일을 선택하세요.")?;
    if !crate::q_lab(&req.model)||entry.attempted||entry.receipt.is_some(){return Err("점검 단계가 아닙니다.".into());}
    entry.image.bytes_for(&req.model)?;
    if let Some(plan)=entry.pending_q.as_mut(){
        plan.verified=None;
        if plan.request!=*req{return Err("어댑터가 변경되었습니다.".into());}
        let verified=crate::oem_recovery::QSession::inspect(s,Some(&plan.boot_mac),plan.build)?;
        s.restore()?;
        plan.verified=Some(verified);
    }else{
        crate::oem_recovery::QSession::inspect(s,None,None)?;
        s.restore()?;
    }
    Ok(())
}

pub fn reclaim_q(req:&crate::network::Request,s:&crate::network::FailsafeSession,consent:impl FnOnce()->bool)->Result<crate::oem_recovery::Prepared,String>{
    let _cache=CACHE.try_lock().map_err(|_|"펌웨어 준비 중")?;
    let mut stock=STOCK.try_lock().map_err(|_|"펌웨어 준비 중")?;
    let entry=stock.as_mut().ok_or("복원 파일을 선택하세요.")?;
    if !crate::q_lab(&req.model)||entry.attempted||entry.receipt.is_some(){return Err("복원 준비 상태 오류".into());}
    let size=entry.image.bytes_for(&req.model)?.len();
    let plan=entry.pending_q.as_mut().filter(|p|p.request==*req).ok_or("확장 구성 점검이 필요합니다.")?;
    let verified=plan.verified.take().ok_or("Failsafe 검증이 필요합니다.")?;
    verified.recheck(s)?;
    if !consent(){return Err("삭제를 취소했습니다. 기존 데이터는 유지됩니다.".into());}
    verified.recheck(s)?;
    let now=std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_err(|_|"PC 시간 오류")?.as_secs();
    if entry.image.info().expires_at.saturating_sub(now)<240{return Err("남은 파일 유효 시간이 4분 미만입니다. 삭제하지 않았습니다.".into());}
    entry.attempted=true;
    let result=(||->Result<crate::oem_recovery::Prepared,String>{
        let p=verified.apply(s,size)?;
        s.verify()?;
        s.restore()?;
        entry.image.bytes_for(&req.model)?;
        Ok(p)
    })().map_err(|_|"삭제가 시작되었을 수 있습니다. 전원과 LAN1을 유지하세요. 재시도·재부팅·전송 없이 상태를 확인하세요.".to_string())?;
    entry.receipt=Some(StockReceipt{request:req.clone(),peer_mac:result.boot_mac.clone()});
    Ok(result)
}

fn receipt_matches(receipt:Option<&StockReceipt>, req:&crate::network::Request, peer:&str)->bool {
    crate::stock_model(&req.model) && receipt.is_some_and(|r|r.request==*req && r.peer_mac.eq_ignore_ascii_case(peer))
}

pub fn take_stock(req:&crate::network::Request, peer:&str, direct_boot:bool)->Result<installer_engine::stock::LocalStock,String> {
    let _cache=CACHE.try_lock().map_err(|_|"펌웨어 준비 작업이 진행 중입니다.")?;
    let mut stock=STOCK.try_lock().map_err(|_|"펌웨어 준비 작업이 진행 중입니다.")?;
    let entry=stock.take().ok_or("제조사 펌웨어 파일을 먼저 선택하세요.")?;
    if !direct_boot || !receipt_matches(entry.receipt.as_ref(),req,peer) {
        return Err("현재 파일·어댑터와 일치하는 복원 준비 결과 또는 동일한 복구 MAC을 확인하지 못했습니다. 제조사 펌웨어 전송을 중단합니다.".into());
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
    fn manifest_fixture()->serde_json::Value {
        serde_json::json!({"region":"KR","regulatory":{"schema":1,"region":"KR","country":"KR"},"artifact_type":"firmware","build_status":"success","channel":"beta","branch":"develop","device_code":"iptime-ax3000sm","build_id":"20261205T010914Z-252b729f6060","openwrt_git_sha":format!("252b729f6060{}","a".repeat(28)),"openwrt_git_short_sha":"252b729f6060","files":[{"file_type":"factory","filename":"iptime_ax3000sm-squashfs-factory.bin","size_bytes":3,"sha256":"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"},{"file_type":"sysupgrade","filename":"iptime_ax3000sm-squashfs-sysupgrade.bin","size_bytes":3,"sha256":"cb8379ac2098aa165029e3938a51da0bcecfc008fd6795f401178647f96c5b34"}]})
    }
    #[test] fn q_manifest_requires_a_trusted_local_pair() {
        let mut m=manifest_fixture();
        m["device_code"]=serde_json::json!("iptime-ax3000q");
        m["profile"]=serde_json::json!("iptime_ax3000q");
        m["release_status"]=serde_json::json!("local_test_only");
        m["target"]=serde_json::json!("mediatek/filogic");
        m["package_arch"]=serde_json::json!("aarch64_cortex-a53");
        let parse=|v:&serde_json::Value|parse_local_manifest(&serde_json::to_vec(v).unwrap(),installer_engine::devices::Q);
        assert!(parse(&m).is_err());
        for (i,kind) in ["factory","sysupgrade"].iter().enumerate(){
            m["files"][i]["filename"]=serde_json::json!(format!("openwrt-mediatek-filogic-iptime_ax3000q-squashfs-{kind}.bin"));
        }
        let (parsed,f,u)=parse(&m).unwrap();
        let q=installer_engine::devices::Q;
        let factory=&parsed.files[f];
        let sys=&parsed.files[u];
        let image=firmware::prepare_local_factory(q,&factory.filename,b"abc".to_vec(),
            &parsed.build_id,&factory.sha256,true).unwrap();
        assert!(image.bytes_for(firmware::LOCAL_FACTORY_MODEL).is_err());
        assert!(image.bytes_for(q).is_ok());
        assert!(firmware::local_companion(&image.info(),&sys.filename,b"def".to_vec(),&sys.sha256).is_ok());
        assert!(firmware::local_companion(&image.info(),&sys.filename,b"bad".to_vec(),&sys.sha256).is_err());
        for key in ["profile","release_status","target","package_arch","device_code"] {
            let mut bad=m.clone();
            bad[key]=serde_json::json!("wrong");
            assert!(parse(&bad).is_err());
        }
    }
    #[test] fn manifest_rejects_malformed_identity_and_unsafe_files(){
        let valid=manifest_fixture();
        let parse=|v:&serde_json::Value|parse_local_manifest(&serde_json::to_vec(v).unwrap(),firmware::LOCAL_FACTORY_MODEL);
        assert!(parse(&valid).is_ok());
        for (key,value) in [("region","JP"),("channel","stable"),("branch","main"),("build_status","failed"),("device_code","iptime-ax3000se"),("build_id","20261205T010914"),("openwrt_git_short_sha","000000000000")] {
            let mut v=valid.clone();v[key]=serde_json::json!(value);assert!(parse(&v).is_err(),"{key}");
        }
        for (key,value) in [("filename",serde_json::json!("../iptime_ax3000sm-squashfs-factory.bin")),("sha256",serde_json::json!("bad")),("size_bytes",serde_json::json!(0))] {
            let mut v=valid.clone();v["files"][0][key]=value;assert!(parse(&v).is_err(),"{key}");
        }
        let mut v=valid.clone();v["files"].as_array_mut().unwrap().push(valid["files"][0].clone());assert!(parse(&v).is_err());
    }
    #[test] fn manifest_picker_verifies_both_files_and_clears_on_failure(){
        let _guard=PICKER_TEST.lock().unwrap();
        let root=std::env::temp_dir().join(format!("ssh-manifest-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
        std::fs::create_dir(&root).unwrap();
        let path=root.join("firmware-manifest.json");
        let factory=root.join("iptime_ax3000sm-squashfs-factory.bin");let sys=root.join("iptime_ax3000sm-squashfs-sysupgrade.bin");
        std::fs::write(&path,serde_json::to_vec(&manifest_fixture()).unwrap()).unwrap();std::fs::write(&factory,b"abc").unwrap();std::fs::write(&sys,b"def").unwrap();
        let code=firmware::LOCAL_FACTORY_MODEL;
        let pick=||pick_local_manifest(code,true,||Ok(Some(path.clone())));
        assert!(pick().unwrap().is_some());assert!(COMPANION.lock().unwrap().is_some());
        std::fs::write(&sys,b"bad").unwrap();assert!(pick().is_err());assert!(CACHE.lock().unwrap().is_none());assert!(COMPANION.lock().unwrap().is_none());
        std::fs::write(&sys,b"longer").unwrap();assert!(pick().is_err());
        std::fs::write(&sys,b"def").unwrap();assert!(pick().unwrap().is_some());
        assert!(pick_local_manifest(code,true,||Ok(None)).unwrap().is_none());assert!(CACHE.lock().unwrap().is_none());assert!(COMPANION.lock().unwrap().is_none());
        std::fs::remove_dir_all(root).unwrap();
    }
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
        let prepare=||pick_local_pair(code,"20261205T010914Z-252b729f6060",hash,sys_hash,true,||Ok(Some(path.clone())),||Ok(Some(sys.clone()))).unwrap().unwrap();
        let info=prepare();assert_eq!(info.filename,"iptime_ax3000sm-squashfs-factory.bin");
        assert!(take_for_transfer(code,false).is_err());assert!(take_for_transfer(code,true).is_err());
        prepare();assert!(matches!(take_for_transfer(code,true).unwrap(),InstallImage::Local(_)));assert!(take_for_transfer(code,true).is_err());
        prepare();assert!(pick_local_pair(code,"20261205T010914Z-252b729f6060",hash,sys_hash,true,||Ok(Some(path.clone())),||Ok(None)).unwrap().is_none());
        assert!(CACHE.lock().unwrap().is_none());assert!(COMPANION.lock().unwrap().is_none());
        assert!(pick_local_pair(code,"20261205T010914Z-252b729f6060",hash,&"0".repeat(64),true,||Ok(Some(path.clone())),||Ok(Some(sys.clone()))).is_err());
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

pub fn q_auto(req:&crate::network::Request,s:&crate::network::FailsafeSession,password:&crate::recovery_pilot::Password)->Result<(),String>{
    use std::time::{Duration,Instant};
    let _cache=CACHE.try_lock().map_err(|_|"다른 작업 진행 중")?;
    let mut stock=STOCK.try_lock().map_err(|_|"다른 작업 진행 중")?;
    let entry=stock.as_mut().filter(|e|!e.attempted && e.receipt.is_none()).ok_or("복원 파일을 확인하세요.")?;
    let plan=entry.pending_q.as_mut().filter(|p|p.request==*req && p.automatic && !p.armed && p.verified.is_none()).ok_or("Q6 확장 구성 점검이 필요합니다.")?;
    let valid=||->Result<(),String>{
        entry.image.bytes_for(&req.model)?;
        if remaining(entry.image.info().expires_at)<420{return Err("파일 유효 시간이 부족합니다. 새로 준비하세요.".into());}
        Ok(())
    };
    valid()?;
    let build=plan.build.ok_or("등록된 빌드가 필요합니다.")?;
    let id=crate::recovery_pilot::q_request(s,password,build,&plan.boot_mac,&plan.lan,None,||{
        valid()?;
        plan.armed=true;
        Ok(())
    })?;
    let start=Instant::now();
    std::thread::sleep(Duration::from_secs(15));
    while start.elapsed()<Duration::from_secs(105){
        if let Ok(current)=s.q_reconnect(){
            if let Ok(verified)=crate::oem_recovery::QSession::auto_check(&current,&plan.boot_mac,&id,build){
                current.restore()?;
                plan.verified=Some(verified);
                return Ok(());
            }
        }
        std::thread::sleep(Duration::from_secs(3));
    }
    Err("[Q_UNKNOWN] 자동 진입을 확인하지 못했습니다. 재시도하지 말고 LED와 연결 상태를 확인하세요. 삭제 요청은 보내지 않았습니다.".into())
}

fn remaining(expiry:u64)->u64{
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)
        .map(|t|expiry.saturating_sub(t.as_secs())).unwrap_or(0)
}

// Reopen a pinned local pair without transmitting the Factory image.
pub fn resume_q(req:&crate::network::Request,route:&mut dyn FnMut()->Result<crate::network::BootRoute,&'static str>)->Result<crate::boot::Report,String>{
    let mut cache=CACHE.try_lock().map_err(|_|"설치 작업 진행 중")?;
    let slot=COMPANION.try_lock().map_err(|_|"2단계 파일 작업 진행 중")?;
    let Some(factory)=cache.as_ref() else{return Err("시험 빌드 파일을 다시 선택하세요.".into());};
    let local=matches!(factory,InstallImage::Local(_));
    match factory{
        InstallImage::Local(image)=>image.bytes_for(&req.model),
        InstallImage::Hub(image)=>image.bytes_for(&req.model),
    }.map_err(|e|e.message())?;
    let info=factory.info();
    let companion=slot.as_ref().ok_or("Sysupgrade 파일을 다시 선택하세요.")?;
    let sys=companion.info();
    if sys.device_code!=req.model || installer_engine::boot::q_pin_for(&info.build_id)!=Some((&info.build_id,&info.sha256,&sys.sha256)){
        return Err("등록된 AX3000Q 빌드와 파일이 일치하지 않습니다.".into());
    }
    companion.bytes_for(&info.sha256,&info.build_id).map_err(|e|e.message())?;
    if remaining(sys.expires_at)<150{return Err("이전 화면에서 파일을 다시 선택하세요.".into());}
    let report=crate::boot::resume_q(req,local,&info,route)?;
    *cache=None;
    Ok(report)
}

pub fn q_upgrade(req:&crate::network::Request,s:&crate::network::FailsafeSession,
    password:&crate::recovery_pilot::Password,report:&crate::boot::Report)->Result<(),String>{
    let _cache=CACHE.try_lock().map_err(|_|"설치 작업 진행 중")?;
    if !crate::boot::same_q_request(req,report){return Err("설치 대상이 변경되었습니다.".into());}
    let mut slot=COMPANION.try_lock().map_err(|_|"설치 작업 진행 중")?;
    let companion=slot.as_ref().ok_or("이미 사용했거나 검증된 파일이 없습니다.")?;
    let info=companion.info();
    if info.device_code!=installer_engine::devices::Q ||
        installer_engine::boot::q_pin_for(&report.expected_build_id)!=Some((&report.expected_build_id,&report.expected_sha256,&info.sha256)){
        return Err("승인된 Q6 이미지 쌍이 아닙니다.".into());
    }
    let bytes=companion.bytes_for(&report.expected_sha256,&report.expected_build_id).map_err(|e|e.message())?.to_vec();
    crate::recovery_pilot::q_request(s,password,&report.expected_build_id,&report.recovery_mac,&report.peer_mac,Some(bytes),||{
        if remaining(info.expires_at)<150{return Err("설치 파일 유효 시간이 부족합니다.".into());}
        slot.take();
        Ok(())
    })?;
    s.restore().map_err(|_|"[Q_UNKNOWN] 업그레이드 요청 후 PC 네트워크를 복원하지 못했습니다. 전원 유지, 재시도 금지".to_string())
}
