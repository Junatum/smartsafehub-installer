//! Stable Hub Factory downloads and explicitly selected developer Factory images.
//! Hub HTTPS policy is independent of the operator-supplied local test digest.
use reqwest::{blocking::Client, redirect::Policy, Url};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{io::Read, time::{Duration, SystemTime, UNIX_EPOCH}};

pub const INSTALL_REGION: &str = "KR";
const ORIGIN: &str = "https://www.smartsafehub.com";
const MAX_MANIFEST: usize = 32 * 1024;
const MAX_TTL: u64 = 900;
const MAX_FUTURE_SKEW: u64 = 60;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Error { Unsupported, Transport, Http, TooLarge, Format, Policy, Expired, Size, Hash, Clock }
impl Error {
    pub fn message(self) -> &'static str {
        match self {
            Self::Unsupported => "지원하지 않는 공유기입니다.",
            Self::Transport => "서버 연결 또는 다운로드에 실패했습니다. 인터넷 연결을 확인하세요.",
            Self::Http => "설치용 펌웨어 서버 응답이 올바르지 않습니다. 아직 서비스를 사용할 수 없을 수 있습니다.",
            Self::TooLarge | Self::Size => "펌웨어 또는 설치 정보의 크기가 올바르지 않습니다.",
            Self::Format => "설치 정보 형식이 올바르지 않습니다.",
            Self::Policy => "선택한 모델의 정식 최초 설치용 펌웨어가 아닙니다.",
            Self::Expired => "설치 정보가 만료되었거나 PC 시간이 맞지 않습니다. 다시 다운로드하세요.",
            Self::Hash => "펌웨어 무결성 확인에 실패했습니다.",
            Self::Clock => "PC 시간을 확인해 주세요.",
        }
    }
}
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Manifest {
    schema: u32, region: String, device_code: String, profile: String,
    channel: String, image_kind: String, build_id: String, version: String,
    filename: String, size_bytes: usize, sha256: String, issued_at: u64,
    expires_at: u64, download_url: String,
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FirmwareInfo {
    pub device_code: String, pub version: String, pub build_id: String, pub filename: String,
    pub size_bytes: usize, pub expires_at: u64, pub sha256: String,
}
// Fields private: only successful verification can construct this type.
pub struct VerifiedFirmware { manifest: Manifest, bytes: Vec<u8> }
impl VerifiedFirmware {
    pub fn info(&self) -> FirmwareInfo {
        let m = &self.manifest;
        FirmwareInfo { device_code: m.device_code.clone(), version: m.version.clone(), build_id: m.build_id.clone(), filename: m.filename.clone(), size_bytes: m.size_bytes, expires_at: m.expires_at, sha256: m.sha256.clone() }
    }
    /// Transport must use this method, not an unverified path or UI value.
    /// No IPC exposes these bytes; model and expiry are checked again before use.
    pub fn bytes_for(&self, code: &str) -> Result<&[u8], Error> {
        if code != self.manifest.device_code { return Err(Error::Policy); }
        check_time(&self.manifest, now()?)?;
        Ok(&self.bytes)
    }
}
/// Local developer Factory image, never constructed by the Stable Hub resolver.
/// A trusted build digest and expected ROM identity are supplied by the operator;
/// the filename and digest do not independently establish image authenticity.
pub struct LocalFactory { info: FirmwareInfo, bytes: Vec<u8> }
pub const LOCAL_FACTORY_MODEL: &str = "iptime-ax3000sm";
impl LocalFactory {
    pub fn info(&self) -> FirmwareInfo { self.info.clone() }
    pub fn bytes_for(&self, code: &str) -> Result<&[u8], Error> {
        if code != self.info.device_code { return Err(Error::Policy); }
        if now()? >= self.info.expires_at { return Err(Error::Expired); }
        Ok(&self.bytes)
    }
}
fn device(code: &str) -> Option<&'static crate::devices::Device> { crate::devices::q_device(code).or_else(|| crate::devices::find(code)) }
pub fn local_factory_filename(code: &str, filename: &str) -> bool {
    crate::devices::local_model(code) && safe_segment(filename, 200) &&
        device(code).is_some_and(|d| d.accepts_filename(filename)) &&
        !filename.contains("sysupgrade") && !filename.contains("initramfs")
}
pub fn local_factory_metadata(code: &str, build_id: &str, sha256: &str, confirmed: bool) -> bool {
    crate::devices::local_model(code) && confirmed && safe_segment(build_id, 128) &&
        sha256.len() == 64 && sha256.bytes().all(|b| b.is_ascii_hexdigit())
}
pub fn prepare_local_factory(code: &str, filename: &str, bytes: Vec<u8>, build_id: &str, sha256: &str, confirmed: bool) -> Result<LocalFactory, Error> {
    if !local_factory_metadata(code, build_id, sha256, confirmed) || !local_factory_filename(code, filename) { return Err(Error::Policy); }
    if bytes.is_empty() || bytes.len() > crate::tftp::MAX_IMAGE { return Err(Error::Size); }
    let digest = format!("{:x}", Sha256::digest(&bytes));
    if !digest.eq_ignore_ascii_case(sha256) { return Err(Error::Hash); }
    let info = FirmwareInfo { device_code: code.into(), version: String::new(), build_id: build_id.into(), filename: filename.into(), size_bytes: bytes.len(), expires_at: now()?.saturating_add(MAX_TTL), sha256: digest };
    Ok(LocalFactory { info, bytes })
}
fn now() -> Result<u64, Error> { SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).map_err(|_| Error::Clock) }
fn safe_segment(s: &str, max: usize) -> bool {
    !s.is_empty() && s.len() <= max && s != "." && s != ".." && s.bytes().all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
}
fn check_time(m: &Manifest, timestamp: u64) -> Result<(), Error> {
    if m.issued_at > timestamp.saturating_add(MAX_FUTURE_SKEW) || m.expires_at <= timestamp || m.expires_at <= m.issued_at || m.expires_at - m.issued_at > MAX_TTL { return Err(Error::Expired); }
    Ok(())
}
fn valid_version(s: &str) -> bool {
    let parts: Vec<_> = s.split('.').collect();
    parts.len() == 3 && parts.iter().all(|p| !p.is_empty() && p.len() <= 10 && p.bytes().all(|b| b.is_ascii_digit()) && (p.len() == 1 || !p.starts_with('0')))
}
fn download_url(m: &Manifest) -> Result<Url, Error> {
    let url = Url::parse(&m.download_url).map_err(|_| Error::Policy)?;
    let expected = format!("/firmware/download/{}/stable/{}/{}/", m.device_code, m.build_id, m.filename);
    if url.scheme() != "https" || url.host_str() != Some("www.smartsafehub.com") || url.port().is_some() || !url.username().is_empty() || url.password().is_some() || url.fragment().is_some() || url.path() != expected || url.as_str() != m.download_url { return Err(Error::Policy); }
    let mut q = url.query_pairs();
    match (q.next(), q.next()) {
        (Some((name, value)), None) if name == "token" && !value.is_empty() && value.len() <= 2048 && value.bytes().all(|b| b.is_ascii_alphanumeric() || b"._:-".contains(&b)) => Ok(url.clone()),
        _ => Err(Error::Policy),
    }
}
fn verify_manifest(raw: &[u8], code: &str, timestamp: u64) -> Result<Manifest, Error> {
    verify_kind(raw, code, timestamp, "factory")
}
fn sysupgrade_filename(code: &str, filename: &str) -> bool {
    let Some(device) = device(code) else { return false; };
    let suffix = format!("{}-squashfs-sysupgrade.bin", device.profile);
    let suffix = suffix.as_str();
    crate::devices::local_model(code) && safe_segment(filename, 200) && !filename.contains("initramfs") &&
        (filename == suffix || filename.strip_suffix(suffix).is_some_and(|p| p.ends_with('-')))
}
fn verify_kind(raw: &[u8], code: &str, timestamp: u64, kind: &str) -> Result<Manifest, Error> {
    let device = device(code).ok_or(Error::Unsupported)?;
    if raw.len() > MAX_MANIFEST { return Err(Error::TooLarge); }
    let m: Manifest = serde_json::from_slice(raw).map_err(|_| Error::Format)?;
    if m.schema != 1 || m.region != INSTALL_REGION || m.device_code != code || m.profile != device.profile || m.channel != "stable" || m.image_kind != kind || !safe_segment(&m.build_id, 128) || !valid_version(&m.version) || !safe_segment(&m.filename, 200) || !(if kind == "factory" { device.accepts_filename(&m.filename) && !m.filename.contains("sysupgrade") } else { sysupgrade_filename(code, &m.filename) }) || m.filename.contains("initramfs") || m.sha256.len() != 64 || !m.sha256.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)) { return Err(Error::Policy); }
    if m.size_bytes == 0 || m.size_bytes > crate::tftp::MAX_IMAGE { return Err(Error::Size); }
    check_time(&m, timestamp)?;
    download_url(&m)?;
    Ok(m)
}
fn read_bounded(reader: impl Read, limit: usize) -> Result<Vec<u8>, Error> {
    let mut bytes = Vec::new();
    reader.take(limit as u64 + 1).read_to_end(&mut bytes).map_err(|_| Error::Transport)?;
    if bytes.len() > limit { return Err(Error::TooLarge); }
    Ok(bytes)
}
enum Fetch { Resolve(String), ResolvePair(String), Download(Url) }
fn build_request(client: &Client, fetch: Fetch) -> reqwest::blocking::RequestBuilder {
    let request = match fetch {
        Fetch::Resolve(code) => client.post(format!("{ORIGIN}/api/v1/firmware/resolve"))
            .header("Content-Type", "application/json")
            .header("Accept", "application/json")
            .body(serde_json::json!({"schema":1,"region":INSTALL_REGION,"device_code":code,"channel":"stable","purpose":"install"}).to_string()),
        Fetch::ResolvePair(code) => client.post(format!("{ORIGIN}/api/v1/firmware/resolve"))
            .header("Content-Type", "application/json").header("Accept", "application/json")
            .body(serde_json::json!({"schema":1,"region":INSTALL_REGION,"device_code":code,"channel":"stable","purpose":"install_pair"}).to_string()),
        Fetch::Download(url) => client.get(url),
    };
    request.header("Accept-Encoding", "identity")
}
fn get(client: &Client, fetch: Fetch, limit: usize) -> Result<Vec<u8>, Error> {
    let response = build_request(client, fetch).send().map_err(|_| Error::Transport)?;
    if response.status() != reqwest::StatusCode::OK { return Err(Error::Http); }
    if response.headers().get("content-encoding").is_some_and(|v| v.as_bytes() != b"identity") { return Err(Error::Http); }
    if response.content_length().is_some_and(|n| n > limit as u64) { return Err(Error::TooLarge); }
    read_bounded(response, limit)
}
fn prepare_with(code: &str, mut fetch: impl FnMut(Fetch, usize) -> Result<Vec<u8>, Error>, mut clock: impl FnMut() -> Result<u64, Error>) -> Result<VerifiedFirmware, Error> {
    crate::devices::find(code).ok_or(Error::Unsupported)?;
    let raw = fetch(Fetch::Resolve(code.to_owned()), MAX_MANIFEST)?;
    let m = verify_manifest(&raw, code, clock()?)?;
    let bytes = fetch(Fetch::Download(download_url(&m)?), m.size_bytes)?;
    if bytes.len() != m.size_bytes { return Err(Error::Size); }
    if format!("{:x}", Sha256::digest(&bytes)) != m.sha256 { return Err(Error::Hash); }
    check_time(&m, clock()?)?;
    Ok(VerifiedFirmware { manifest: m, bytes })
}
pub fn prepare(code: &str) -> Result<VerifiedFirmware, Error> {
    crate::devices::find(code).ok_or(Error::Unsupported)?;
    let client = Client::builder().https_only(true).redirect(Policy::none()).no_proxy()
        .connect_timeout(Duration::from_secs(10)).timeout(Duration::from_secs(180))
        .user_agent(concat!("SmartSafeHub-Installer/", env!("CARGO_PKG_VERSION"))).build().map_err(|_| Error::Transport)?;
    prepare_with(code, |url, limit| get(&client, url, limit), now)
}

/// Companion bytes never enter the Factory/TFTP type. They can only be exported
/// for the authenticated browser-based second stage, after the native boot gate.
pub struct Companion { info: FirmwareInfo, factory_sha256: String, bytes: Vec<u8> }
impl Companion {
    pub fn info(&self) -> FirmwareInfo { self.info.clone() }
    pub fn bytes_for(&self, factory_sha: &str, build: &str) -> Result<&[u8], Error> {
        if self.factory_sha256 != factory_sha || self.info.build_id != build { return Err(Error::Policy); }
        Ok(&self.bytes)
    }
}
pub fn local_companion(factory: &FirmwareInfo, filename: &str, bytes: Vec<u8>, sha: &str) -> Result<Companion, Error> {
    if !sysupgrade_filename(&factory.device_code, filename) || sha.len()!=64 || !sha.bytes().all(|b| b.is_ascii_hexdigit()) { return Err(Error::Policy); }
    if bytes.is_empty() || bytes.len()>crate::tftp::MAX_IMAGE { return Err(Error::Size); }
    let digest=format!("{:x}",Sha256::digest(&bytes));
    if !digest.eq_ignore_ascii_case(sha) || digest==factory.sha256 { return Err(Error::Hash); }
    let info=FirmwareInfo { device_code:factory.device_code.clone(),build_id:factory.build_id.clone(),version:factory.version.clone(),filename:filename.into(),size_bytes:bytes.len(),expires_at:factory.expires_at,sha256:digest };
    Ok(Companion {info,factory_sha256:factory.sha256.clone(),bytes})
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct PairManifest { schema: u32, factory: Manifest, sysupgrade: Manifest }
#[cfg(test)]
fn prepare_pair_with(fetch:impl FnMut(Fetch,usize)->Result<Vec<u8>,Error>, clock:impl FnMut()->Result<u64,Error>)->Result<(VerifiedFirmware,Companion),Error>{
    pair_for(LOCAL_FACTORY_MODEL,fetch,clock)
}
fn pair_for(code:&str,mut fetch: impl FnMut(Fetch,usize)->Result<Vec<u8>,Error>, mut clock:impl FnMut()->Result<u64,Error>) -> Result<(VerifiedFirmware,Companion),Error> {
    let raw=fetch(Fetch::ResolvePair(code.into()),MAX_MANIFEST)?;
    if raw.len()>MAX_MANIFEST {return Err(Error::TooLarge);}
    let pair:PairManifest=serde_json::from_slice(&raw).map_err(|_|Error::Format)?;
    if pair.schema!=1 {return Err(Error::Policy);}
    let t=clock()?;
    let f=verify_kind(&serde_json::to_vec(&pair.factory).map_err(|_|Error::Format)?,code,t,"factory")?;
    let s=verify_kind(&serde_json::to_vec(&pair.sysupgrade).map_err(|_|Error::Format)?,code,t,"sysupgrade")?;
    if f.build_id!=s.build_id || f.version!=s.version || f.sha256==s.sha256 {return Err(Error::Policy);}
    if crate::devices::is_q(code) && !crate::ax3000q::valid_build(&f.build_id) {
        return Err(Error::Policy);
    }
    let fb=fetch(Fetch::Download(download_url(&f)?),f.size_bytes)?;
    let sb=fetch(Fetch::Download(download_url(&s)?),s.size_bytes)?;
    if fb.len()!=f.size_bytes || sb.len()!=s.size_bytes {return Err(Error::Size);}
    if format!("{:x}",Sha256::digest(&fb))!=f.sha256 || format!("{:x}",Sha256::digest(&sb))!=s.sha256 {return Err(Error::Hash);}
    let t=clock()?;check_time(&f,t)?;check_time(&s,t)?;
    let factory=VerifiedFirmware{manifest:f,bytes:fb};
    let companion=VerifiedFirmware{manifest:s,bytes:sb};
    Ok((factory,Companion{info:companion.info(),factory_sha256:pair.factory.sha256,bytes:companion.bytes}))
}
pub fn prepare_pair(code:&str) -> Result<(VerifiedFirmware,Companion),Error> {
    if !crate::devices::local_model(code){return Err(Error::Unsupported);}
    let client=Client::builder().https_only(true).redirect(Policy::none()).no_proxy()
        .connect_timeout(Duration::from_secs(10)).timeout(Duration::from_secs(180))
        .user_agent(concat!("SmartSafeHub-Installer/",env!("CARGO_PKG_VERSION"))).build().map_err(|_|Error::Transport)?;
    pair_for(code,|request,limit|get(&client,request,limit),now)
}

#[cfg(test)]
mod tests {
    use super::*;
    const CODE: &str = "iptime-ax3000sm";
    const IMAGE: &[u8] = b"test firmware bytes, not a real image";
    const NOW: u64 = 1_800_000_000;
    fn manifest() -> Manifest {
        let filename = "openwrt-iptime_ax3000sm-squashfs-factory.bin";
        Manifest { schema:1, region:INSTALL_REGION.into(), device_code:CODE.into(), profile:"iptime_ax3000sm".into(), channel:"stable".into(), image_kind:"factory".into(), build_id:"build-1".into(), version:"1.0.0".into(), filename:filename.into(), size_bytes:IMAGE.len(), sha256:format!("{:x}",Sha256::digest(IMAGE)), issued_at:NOW, expires_at:NOW+900, download_url:format!("{ORIGIN}/firmware/download/{CODE}/stable/build-1/{filename}/?token=abc:123") }
    }
    fn run(m: &Manifest, image: &[u8]) -> Result<VerifiedFirmware, Error> {
        let raw = serde_json::to_vec(m).unwrap(); let mut calls = 0;
        prepare_with(CODE,|_,_| { calls+=1; Ok(if calls==1 {raw.clone()} else {image.to_vec()}) },||Ok(NOW))
    }
    #[test] fn local_factory_requires_matching_model_filename_metadata_and_digest() {
        let m = manifest();
        let prepare = |code: &str, name: &str, bytes: &[u8], build: &str, digest: &str, confirmed| {
            prepare_local_factory(code, name, bytes.to_vec(), build, digest, confirmed)
        };
        let mut image = prepare(CODE, &m.filename, IMAGE, &m.build_id, &m.sha256.to_uppercase(), true).unwrap();
        assert_eq!(image.bytes_for(CODE).unwrap(), IMAGE);
        assert_eq!(image.info().build_id, m.build_id);
        assert_eq!(image.info().sha256, m.sha256);
        assert!(image.bytes_for("iptime-ax3000se").is_err());
        for name in ["firmware.bin", "openwrt-iptime_ax3000se-squashfs-factory.bin", "iptime_ax3000sm-squashfs-sysupgrade.bin", "initramfs-iptime_ax3000sm-squashfs-factory.bin", "../iptime_ax3000sm-squashfs-factory.bin", "iptime_ax3000sm-squashfs-factory.bin.exe"] {
            assert!(prepare(CODE, name, IMAGE, &m.build_id, &m.sha256, true).is_err(), "{name}");
        }
        assert!(prepare("iptime-ax3000se", &m.filename, IMAGE, &m.build_id, &m.sha256, true).is_err());
        assert!(prepare(CODE, &m.filename, IMAGE, &m.build_id, &m.sha256, false).is_err());
        assert!(image.info().version.is_empty());
        assert!(prepare(CODE, &m.filename, IMAGE, "../build", &m.sha256, true).is_err());
        assert!(matches!(prepare(CODE, &m.filename, b"changed bytes", &m.build_id, &m.sha256, true), Err(Error::Hash)));
        assert!(matches!(prepare(CODE, &m.filename, &[], &m.build_id, &m.sha256, true), Err(Error::Size)));
        assert!(matches!(prepare(CODE, &m.filename, &vec![0;crate::tftp::MAX_IMAGE+1], &m.build_id, &m.sha256, true), Err(Error::Size)));
        image.info.expires_at = 0;
        assert!(matches!(image.bytes_for(CODE), Err(Error::Expired)));
    }
    #[test] fn rejects_wrong_or_missing_region() {
        let mut m = manifest(); m.region = "JP".into();
        assert!(matches!(run(&m, IMAGE), Err(Error::Policy)));
        let mut raw = serde_json::to_value(manifest()).unwrap();
        raw.as_object_mut().unwrap().remove("region");
        assert!(matches!(verify_manifest(&serde_json::to_vec(&raw).unwrap(), CODE, NOW), Err(Error::Format)));
    }
    #[test] fn existing_resolve_api_uses_post_and_download_uses_get() {
        let client = Client::builder().https_only(true).build().unwrap();
        let request = build_request(&client, Fetch::Resolve(CODE.into())).build().unwrap();
        assert_eq!(request.method(), reqwest::Method::POST);
        assert_eq!(request.url().as_str(), format!("{ORIGIN}/api/v1/firmware/resolve"));
        assert_eq!(request.headers()["content-type"], "application/json");
        let body: serde_json::Value = serde_json::from_slice(request.body().unwrap().as_bytes().unwrap()).unwrap();
        assert_eq!(body, serde_json::json!({"schema":1,"region":INSTALL_REGION,"device_code":CODE,"channel":"stable","purpose":"install"}));
        let download = build_request(&client, Fetch::Download(download_url(&manifest()).unwrap())).build().unwrap();
        assert_eq!(download.method(), reqwest::Method::GET);
        assert!(download.body().is_none());
    }
    #[test] fn request_sequence_uses_resolve_before_download() {
        let raw = serde_json::to_vec(&manifest()).unwrap();
        let mut calls = 0;
        let result = prepare_with(CODE, |request, limit| {
            calls += 1;
            match request {
                Fetch::ResolvePair(_) => panic!("single-image resolver expected"),
                Fetch::Resolve(code) => { assert_eq!(calls, 1); assert_eq!(code, CODE); assert_eq!(limit, MAX_MANIFEST); Ok(raw.clone()) },
                Fetch::Download(url) => { assert_eq!(calls, 2); assert_eq!(url, download_url(&manifest()).unwrap()); assert_eq!(limit, IMAGE.len()); Ok(IMAGE.to_vec()) },
            }
        }, || Ok(NOW)).unwrap();
        assert_eq!(calls, 2);
        assert_eq!(result.bytes, IMAGE);
    }
    #[test] fn pair_requires_exact_build_and_both_verified_images() {
        let f=manifest(); let bytes=b"companion bytes";
        let mut s=manifest();s.image_kind="sysupgrade".into();
        s.filename=s.filename.replace("factory.bin","sysupgrade.bin");
        s.download_url=s.download_url.replace("factory.bin","sysupgrade.bin");
        s.size_bytes=bytes.len();s.sha256=format!("{:x}",Sha256::digest(bytes));
        let raw=serde_json::to_vec(&serde_json::json!({"schema":1,"factory":f,"sysupgrade":s})).unwrap();
        let mut calls=0;
        let (factory,companion)=prepare_pair_with(|_,_|{calls+=1;Ok(match calls{1=>raw.clone(),2=>IMAGE.to_vec(),_=>bytes.to_vec()})},||Ok(NOW)).unwrap();
        let info=factory.info();assert_eq!(companion.bytes_for(&info.sha256,&info.build_id).unwrap(),bytes);
        assert!(companion.bytes_for("wrong",&info.build_id).is_err());
        assert!(companion.bytes_for(&info.sha256,"wrong").is_err());
        for code in [crate::devices::Q, crate::devices::SE] {
        let q = String::from_utf8(raw.clone()).unwrap().replace("ax3000sm", code.strip_prefix("iptime-").unwrap());
        let rejected = pair_for(code, |request, _| {
            assert!(matches!(request, Fetch::ResolvePair(_)), "invalid build reached download");
            Ok(q.as_bytes().to_vec())
        }, || Ok(NOW));
        assert!(matches!(rejected, Err(Error::Policy)));
        let q = q.replace("build-1", "20261223T105411Z-aaaaaaaaaaaa").into_bytes();
        let mut responses = [q, IMAGE.to_vec(), bytes.to_vec()].into_iter();
        let (qf, qs) = pair_for(code, |_,_| Ok(responses.next().unwrap()), || Ok(NOW)).unwrap();
        assert_eq!(qf.info().device_code, code);
        assert_eq!(qs.bytes_for(&qf.info().sha256, &qf.info().build_id).unwrap(), bytes);
        }
        let mut invalid:serde_json::Value=serde_json::from_slice(&raw).unwrap();
        invalid["sysupgrade"]["build_id"]="wrong".into();
        let bad=serde_json::to_vec(&invalid).unwrap();let mut n=0;
        assert!(prepare_pair_with(|_,_|{n+=1;Ok(bad.clone())},||Ok(NOW)).is_err());assert_eq!(n,1);
        let mut n=0;assert!(prepare_pair_with(|_,_|{n+=1;Ok(match n{1=>raw.clone(),2=>IMAGE.to_vec(),_=>vec![0;bytes.len()]})},||Ok(NOW)).is_err());
    }
    #[test] fn valid_factory_and_verified_bytes() {
        let v=run(&manifest(),IMAGE).unwrap(); assert_eq!(v.bytes,IMAGE); assert_eq!(v.info().device_code,CODE); assert_eq!(v.info().size_bytes,IMAGE.len()); assert_eq!(v.bytes_for("iptime-ax3000se"),Err(Error::Policy));
    }
    #[test] fn hub_sha256_fixture_interoperability() {
        let fixture: serde_json::Value=serde_json::from_str(include_str!("../tests/fixtures/installer-sha256.json")).unwrap();
        // AX3000SE needs an image pair now, so read the single-image contract as AX3000SM.
        let raw=serde_json::to_string(&fixture["manifest"]).unwrap().replace("ax3000se","ax3000sm").into_bytes();
        let bytes=fixture["image"].as_str().unwrap().as_bytes();
        let mut calls=0;
        let v=prepare_with(CODE,|_,_|{calls+=1;Ok(if calls==1{raw.clone()}else{bytes.to_vec()})},||Ok(NOW)).unwrap();
        assert_eq!(calls,2);
        assert_eq!(v.info().version,"1.2.3");assert_eq!(v.bytes,bytes);
        assert_eq!(v.bytes_for("iptime-ax3000se"),Err(Error::Policy));
        let m=verify_manifest(&raw,CODE,NOW).unwrap();
        assert_eq!(m.region,INSTALL_REGION);
        assert_eq!(m.expires_at-m.issued_at,900);
        assert_eq!(download_url(&m).unwrap().query_pairs().next().unwrap().1,".abc:123:def");
        let mut tampered=bytes.to_vec();tampered[0]^=1;
        let mut calls=0;
        assert_eq!(prepare_with(CODE,|_,_|{calls+=1;Ok(if calls==1{raw.clone()}else{tampered.clone()})},||Ok(NOW)).err(),Some(Error::Hash));
    }
    #[test] fn invalid_manifest_never_requests_image() {
        for raw in [b"{}".to_vec(), b"not json".to_vec(), b"{\"key_id\":\"test\",\"payload\":\"abc\",\"signature\":\"xyz\"}".to_vec()] {
            let mut calls=0;
            let result=prepare_with(CODE,|_,_|{calls+=1;Ok(raw.clone())},||Ok(NOW));
            assert_eq!(result.err(),Some(Error::Format)); assert_eq!(calls,1);
        }
    }
    #[test] fn rejects_missing_extra_duplicate_and_malformed_fields() {
        let mut m=serde_json::to_value(manifest()).unwrap();
        m.as_object_mut().unwrap().remove("sha256");
        assert_eq!(verify_manifest(&serde_json::to_vec(&m).unwrap(),CODE,NOW).err(),Some(Error::Format));
        let mut m=serde_json::to_value(manifest()).unwrap();m["signature"]="unexpected".into();
        assert_eq!(verify_manifest(&serde_json::to_vec(&m).unwrap(),CODE,NOW).err(),Some(Error::Format));
        let duplicate=serde_json::to_string(&manifest()).unwrap().replacen("{", "{\"schema\":1,",1);
        assert_eq!(verify_manifest(duplicate.as_bytes(),CODE,NOW).err(),Some(Error::Format));
        let mut m=manifest();m.sha256="bad".into();assert_eq!(run(&m,IMAGE).err(),Some(Error::Policy));
        let mut m=manifest();m.sha256="a".repeat(64);assert_eq!(run(&m,IMAGE).err(),Some(Error::Hash));
    }
    #[test] fn rejects_wrong_model_profile_channel_and_image_kind() {
        let changes: [fn(&mut Manifest);7]=[|m|m.device_code="iptime-ax3000se".into(),|m|m.profile="iptime_ax3000se".into(),|m|m.channel="beta".into(),|m|m.image_kind="sysupgrade".into(),|m|m.filename="iptime_ax3000sm-squashfs-sysupgrade.bin".into(),|m|m.filename="../iptime_ax3000sm-squashfs-factory.bin".into(),|m|m.schema=2];
        for change in changes {let mut m=manifest();change(&mut m);assert_eq!(run(&m,IMAGE).err(),Some(Error::Policy));}
    }
    #[test] fn rejects_foreign_insecure_and_mismatched_urls() {
        for change in ["http://www.smartsafehub.com/", "https://evil.test/", "https://www.smartsafehub.com.evil.test/", "https://user@www.smartsafehub.com/", "https://www.smartsafehub.com:444/", "https://www.smartsafehub.com/"] {let mut m=manifest();m.download_url=m.download_url.replace(&format!("{ORIGIN}/"),change);if change==format!("{ORIGIN}/") {m.download_url.push_str("&token=other");}assert_eq!(run(&m,IMAGE).err(),Some(Error::Policy));}
        let mut m=manifest();m.download_url=m.download_url.replace("/stable/","/beta/");assert_eq!(run(&m,IMAGE).err(),Some(Error::Policy));
    }
    #[test] fn size_hash_and_expiry_fail_closed() {
        assert_eq!(run(&manifest(),b"short").err(),Some(Error::Size));
        let mut bad=IMAGE.to_vec();bad[0]^=1;assert_eq!(run(&manifest(),&bad).err(),Some(Error::Hash));
        let mut m=manifest();m.size_bytes=crate::tftp::MAX_IMAGE+1;assert_eq!(run(&m,IMAGE).err(),Some(Error::Size));
        let mut m=manifest();m.expires_at=NOW;assert_eq!(run(&m,IMAGE).err(),Some(Error::Expired));
        let mut m=manifest();m.expires_at=NOW+901;assert_eq!(run(&m,IMAGE).err(),Some(Error::Expired));
        let mut m=manifest();m.issued_at=NOW+61;assert_eq!(run(&m,IMAGE).err(),Some(Error::Expired));
        let raw=serde_json::to_vec(&manifest()).unwrap();let mut calls=0;let mut ticks=0;
        assert_eq!(prepare_with(CODE,|_,_|{calls+=1;Ok(if calls==1{raw.clone()}else{IMAGE.to_vec()})},||{ticks+=1;Ok(if ticks==1{NOW}else{NOW+900})}).err(),Some(Error::Expired));
    }
    #[test] fn read_limits_and_unsupported_device() {
        assert_eq!(read_bounded(&b"1234"[..],3).err(),Some(Error::TooLarge));assert_eq!(read_bounded(&b"123"[..],3).unwrap(),b"123");
        assert_eq!(verify_manifest(&vec![0;MAX_MANIFEST+1],CODE,NOW).err(),Some(Error::TooLarge));
        assert_eq!(prepare_with("iptime-a3004t",|_,_|panic!("unsupported device must prevent requests"),||Ok(NOW)).err(),Some(Error::Unsupported));
    }
}
