# SmartSafeHub Installer

SmartSafeHub Installer is a desktop utility for installing SmartSafeHub firmware on supported routers. It uses Tauri 2, Rust, Preact, TypeScript and Vite, with a Korean-language installation wizard.

**Version 1.1.0 — first official release.** The public compatibility scope is ipTIME AX3000SM and AX3000Q (Windows and macOS), including SmartSafeHub installation and manufacturer firmware restoration. The maintainer reports completed AX3000SM and AX3000Q installation and restoration tests; only individually approved OS/architecture builds may be published. Treat unpublished builds as Developer Preview builds until the distribution prerequisites in [release instructions](docs/RELEASE.md) are satisfied. The installer changes host networking and flashes real firmware; check the exact model and hardware revision and read the safety notices before proceeding.

AX3000Q installs the latest Stable release from the Hub, like AX3000SM. Firmware with LuCI 1.1.0-r2 or later expands its storage on the first boot; if that does not happen, a second step expands it. Installation needs a Stable AX3000Q release published on the Hub; no Installer update is needed for later firmware releases. See [AX3000Q](docs/AX3000Q.md). AX3000SE remains in the implementation but is displayed as a disabled, preparation-in-progress card in both real installation and simulation. It is not part of the initial public support scope.

## Supported scope

| Platform | Development target |
| --- | --- |
| Windows | Windows 10/11 x64, standalone EXE |
| macOS | Apple Silicon and Intel, native executable |
| Linux | Ubuntu 24.04 x64 first, native executable |

- ipTIME AX3000SM and AX3000Q installation selection, plus locally illustrated reference cards for AX3000SE (validation pending), A3004T, Xiaomi AX3000T and GL-MT300N-V2. Confirm the model printed on the router's underside.
- Six-step installation wizard and explicit simulation mode.
- Physical wired adapter discovery; temporary IPv4 configuration and restoration for ordinary DHCP and static IPv4 on Windows, and secondary IPv4 aliases on macOS/Linux.
- Automatic recovery discovery (ARP) after CPU LED confirmation, model-specific transfer policy, TFTP WRQ and progress reporting.
- Stable Factory firmware download before disconnecting the internet, HTTPS and SHA-256/size verification, and in-memory caching. Requires the deployed Hub API.
- Separate AX3000SM local test Factory installation (entry button hidden by default) for developer-built images, using the trusted build SHA-256 and ROM build ID. See [Local Factory installation](docs/LOCAL-FACTORY.md).
- Workflow progress for transfer, settling, network restoration and web checks, with automatic restoration attempts after failure and model/release confirmation.
- Native builds and CI for all four platform/architecture targets.

A3004T, Xiaomi AX3000T and GL-MT300N-V2 are displayed as upcoming models, but installation and recovery remain unsupported in this installer.

## Development

Node.js 24.x, npm and Rust stable are required. Windows Tauri builds need Microsoft C++ Build Tools and WebView2. See the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) and [platform guide](docs/PLATFORMS.md).

Local development and CI use the Node.js major version in `.nvmrc`. `package.json` and `.npmrc` reject other major versions during dependency installation. On macOS/Linux with nvm, run `nvm install` and `nvm use` from the project root. On Windows, install Node.js 24.x or select it in your version manager. Verify that `node -v` starts with `v24.`.

```sh
node -v
npm ci
npm test
npm run check
cargo test --locked -p installer-engine
npm run dev
```

Open http://127.0.0.1:1420 for browser simulation. Use `npm run tauri dev` for native development. Do not run the macOS/Linux GUI as root. Commit lockfile updates with dependency changes.

### Native builds

| Platform | Command | Output |
| --- | --- | --- |
| Windows | `npm run build:windows` | `target/x86_64-pc-windows-msvc/release/smartsafehub-installer.exe` |
| Windows x64 (macOS cross build) | `npm run build:windows:cross` | `target/x86_64-pc-windows-msvc/release/smartsafehub-installer.exe` |
| macOS | `npm run build:macos` | `target/release/smartsafehub-installer` |
| Linux | `npm run build:linux` | `target/release/smartsafehub-installer` |

These are unsigned development binaries, not MSI, DMG or distribution packages. Windows PCs without WebView2 Runtime may need a separate runtime installation. Windows Release builds request UAC at startup; debug builds do not automatically elevate. On macOS/Linux, administrator authentication is requested only for privileged network operations. The native engine retains transfer implementations for AX3000SM, AX3000Q and AX3000SE; AX3000SE stays hidden from selection. Network-only testing can be performed without confirming firmware transfer.

### Public distribution builds

See [release instructions](docs/RELEASE.md) for signed Windows EXE, macOS DMG packaging, verified platform selection and Hub publication. Development commands above remain unchanged.

### CI

Installer CI runs frontend checks, shared Rust engine tests and Windows network mocks for ordinary changes. Native tests are selected by changed paths; CI policy changes or unavailable change ranges trigger full validation. Run the Full CI for the exact release commit using a tag push or Actions → Installer CI → Run workflow (`full=true`, the default). CI does not upload build artifacts. Build locally for hardware testing. See [Development](DEVELOPMENT.md) for details.

## Installation and safety

- Prepare firmware while online. The Hub Firmware Resolve API (Hub 1.4.213 or later) uses `purpose: install`, not Sysupgrade, without a separate operational key. See [Hub API](docs/HUB-API.md).
- Select the correct wired adapter (automatically selected only if exactly one connected adapter is available), connect the PC directly to LAN, disconnect WAN and confirm the temporary network change. Ordinary static IPv4 settings are preserved; mixed configurations and special routes are unsupported. On Windows, a confirmed transfer temporarily permits only the selected TFTP socket and removes the rule afterward; existing firewall profiles and rules are unchanged.
- After the temporary IP is applied, link detection starts automatically without another click. Keep the LAN cable connected and unplug only router power. Hold RESET while reconnecting power. After stable link recovery (or manual start), a three-second safety buffer precedes the full 10-second countdown and single completion sound. Keep RESET held throughout both phases; actual time since power-on may be longer. This detects LAN link, not power itself; use the manual timer if detection is delayed or unavailable, and the visual completion message if sound is unavailable. Confirm the CPU LED physically, release RESET and acknowledge it before recovery discovery. Transfer always requires separate explicit consent. If recovery discovery fails before transfer, the active temporary IP remains available for an explicit connection retry. Check the LED and LAN first, or stop the operation and restore PC settings. If the temporary IP disappeared or the route changed, restore and reapply rather than bypassing the check.
- AX3000SM uses the AX3000SE recovery address and filename as an unverified candidate. The final TFTP ACK does not prove a successful flash or reboot. Verify recovery IP, RESET/LED procedure, TFTP direction, model identification and post-flash boot on physical devices.
- After settling, the installer restores PC networking and checks the public SmartSafeHub web UI. If the web check fails, retry only the web check, not the transfer. Confirm the actual model and release, then connect the internet cable to WAN, keep the PC on LAN and complete initial configuration.
- After confirmed installation or manufacturer firmware restoration, use Quit to close the installer through its normal guarded shutdown path. Export diagnostics first if needed. Simulation retains Restart.
- After connecting WAN, allow a few minutes for the router to obtain network settings and synchronize its clock. Even when the PC can browse the internet, firmware/package update checks or SafeShield blocklist installation may temporarily fail. Retry update checks and verify SafeShield protection; use router diagnostics if errors persist. Do not reinstall firmware just because of a transient initialization error. The installer does not verify internet access, time synchronization or SafeShield readiness.
- If a recovery journal remains after forced termination, reopen the installer under the same account to restore networking. A forced termination during macOS/Linux authorization requires the additional checks in [Platforms](docs/PLATFORMS.md). See [Windows network recovery](docs/NETWORK.md).
- Downloading diagnostics writes a uniquely named JSON report directly to the operating system’s configured Downloads folder; the browser preview uses the browser’s normal download behavior. The installer displays the filename only, and reports an error if the folder cannot be accessed. It contains allowlisted session events, relative times and, after a real TFTP attempt, bounded transfer counters, ACK block numbers and numeric/allowlisted error categories. It also contains up to 20 bounded error messages and the expected and installed firmware identity. Addresses, paths and file names in those messages are hidden before saving. It excludes firmware content and passwords and is not uploaded; users email it to support themselves. The optional [installation status API](docs/INSTALL-STATUS-API.md) requires router-side support.

## Restore manufacturer firmware

Select **Restore official firmware** on the device selection screen (native mode only). Download the original recovery-compatible firmware for the exact hardware model/revision yourself from the manufacturer, then select the local file after acknowledging the brick and data-loss warning. The installer does not fetch OEM firmware, verify its origin, infer its model/version, inspect its format, or certify compatibility. A SHA-256 digest identifies the selected bytes only; it is not an authenticity check. The native desktop file picker filters for `.bin`, `.img`, `.trx`, `.chk`, `.fw`, `.ubi` and `.itb` (case-insensitive); the native command independently checks the actual selected basename and size before reading, even if an OS picker allows overriding the filter. The renderer receives basename metadata only. Cancelling selection clears the previously prepared image. Extract archives first. Suffix checking is not content validation. Nonempty-file and TFTP size limits (32 MiB minus 1024 bytes) still apply. The file is held in memory for up to 15 minutes before transfer; no OEM image is bundled or uploaded.

AX3000SM is supported on every listed platform. AX3000Q recovery is available on macOS and Windows for the manufacturer images described in [AX3000Q](docs/AX3000Q.md). First enter OpenWrt Failsafe without mounting the overlay; the installer uses OpenSSH (embedded on Windows, system client on macOS/Linux) over the selected isolated LAN to inspect UBI and remove `rootfs_data`, verifies available space, and restores the PC network. Then go directly to U-Boot recovery without normal OpenWrt boot. A native one-use preparation receipt and the bootloader MAC must match before the existing TFTP path is allowed. Explicitly confirm the LED and final transfer warning. The installer waits after the final ACK and restores PC networking, but does not run SmartSafeHub's web/identity probe for OEM images. Confirm normal boot, model and version in the manufacturer's management interface before completing the wizard. The default manufacturer management address may differ from SmartSafeHub. The AX3000SM recovery profile is not certified for OEM restoration; validate on spare hardware first. AX3000SE and other models are blocked for OEM restore until validated. The public installation scope is likewise AX3000SM only. See [OEM recovery pilot](docs/OEM-RESTORE.md).

## Documentation

| Topic | Guide |
| --- | --- |
| Development and CI | [Development](DEVELOPMENT.md) |
| Supported platforms | [Platforms](docs/PLATFORMS.md) |
| Firmware and install status APIs | [Hub API](docs/HUB-API.md), [Installation status API](docs/INSTALL-STATUS-API.md) |
| Network and recovery | [Windows network recovery](docs/NETWORK.md), [Recovery protocol](docs/RECOVERY.md) |
| Physical validation | [Hardware requirements](docs/HARDWARE.md), [Hardware test procedure](docs/HARDWARE-TEST.md) |
| Publication and distribution | [Public repository checklist](docs/PUBLIC-REPOSITORY.md), [Release readiness](docs/RELEASE-READINESS.md) |
| Audits | [Dependency and asset audit](docs/LICENSE-AUDIT.md) |
| Release history | [Changelog](CHANGELOG.md) |

## Project policies

- [Contributing](CONTRIBUTING.md)
- [Security](SECURITY.md)
- [Trademarks](TRADEMARKS.md)
- [Third-party notices](THIRD-PARTY-NOTICES.md)

Source publication and official binary release are separate decisions. Complete the publication audits before making the repository public. Do not publish official end-user binaries until hardware and release validation is complete.

## License

Copyright (c) 2026 SmartSafeHub Installer contributors.

First-party source code and documentation are licensed under the GNU General Public License, version 3 or any later version (`GPL-3.0-or-later`). See [LICENSE](LICENSE). The software is provided without warranty; the license governs use, modification and redistribution.

Third-party components retain their own terms. The router illustrations are based on photographs taken by the maintainer. Retain the originals and document artwork redistribution terms before publication. See [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). Trademark use is separate from copyright permissions; see [TRADEMARKS.md](TRADEMARKS.md). The independent Hub service and downloaded firmware are not relicensed by this repository.

### AX3000SM automatic Failsafe pilot (non-destructive)

In the native **manufacturer firmware restore** workflow, select the automatic entry trial on the recovery connection step. This developer-only trial requires the validated Pilot ROM marker and an already configured administrator password. Keep the device on LAN1 with WAN, Wi-Fi, VPN and other networks disconnected. Use the existing network transaction prerequisites: remove any manually configured 192.168.1.100 alias before starting; Linux must not have another address in the same /24. Enter only the router administrator password. The native client reads the public host key on the isolated LAN1 link (LuCI r8 or later), pins it, and uses SSH for password authentication. No password is sent over HTTP. Do not use a switch or hub. The trial uses the embedded Windows OpenSSH client or system OpenSSH and ssh-keygen on macOS/Linux, with SSH_ASKPASS support required. It verifies the exact support/arm/status/cancel protocol, automatically cancels the pilot and checks normal boot before restoring the host network. No firmware is transferred and no UBI volume is removed. It cannot authorize the existing manual OEM preparation. If a connection fails after arming, wait for the 300-second pilot timeout and independently confirm normal boot; do not retry automatically. Manual WPS remains available. A separate automatic restore preparation button is available only with the opt-in restore ROM capability. It performs read-only inspection, requires a native deletion confirmation, then reuses the existing OEM receipt and RESET/TFTP workflow. Do not add the restore ROM marker or publish end-user binaries before remaining hardware and platform tests pass.

The password is passed to native code over the existing local IPC and sent to OpenSSH via a one-shot authenticated loopback askpass exchange; it is not stored in a file, command argument or diagnostic report. Temporary key files are created in an administrator-only workspace on Windows or a user-private directory on Unix and removed on normal/error return; forced process termination can leave them behind, but their remote authorization is session-bound and expires. Verify the helper on each supported OS; The bundled Windows client must pass physical askpass validation before official distribution. The existing manual route remains available.

### AX3000SM automatic restore release candidate

The reported 2026-11-30 AX3000SM/macOS physical restoration succeeded with a manual `192.168.1.101/24` PC address plus the installer's temporary alias. The operator switched back to DHCP to inspect the OEM management page. This does not establish DHCP-only success or validate other OS/model combinations. The new candidate prefers automatic RAM entry on a restore-enabled ROM; manual WPS remains available and U-Boot RESET/TFTP still requires physical action and explicit consent. LuCI r8 exposes a read-only, LAN1-gated public-key bootstrap endpoint on matching Pilot ROMs; the Installer fetches the key automatically before sending the password exclusively over pinned SSH. No web login or key copy is needed. The operator must directly cable the PC to LAN1 and disconnect other networks; the HTTP bootstrap is not cryptographically authenticated and cannot exclude an inline adversary. Missing route, neighbor, port or key evidence stops automatic recovery; manual WPS remains available. OEM page navigation checks the selected direct LAN route to `192.168.0.1`; it does not prove OEM identity or modify static/DHCP configuration. Repeat only the changed cancellation and DHCP restore paths on spare hardware before release. Both general recovery verification flags remain false.

### AX3000SM two-stage installation (developer preview)

Prepare the matched Factory and Sysupgrade before disconnecting the Internet. The local developer path requires both independent hashes from the same trusted build. After Factory TFTP, only schema 5 `factory_pending` with exact identity and the restored selected LAN peer offers an export of the verified companion. Use the authenticated router website to upload it, compare its displayed SHA-256, disable settings preservation and explicitly install. Do not power off or repeat the flash automatically. Recheck after reboot; only persistent storage completes installation. The temporary administrator password must be set again after the no-settings upgrade. If storage is already persistent, no second flash is needed for persistence; this does not prove that the overlay was reset or that Sysupgrade was executed. The status API is checked independently of the login HTML over the selected direct LAN, with two consistent observations. AX3000SM uses the new ROM identity endpoint (LuCI 0.2.37-r9 or later): its U-Boot MAC must match the original TFTP peer and its LAN MAC must match the observed direct neighbor. No manual MAC override is accepted. Stale active firmware metadata is reported without resetting user data. This does not change TFTP or OEM authorization. The application does not automate the authenticated browser upload/flash or attest that the user uploaded the saved bytes. Hardware validation remains required.

### Embedded Windows SSH

Windows x64 builds include a pinned client-only Win32-OpenSSH payload. No Windows optional feature, server, or runtime download is required. See [embedded SSH build and validation](docs/WINDOWS-SSH.md). The upstream package is a non-production Preview; do not publish an official binary until dependency licensing and physical tests are complete.

See [Installer legal disclosures and release prerequisites](docs/LEGAL-RELEASE.md) for the scope of the local notices, acknowledgement, and outstanding distribution requirements.
