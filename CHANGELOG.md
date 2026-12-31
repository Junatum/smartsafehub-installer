# Changelog

## 1.2.0

### Added

- Support ipTIME AX3000SE installation and manufacturer firmware restoration on Windows and macOS. It follows the AX3000Q steps and accepts the original 16.01.8 and 15.36.6 images. The maintainer completed installation and 16.01.8 restoration on a physical AX3000SE on both systems.
- When the wired connection of the PC must receive its address automatically, offer a button that changes it after a confirmation, on Windows and macOS. The change is permanent, removes manually entered addresses of that connection only, and continues the step that stopped.

### Changed

- Show that the PC network check is in progress when the app starts. A button to check again appears only when the check fails.
- Make the sounds at the end of the RESET countdown and for pressing WPS louder and longer.
- Shorten the router password field and add a button that shows the entered password. It is hidden again when the task starts.
- Show routers in the order AX3000Q, AX3000SE, AX3000SM.
- Accept the ROM identity CGI of LuCI 1.1.1-r3, which adds AX3000SE, when restoring AX3000Q. Installer 1.1.0 stops before deletion on that firmware, so publish this version before the firmware.
- When the router refuses automatic preparation, suggest updating SmartSafeHub on the router or preparing it with the button. An older package kept in storage causes this even when the password is set.

### Security

- Send only a fixed model name to the router inspection script, and require the matching board, bootloader product code and ROM for that model.

### Tests

- Run the native image, manifest, router inspection and wizard tests for both AX3000Q and AX3000SE.

## 1.1.0

First official release for ipTIME AX3000SM and AX3000Q.

### Improved

- Show AX3000Q before AX3000SM when choosing a router.

### Tests

- Check the router order and use a model supported on Linux in the diagnostics test.

## 1.0.40

### Improved

- Ask for the macOS administrator password once per installation or restoration. The approval is reused by later steps and ends with the task, when the app closes, or after one hour.
- Restart the AX3000Q for manufacturer firmware restoration without a separate approval window. Permanent deletion and storage expansion keep theirs.
- Merge repeated confirmations during restoration: the cable check, the AX3000Q deletion consent before the deletion window, and the two final checks before the transfer.
- Hold RESET for three seconds instead of two before the ten-second countdown, without announcing the wait.
- Explain data deletion in calmer wording and say what to avoid until it ends.
- Finish manufacturer firmware restoration without the settings persistence check. A factory reset stays required when the data volume was not recreated.

### Security

- Keep the macOS approval in a small helper that accepts fixed network commands for the selected adapter only. It never stores the password and writes only inside its own root-owned directory.

### Tests

- Check the exact command for every helper request, reuse across all restoration steps, cancellation, expiry and cleanup.
- Check that deletion and expansion still need a native approval.

## 1.0.39

### Improved

- Finish AX3000Q installation without step 2 when the firmware expanded storage on the first boot. Require step 2 when it did not.
- Restore manufacturer firmware from AX3000Q storage expanded on the first boot.
- Start the AX3000Q restore check automatically. On Windows, use the temporary PC address only when the current address cannot reach the router.
- Use plain wording on installation and restoration screens, errors and approval dialogs. Keep the original details in the diagnostic file.
- Start router preparation with the automatic method and offer the button method as a link.
- Wait two seconds instead of one before the ten-second RESET countdown, for every supported model.
- Remove nested panels and shorten the connection, preparation and result screens to reduce scrolling.
- Start the temporary PC network change once after the cable consent during installation. Restoration still starts it with a button.
- Ask before leaving an unfinished result, and keep the router website next to the step 2 password.
- Show one ordered list of next actions when a transfer fails.
- Enlarge the RESET drawing and place the LED confirmation before the restart button.
- Place the AX3000SM preparation and data deletion panels side by side.
- Show a progress indicator while AX3000Q step 2 expands storage.
- Make the factory reset optional after AX3000Q restoration when the data volume was recreated. Keep the settings check after a reboot required.
- Save error text and firmware identity in the diagnostic file with addresses, paths and file names hidden. Ask users to email the file to support instead of showing the details on screen.

### Tests

- Check automatic and required AX3000Q expansion and restoration for each data volume ID.
- Check that native messages contain no technical terms and keep the data deletion and network restoration warnings.
- Check that only connection failures use the temporary address during the automatic restore check.

## 1.0.38

### Fixed

- Wait for the AX3000Q temporary wired address, route and neighbor on macOS before requesting Failsafe. Keep reboot and firmware writes single-shot.

### Improved

- Expose the local AX3000Q and AX3000SM firmware picker when launched with `--beta-test`. Keep Stable builds unchanged.
- Use shared recovery commands and model-bound key discovery for AX3000Q with LuCI 1.0.0-r8 firmware.
- Explain local network access in the macOS app and distinguish network and identity failures in recovery diagnostics.

### Removed

- Remove the option to continue AX3000Q step 2 in a later session. Finish both steps in one session.

### Tests

- Check delayed network readiness, rejection of unsafe changes and redacted diagnostics.
- Check the Beta label, native picker restrictions and normal startup.
- Check Failsafe and storage expansion request and response formats.

## 1.0.37

### Improved

- List AX3000SM and AX3000Q together for approved Windows and macOS artifacts on the Stable channel.
- Reject malformed AX3000Q build IDs before downloading either image.

### Tests

- Verify both models and reject conflicting platform approvals from legacy release commands.

## 1.0.36

### Added

- Install AX3000Q from the latest Hub Stable release on Windows and macOS, like AX3000SM. New firmware releases no longer need a new Installer.

### Improved

- Restore manufacturer firmware from any AX3000Q release that passes the ROM and storage checks, instead of an embedded build list.
- Keep local test installation in development sessions only, and remove the WPS connection-only test.
- Remove the embedded Beta pairs, signed catalog additions and build registration tools. Firmware for `20261223T025138Z-252b729f6060` and earlier needs Installer 1.0.35 for the automatic second step.

### Tests

- Cover Hub pair trust, exact build IDs, the ROM contract check before deletion and per-platform AX3000Q approval.

## 1.0.35

### Improved

- Include the field-tested AX3000Q r6 pair and support optional signed offline additions.
- Keep older recovery paths and normalize OpenWrt scripts on Windows.
- Remove obsolete local image generation and pinning tools.
- Show AX3000Q as pending in the installation list while no approved Stable pair exists, instead of leaving it out.
- Open local test installation of registered AX3000Q builds in the Windows production app for hardware qualification. AX3000SM local installation stays development-only.
- Detect AX3000Q manufacturer firmware before the restore check and offer the matching installation task instead of an ARP error.

### Tests

- Check conflicting builds, signature validation, recovery identity and storage transitions.
- Record the operator's successful Windows hardware test of AX3000Q installation, manufacturer restore, persistence after reboot and factory reset.
- Cover Beta-only catalogs, the manufacturer page marker and checks made before temporary addressing.

## 1.0.34

### Added

- Verify registered AX3000Q Factory and Sysupgrade pairs and resume the second stage after restarting the Installer.

### Improved

- Bind offline recovery to the selected build and channel. Require separate AX3000Q platform approval for release metadata.

### Tests

- Cover artifact mismatches, channel isolation and recovery identity checks.

## 1.0.33

### Added
- Request a single AX3000Q Failsafe boot without WPS on a paired Q6 image. Keep data deletion and OEM transfer under separate confirmations.
- Offer an authenticated second installation step for the paired Sysupgrade image and check the expanded allocation after reboot.

### Improved
- Offer AX3000Q on macOS and Windows, check Mac DHCP settings and record fixed allocation milestones. Retain WPS entry for r5.

### Tests
- Exercise one-shot boot requests, image validation, mismatched volumes and rollback. Physical Q6 and Windows tests remain pending.

## 1.0.32

### Improved
- Show the supplied AX3000Q product photo and recognize the pinned r5 test build in macOS development sessions.

### Added
- Guide WPS entry with a UDP hint and a temporary LAN address. Check Failsafe without writing flash.
- Require an isolated, verified r5 session and separate native consent before reclaiming space for OEM recovery.

### Tests
- Test supported layouts, mismatched identities, mounted data, failures and single-use preparation. Expanded recovery still requires hardware validation.

## 1.0.31

### Added
- Add a macOS development trial for two pinned AX3000Q manufacturer images.

### Improved
- Check the current Factory build, LAN peer and storage without erasing data. Require the same recovery MAC and adapter before a single transfer.

### Tests
- Reject other images, stale metadata, unexpected layouts, peer changes and incomplete manual verification.

## 1.0.30

### Added
- Install local AX3000Q Factory test images from a trusted manifest in macOS development sessions.

### Improved
- Check the profile, build, hashes and image pair before transfer. Verify peer addresses, model, build and persistent storage after boot.

### Compatibility
- Keep AX3000Q out of public installation, OEM recovery and storage optimization.

### Tests
- Cover mixed models, invalid manifests, catalog isolation and blocked manual completion.

## 1.0.29

### Changed
- Present AX3000SM manufacturer firmware restoration as a supported feature throughout the wizard and installation notices. Keep compatibility, data loss and firmware risk warnings and the existing restoration logic unchanged.

### Tests
- Cover public restoration wording and preservation of the existing risk notices and developer-only test firmware wording.

## 1.0.28

### Added
- Prepare Windows EXE and macOS DMG distribution, verified-platform release manifests, and Hub publication instructions.

### Changed
- Limit public device selection to AX3000SM; show AX3000SE as support pending in both real installation and simulation. Preserve the native installation and manufacturer restoration implementations and the existing privacy disclosures.
- Synchronize release version metadata and corresponding-source information.

### Tests
- Cover public device selection, release metadata, packaging configuration and manifest generation.

## 1.0.27

### Added
- Present local data handling and optional router statistics disclosures before installation acknowledgement; distinguish installation acknowledgement from statistics consent.
- Clarify the regional download request metadata and provide the privacy policy address.

### Tests
- Verify disclosures precede the existing preparation gate in installation and restoration paths.

## 1.0.26

### Changed
- Remove the redundant divider below the branding header while keeping the step navigation divider and progress indicators.
- Hide the direct test firmware installation button by default; retain the developer workflow behind a source-level switch.

### Tests
- Check header divider styling, default developer entry visibility and preservation of the local Factory entry handler.

## 1.0.25

### Changed
- Show a Quit button after verified installation or manufacturer firmware restoration, using the existing guarded window-close path. Keep Restart available in simulation.
- Disable Back on the completed real workflow while keeping diagnostic export and initial setup guidance available.

### Tests
- Cover completion-only quit eligibility, simulation separation, and preservation of native cleanup guards.

## 1.0.24

### Added
- Include the supplied photo-based WebP illustrations for all five router models. Show future models as disabled reference cards until the native installation catalog supports them.

### Changed
- Extend artwork provenance documentation and keep all existing installation and restoration safety gates unchanged.

### Tests
- Validate every illustration and reject navigation to firmware preparation for unsupported models.

## 1.0.23

### Added
- Require regional metadata in Hub installation manifests and local developer manifests without changing the installation screen for the current domestic market.

### Tests
- Reject missing or mismatched country metadata before download/transfer.

## 1.0.22

### Added
- Display manufacturer independence, installation and restoration risks, and local data handling notices before firmware preparation.
- Provide an in-app legal information dialog with the GPL text, preliminary third-party notices, embedded OpenSSH notices and corresponding-source guidance.

### Changed
- Use manufacturer firmware terminology and require explicit installation risk acknowledgement at the download IPC boundary.
- Reset preparation acknowledgement when returning to the preparation or device selection step; preserve all transfer and recovery safety gates.

### Tests
- Cover preparation acknowledgement, mode and step boundaries, local notices, and release prerequisites.

## 1.0.21

### Changed
- Replace the AX3000SM and AX3000SE model-selection illustrations with the supplied transparent WebP assets, without changing recovery profiles or installation logic.
- Update artwork provenance and retain the publication rights review gate.

### Tests
- Check WebP dimensions, transparency metadata, distinct model mapping and removal of superseded assets.

## 1.0.20

### Added
- Automatically permit Windows TFTP replies only on the selected Ethernet adapter, exact local UDP port, recovery addresses and running executable. Remove the temporary rule at transfer completion or failure; clean up orphaned installer rules on the next launch.

### Fixed
- Keep the Windows DHCP ActiveStore-only and finite default-route compatibility fixes, native link detection and interface-bound TFTP from the 1.0.19 development fixes.
- Reuse the TFTP DATA packet buffer without changing block size, retry bounds or verification.

### Tests
- Add isolated firewall rule scope and cleanup fixtures, and a Windows hardware acceptance checklist covering standalone SSH, fixed IP restoration and recovery timing.

## 1.0.19

### Added
- Embed the SHA-256-pinned Windows x64 OpenSSH client and required release libraries at build time. Use an administrator-only temporary workspace for both recovery paths, without system OpenSSH installation or runtime downloads.
- Expose the bundled client license and notices in the installer. macOS and Linux retain system OpenSSH.

### Tests
- Check archive integrity, x64 PE files, client-only selection and Windows runtime smoke tests. The upstream Preview remains restricted to developer validation pending release review.

## 1.0.18

### Fixed
- Detect physical Windows Ethernet, including USB adapters with incomplete hardware flags, using shared numeric adapter properties. Do not require internet or DNS connectivity. Keep identity, route and restoration checks.
- Align the Windows UAC manifest check and development output paths with the explicit x64 MSVC target.

### Tests
- Cover localized link status, USB Ethernet, disconnected adapters and rejection of wireless and virtual interfaces.

## 1.0.17

### Fixed
- Keep the journaled Windows Ethernet connection available during AX3000SM manufacturer firmware verification, including the normal reboot persistence check. Restore the original settings after confirmation.
- Verify SmartSafeHub boot on a separate temporary LAN transaction if the restored Windows network cannot reach the router directly.

### Tests
- Cover Windows pending connection ownership, read-only verification, restoration and platform-specific post-transfer guards.

## 1.0.16

### Improved
- Explain the AX3000SM first-boot storage preparation pilot and require installation/reset consent. Show actual filesystem capacity after verified boot; keep manual Sysupgrade as an exceptional fallback.

### Tests
- Verify first-boot capacity display and preserved fallback/consent guards.

## 1.0.15

### Improved
- Offer optional storage optimization for verified AX3000SM installations using the matching Sysupgrade image. Require backup and reset consent; report actual filesystem growth after recheck.
- Negotiate read-only identity schema 6 while retaining schema 5 compatibility.

### Tests
- Cover capacity evidence, optional optimization guards and legacy compatibility.

## 1.0.14

### Improved
- Shorten device-selection and recovery wording so the main guidance fits more naturally and is easier for general users to understand.
- Restore the bidirectional PC ↔ router connection arrows in the connection and manual recovery diagrams.
- Replace technical ACK phrasing with simpler response wording during firmware transfer and progress reporting.

### Tests
- Update UI copy and layout fixtures for the shorter wording and the simplified transfer-progress messages.

## 1.0.13

### Improved
- Redesign all six installer steps with guide-first layouts, clearer typography, consistent navigation, and distinct actions and safety notices.
- Keep automatic recovery first and show physical connection instructions beside the adapter and recovery controls. Existing installation and restoration behavior is unchanged.

### Tests
- Cover guide and action panel reflow, keyboard-visible controls, and scrolling at default and minimum window sizes.

## 1.0.12

### Improved
- Reuse macOS administrator authorization within manual and automatic Failsafe operations and journaled network restoration, without saving passwords.
- Keep wizard navigation and actions accessible, compact long recovery guidance, and wrap long errors and firmware details.

### Tests
- Cover shared authorization scopes, expired idle workers, rollback recovery, and narrow-window layout.

## 1.0.11

### Improved
- Verify the AX3000SM approved Beta ROM's OEM volume preparation receipt and omit physical factory reset only when settings persistence is confirmed.
- Preserve the mandatory factory reset confirmation for the legacy manual Failsafe path.

### Tests
- Cover the new restore receipt and persistence completion gates.

## 1.0.10

### Fixed
- AX3000SM macOS: journal the original DHCP mode, keep a temporary fixed IPv4 configuration through recovery, and verify the new firmware before restoring the original network.
- Require OEM factory reset and a reboot persistence check before manual completion. Keep the temporary OEM management connection available and detect its HTTP response without asserting firmware identity.

### Tests
- Cover fixed service commands, journal cleanup and manual OEM confirmation gates.

## 1.0.9

### Fixed
- Inspect the recovery ROM directly after reboot instead of opening an additional status SSH session. Retry only explicitly classified pre-command connection failures; never repeat an ambiguous inspection or deletion.
- Distinguish key exchange, host-key rejection, public-key rejection and command failures.

### Improved
- Select a trusted local Beta firmware manifest and verify both matching images automatically; show expected and observed Build IDs.
- Explain the administrator password prerequisite and show a conservative local approval deadline. Observe the original normal-boot API after eligible non-destructive failures without issuing a new recovery request.

### Tests
- Add manifest, path, size, digest, SSH retry, expiry and diagnostic redaction regression cases.

## 1.0.8

### Fixed
- Verify AX3000SM using schema 5 with the original recovery MAC and the observed LAN MAC. No manual MAC override or legacy fallback for this model.
- Separate identity failures from storage failures and stop promptly on explicit MAC mismatch.

### Improved
- Report stale active firmware metadata without erasing user settings. Preserve existing macOS authorization reuse and conditional manual Sysupgrade.

### Tests
- Cover distinct MACs, mismatched peers, route changes and schema 5 HTTP validation.

## 1.0.7

### Fixed
- Remove the duplicate native second-stage report definition.
- Verify the exact installation status API independently of the login HTML; require two stable direct-route observations before accepting an image.
- Distinguish post-boot route, peer MAC and HTTP failures in local diagnostics.
- Allow explicit read-only LAN MAC confirmation for local AX3000SM trial images only, without changing recovery transfer authorization.

### Improved
- Reuse macOS administrator authentication across the journaled bootloader installation and network restoration steps.
- Explain when the second-stage Sysupgrade is required or unnecessary, and that persistent storage does not guarantee a reset.

### Tests
- Cover a single second-stage report definition, fixed recovery commands, cross-thread authorization reuse, expiration and cleanup.
- Cover chunked schema 4 responses, route and peer checks, stable identity, and diagnostic redaction.

## 1.0.6

### Improved
- Start the full ten-second RESET countdown after a one-second safety buffer, for automatic and manual timing.
- Allow a bounded 30-second read-only recovery inspection and distinguish SSH connection, authentication and command failures without exporting raw SSH logs.

### Tests
- Cover countdown boundaries, delayed timers and safe inspection diagnostic categories.

## 1.0.5

### Fixed
- Use explicit query parameters for installation status and SSH public-key discovery on stock OpenWrt uhttpd.
- Keep bounded legacy identity fallback on HTTP 400 without treating identity-only responses as persistent storage.

### Tests
- Exercise real HTTP request targets, legacy fallback and recovery-key requests.

## 1.0.4

### Added
- Prepare matched Factory and Sysupgrade images before AX3000SM installation; guide the authenticated second stage only for a verified missing data volume.
- Keep the Factory TFTP engine and OEM restoration unchanged; require persistent storage before completion.

## 1.0.3

### Fixed
- Require native observation of persistent storage and exact firmware identity before completing AX3000SM installation, including local Factory images.
- Keep read-only rechecks available without retrying firmware transfer.

## 1.0.2

### Fixed
- Explain automatic recovery public-key API failures separately and include bounded diagnostic categories.
- Clear stale bootloader discovery state before a new restore and offer explicit manual WPS guidance after pre-authentication failures.

## 1.0.1

### Fixed
- Recheck and restore missing temporary IPv4 aliases during macOS bootloader discovery after a router power cycle.
- Validate the selected Ethernet interface-scoped route and bind TFTP to that interface before sending.
- Clarify temporary network status and DHCP address display.

## 1.0.0

### Added
- Initial public source release of SmartSafeHub Installer under GPL-3.0-or-later.

This release is a Developer Preview, not an official end-user binary release. See [README](README.md) for the supported scope and safety requirements.
