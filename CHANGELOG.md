# Changelog

Historical entries describe the behavior and restrictions at the time of each version. See the current [README](README.md) and [development guide](DEVELOPMENT.md) for current requirements.

## 1.1.13

### Improvements
- Replace manufacturer product photographs with unbranded router illustrations for AX3000SM and AX3000SE.
- Update image guidance and asset provenance notices; retain the publication review for historical photographs and reference-based artwork.

### Tests
- Check local transparent PNG illustrations, model mapping, removal of the former photographs and updated provenance notices.

## 1.1.12

### Improvements
- Remove manual host-key entry; bootstrap the public key through the LAN1-only recovery endpoint, then authenticate over pinned SSH.
- Never transmit the administrator password over HTTP. Require direct isolated Ethernet and stop on missing or mismatched evidence.

### Tests
- Cover automatic key discovery, strict response parsing, and unchanged deletion gates.

## 1.1.11

### Improvements
- Prefer automatic AX3000SM restore and retain manual WPS as a fallback; show the non-destructive trial under developer details.
- Recheck the selected macOS interface and route during recovery and distinguish link loss, missing alias and conflicts.
- Separate errors before and after arming; verify the network before sending cancel once.
- Provide guarded OEM browser navigation without changing the original IP settings; clarify completion milestones and spacing.
- Describe the trusted SmartSafeHub public-key lookup. Hardware validation remains limited to the previously reported AX3000SM/macOS result.

### Tests
- Add recovery release-candidate contracts and retain existing destructive-operation gates.

## 1.1.10

### Added
- Opt-in AX3000SM automatic OEM preparation with pinned SSH, native destructive confirmation, and the existing one-use U-Boot/TFTP receipt.
- A separate non-destructive pilot remains available; destructive preparation requires the dedicated ROM capability.

### Tests
- Cover the shared UBI engine, session-bound preparation, and the no-retry/no-normal-reboot boundary.

## 1.1.9

### Fixes
- Reuse one macOS administrator authorization session for the automatic Failsafe trial's temporary IP setup, optional ARP refresh, and restoration instead of starting a separate authorization for each operation.
- Keep the router password separate and preserve the network recovery journal and manual recovery path.

### Tests
- Cover the pilot-only authorization scope, fixed network command allowlist, and retained recovery records on ambiguous authorization failures.

## 1.1.8

### Improvements
- Add a non-destructive automatic Failsafe trial to the AX3000SM restore screen, using a verified Ed25519 host key, administrator password and a temporary SSH key.
- Reuse the existing network journal and lock, check the exact ROM protocol, reconnect after reboot, cancel the pilot and verify normal boot before restoring PC networking.
- Keep the manual WPS path and its separate data-deletion approval unchanged. The automatic trial cannot authorize an OEM restore or write firmware.

### Tests
- Add pilot protocol, credential handling, UI isolation and command boundary regression coverage. Hardware validation remains required.

## 1.1.7

### Improvements
- Add a separate AX3000SM developer workflow for installing a local SmartSafeHub Factory image without a Hub download.
- Require the expected ROM build ID and SHA-256 from the trusted build output, validate the filename and bounded bytes natively, and reuse existing TFTP and network restoration safeguards.
- Keep Stable installation and OEM restoration separate; instruct test users to keep WAN disconnected for the recovery pilot checks.

### Tests
- Cover local Factory metadata, model, filename, digest, source isolation, cache consumption, and manual build identity confirmation.

## 1.1.6

### Improvements
- Explain on the installation completion screen that initial time synchronization and online service setup can take a few minutes after connecting WAN.
- Guide users to retry update checks, verify SafeShield protection and use router diagnostics if errors persist, without reinstalling firmware for transient initialization errors.

### Tests
- Cover the installation-only guidance and retain the representative completion-screen layout check.

## 1.1.5

### Improvements
- Guide AX3000SM users through LAN1 isolation, power cycling and the short WPS press separately from the U-Boot RESET procedure.
- Optionally alert on the OpenWrt boot-time UDP hint with a visual prompt and sound; retain manual LED guidance when the signal is missed.
- Verify Failsafe over SSH without deleting data before offering the separate, explicitly confirmed space reclamation action.

### Tests
- Cover the fixed read-only SSH entry point, exact UDP hint matching, and independent destructive-action gates.

## 1.1.4

### Fixes
- Use a native desktop firmware picker with one seven-extension filter instead of the WebView file input. Use a Korean selection button and show only the selected basename.
- Check the actual selected suffix, regular-file status and bounded size in Rust before caching any OEM bytes. Cancellation and failed selection invalidate the previous image and recovery receipt.

### Tests
- Cover native picker wiring, suffix checks, bounded reads, cancellation, permission scope and version consistency.

## 1.1.3

### Improvements
- Limit OEM firmware selection to seven common firmware filename suffixes (`.bin`, `.img`, `.trx`, `.chk`, `.fw`, `.ubi`, `.itb`) and show the supported suffixes beside the picker.
- Reject other suffixes before reading the selected file, and require allowlisted extension metadata in native preparation. Keep the original compatibility warning and transport size limits.

### Tests
- Cover case-insensitive filename suffixes, invalid selections, UI/native allowlist consistency and the native preparation guard.

## 1.1.2

### Improvements
- Add a two-second safety buffer before the full ten-second RESET countdown in automatic, manual and simulation flows. Keep the physical LED confirmation and final transfer consent.
- Show a hold-RESET prompt during the buffer and record the buffer phase in diagnostic reports.

### Tests
- Verify buffer boundaries, delayed timers, restart behavior and diagnostic compatibility.

## 1.1.1

### Improvements
- Match vertical and horizontal window and main panel padding, with compact spacing for smaller windows.
- Separate transfer stage labels, markers and status text and increase the gap between columns.

### Tests
- Verify layout spacing and status separation in native and simulation progress views, and keep application version metadata consistent.

## 1.1.0

### Improvements
- Retain precise TFTP ACK bytes, block numbers, retry counts and redacted error categories in diagnostic exports and show the last acknowledged amount on failure.
- Start the RESET power/link detection automatically after temporary IP setup or on entering simulation; restart detection without an extra click. Keep explicit LED confirmation and transfer consent.

### Added
- Add a separate official firmware restore workflow for AX3000SM (engineering preview) using a user-selected local image, with explicit brick-risk consent and manual boot confirmation.
- Keep OEM file bytes separate from verified SmartSafeHub installation images; do not download or authenticate OEM images.

### Fixes
- Allow up to eight sends per outstanding TFTP block, tolerate interrupted socket calls and enforce the overall deadline even during retries. Never restart a whole image automatically or treat a missing final ACK as success.
- Bind macOS recovery discovery to the selected Ethernet interface and temporary source IP, allow delayed ARP replies, and distinguish probe execution/permission errors from missing responses. Repeat bounded discovery for final peer verification without relaxing MAC matching.
- Keep temporary IP settings after failed recovery discovery and offer an explicit connection retry instead of immediately prompting for PC network restoration. On macOS, avoid deleting incomplete ARP entries or repeating privileged cache refreshes within the same search.
- Require OpenWrt Failsafe space preparation before OEM TFTP; reclaim only the unmounted `rootfs_data` volume, verify available space, and require a matching one-use native receipt.
- Temporarily disable AX3000SE OEM restoration pending hardware validation; keep SmartSafeHub installation unchanged.

### Tests
- Add UDP loopback cases for repeated loss, partial-transfer failure, missing empty final ACK, deadline and peer errors; cover bounded diagnostic summaries and privacy.
- Cover delayed discovery, interface binding, ARP lookup errors and redacted ping error categories.
- Cover discovery retry guards, bounded ARP polling and separate authorization/no-response diagnostics.
- Exercise UBI preparation against isolated filesystem fixtures and reject unsafe layouts, active overlays and failed postchecks.
- Cover local image transport limits, consent, model binding, expiry and manual restore confirmation.

## 1.0.3

### Improvements
- Open the router website in the default browser from the installation result and completion screens, including when automatic website confirmation is unavailable.
- Keep manual navigation separate from installation verification and require restored networking and a safe direct LAN connection.

### Tests
- Cover website action guards, both result screens, fixed-address navigation and read-only manual route validation.

## 1.0.2

### Improvements
- Download diagnostic reports directly to the configured Downloads folder on macOS, Windows and Linux.
- Display the generated filename instead of the full local path, and give clear feedback if downloading fails.

### Tests
- Cover filename-only responses, export to paths containing spaces, non-overwriting writes and download destination failures.

## 1.0.1

### Fixes
- Fix macOS recovery ARP refresh for scoped and unscoped entries, including entries that disappear before deletion. Keep unsafe or ambiguous entries blocked.
- Distinguish authorization outcomes from system command failures and pre-transfer failures from uncertain firmware transfer results.

### Improvements
- Skip unnecessary ARP deletion authorization when the recovery entry is absent. Preserve fresh peer verification, automatic network restoration and no automatic retransmission.
- Add redacted diagnostic categories and clearer pre-transfer status and failure messages.

### Tests
- Cover ARP scope, disappearance, authorization results, unsafe entries, transfer phase classification and diagnostic privacy.

## 1.0.0

### Improvements
- Standardize all project documentation in English, including the complete changelog history.
- Reorganize development, platform, API and hardware guides to distinguish current behavior from historical restrictions and pending validation.
- Align application, diagnostics and firmware HTTP User-Agent version metadata with 1.0.0. Preserve Developer Preview status, hardware release gates, GPL-3.0-or-later and trademark policies.

### Tests
- Check documentation language, local links, changelog history and first-party version consistency.

## 0.1.28

### Improvements
- Replace personal copyright attribution with project contributor attribution and retain GPL-3.0-or-later.
- Preserve SmartSafeHub trademark policy and third-party copyright notices.

### Tests
- Verify separation of project licensing and trademark policy.

## 0.1.27

### Improvements
- Retain existing ipTIME product photos and add source attribution and separate copyright notices.
- Add dependency license inventory, Git history and CI log audit procedures, and official release validation procedures.

### Tests
- Verify photo and attribution preservation and dependency license metadata classification.

## 0.1.26

### Improvements
- License first-party Installer code and documentation under GPL-3.0-or-later; distinguish public Developer Preview source from official binary release.
- Add security reporting, contributing, brand use and public repository guidance.
- Harden GitHub Actions with pinned actions, disabled checkout credential persistence and PR cache restrictions.

### Tests
- Verify license metadata, Developer Preview policy, CI permissions, action pinning and cache policy.

## 0.1.25

### Improvements
- Prevent consecutive direct pushes from skipping native validation of earlier changes.
- Share safety guards for preparation, transfer and mode switching; align browser diagnostic version metadata.

### Tests
- Add actual Git change-range and CI output checks, duplicate automatic preparation, LED confirmation and firmware validity tests.
- Exercise recovery target checks, failure restoration order, install ID mismatch retention and diagnostic limits through actual functions.

## 0.1.24

### Improvements
- Automatically select native checks by changed paths while preserving full-platform release validation.

### Tests
- Remove CSS value and implementation-specific assertions and duplicate firmware checks.
- Test change classification and full validation when the change range cannot be established.

## 0.1.23

### Improvements
- Separate ordinary development CI from full-platform validation; reduce execution time through dependency caching and cancellation of obsolete CI runs.
- Reduce duplicate frontend tests and builds while retaining Windows network safety checks.

### Tests
- Verify full-platform conditions, caching, duplicate build prevention and Windows UAC validation.

## 0.1.22

### Improvements
- Automatically compare the installed router model and ROM firmware build ID. Distinguish the Hub product version from the build ID to validate installation offline.

### Tests
- Verify manifest build ID matches, mismatches and compatibility with older APIs.

## 0.1.21

### Improvements
- Automatically prepare firmware after installation consent and allow progression after verification.
- Auto-select the sole connected Ethernet adapter and collapse disconnected devices.
- Add recovery-mode illustrations and reduce repeated confirmation text.
- Automatically compare model and version on firmware supporting the installation status API; retain manual confirmation for older firmware.
- Save installation diagnostics locally and simulate download, RESET timer and installation progress.

### Tests
- Verify automatic preparation and adapter selection, model/version mismatch, diagnostic limits and simulation progression conditions.

## 0.1.20

### Improvements
- Increase vertical spacing between logo, installation steps and content for clearer separation.

### Tests
- Check upper-area spacing and adjustment in small windows.

## 0.1.19

### Improvements
- Separate current installation mode from the mode-switch button; add distinct simulation colors and icons.
- Clarify in the footer that simulation does not change real settings.

### Tests
- Verify current-mode display, switch labels, visual distinction and existing switching restrictions.

## 0.1.18

### Improvements
- Move real-installation and simulation guidance directly above footer buttons to improve step flow.

### Tests
- Verify placement and fixed positioning of the guidance area.

## 0.1.17

### Improvements
- Arrange installation preparation and connection checks horizontally; reduce spacing and repeated guidance.
- Focus recovery mode on the current action and place installation results alongside confirmation inputs.
- Keep key content visible in the default window while preserving scrolling for small windows, long errors and expanded details.

### Tests
- Add regression checks for compact step layouts and required confirmations.

## 0.1.16

### Fixes
- Scroll only the middle content so previous/next buttons stay accessible in short windows or with long instructions.
- Adjust default window to 1160×720 and reduce spacing on short screens.

### Tests
- Add regression checks for the scroll region, fixed footer and scroll reset on step transitions.

## 0.1.15

### Improvements
- Simplify development and validation text in the wizard while preserving necessary safety guidance.
- Enlarge the initial window and add bidirectional arrows to the PC-to-router LAN diagram.
- Simplify recovery guidance while retaining automatic discovery and installation confirmation.

### Tests
- Add regression tests for wizard copy, initial window size and bidirectional connection indicators.

## 0.1.14

### Improvements
- Automatically check router root and LuCI URLs; retry website verification without retransmitting firmware.
- Explain WAN connection and initial configuration on the completion screen.

### Tests
- Add regression tests for web check paths, read-only rechecks and WAN guidance.

## 0.1.13

### Improvements
- Automatically discover the router recovery connection after CPU LED confirmation.
- Display settling, restoration and web verification progress after transfer.
- Improve automatic restoration and outcome guidance on completion or failure.

### Tests
- Add regression checks for automatic discovery conditions, staged progress and failure restoration.
- Record the reported AX3000SM macOS hardware installation success in development documentation.

## 0.1.12

### Additions
- Detect LAN link loss/recovery in recovery mode to guide RESET hold duration.
- Play a sound after 10 seconds; offer a manual countdown when automatic detection is difficult.

### Improvements
- Require physical CPU LED confirmation after the countdown before discovery and firmware transfer.

### Tests
- Add regression tests for link transitions, detection timeout, adapter mismatch and 10-second hold duration.

## 0.1.11

### Improvements
- Enable AX3000SM/SE installation in default Windows, macOS and Linux builds without a separate laboratory build.
- Remove duplicate CI/build options and update installation/development documentation. Retain existing safety guards and official distribution only after physical validation.

### Tests
- Strengthen default installation path, unsupported device rejection, consent and version match checks.

## 0.1.10

### Additions
- Enable experimental AX3000SM transfer in the laboratory build using the same candidate recovery profile as AX3000SE. Keep ordinary builds locked until physical validation.

### Tests
- Strengthen transfer conditions for both models, unsupported-model rejection and AX3000SM consent checks.

## 0.1.9

### Improvements
- Standardize local development and CI on Node.js 24.x; update development and hardware verification guides.
- Reject other Node.js major versions during dependency installation and use built-in TypeScript type stripping.

### Tests
- Verify Node.js version settings, CI and documentation consistency.

## 0.1.8

### Improvements
- Remove artifact uploads from ordinary and laboratory CI while retaining builds and tests.
- Direct physical validation to locally built executables.

### Tests
- Verify no CI uploads and continued platform build coverage.

## 0.1.7

### Additions
- Support wired connection inspection, temporary IP application/restoration and recovery discovery on macOS (Apple Silicon/Intel) and Linux.
- Add builds and CI for AX3000SE laboratory testing on each OS.

### Improvements
- Request authorization on macOS/Linux only for network changes, not for the entire GUI.
- Add/remove only a secondary IP without directly modifying DHCP/static settings; preserve recovery records when interrupted during authorization.

### Tests
- Add wired adapter classification, address conflict, restoration and transfer lock tests. Physical validation remains separate.

## 0.1.6

### Additions
- Add post-transfer settling, automatic PC network restoration, router web checks and physical model/version confirmation.
- Add a manually triggered GitHub Actions build for an AX3000SE hardware validation EXE.

### Improvements
- Block duplicate transfers and exit during restoration and boot checks. Do not equate a web response with installation success.
- Find the SmartSafeHub public shell with the same MAC on the selected wired connection; offer browser opening only after verification.

### Tests
- Add regression checks for completion conditions, web response validation and post-restoration connectivity.

## 0.1.5

### Additions
- Automatically discover ipTIME recovery address responses through the selected Windows wired connection.
- Add verified Factory firmware TFTP transfer and progress to the AX3000SE laboratory build.

### Improvements
- Recheck target connection and firmware expiry before transfer; block exit and network restoration during transfer.
- Distinguish transfer acknowledgment from actual installation completion; do not automatically retransmit after failure.

### Compatibility
- New temporary IP is 192.168.0.100/24; retain restoration of legacy journals. Ordinary builds and AX3000SM transfer remain locked pending physical verification.

### Tests
- Add recovery connection, transfer conditions, legacy journal compatibility and in-transfer safety checks.

## 0.1.4

### Improvements
- Request initial-install firmware metadata using the existing Hub firmware resolve API.
- Verify firmware through HTTPS and SHA-256 without a separate operational key.

### Compatibility
- Requires the initial-install API from Hub 1.4.213 or later. Actual transfer remains locked.

### Tests
- Verify initial-install POST, download GET order and SHA-256 mismatch handling.

## 0.1.3

### Additions
- Add Stable initial-install firmware download and digital signature/SHA-256 verification.
- Show firmware verification status and validity period during installation preparation.

### Improvements
- Block wrong-model images, tampered files and expired installation information.
- Keep verified files temporarily in memory and continue blocking actual router transfer.

### Tests
- Add signature, download URL, size, hash, model and expiry tests.

## 0.1.2

### Additions
- Allow temporary installation IPs on static-IP PCs while preserving existing addresses, gateways and DNS.
- Automatically request administrator privileges at Windows Release EXE startup.

### Improvements
- Preserve recovery records if original static settings change or restoration fails.

### Tests
- Add static IP restoration and elevation manifest checks.

## 0.1.1

### Additions
- Add temporary IP configuration and original DHCP restoration for the selected Windows wired connection.
- Support network recovery after application exit or failed changes.
- Prioritize restoration when a previous recovery record exists.

### Tests
- Add administrator privilege, adapter identification, journal and failure handling tests.

## 0.1.0

### Additions
- Introduce the Windows Installer project and installation wizard.
- Provide AX3000SM/SE model selection and installation preview.
- Add Windows wired adapter enumeration and experimental TFTP transport.
- Block unverified actual firmware installation.

### Tests
- Add tests and CI for installation steps, supported models, adapter state, TFTP and standalone EXE builds.
