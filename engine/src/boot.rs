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
#[cfg(test)]
mod tests {
    use super::*;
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
