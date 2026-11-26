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
    const SCRIPT: &str = r#"$ErrorActionPreference = 'Stop'; [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); $items = @(Get-NetAdapter -Physical -ErrorAction Stop | Where-Object { $_.ifType -eq 6 -and $_.HardwareInterface } | ForEach-Object { [pscustomobject]@{ index=[uint32]$_.ifIndex; name=[string]$_.Name; description=[string]$_.InterfaceDescription; status=[string]$_.Status; mac=[string]$_.MacAddress; guid=([guid]$_.InterfaceGuid).ToString('D') } }); ConvertTo-Json -InputObject $items -Compress"#;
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
    #[test] fn parse_empty_and_korean() {
        assert!(parse_adapters(b"[]").unwrap().is_empty());
        let a=parse_adapters(r#"[{"index":4,"name":"이더넷","description":"USB LAN","status":"Up","mac":"00-11-22-33-44-55","guid":"11111111-2222-3333-4444-555555555555"}]"#.as_bytes()).unwrap();
        assert_eq!(a[0].name,"이더넷"); assert!(parse_adapters(b"{}").is_err());
    }
}
