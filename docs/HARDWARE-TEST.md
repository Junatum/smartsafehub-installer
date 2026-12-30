# AX3000SM / AX3000SE hardware verification

**Development validation before official end-user binary distribution.** Successful AX3000SM installation and timer operation on macOS were reported during pre-public development (November 29, 2026). Repeated installs, restoration and other environments still require validation. Use a spare AX3000SM or AX3000SE, Windows 10/11 x64 PC or macOS/Linux development host, and a wired adapter. Obtain the OEM recovery method and configuration backup first; record the PC network configuration.

## Build and preparation

On macOS/Linux, follow [Platforms](PLATFORMS.md). Test network application/restoration before real transfer in the same default build. Authentication is requested for network operations; do not run the GUI as root.

- Deploy the initial-install API introduced in Hub 1.4.213 and verify its response. No separate operational key is required.
- CI validates builds without uploading executables. Build locally for physical testing.
- On Windows with Node.js 24.x and Rust stable, run `npm ci`, `npm test`, `cargo test --locked -p installer-engine`, then `npm run build:windows`. The default EXE supports actual transfer.
- The EXE is an unsigned development build. Record its hash if needed using `Get-FileHash target/x86_64-pc-windows-msvc/release/smartsafehub-installer.exe -Algorithm SHA256`. Do not bypass organizational security policies.

## Installation verification

1. Start the app and approve Windows UAC on Windows only. While online, select AX3000SM or AX3000SE matching the physical model and prepare the Factory file. Record expected release, SHA-256 and filename.
2. Disconnect WAN and other LAN equipment; connect the PC directly to router LAN. Disconnect other connections that could use the same subnet, including Wi-Fi/VPN. Select the adapter and accept the cable consent. Installation applies the temporary IP on the next step; restoration requires its start button. PC: 192.168.0.100/24; target candidate: 192.168.0.1. If the actual address differs, record it and do not attempt an arbitrary transfer.
3. After applying the IP, verify that detection starts automatically without another click. Keep LAN connected, unplug power, hold RESET and reconnect power. Keep RESET held through the three-second safety buffer and full ten-second countdown; wait for the completion sound, confirm the CPU LED physically, release RESET and acknowledge it to trigger automatic discovery. No separate discovery button is required. After verifying the connection, provide final installation consent and start transfer. If automatic detection is unavailable, use the manual countdown after reconnecting power. Consult model-specific procedures in [Recovery](RECOVERY.md). ARP is not evidence of model or recovery mode; verify the device physically before transfer. For AX3000SM, compare the OEM recovery procedure and, if possible, recovery utility packets; stop if they differ from the candidate profile.
4. Record overall progress (transfer 0–60%, settling 60–80%, restoration 80–90%, web checks 90–99%), final ACK and LED. This is not flash write progress. Wait at least 120 seconds after transfer; this does not guarantee completion. Do not disconnect power or cables.
5. After successful ACK, the app restores PC settings and checks the fixed public root/LuCI HTTP pages at 192.168.1.1 on the selected NIC for approximately 120 seconds. Other interface routes, MAC mismatch, other subnets and HTTPS redirects prevent automatic verification. OS query delays may extend polling.
6. Two public SmartSafeHub shell observations from the same MAC and source IP confirm web response, not exact firmware identity or reboot. Open the default browser with the offered button on the result or completion screen. For unconfirmed results, check that the manual shortcut opens the fixed candidate address only on the selected direct LAN route; opening does not verify installation. Never load remote content into the elevated WebView or bypass certificate verification.
7. Where schema 2 is supported, compare the ROM build ID and device code to the verified Factory manifest; otherwise manually check the physical model and installed firmware release (not the package version) using the router UI/console. A known mismatch must not be bypassed. Completion also requires restored PC networking. Check administrator password, internet and SafeShield during initial configuration. See [Installation status API](INSTALL-STATUS-API.md).

## Failure handling

- Final ACK failure is ambiguous. Do not retransmit automatically; keep power connected and inspect LEDs and device state. The app holds the operation lock, waits 120 seconds and attempts PC restoration. Follow OEM recovery procedures.
- Failed automatic discovery displays an error and attempts PC network restoration. Retry only after restoration.
- Restoration failure after ACK retains the recovery journal. Retry with the same adapter/account; recover the journal after forced termination. The journal does not record firmware installation results.
- Static IP outside 192.168.1.0/24 or absent DHCP lease prevents automatic web checks. Do not overwrite existing settings; verify from a separate safe PC/network.
- A changed MAC or HTTPS-only device requires manual verification. Arbitrary addresses, TLS exceptions and redirects are unsupported.
- A public shell response alone cannot verify the model or release. Do not complete until verified. The optional schema 2 API is not authenticated device attestation.

## Results (one record per router)

| Item | Record |
| --- | --- |
| Installer version, OS version, NIC type | |
| Model, hardware revision, stock firmware | |
| Expected firmware release, filename, SHA-256 | |
| Original IP configuration, apply/restore results | |
| RESET duration, CPU LED, LAN port | |
| LAN DOWN/UP detection and delay from actual power-on | |
| Three-second safety buffer and full ten-second countdown in automatic/manual start; completion sound only, restart and LED acknowledgment | |
| Recovery IP/MAC, TFTP progress/errors | |
| Final ACK, elapsed time to LED/boot | |
| Web response, actual LAN IP, MAC | |
| Actual installed model/release and SafeShield status | |

Public shell marker reference: https://github.com/Junatum/luci-app-smartsafehub/blob/main/docs/ARCHITECTURE.md (pre-login route and static JS). The default LAN address candidate is 192.168.1.1 from the development example; verify on actual firmware. Microsoft Find-NetRoute: https://learn.microsoft.com/powershell/module/nettcpip/find-netroute

## Website recheck and WAN connection

- [ ] Confirm the same wired adapter/MAC and public SmartSafeHub shell during automatic checks.
- [ ] If DHCP or web response is delayed, use the website-only recheck after IP restoration; do not retransmit firmware.
- [ ] Do not substitute automatic shell detection for model/release verification.
- [ ] Follow the final screen: reconnect internet to WAN, keep PC on LAN and verify initial configuration and actual connectivity.

## Manufacturer firmware restoration

Use spare isolated AX3000SM/SE hardware and keep an independent manufacturer recovery method available. Obtain the exact model/revision's recovery-compatible firmware from the manufacturer. Verify that consent is required before selecting a local file, no Hub request is made, and a second consent is required before TFTP. Verify that the correct selected file is sent unchanged through the existing recovery profile, the final ACK triggers settling and PC network restoration, and the wizard requires manual manufacturer UI/model/version confirmation. Confirm normal reboot using the manufacturer instructions. Repeat on each supported OS. Do not intentionally flash an incorrect file on real hardware; exercise incorrect-size, cancellation, expiry and state guards in automated tests.

### AX3000SM automatic restore release candidate

The reported 2026-11-30 AX3000SM/macOS physical restoration succeeded with a manual `192.168.1.101/24` PC address plus the installer's temporary alias. The operator switched back to DHCP to inspect the OEM management page. This does not establish DHCP-only success or validate other OS/model combinations. The new candidate prefers automatic RAM entry on a restore-enabled ROM; manual WPS remains available and U-Boot RESET/TFTP still requires physical action and explicit consent. LuCI r8 exposes a read-only, LAN1-gated public-key bootstrap endpoint on matching Pilot ROMs; the Installer fetches the key automatically before sending the password exclusively over pinned SSH. No web login or key copy is needed. The operator must directly cable the PC to LAN1 and disconnect other networks; the HTTP bootstrap is not cryptographically authenticated and cannot exclude an inline adversary. Missing route, neighbor, port or key evidence stops automatic recovery; manual WPS remains available. OEM page navigation checks the selected direct LAN route to `192.168.0.1`; it does not prove OEM identity or modify static/DHCP configuration. Repeat only the changed cancellation and DHCP restore paths on spare hardware before release. Both general recovery verification flags remain false.

## AX3000SM optional storage optimization (1.0.15)

- Use r11 Beta Factory/Sysupgrade from the same manifest and an isolated test router with a backup. Start with the OEM-initialized 265-LEB volume. Verify schema 6 returns the actual allocation and filesystem KiB; schema 5 remains unchanged.
- Check the optional offer appears only with at least 64 free LEBs and matching ROM/active metadata. Skip it once: persistent Factory installation must still finish. Repeat from the Factory workflow, consent to data loss and export the verified companion. Check the displayed SHA-256 in the router website. Install without keeping settings, never force. Do not disconnect power during writing.
- After boot, recheck from the installer and compare `df -h /overlay`, `ubinfo -a`, schema 6, ROM and active metadata. Verify settings persist after another normal reboot. The expected historical target is about 76.8 MiB filesystem, not a guaranteed size. If no increase, investigate `rootfs_data_max` and the exact OpenWrt upgrade implementation; do not repeat a flash automatically.
- Restore a supported OEM image through Contract 7 after expansion. Verify OEM preparation, 5 volumes, configuration save and normal reboot without an extra physical reset. Repeat Factory install. Preserve logs and confirm no data is carried from the old overlay.
- Confirm already-expanded, unknown-allocation, stale-overlay, old schema 5, mismatched device/build and invalid/volatile storage cases. Do not force missing-volume conditions by deleting live UBI volumes.

## AX3000SM first-boot storage pilot (1.0.16 / LuCI r12)

Use a spare, backed-up device and approved Beta Factory ROM. From LuCI 1.1.0-r5, the ROM prepares storage before mounting overlay when the partition layout is the expected one and the data volume is absent, empty or not in use by OpenWrt (`.fs_state` is missing or pending). OEM file names are not checked. If the layout is unknown, the volume cannot be read, or existing OpenWrt data or a `sysupgrade.tgz` settings backup is present, it skips automatic deletion. Do not run Sysupgrade when testing the pilot. Check schema 6 allocation and actual `df -h /overlay`, UART `SmartSafeHub firstboot storage: READY`, and persistence after reboot. A 704-LEB result is expected only for the observed geometry. A skip is not a storage expansion success; the old optional file export remains available. Test OEM restore, normal reboot and retained-settings updates separately.

## Recorded results: Installer 1.0.40 with LuCI 1.1.0-r5 Beta firmware

The maintainer ran these tests on physical routers. Results come from the exported diagnostics and the maintainer's report. The diagnostics do not record the OS version, network adapter, hardware revision or OEM firmware version.

| Date | OS | Model | Tasks completed |
| --- | --- | --- | --- |
| 2026-12-26 | macOS | AX3000SM | OEM restoration, then installation |
| 2026-12-26 | macOS | AX3000Q | Installation, then OEM restoration |
| 2026-12-27 | Windows | AX3000Q | Installation, OEM restoration, then installation again |
| 2026-12-27 | Windows | AX3000SM | OEM restoration, then installation |

- Firmware builds: AX3000SM `20261226T133736Z-252b729f6060`, AX3000Q `20261226T133854Z-252b729f6060`. The installed build matched the selected build after every installation.
- The router was found on the first RESET, the TFTP transfer completed and PC networking was restored in all nine tasks.
- AX3000Q installations finished without step 2, and both restorations started from the expanded 767-LEB volume. For AX3000SM, the maintainer reported no problems; the diagnostics do not record its expanded capacity, and the `READY` log was not collected for these runs.
- Not covered: Linux, AX3000SE and installation of the published Stable firmware.

## Recorded results: Installer 1.2.0 with LuCI 1.1.1-r4 Beta firmware

| Date | OS | Model | Tasks completed |
| --- | --- | --- | --- |
| 2026-12-30 | macOS | AX3000SE | Installation, OEM restoration, installation again, then OEM restoration again |
| 2026-12-30 | Windows | AX3000SE | Installation, then OEM restoration |

- Firmware build: `20261230T022027Z-252b729f6060`. The installed build matched the selected build after every installation.
- The router was found on the first RESET, the TFTP transfer completed and PC networking was restored in all six tasks. See [AX3000SE](AX3000Q.md#ax3000se) for storage and Failsafe details.
- Not covered: AX3000SM and AX3000Q with this version, Linux and installation of the published Stable firmware. The maintainer skipped AX3000SM and AX3000Q because their installation and restoration conditions did not change, apart from the additional ROM identity CGI accepted for AX3000Q.
