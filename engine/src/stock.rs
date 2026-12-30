//! User-selected OEM image. No authenticity/model/content verification is claimed.
//! Separate type prevents local files entering the verified Hub installation path.
use crate::{firmware::FirmwareInfo, tftp::MAX_IMAGE};
use sha2::{Digest, Sha256};
use std::time::{SystemTime,UNIX_EPOCH};
const TTL: u64 = 900;
fn now() -> Result<u64,String> { SystemTime::now().duration_since(UNIX_EPOCH).map(|v|v.as_secs()).map_err(|_|"PC 시간 오류".into()) }
pub struct LocalStock { info: FirmwareInfo, bytes: Vec<u8> }
impl LocalStock {
    pub fn info(&self)->FirmwareInfo { self.info.clone() }
    pub fn bytes_for(&self,code:&str)->Result<&[u8],String> {
        if self.info.device_code!=code || now()? >= self.info.expires_at { return Err("선택한 모델 또는 파일 준비 유효 시간을 확인하세요.".into()); }
        Ok(&self.bytes)
    }
}
pub const STOCK_EXTENSIONS: [&str;7] = [".bin",".img",".trx",".chk",".fw",".ubi",".itb"];
fn known_version(code:&str,extension:&str,size:usize,sha256:&str)->Option<&'static str> {
    if extension!=".bin" {return None;}
    match (code,size,sha256) {
        (crate::devices::Q,21954616,"515c23602c0938402622bdeda9d0e7fd0e168f2794d0cdb8a182870e38974ed2")|
        (crate::devices::SE,21954616,"78be7bff76839f724ccb3089bb302c0c273f934c092149958133e51952bae006")=>Some("15.36.6"),
        (crate::devices::Q,22128696,"4f93537805317f68b13c738f9816a5039a564fa7c33009c1a2de11a0752ac374")|
        (crate::devices::SE,22128696,"838bd23e2f3e891bd73cbc3f94a1c4bec54633201f5a3c848ec428e2ee010122")=>Some("16.01.8"),
        _=>None,
    }
}
pub fn prepare(code:&str,bytes:&[u8],confirmed:bool,extension:&str)->Result<LocalStock,String> {
    if !confirmed || !crate::recovery::transfer_allowed(code) {return Err("지원 모델과 제조사 펌웨어 복원 위험을 확인하세요.".into());}
    let extension=STOCK_EXTENSIONS.iter().copied().find(|ext|ext.eq_ignore_ascii_case(extension)).ok_or("지원하지 않는 펌웨어 파일 확장자입니다.")?;
    if bytes.is_empty() || bytes.len()>MAX_IMAGE { return Err("파일이 비어 있거나 TFTP 전송 용량 한도를 초과합니다.".into()); }
    let sha256=format!("{:x}",Sha256::digest(bytes));
    // Trial references only. An exact match does not establish vendor authenticity.
    let version=if crate::devices::is_q(code) {
        known_version(code,extension,bytes.len(),&sha256).ok_or("선택한 모델의 16.01.8 또는 15.36.6 원본 .bin과 일치하지 않습니다.")?
    } else {""};
    let info=FirmwareInfo{device_code:code.into(),version:version.into(),build_id:String::new(),filename:format!("local-firmware{extension}"),size_bytes:bytes.len(),expires_at:now()?.saturating_add(TTL),sha256};
    Ok(LocalStock{info,bytes:bytes.to_vec()})
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn local_file_requires_supported_extension_metadata() {
        let code="iptime-ax3000sm";
        for ext in STOCK_EXTENSIONS {
            let image=prepare(code,&[1],true,&ext.to_ascii_uppercase()).unwrap();
            assert_eq!(image.info().filename,format!("local-firmware{ext}"));
        }
        for ext in ["", "bin", ".zip", ".tar", ".gz", ".exe", ".pdf", ".bin.exe", " .bin", ".bin ", "x.bin", "/.bin", "application/octet-stream"] {
            assert!(prepare(code,&[1],true,ext).is_err(),"{ext}");
        }
    }
    #[test] fn oem_images_are_bound_to_their_model() {
        use crate::devices::{Q,SE};
        let (q,se)=("4f93537805317f68b13c738f9816a5039a564fa7c33009c1a2de11a0752ac374","838bd23e2f3e891bd73cbc3f94a1c4bec54633201f5a3c848ec428e2ee010122");
        assert_eq!(known_version(Q,".bin",22128696,q),Some("16.01.8"));
        assert_eq!(known_version(SE,".bin",22128696,se),Some("16.01.8"));
        for (code,ext,size,sha) in [(SE,".bin",22128696,q),(Q,".bin",22128696,se),(SE,".img",22128696,se),(SE,".bin",21954616,se),("iptime-ax3000sm",".bin",22128696,se)] {
            assert_eq!(known_version(code,ext,size,sha),None);
        }
    }
    #[test] fn local_file_requires_consent_supported_profile_and_transport_size() {
        let code="iptime-ax3000sm";
        let data=[1,2,3];
        let mut image=prepare(code,&data,true,".bin").unwrap();
        assert_eq!(image.bytes_for(code).unwrap(), &data);
        assert!(image.info().version.is_empty()); // Never infer an OEM version.
        assert!(image.bytes_for("iptime-ax3000se").is_err());
        assert!(prepare(code,&data,false,".bin").is_err());
        assert!(prepare("unknown",&data,true,".bin").is_err());
        assert!(prepare(code,&[],true,".bin").is_err());
        assert!(prepare(code,&vec![0;MAX_IMAGE+1],true,".bin").is_err());
        image.info.expires_at=0;
        assert!(image.bytes_for(code).is_err());
    }
}
