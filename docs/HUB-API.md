# Initial-install contract for the existing Firmware Resolve API (v1)

Requires Hub 1.4.213 or later. Existing Sysupgrade requests and responses remain unchanged; no separate URL is introduced. Reuse the existing download route, token and revocation policy.

## Request

`POST https://www.smartsafehub.com/api/v1/firmware/resolve` (`Content-Type: application/json`)

```json
{"schema":1,"device_code":"iptime-ax3000sm","channel":"stable","purpose":"install"}
```

Omitting `purpose` or using `upgrade` returns the existing update response. `install` permits only Stable AX3000SM/SE without login. `install_pair` returns the Factory and Sysupgrade images of one Stable release for AX3000SM, AX3000Q and AX3000SE; AX3000Q accepts only `install_pair`, and this Installer also uses it for AX3000SE. `current_build_id` must be omitted or empty. Beta, unsupported devices and invalid requests return HTTP 400; missing public releases/Factory images or invalid metadata return HTTP 503. Select exactly one Factory image in the latest successfully published production/stable release. Do not fall back to earlier releases if the latest is invalid. Respond with `Cache-Control: private, no-store`. Check actual file existence on download and verify the byte hash in the installer.

## Response

HTTP 200 contains the JSON object itself, without a signature or Base64 wrapper. Trust HTTPS server authentication and verify the file with the supplied SHA-256.

```json
{
  "schema": 1,
  "region": "KR",
  "device_code": "iptime-ax3000sm",
  "profile": "iptime_ax3000sm",
  "channel": "stable",
  "image_kind": "factory",
  "build_id": "example-build",
  "version": "1.0.0",
  "filename": "openwrt-iptime_ax3000sm-squashfs-factory.bin",
  "size_bytes": 10000000,
  "sha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  "issued_at": 1800000000,
  "expires_at": 1800000900,
  "download_url": "https://www.smartsafehub.com/firmware/download/iptime-ax3000sm/stable/example-build/openwrt-iptime_ax3000sm-squashfs-factory.bin/?token=example"
}
```

Installer 1.0.23 requires Hub 1.4.250 or later and a published regional KR firmware. The request includes `region: "KR"`; both parts of an install pair must match it. Older clients omitting region retain their legacy response shape. JP is not enabled.

This is an illustrative response, not actual firmware metadata. Missing, extra, duplicate or incorrectly typed fields fail validation. The server uses actual `build_id`, `release_version` (X.Y.Z), `filename`, `size_bytes` and `sha256`. Path components allow ASCII alphanumerics and `._-` only (not standalone `.` or `..`). Build IDs are at most 128 characters and filenames at most 200. `sha256` is 64 lowercase hexadecimal characters. `issued_at` and `expires_at` are integer UTC Unix seconds; expiry is at most 900 seconds after issuance and no later than token expiry. Allow at most 60 seconds of future issuance skew; check expiry before and after download and immediately before use.

## Download and verification

- Fixed Hub HTTPS POST → validate fields/model/channel/image kind/validity/download URL → HTTPS GET → verify exact byte count and SHA-256 → recheck expiry → cache in memory.
- Allow only HTTPS `www.smartsafehub.com` on the default port, the exact `/firmware/download/<device_code>/stable/<build_id>/<filename>/` path and one `token` query parameter. Django URL-encoded tokens are supported. Never expose URL tokens in UI, errors or logs.
- Accept HTTP 200 only; reject redirects, proxies, compressed responses and arbitrary URLs. Preserve TLS certificate validation. Connection timeout: 10 seconds; total per-request timeout: 180 seconds. Metadata limit: 32 KiB; file limit: `tftp::MAX_IMAGE` (32 MiB - 1024 B). Bounded reads enforce limits even without Content-Length.
- Clear previous cache on failure. Discard cache on model/mode change or exit. Do not write the image to disk; expose only filename, version, size, hash and expiry to UI. Default-build AX3000SM/SE transfer IPC consumes only the verified in-memory cache. Exiting during download leaves no file. Revalidate model and expiry at installation and, where possible, recheck revocation policy during online preparation.

## Operations and limitations

Deploy Hub 1.4.213 or later before using the Installer. No separate operational key, environment variable or public key registration is required. Existing Django download token signing and expiry remain in force. HTTPS and database SHA-256 are the trust basis; simultaneous compromise of server and hash cannot be independently detected. Independent firmware release signatures and Windows executable signing remain separate work. Offline revocation of downloaded images is not guaranteed. Actual Factory downloads and physical device validation remain required. See [Recovery](RECOVERY.md) for default-build AX3000SM/SE transfer validation.
