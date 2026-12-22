# Local Factory installation (developer preview)

This is an explicit AX3000SM and macOS AX3000Q test path for locally built SmartSafeHub Factory images. It does not enable automatic OpenWrt Failsafe restoration or certify a recovery pilot. Use a spare, isolated router with UART and a known recovery method. Back up settings; a Factory installation may reset them or fail to boot. Do not use the local path as a substitute for the consumer Stable download or OEM restoration.

Use `npm run tauri -- dev` in the repository. The developer button is hidden in production builds.

## AX3000Q on macOS

1. Before repeating the manual installation, confirm that the running test router exposes the installation identity CGI with schema 6 or 5. Check its device code, build ID and persistent storage. If absent or incorrect, investigate the running firmware before flashing again.
2. Keep the original trusted local Beta folder with both images and `firmware-manifest.json`. Use the USB Ethernet adapter with plain DHCP and disconnect Wi-Fi, VPN, WAN and other LAN devices. Keep the router powered up for the initial link check.
3. Select the local test task and AX3000Q. Choose the manifest marked `local_test_only`. The installer verifies the pair and sends only Factory. Confirm LAN1, follow the recovery prompts, and authorize transfer once.
4. Require a restored network, matching bootloader and LAN MACs, model, build ID and persistent storage. Do not retransmit after an ambiguous outcome. No manual override or storage optimization is available for Q.

### Separate AX3000Q OEM trial

On a spare macOS debug setup select manufacturer restore and AX3000Q. The native picker accepts only the two reference .bin files (16.01.8 and 15.36.6). Matching bytes do not prove authenticity or recovery compatibility.
Start with SmartSafeHub running on LAN1, WAN unplugged, Wi-Fi and VPN off, and DHCP on the Mac. The read-only check requires build `20261222T084748Z-252b729f6060`, schema 6, persistent matching metadata, a matching LAN peer and 265 overlay LEBs with 28440 KiB total and 502 free LEBs. No Failsafe or volume changes occur during preparation.
Stop after the check without independent recovery equipment. With a recovery plan, consent to temporary addressing, follow the RESET and LED prompts, and confirm transfer separately. Switching adapter or bootloader MAC invalidates the attempt. Do not retry an ambiguous write. Verify the OEM model and version, factory reset, save a test SSID and verify it survives reboot before marking completion. Restore the Mac network.

## AX3000SM

All existing local image verification and transfer safeguards remain required.

1. Download the successful AX3000SM Beta build directory, including `firmware-manifest.json`, the original Factory image and the matching Sysupgrade image. Keep all three in the same folder.
2. In **Install test firmware directly**, choose AX3000SM, acknowledge the risk and select `firmware-manifest.json`. The native picker checks the successful Beta/develop build, complete ROM build ID, device, both filenames, sizes and SHA-256 digests. It rejects ambiguous files or mismatches before transfer. The manifest is local developer-trusted metadata, not a signature or hardware certification.
3. Review the extracted build ID and filenames before continuing. Advanced manual selection still requires the full `YYYYMMDDTHHMMSSZ-<git-short-sha>` build ID, both trusted SHA-256 values and both original images. Cancelled or invalid selection clears both images. No Hub request is made. Each image remains subject to the existing size and cache lifetime limits.
4. Follow the existing direct Ethernet, temporary IP, U-Boot RESET/LED and discovery instructions. Verify the physical model and the selected image, and explicitly start the installation. No data reclamation or OpenWrt WPS Failsafe step is used in this Factory path. Never automatically retry an ambiguous transfer.
5. Wait for settling, PC networking restoration and the normal read-only web identity check. The ROM build ID and model must match the expected identity for automatic confirmation. AX3000SM requires schema 5, matching bootloader and LAN identity, matching ROM build ID and persistent storage; no manual override is permitted. A reported mismatch shows the actual validated build ID. If factory_pending is reported, export and install the verified companion Sysupgrade using the existing separate workflow.
6. For a recovery pilot image, keep WAN disconnected and LAN1/UART attached. Verify the ROM files and pilot marker and perform the non-destructive recovery checks separately. Successful Factory installation does not demonstrate successful automatic Failsafe entry.

Only the native file dialog selects a path; the renderer supplies build metadata, not paths, URLs or file bytes. The Hub resolver still validates its own fixed HTTPS Stable manifest. The native transfer requires the explicitly selected source to match the cached image type and consumes it once; OEM recovery continues to require its separate one-use receipt. No new IPC filesystem permissions or dependencies are needed.
