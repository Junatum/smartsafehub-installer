use serde::{Deserialize, Serialize};
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Adapter {
    pub index: u32,
    pub name: String,
    pub description: String,
    pub status: String,
    pub mac: String,
    pub guid: String,
}
#[cfg(target_os = "windows")]
pub fn list_adapters() -> Result<Vec<Adapter>, String> {
    use std::{os::windows::process::CommandExt, path::PathBuf, process::Command};
    // Fixed, read-only command. No user-controlled shell fragments or elevation.
    const SCRIPT: &str = concat!(
        "$ErrorActionPreference = 'Stop'; [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false);\n",
        include_str!("windows/adapters.ps1"), "\nAdapter-Json\n"
    );
    let root = std::env::var_os("SystemRoot").ok_or("Windows 경로를 확인할 수 없습니다.")?;
    let exe = PathBuf::from(root.as_os_str()).join("System32/WindowsPowerShell/v1.0/powershell.exe");
    let output = Command::new(exe).args(["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", SCRIPT]).env("PSModulePath", PathBuf::from(root.as_os_str()).join("System32/WindowsPowerShell/v1.0/Modules")).creation_flags(0x08000000).output().map_err(|_| "Windows 네트워크 조회를 시작할 수 없습니다.".to_string())?;
    if !output.status.success() { return Err("유선 네트워크 어댑터를 조회할 수 없습니다.".into()); }
    parse_adapters(&output.stdout)
}
#[cfg(any(target_os = "macos", target_os = "linux"))]
pub fn list_adapters() -> Result<Vec<Adapter>, String> { crate::unix_network::list_adapters() }
#[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
pub fn list_adapters() -> Result<Vec<Adapter>, String> { Err("현재 운영체제에서는 실제 네트워크 조회를 지원하지 않습니다.".into()) }
// Poll just the selected interface during the power guide. Do not start a new
// PowerShell/CIM process every half second or interpret a removed NIC as DOWN.
#[cfg(target_os = "windows")]
pub fn recovery_link(index:u32,guid:&str,mac:&str)->&'static str {
    use windows_sys::Win32::NetworkManagement::IpHelper::{GetIfEntry2,MIB_IF_ROW2};
    if index==0 {return "unknown";}
    let mut row=MIB_IF_ROW2::default();
    row.InterfaceIndex=index;
    if unsafe {GetIfEntry2(&mut row)}!=0 {return "unknown";}
    let g=row.InterfaceGuid;
    let actual_guid=format!("{:08x}-{:04x}-{:04x}-{:02x}{:02x}-{:02x}{:02x}{:02x}{:02x}{:02x}{:02x}",g.data1,g.data2,g.data3,g.data4[0],g.data4[1],g.data4[2],g.data4[3],g.data4[4],g.data4[5],g.data4[6],g.data4[7]);
    if row.InterfaceIndex!=index || row.PhysicalAddressLength!=6 || !actual_guid.eq_ignore_ascii_case(guid) {return "unknown";}
    let a=&row.PhysicalAddress[..6];
    let actual_mac=format!("{:02X}-{:02X}-{:02X}-{:02X}-{:02X}-{:02X}",a[0],a[1],a[2],a[3],a[4],a[5]);
    if !actual_mac.eq_ignore_ascii_case(mac) {return "unknown";}
    classify_windows_link(row.AdminStatus as u32,row.OperStatus as u32,row.MediaConnectState as u32)
}
#[cfg(any(target_os = "windows",test))]
fn classify_windows_link(admin:u32,oper:u32,media:u32)->&'static str {
    // Admin Up=1, Oper Up=1/Down=2/LowerLayerDown=7, Media Connected=1/Disconnected=2.
    // NotPresent, disabled, testing and unknown are never power-off evidence.
    match (admin,oper,media) {
        (1,1,1)=>"up",
        (1,2|7,2)=>"down",
        _=>"unknown",
    }
}
#[cfg(not(target_os = "windows"))]
pub fn recovery_link(_index:u32,_guid:&str,_mac:&str)->&'static str {"unknown"}
#[cfg(any(target_os = "windows", test))]
fn parse_adapters(bytes: &[u8]) -> Result<Vec<Adapter>, String> {
    let mut adapters: Vec<Adapter> = serde_json::from_slice(bytes).map_err(|_| "네트워크 조회 결과를 해석할 수 없습니다.".to_string())?;
    adapters.sort_by_key(|a| a.index);
    if adapters.iter().any(|a| a.index == 0) || adapters.windows(2).any(|a| a[0].index == a[1].index) { return Err("네트워크 어댑터 식별자가 올바르지 않습니다.".into()); }
    Ok(adapters)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn windows_link_requires_real_media_edges() {
        assert_eq!(classify_windows_link(1,1,1),"up");
        for oper in [2,7] {assert_eq!(classify_windows_link(1,oper,2),"down");}
        for (admin,oper,media) in [(2,2,2),(1,6,2),(1,4,2),(1,3,2),(1,1,2),(1,2,0),(1,2,1),(1,5,2)] {
            assert_eq!(classify_windows_link(admin,oper,media),"unknown");
        }
    }
    #[test] fn parse_empty_and_korean() {
        assert!(parse_adapters(b"[]").unwrap().is_empty());
        let a=parse_adapters(r#"[{"index":4,"name":"이더넷","description":"USB LAN","status":"Up","mac":"00-11-22-33-44-55","guid":"11111111-2222-3333-4444-555555555555"}]"#.as_bytes()).unwrap();
        assert_eq!(a[0].name,"이더넷"); assert!(parse_adapters(b"{}").is_err());
    }
}
