//! Read-only evidence of the documented SmartSafeHub public login shell.
//! This is not authenticated firmware identity or proof of a physical reboot.
use std::{io::Read, net::Ipv4Addr, time::Duration};
use reqwest::{blocking::Client, redirect::Policy};
pub const TARGET: Ipv4Addr = Ipv4Addr::new(192, 168, 1, 1);
pub const URL: &str = "http://192.168.1.1/";
const SHELL_URL: &str = "http://192.168.1.1/cgi-bin/luci/";
const MAX_HTML: usize = 128 * 1024;
pub const SETTLE: Duration = Duration::from_secs(120);
pub const POLL: Duration = Duration::from_secs(120);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Evidence { NoResponse, Redirect, OtherPage, SmartSafeHubShell }
fn shell(body: &[u8]) -> bool {
    if body.len() > MAX_HTML { return false; }
    let Ok(html) = std::str::from_utf8(body) else { return false; };
    (html.contains("id=\"smartsafehub-entry-root\"") || html.contains("id='smartsafehub-entry-root'")) &&
        html.contains("/luci-static/smartsafehub/app.js")
}
pub fn probe(source: Ipv4Addr) -> Evidence {
    if source == TARGET || source.octets()[..3] != TARGET.octets()[..3] || matches!(source.octets()[3], 0 | 255) { return Evidence::NoResponse; }
    let Ok(client) = Client::builder().no_proxy().redirect(Policy::none())
        .local_address(std::net::IpAddr::V4(source)).connect_timeout(Duration::from_secs(2))
        .timeout(Duration::from_secs(3)).build() else { return Evidence::NoResponse; };
    // Some builds serve the public shell at the root, others under LuCI.
    // Only try these two fixed URLs; do not follow any redirects.
    let first = probe_url(&client, SHELL_URL);
    if first == Evidence::SmartSafeHubShell { return first; }
    let second = probe_url(&client, URL);
    merge_evidence(first, second)
}
/// Only availability of the fixed OEM HTTP endpoint; no firmware identity or storage claim.
pub fn probe_stock_page(source:Ipv4Addr)->bool {
    if source.octets()[..3]!=[192,168,0]||matches!(source.octets()[3],0|1|255){return false;}
    let Ok(client)=Client::builder().no_proxy().redirect(Policy::none()).local_address(std::net::IpAddr::V4(source))
        .connect_timeout(Duration::from_secs(2)).timeout(Duration::from_secs(3)).build() else{return false;};
    client.get("http://192.168.0.1/").send().is_ok_and(|r|r.status().is_success()||r.status().is_redirection()||r.status()==reqwest::StatusCode::UNAUTHORIZED||r.status()==reqwest::StatusCode::FORBIDDEN)
}
// The OEM web server answers unknown paths with its UI shell. This exact request was
// observed on AX3000Q 16.01.8; its root page does not carry the product marker.
const OEM_SHELL_URL: &str = "http://192.168.0.1/cgi-bin/smartsafehub-install-identity?schema=6";
fn oem_q_shell(body:&[u8])->bool {
    if body.len()>MAX_HTML {return false;}
    let Ok(html)=std::str::from_utf8(body) else{return false;};
    html.contains("<title>ipTIME Router</title>") && html.split_once("window.env").is_some_and(|(_,rest)|{
        let env:String=rest.split('}').next().unwrap_or("").chars().filter(|c|!c.is_whitespace()).collect();
        env.strip_prefix("={").is_some_and(|v|v.split(',').any(|v|v=="PRODUCT:\"ax3000q\""))
    })
}
/// Advisory only: tells the operator that restoring is unnecessary. Never an
/// authorization, firmware version or integrity claim. Unknown pages are false.
pub fn probe_oem_q(source:Ipv4Addr)->bool {
    if source.octets()[..3]!=[192,168,0]||matches!(source.octets()[3],0|1|255){return false;}
    let Ok(client)=Client::builder().no_proxy().redirect(Policy::none()).local_address(std::net::IpAddr::V4(source))
        .connect_timeout(Duration::from_secs(2)).timeout(Duration::from_secs(3)).build() else{return false;};
    let Ok(response)=client.get(OEM_SHELL_URL).header("Accept-Encoding","identity").send() else{return false;};
    // The status for this fallback page is not documented, so only the body counts.
    if response.status().is_redirection(){return false;}
    let mut body=Vec::new();
    response.take(MAX_HTML as u64+1).read_to_end(&mut body).is_ok() && oem_q_shell(&body)
}
#[test]
fn oem_shell_requires_the_exact_product() {
    let page="<title>ipTIME Router</title><script>\n  window.env = {\n    PRODUCT: \"ax3000q\"\n  };\n</script>";
    assert!(oem_q_shell(page.as_bytes()));
    for bad in [page.replace("ax3000q","ax3000sm"),page.replace("ax3000q","ax3000q2"),page.replace("ipTIME Router","Router"),
        page.replace("window.env","window.cfg"),page.replace("PRODUCT","OTHER_PRODUCT"),String::new()] {
        assert!(!oem_q_shell(bad.as_bytes()),"{bad}");
    }
    assert!(!oem_q_shell(format!("{page}{}"," ".repeat(MAX_HTML)).as_bytes()));
    for ip in [[192,168,1,2],[192,168,0,1],[192,168,0,0],[192,168,0,255]] {assert!(!probe_oem_q(ip.into()));}
}
fn merge_evidence(first: Evidence, second: Evidence) -> Evidence {
    for evidence in [Evidence::SmartSafeHubShell, Evidence::Redirect, Evidence::OtherPage] {
        if first == evidence || second == evidence { return evidence; }
    }
    Evidence::NoResponse
}
fn probe_url(client: &Client, url: &str) -> Evidence {
    let Ok(response) = client.get(url).header("Accept-Encoding", "identity").send() else { return Evidence::NoResponse; };
    if response.status().is_redirection() { return Evidence::Redirect; }
    if response.status() != reqwest::StatusCode::OK ||
        !response.headers().get("content-type").and_then(|v| v.to_str().ok()).is_some_and(|v| v.to_ascii_lowercase().starts_with("text/html")) ||
        response.headers().get("content-encoding").is_some_and(|v| v.as_bytes() != b"identity") ||
        response.content_length().is_some_and(|n| n > MAX_HTML as u64) { return Evidence::OtherPage; }
    let mut body = Vec::new();
    if response.take(MAX_HTML as u64 + 1).read_to_end(&mut body).is_err() { return Evidence::NoResponse; }
    if shell(&body) { Evidence::SmartSafeHubShell } else { Evidence::OtherPage }
}
// Optional, versioned router-side API. A response is local observation, not attestation.
const IDENTITY_URL: &str = "http://192.168.1.1/cgi-bin/smartsafehub-install-status";
const PEER_IDENTITY_URL: &str = "http://192.168.1.1/cgi-bin/smartsafehub-install-identity";
const MAX_IDENTITY: usize = 2048;
#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct Identity { schema: u8, device_code: String, build_id: String }
#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct IdentityV3 { schema: u8, device_code: String, build_id: String, storage: Storage }
#[derive(serde::Deserialize)]
#[serde(rename_all = "snake_case")]
enum Storage { Persistent, Initializing, Volatile, Invalid, Unknown, FactoryPending }
impl Storage {
    fn code(&self) -> &'static str { match self { Self::Persistent=>"persistent", Self::Initializing=>"initializing", Self::Volatile=>"volatile", Self::Invalid=>"invalid", Self::Unknown=>"unknown", Self::FactoryPending=>"factory_pending" } }
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct IdentityObservation { pub identity: &'static str, pub storage: &'static str }
impl IdentityObservation {
    const UNAVAILABLE: Self = Self { identity:"unavailable", storage:"unknown" };
}
fn identity_observation(body: &[u8], model: &str, build_id: &str) -> IdentityObservation {
    if body.len() > MAX_IDENTITY { return IdentityObservation::UNAVAILABLE; }
    let (info, storage) = if let Ok(v3) = serde_json::from_slice::<IdentityV3>(body) {
        if !matches!(v3.schema,3|4) || (v3.schema==3 && matches!(&v3.storage,Storage::FactoryPending)) { return IdentityObservation::UNAVAILABLE; }
        (Identity {schema:2, device_code:v3.device_code, build_id:v3.build_id}, v3.storage.code())
    } else if let Ok(v2) = serde_json::from_slice::<Identity>(body) {
        (v2, "unknown")
    } else { return IdentityObservation::UNAVAILABLE; };
    if info.schema != 2 || info.device_code.is_empty() || info.device_code.len()>64 || info.build_id.is_empty() || info.build_id.len()>128 || matches!(info.build_id.as_str(), "." | "..") || !info.build_id.bytes().all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b)) { return IdentityObservation::UNAVAILABLE; }
    let identity = if info.device_code == model && info.build_id == build_id { "match" } else { "mismatch" };
    IdentityObservation { identity, storage: if identity=="match" {storage} else {"unknown"} }
}
/// Bounded diagnostic categories and validated build ID for local UI only.
/// The build ID must never be included in exported diagnostics.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct IdentityProbe { pub allocation: Option<Allocation>, pub observation: IdentityObservation, pub overlay_metadata: &'static str, pub diagnostic: &'static str, pub actual_build_id: Option<String> }
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
pub struct Allocation { pub overlay_lebs:u32, pub available_lebs:u32, pub overlay_total_kib:u32 }
impl Allocation {
    fn valid(self)->bool {
        (1..=880).contains(&self.overlay_lebs) && self.available_lebs<=880-self.overlay_lebs &&
        self.overlay_total_kib>0 && self.overlay_total_kib<=self.overlay_lebs*124
    }
    pub fn optimization_available(self)->bool { self.valid() && self.available_lebs>=64 }
}
impl IdentityProbe {
    pub fn failed(diagnostic: &'static str) -> Self { Self { allocation:None, observation: IdentityObservation::UNAVAILABLE, overlay_metadata:"unknown", diagnostic, actual_build_id:None } }
}
pub fn probe_identity(source: Ipv4Addr, model: &str, build_id: &str) -> IdentityProbe {
    if source == TARGET || source.octets()[..3] != TARGET.octets()[..3] || matches!(source.octets()[3], 0 | 255) { return IdentityProbe::failed("boot_http_source"); }
    let Ok(client) = Client::builder().no_proxy().redirect(Policy::none())
        .local_address(std::net::IpAddr::V4(source)).connect_timeout(Duration::from_secs(2)).timeout(Duration::from_secs(3)).build() else { return IdentityProbe::failed("boot_http_client"); };
    probe_identity_http(&client, IDENTITY_URL, model, build_id)
}
fn transport_failure(error: reqwest::Error) -> IdentityProbe {
    IdentityProbe::failed(if error.is_timeout() { "boot_http_timeout" } else if error.is_connect() { "boot_http_connect" } else { "boot_http_transport" })
}
pub type Mac = [u8;6];
pub fn parse_mac(value:&str)->Option<Mac>{
    let bytes=value.as_bytes();
    if bytes.len()!=17 || !bytes.iter().enumerate().all(|(i,b)|if i%3==2 {*b==bytes[2] && matches!(*b,b':'|b'-')}else{b.is_ascii_hexdigit()}) {return None;}
    let mut mac=[0;6];
    for (i, octet) in mac.iter_mut().enumerate(){*octet=u8::from_str_radix(&value[i*3..i*3+2],16).ok()?;}
    if mac==[0;6] || mac[0]&1!=0 {return None;}
    Some(mac)
}
pub fn format_mac(mac:Mac)->String{mac.iter().map(|b|format!("{b:02X}")).collect::<Vec<_>>().join("-")}
#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct PeerIdentity {schema:u8, device_code:String, build_id:String, storage:Storage, bootloader_mac:String, lan_mac:String, overlay_metadata:String, #[serde(default)] allocation:Option<Allocation>}
fn peer_identity(body:&[u8], model:&str, build_id:&str, expected:Mac, peer:Mac)->IdentityProbe{
    let Ok(info)=serde_json::from_slice::<PeerIdentity>(body) else{return IdentityProbe::failed("boot_http_json");};
    if body.len()>MAX_IDENTITY || !matches!(info.schema,5|6) || !crate::devices::local_model(model) || info.build_id.is_empty() || info.build_id.len()>128 || matches!(info.build_id.as_str(),"."|"..") || !info.build_id.bytes().all(|b|b.is_ascii_alphanumeric()||b"._-".contains(&b)) {return IdentityProbe::failed("boot_http_json");}
    let has_allocation=serde_json::from_slice::<serde_json::Value>(body).ok().is_some_and(|v|v.get("allocation").is_some());
    if has_allocation!=(info.schema==6) || info.allocation.is_some_and(|a|!a.valid()) {return IdentityProbe::failed("boot_http_json");}
    let overlay_metadata=match info.overlay_metadata.as_str(){"matches"=>"matches","stale"=>"stale","unknown"=>"unknown",_=>return IdentityProbe::failed("boot_http_json")};
    let (Some(boot),Some(lan))=(parse_mac(&info.bootloader_mac),parse_mac(&info.lan_mac)) else{return IdentityProbe::failed("boot_http_json");};
    if boot!=expected || lan!=peer {return IdentityProbe::failed("boot_http_peer_mismatch");}
    let identity=if info.device_code==model && info.build_id==build_id {"match"}else{"mismatch"};
    IdentityProbe{allocation:if info.schema==6 && identity=="match" && matches!(&info.storage,Storage::Persistent) && overlay_metadata=="matches" {info.allocation}else{None},observation:IdentityObservation{identity,storage:if identity=="match"{info.storage.code()}else{"unknown"}},overlay_metadata:if identity=="match"{overlay_metadata}else{"unknown"},diagnostic:if info.schema==6{"boot_http_schema6"}else{"boot_http_schema5"},actual_build_id:Some(info.build_id)}
}
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
pub enum QRestore { Compact(Mac), Expanded(Mac), Automatic(Mac,&'static str) }
pub use crate::ax3000q::{q_catalog, q_pin_for, q_release};
#[cfg(test)]
use crate::ax3000q::parse_q_pin;
pub fn q_pair(f:&crate::firmware::FirmwareInfo,u:&crate::firmware::FirmwareInfo)->bool {
    f.device_code==crate::devices::Q && u.device_code==f.device_code && u.build_id==f.build_id &&
    crate::ax3000q::companion_matches(&f.build_id,&f.sha256,&u.sha256)
}
fn q_restore_identity(body:&[u8],peer:Mac)->Option<QRestore>{
    if body.len()>MAX_IDENTITY {return None;}
    let info:PeerIdentity=serde_json::from_slice(body).ok()?;
    let boot=parse_mac(&info.bootloader_mac)?;
    let automatic=q_pin_for(&info.build_id);
    let expanded_allowed=match info.build_id.as_str(){
        crate::ax3000q::COMPACT_ONLY=>false,
        crate::ax3000q::MANUAL=>true,
        _ if automatic.is_some()=>true,
        _=>return None,
    };
    let a=peer_identity(body,crate::devices::Q,&info.build_id,boot,peer).allocation?;
    match (a.overlay_lebs,a.available_lebs,a.overlay_total_kib){
        (265,502,28440)=>Some(QRestore::Compact(boot)),
        (767,0,65536..=95108) if automatic.is_some()=>Some(QRestore::Automatic(boot,automatic?.0)),
        (767,0,65536..=95108) if expanded_allowed=>Some(QRestore::Expanded(boot)),
        _=>None,
    }
}

pub fn probe_q_restore(source:Ipv4Addr,peer:Mac)->Result<QRestore,String>{
    if source.octets()[..3]!=[192,168,1] || matches!(source.octets()[3],0|1|255){return Err("LAN1 주소를 확인하세요.".into());}
    let response=Client::builder().no_proxy().redirect(Policy::none()).local_address(std::net::IpAddr::V4(source))
        .connect_timeout(Duration::from_secs(2)).timeout(Duration::from_secs(5)).build()
        .and_then(|c|c.get(format!("{PEER_IDENTITY_URL}?schema=6")).header("Accept-Encoding","identity").send())
        .map_err(|_|"공유기 정보를 읽지 못했습니다. 정상 부팅과 LAN1 직결을 확인하세요.")?;
    if response.status().as_u16()!=200 || !response.headers().get("content-type").and_then(|v|v.to_str().ok()).is_some_and(|v|v.split(';').next().is_some_and(|s|s.trim().eq_ignore_ascii_case("application/json")))
        || response.headers().get("content-encoding").is_some_and(|v|v.as_bytes()!=b"identity") || response.content_length().is_some_and(|n|n>MAX_IDENTITY as u64){
        return Err("공유기 응답 형식을 확인할 수 없습니다.".into());
    }
    let mut body=Vec::new();
    response.take(MAX_IDENTITY as u64+1).read_to_end(&mut body).map_err(|_|"공유기 응답 읽기 실패")?;
    q_restore_identity(&body,peer).ok_or_else(||"AX3000Q 등록 빌드, LAN 주소 또는 저장공간(265/502 또는 767/0 LEB)이 일치하지 않습니다. 전송을 중단합니다.".into())
}

#[test]
fn q_restore_requires_trial_layout_and_peer(){
    let data=r#"{"schema":6,"device_code":"iptime-ax3000q","build_id":"20261222T084748Z-252b729f6060","storage":"persistent","bootloader_mac":"b0:38:6c:02:35:48","lan_mac":"b0:38:6c:02:35:4b","overlay_metadata":"matches","allocation":{"overlay_lebs":265,"available_lebs":502,"overlay_total_kib":28440}}"#;
    let lan=parse_mac("b0:38:6c:02:35:4b").unwrap();
    let boot=parse_mac("b0:38:6c:02:35:48").unwrap();
    assert_eq!(q_restore_identity(data.as_bytes(),lan),Some(QRestore::Compact(boot)));
    let r5=data.replace("084748","135926");
    let expanded=r5.replace("265","767").replace("502","0").replace("28440","87000");
    let check=|s:&str|q_restore_identity(s.as_bytes(),lan);
    assert_eq!(check(&r5),Some(QRestore::Compact(boot)));
    assert_eq!(check(&expanded),Some(QRestore::Expanded(boot)));
    for (_,(build,_,_)) in q_catalog(){
        assert_eq!(check(&expanded.replace("20261222T135926Z-252b729f6060",build)),Some(QRestore::Automatic(boot,build)));
    }
    for (a,b) in [("135926","084748"),("135926","135927"),("767","766"),("87000","28440"),("matches","stale"),("lebs\":0","lebs\":1")] {
        assert_eq!(check(&expanded.replace(a,b)),None);
    }
    assert_eq!(q_restore_identity(data.as_bytes(),boot),None);
    for (a,b) in [("502","501"),("265","266"),("28440","28441"),("084748","064558"),("matches","stale"),("persistent","volatile"),("3000q","3000sm"),("schema\":6","schema\":5")] {
        assert_eq!(q_restore_identity(data.replace(a,b).as_bytes(),lan),None);
    }
}
pub fn probe_peer_identity(source:Ipv4Addr,model:&str,build_id:&str,expected:Mac,peer:Mac)->IdentityProbe{
    if source==TARGET || source.octets()[..3]!=TARGET.octets()[..3] || matches!(source.octets()[3],0|255){return IdentityProbe::failed("boot_http_source");}
    let Ok(client)=Client::builder().no_proxy().redirect(Policy::none()).local_address(std::net::IpAddr::V4(source)).connect_timeout(Duration::from_secs(2)).timeout(Duration::from_secs(5)).build() else{return IdentityProbe::failed("boot_http_client");};
    probe_identity_request(&client,PEER_IDENTITY_URL,model,build_id,Some((expected,peer)))
}
fn probe_identity_http(client:&Client,url:&str,model:&str,build_id:&str)->IdentityProbe{
    probe_identity_request(client,url,model,build_id,None)
}
fn probe_identity_request(client: &Client, url: &str, model: &str, build_id: &str, peers:Option<(Mac,Mac)>) -> IdentityProbe {
    // Only HTTP 400 permits legacy fallback. Never follow redirects or accept
    // arbitrary endpoints, and let reqwest decode HTTP chunk framing.
    let request = |schema: Option<&str>| {
        let request = client.get(url).header("Accept-Encoding", "identity").header("Cache-Control", "no-cache");
        match schema { Some(value) => request.query(&[("schema", value)]), None => request }.send()
    };
    let mut schema6=peers.is_some();
    let mut response = match request(Some(if peers.is_some(){"6"}else{"4"})) { Ok(r)=>r, Err(e)=>return transport_failure(e) };
    if schema6 && response.status()==reqwest::StatusCode::BAD_REQUEST {
        schema6=false;
        response=match request(Some("5")){Ok(r)=>r,Err(e)=>return transport_failure(e)};
    }
    if peers.is_none() && response.status() == reqwest::StatusCode::BAD_REQUEST {
        response = match request(Some("3")) { Ok(r)=>r, Err(e)=>return transport_failure(e) };
        if response.status() == reqwest::StatusCode::BAD_REQUEST {
            response = match request(None) { Ok(r)=>r, Err(e)=>return transport_failure(e) };
        }
    }
    match response.status().as_u16() {
        200 => {}, 400|404 if peers.is_some() => return IdentityProbe::failed("boot_http_schema5_unsupported"),
        300..=399 => return IdentityProbe::failed("boot_http_redirect"),
        401|403 => return IdentityProbe::failed("boot_http_forbidden"),
        404|410 => return IdentityProbe::failed("boot_http_missing"),
        503 => return IdentityProbe::failed("boot_http_unavailable"),
        _ => return IdentityProbe::failed("boot_http_status"),
    }
    if !response.headers().get("content-type").and_then(|v|v.to_str().ok()).is_some_and(|v|v.split(';').next().is_some_and(|s|s.trim().eq_ignore_ascii_case("application/json"))) || response.headers().get("content-encoding").is_some_and(|v|v.as_bytes()!=b"identity") || response.content_length().is_some_and(|n|n>MAX_IDENTITY as u64) { return IdentityProbe::failed("boot_http_format"); }
    let mut body=Vec::new();
    if response.take(MAX_IDENTITY as u64+1).read_to_end(&mut body).is_err(){return IdentityProbe::failed("boot_http_body");}
    if let Some((expected,peer))=peers {
        let result=peer_identity(&body,model,build_id,expected,peer);
        if matches!(result.diagnostic,"boot_http_schema5"|"boot_http_schema6") && schema6!=(result.diagnostic=="boot_http_schema6") {return IdentityProbe::failed("boot_http_json");}
        return result;
    }
    let observation=identity_observation(&body,model,build_id);
    let diagnostic=if observation.identity=="unavailable" {"boot_http_json"} else {
        match serde_json::from_slice::<serde_json::Value>(&body).ok().and_then(|v|v.get("schema").and_then(|s|s.as_u64())) {
            Some(4)=>"boot_http_schema4", Some(3)=>"boot_http_schema3", _=>"boot_http_schema2",
        }
    };
    let actual_build_id=if observation.identity!="unavailable" {
        serde_json::from_slice::<serde_json::Value>(&body).ok().and_then(|v|v.get("build_id").and_then(|s|s.as_str()).map(str::to_owned))
    } else {None};
    IdentityProbe { allocation:None, observation, overlay_metadata:"unknown", diagnostic, actual_build_id }
}
// The HTTP response is an isolated-LAN bootstrap observation, not attestation.
// Credentials are never sent here. The caller pins the key before SSH password auth.
const RECOVERY_KEY_URL: &str = "http://192.168.1.1/cgi-bin/smartsafehub-recovery-key";
const MAX_RECOVERY_KEY: u64 = 512;
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct RecoveryKey { schema: u32, model: String, public_key: String }
#[cfg(test)]
fn recovery_key_response(body:&[u8])->Option<String>{key_response(body,"iptime-ax3000sm")}
fn key_response(body: &[u8],model:&str) -> Option<String> {
    if body.len() as u64 > MAX_RECOVERY_KEY { return None; }
    let key: RecoveryKey = serde_json::from_slice(body).ok()?;
    let pin = &key.public_key;
    if key.schema != 1 || key.model != model || pin.len()!=68 ||
        !pin.starts_with("AAAAC3NzaC1lZDI1NTE5AAAAI") ||
        !pin.bytes().all(|b| b.is_ascii_alphanumeric() || b==b'+' || b==b'/') { return None; }
    Some(key.public_key)
}
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RecoveryKeyError { Source, Transport, Missing, Forbidden, Redirect, Http, Invalid }
impl RecoveryKeyError {
    pub fn code(self) -> &'static str {
        match self {
            Self::Source => "RECOVERY_KEY_SOURCE", Self::Transport => "RECOVERY_KEY_TRANSPORT",
            Self::Missing => "RECOVERY_KEY_MISSING", Self::Forbidden => "RECOVERY_KEY_FORBIDDEN",
            Self::Redirect => "RECOVERY_KEY_REDIRECT", Self::Http => "RECOVERY_KEY_HTTP",
            Self::Invalid => "RECOVERY_KEY_INVALID",
        }
    }
}
fn recovery_key_status(status: reqwest::StatusCode) -> Result<(), RecoveryKeyError> {
    match status.as_u16() {
        200 => Ok(()), 404 | 410 => Err(RecoveryKeyError::Missing),
        401 | 403 => Err(RecoveryKeyError::Forbidden),
        300..=399 => Err(RecoveryKeyError::Redirect),
        _ => Err(RecoveryKeyError::Http),
    }
}
pub fn recovery_key(source: Ipv4Addr) -> Result<String, RecoveryKeyError> {
    if source != Ipv4Addr::new(192,168,1,100) { return Err(RecoveryKeyError::Source); }
    let client = Client::builder().no_proxy().redirect(Policy::none())
        .local_address(std::net::IpAddr::V4(source)).connect_timeout(Duration::from_secs(2))
        .timeout(Duration::from_secs(4)).build().map_err(|_| RecoveryKeyError::Transport)?;
    recovery_key_http(&client, RECOVERY_KEY_URL)
}
fn recovery_key_http(client: &Client, url: &str) -> Result<String, RecoveryKeyError> {
    key_http(client,url,"iptime-ax3000sm")
}
pub fn q_key(source:Ipv4Addr)->Result<String,RecoveryKeyError>{
    if source!=Ipv4Addr::new(192,168,1,100){return Err(RecoveryKeyError::Source);}
    let client=Client::builder().no_proxy().redirect(Policy::none()).local_address(std::net::IpAddr::V4(source))
        .timeout(Duration::from_secs(4)).build().map_err(|_|RecoveryKeyError::Transport)?;
    key_http(&client,"http://192.168.1.1/cgi-bin/q-link",crate::devices::Q)
}
fn key_http(client:&Client,url:&str,model:&str)->Result<String,RecoveryKeyError>{
    let response = client.get(url).query(&[("schema", "1")])
        .header("Accept-Encoding", "identity").header("Cache-Control", "no-cache").send().map_err(|_| RecoveryKeyError::Transport)?;
    recovery_key_status(response.status())?;
    if
        !response.headers().get("content-type").and_then(|v|v.to_str().ok()).is_some_and(|v|v.split(';').next().is_some_and(|s|s.trim().eq_ignore_ascii_case("application/json"))) ||
        response.headers().get("content-encoding").is_some_and(|v|v.as_bytes()!=b"identity") ||
        response.content_length().is_some_and(|n|n>MAX_RECOVERY_KEY) { return Err(RecoveryKeyError::Invalid); }
    let mut body=Vec::new();
    response.take(MAX_RECOVERY_KEY+1).read_to_end(&mut body).map_err(|_| RecoveryKeyError::Transport)?;
    key_response(&body,model).ok_or(RecoveryKeyError::Invalid)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn schema_five_requires_both_observed_macs_and_exact_identity(){
        let boot=parse_mac("b0:38:6c:02:35:48").unwrap();let lan=parse_mac("B0-38-6C-02-35-4B").unwrap();
        let data=r#"{"schema":5,"device_code":"iptime-ax3000sm","build_id":"build-1","storage":"persistent","bootloader_mac":"b0:38:6c:02:35:48","lan_mac":"b0:38:6c:02:35:4b","overlay_metadata":"stale"}"#;
        let q=data.replace("ax3000sm","ax3000q");
        let check_q=|body:&str,peer|peer_identity(body.as_bytes(),crate::devices::Q,"build-1",boot,peer);
        assert_eq!(check_q(&q,lan).observation.identity,"match");
        assert_eq!(check_q(data,lan).observation.identity,"mismatch");
        assert_eq!(check_q(&q,boot).diagnostic,"boot_http_peer_mismatch");
        let probe=peer_identity(data.as_bytes(),"iptime-ax3000sm","build-1",boot,lan);
        assert_eq!(probe.observation.storage,"persistent");assert_eq!(probe.overlay_metadata,"stale");
        assert_eq!(probe.actual_build_id.as_deref(),Some("build-1"));
        assert_eq!(peer_identity(data.as_bytes(),"iptime-ax3000sm","build-1",lan,lan).diagnostic,"boot_http_peer_mismatch");
        assert_eq!(peer_identity(data.as_bytes(),"iptime-ax3000sm","build-1",boot,boot).diagnostic,"boot_http_peer_mismatch");
        let mismatch=peer_identity(data.as_bytes(),"iptime-ax3000sm","wrong",boot,lan);
        assert_eq!(mismatch.observation.identity,"mismatch");assert_eq!(mismatch.actual_build_id.as_deref(),Some("build-1"));
        assert!(peer_identity(data.as_bytes(),"iptime-ax3000sm","build-1",boot,boot).actual_build_id.is_none());
        for mac in ["00:00:00:00:00:00","ff:ff:ff:ff:ff:ff","b0:38-6c:02:35:48","invalid"]{assert!(parse_mac(mac).is_none());}
        let (url,worker)=http_fixture(vec![("/cgi-bin/probe?schema=6",400,"{}".into()),("/cgi-bin/probe?schema=5",200,data.into())]);
        assert_eq!(probe_identity_request(&fixture_client(),&url,"iptime-ax3000sm","build-1",Some((boot,lan))),probe);worker.join().unwrap();
        let (url,worker)=http_fixture(vec![("/cgi-bin/probe?schema=6",400,"{}".into()),("/cgi-bin/probe?schema=5",400,"{}".into())]);
        assert_eq!(probe_identity_request(&fixture_client(),&url,"iptime-ax3000sm","build-1",Some((boot,lan))).diagnostic,"boot_http_schema5_unsupported");worker.join().unwrap();
    }
    #[test] fn schema_six_capacity_is_bounded_and_bound_to_matching_identity(){
        let boot=parse_mac("b0:38:6c:02:35:48").unwrap();let lan=parse_mac("b0:38:6c:02:35:4b").unwrap();
        let data=r#"{"schema":6,"device_code":"iptime-ax3000sm","build_id":"build-1","storage":"persistent","bootloader_mac":"b0:38:6c:02:35:48","lan_mac":"b0:38:6c:02:35:4b","overlay_metadata":"matches","allocation":{"overlay_lebs":265,"available_lebs":439,"overlay_total_kib":28467}}"#;
        let probe=|value:&str,build:&str|peer_identity(value.as_bytes(),"iptime-ax3000sm",build,boot,lan);
        assert!(probe(data,"build-1").allocation.unwrap().optimization_available());
        assert!(probe(data,"wrong").allocation.is_none());
        assert!(probe(&data.replace("matches","stale"),"build-1").allocation.is_none());
        assert!(probe(&data.replace("persistent","factory_pending"),"build-1").allocation.is_none());
        assert_eq!(probe(&data.replace("439","999"),"build-1").diagnostic,"boot_http_json");
        assert!(!probe(&data.replace("439","0"),"build-1").allocation.unwrap().optimization_available());
        let mut missing:serde_json::Value=serde_json::from_str(data).unwrap();
        missing.as_object_mut().unwrap().remove("allocation");
        assert_eq!(probe(&missing.to_string(),"build-1").diagnostic,"boot_http_json");
        assert_eq!(probe(&data.replace("\"schema\":6","\"schema\":5"),"build-1").diagnostic,"boot_http_json");
        missing["allocation"]=serde_json::Value::Null;
        assert_eq!(probe(&missing.to_string(),"build-1").observation.storage,"persistent");
        let (url,worker)=http_fixture(vec![("/cgi-bin/probe?schema=6",200,data.into())]);
        assert_eq!(probe_identity_request(&fixture_client(),&url,"iptime-ax3000sm","build-1",Some((boot,lan))),probe(data,"build-1"));worker.join().unwrap();
    }
    fn identity_response(body: &[u8], model: &str, build_id: &str) -> &'static str {
        identity_observation(body, model, build_id).identity
    }
    // A loopback HTTP peer captures the real reqwest request line. The router
    // integration suite separately runs the CGI under stock uhttpd.
    fn http_fixture(responses: Vec<(&'static str, u16, String)>) -> (String, std::thread::JoinHandle<()>) {
        use std::{io::{Read, Write}, net::TcpListener, thread, time::Instant};
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        let url = format!("http://{}/cgi-bin/probe", listener.local_addr().unwrap());
        let worker = thread::spawn(move || {
            for (target, status, body) in responses {
                let deadline = Instant::now() + Duration::from_secs(5);
                let mut stream = loop {
                    match listener.accept() {
                        Ok((stream, _)) => break stream,
                        Err(err) if err.kind() == std::io::ErrorKind::WouldBlock && Instant::now() < deadline => {
                            thread::sleep(Duration::from_millis(10));
                        }
                        Err(err) => panic!("HTTP fixture accept: {err}"),
                    }
                };
                stream.set_nonblocking(false).unwrap();
                stream.set_read_timeout(Some(Duration::from_secs(3))).unwrap();
                let mut raw = Vec::new();
                while !raw.ends_with(b"\r\n\r\n") {
                    let mut byte = [0];
                    assert_eq!(stream.read(&mut byte).unwrap(), 1);
                    raw.push(byte[0]);
                    assert!(raw.len() < 8192);
                }
                let request = String::from_utf8(raw).unwrap();
                assert_eq!(request.lines().next().unwrap(), format!("GET {target} HTTP/1.1"));
                let lower = request.to_ascii_lowercase();
                for forbidden in ["x-smartsafehub-", "\r\nauthorization:", "\r\ncookie:"] {
                    assert!(!lower.contains(forbidden));
                }
                let mut wire=format!("HTTP/1.1 {status} Test\r\nContent-Type: application/json; charset=utf-8\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n").into_bytes();
                for chunk in body.as_bytes().chunks(17) {
                    write!(wire, "{:x}\r\n", chunk.len()).unwrap();
                    wire.extend_from_slice(chunk);
                    wire.extend_from_slice(b"\r\n");
                }
                wire.extend_from_slice(b"0\r\n\r\n");
                stream.write_all(&wire).unwrap();
            }
        });
        (url, worker)
    }
    fn fixture_client() -> Client {
        Client::builder().no_proxy().redirect(Policy::none()).timeout(Duration::from_secs(3)).build().unwrap()
    }
    #[test] fn identity_http_uses_query_and_preserves_legacy_storage_gate() {
        let v4 = r#"{"schema":4,"device_code":"iptime-ax3000sm","build_id":"build-1","storage":"persistent"}"#;
        let v3 = v4.replace("\"schema\":4", "\"schema\":3");
        let v2 = r#"{"schema":2,"device_code":"iptime-ax3000sm","build_id":"build-1"}"#;
        let bad = r#"{"error":"schema"}"#;
        for (responses, expected) in [
            (vec![("/cgi-bin/probe?schema=4", 200, v4.into())], "persistent"),
            (vec![("/cgi-bin/probe?schema=4", 400, bad.into()), ("/cgi-bin/probe?schema=3", 200, v3)], "persistent"),
            (vec![("/cgi-bin/probe?schema=4", 400, bad.into()), ("/cgi-bin/probe?schema=3", 400, bad.into()), ("/cgi-bin/probe", 200, v2.into())], "unknown"),
            (vec![("/cgi-bin/probe?schema=4", 200, v2.into())], "unknown"),
        ] {
            let (url, worker) = http_fixture(responses);
            assert_eq!(probe_identity_http(&fixture_client(), &url, "iptime-ax3000sm", "build-1").observation, IdentityObservation {identity:"match",storage:expected});
            worker.join().unwrap();
        }
        let (url, worker) = http_fixture(vec![("/cgi-bin/probe?schema=4", 403, bad.into())]);
        assert_eq!(probe_identity_http(&fixture_client(), &url, "iptime-ax3000sm", "build-1").observation, IdentityObservation::UNAVAILABLE);
        worker.join().unwrap();
    }
    #[test] fn chunked_schema_four_and_http_failures_are_distinguishable() {
        let body=r#"{"schema":4,"device_code":"iptime-ax3000sm","build_id":"20261204T124838Z-252b729f6060","storage":"persistent"}"#;
        for (status, data, expected) in [(200,body,"boot_http_schema4"),(200,"{}","boot_http_json"),(403,"{}","boot_http_forbidden"),(302,"{}","boot_http_redirect"),(503,"{}","boot_http_unavailable")] {
            let (url,worker)=http_fixture(vec![("/cgi-bin/probe?schema=4",status,data.into())]);
            let result=probe_identity_http(&fixture_client(),&url,"iptime-ax3000sm","20261204T124838Z-252b729f6060");
            assert_eq!(result.diagnostic,expected);
            assert_eq!(result.observation.identity,if expected=="boot_http_schema4" {"match"} else {"unavailable"});
            if expected=="boot_http_schema4" {assert_eq!(result.observation.storage,"persistent");}
            worker.join().unwrap();
        }
    }
    #[test] fn recovery_key_http_uses_explicit_query_and_rejects_forbidden() {
        let pin = format!("AAAAC3NzaC1lZDI1NTE5AAAAI{}", "A".repeat(43));
        let body = format!(r#"{{"schema":1,"model":"iptime-ax3000sm","publicKey":"{pin}"}}"#);
        let (url, worker) = http_fixture(vec![("/cgi-bin/probe?schema=1", 200, body)]);
        assert_eq!(recovery_key_http(&fixture_client(), &url), Ok(pin));
        worker.join().unwrap();
        let (url, worker) = http_fixture(vec![("/cgi-bin/probe?schema=1", 403, "{}".into())]);
        assert_eq!(recovery_key_http(&fixture_client(), &url), Err(RecoveryKeyError::Forbidden));
        worker.join().unwrap();
    }
    #[test] fn recovery_key_rejects_wrong_model_schema_extra_fields_and_invalid_key() {
        let pin = format!("AAAAC3NzaC1lZDI1NTE5AAAAI{}", "A".repeat(43));
        let valid = format!(r#"{{"schema":1,"model":"iptime-ax3000sm","publicKey":"{pin}"}}"#);
        assert_eq!(recovery_key_response(valid.as_bytes()),Some(pin.clone()));
        for invalid in [valid.replace("ax3000sm","ax3000se"),valid.replace("\"schema\":1","\"schema\":2"),
            valid.replace(pin.as_str(),"invalid"),valid.replace(pin.as_str(),&format!("{pin}A")),
            valid.replace("}",",\"password\":\"secret\"}"),valid.replace("}",",\"schema\":1}"),"x".repeat(513)] {
            assert!(recovery_key_response(invalid.as_bytes()).is_none());
        }
        assert_eq!(recovery_key(Ipv4Addr::new(192,168,1,101)),Err(RecoveryKeyError::Source));
    }
    #[test] fn recovery_key_http_status_is_classified_without_following_redirects() {
        for (status, expected) in [(200,Ok(())), (404,Err(RecoveryKeyError::Missing)),
            (410,Err(RecoveryKeyError::Missing)), (403,Err(RecoveryKeyError::Forbidden)),
            (401,Err(RecoveryKeyError::Forbidden)), (302,Err(RecoveryKeyError::Redirect)),
            (500,Err(RecoveryKeyError::Http))] {
            assert_eq!(recovery_key_status(reqwest::StatusCode::from_u16(status).unwrap()),expected);
        }
    }
    #[test] fn identity_requires_exact_model_build_and_schema() {
        let valid=br#"{"schema":2,"device_code":"iptime-ax3000sm","build_id":"build-1"}"#;
        assert_eq!(identity_response(valid,"iptime-ax3000sm","build-1"),"match");
        assert_eq!(identity_response(valid,"iptime-ax3000se","build-1"),"mismatch");
        assert_eq!(identity_response(valid,"iptime-ax3000sm","build-2"),"mismatch");
        assert_eq!(identity_response(br#"{"schema":1,"device_code":"iptime-ax3000sm","firmware_version":"1.0.0"}"#,"iptime-ax3000sm","build-1"),"unavailable");
        assert_eq!(identity_response(b"{}","iptime-ax3000sm","build-1"),"unavailable");
        for body in [
            br#"{"schema":2,"device_code":"iptime-ax3000sm","build_id":"build-1","extra":true}"#.as_slice(),
            br#"{"schema":2,"device_code":"iptime-ax3000sm","build_id":".."}"#.as_slice(),
            br#"{"schema":2,"device_code":"iptime-ax3000sm","build_id":""}"#.as_slice(),
        ] {
            assert_eq!(identity_response(body,"iptime-ax3000sm","build-1"),"unavailable");
        }
        assert_eq!(identity_response(&vec![b'x';MAX_IDENTITY+1],"iptime-ax3000sm","build-1"),"unavailable");
    }
    #[test] fn factory_pending_requires_schema_four_and_matching_build() {
        let body=br#"{"schema":4,"device_code":"iptime-ax3000sm","build_id":"build-1","storage":"factory_pending"}"#;
        assert_eq!(identity_observation(body,"iptime-ax3000sm","build-1").storage,"factory_pending");
        assert_eq!(identity_observation(body,"iptime-ax3000sm","wrong").storage,"unknown");
        let old=br#"{"schema":3,"device_code":"iptime-ax3000sm","build_id":"build-1","storage":"factory_pending"}"#;
        assert_eq!(identity_observation(old,"iptime-ax3000sm","build-1").storage,"unknown");
    }
    #[test] fn storage_requires_strict_v3_and_exact_identity() {
        let body = br#"{"schema":3,"device_code":"iptime-ax3000sm","build_id":"build-1","storage":"persistent"}"#;
        assert_eq!(identity_observation(body,"iptime-ax3000sm","build-1"), IdentityObservation {identity:"match",storage:"persistent"});
        assert_eq!(identity_observation(body,"iptime-ax3000sm","wrong").storage,"unknown");
        for invalid in ["null", "\"bad\""] {
            let bad=std::str::from_utf8(body).unwrap().replace("\"persistent\"",invalid);
            assert_eq!(identity_observation(bad.as_bytes(),"iptime-ax3000sm","build-1"),IdentityObservation::UNAVAILABLE);
        }
    }
    #[test] fn fixed_path_fallback_preserves_best_observation() {
        use Evidence::*;
        assert_eq!(merge_evidence(Redirect, SmartSafeHubShell), SmartSafeHubShell);
        assert_eq!(merge_evidence(OtherPage, NoResponse), OtherPage);
        assert_eq!(merge_evidence(NoResponse, Redirect), Redirect);
        assert_eq!(merge_evidence(NoResponse, NoResponse), NoResponse);
        assert_ne!(merge_evidence(Redirect, OtherPage), SmartSafeHubShell);
    }
    #[test] fn public_shell_requires_both_markers() {
        assert!(shell(br#"<div id="smartsafehub-entry-root"></div><script src="/luci-static/smartsafehub/app.js?v=1"></script>"#));
        assert!(!shell(b"<title>SmartSafeHub</title>"));
        assert!(!shell(br#"<div id="smartsafehub-entry-root"></div>"#));
        assert!(!shell(br#"<script src="/luci-static/smartsafehub/app.js"></script>"#));
        assert!(!shell(&vec![b'x'; MAX_HTML+1]));
        assert!(!shell(&[255]));
    }
}

#[test]
fn q6_pin_and_key_are_model_bound(){
    let pin=format!("20261223T010203Z-252b729f6060 {} {}", "1".repeat(64),"b".repeat(64));
    assert!(parse_q_pin(&pin).is_some());
    for bad in [pin.replace('b',"x"),pin.replace("010203Z","01020;Z"),format!("{pin} extra"),
        pin.replace("20261223T010203Z","20261222T135926Z"),pin.replace(&"b".repeat(64),&"1".repeat(64))] {
        assert!(parse_q_pin(&bad).is_none());
    }
    let payload=serde_json::json!({"schema":1,"model":"iptime-ax3000q","publicKey":format!("{:A<68}","AAAAC3NzaC1lZDI1NTE5AAAAI")}).to_string();
    assert!(key_response(payload.as_bytes(),crate::devices::Q).is_some());
    assert!(recovery_key_response(payload.as_bytes()).is_none());
}

#[test]
fn release_id_and_distinct_hashes_are_required() {
    let id = "20261224T010203Z-abcdef123456";
    let line = format!("{id} {} {}", "a".repeat(64), "b".repeat(64));
    assert_eq!(parse_q_pin(&line).unwrap().0, id);
    assert!(parse_q_pin(&line.replace("123456", "12345;")).is_none());
    assert!(parse_q_pin(&line.replace(&"a".repeat(64), &"b".repeat(64))).is_none());
}
