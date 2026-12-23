# Local Factory installation (developer preview)

This is an explicit AX3000SM and macOS / Windows AX3000Q test path for locally built SmartSafeHub Factory images. Recovery is a separate operation. Use a spare, isolated router with UART and a known recovery method. Back up settings; a Factory installation may reset them or fail to boot. Do not use the local path as a substitute for the consumer Stable download or OEM restoration.

Use `npm run tauri -- dev` in the repository. Production builds hide this task, except on Windows, where it offers only AX3000Q builds registered in the Installer.

## AX3000Q on macOS and Windows

1. Before repeating the manual installation, confirm that the running test router exposes the installation identity CGI with schema 6 or 5. Check its device code, build ID and persistent storage. If absent or incorrect, investigate the running firmware before flashing again.
2. Keep the original trusted local Beta folder with both images and `firmware-manifest.json`. Use the USB Ethernet adapter with plain DHCP and disconnect Wi-Fi, VPN, WAN and other LAN devices. Keep the router powered up for the initial link check.
3. Select the local test task and AX3000Q. Choose the registered beta manifest marked `review_requested` or the matching legacy `local_test_only` manifest. The installer verifies the pair and sends only Factory. Confirm LAN1, follow the recovery prompts, and authorize transfer once.
4. Require a restored network, matching bootloader and LAN MACs, model, build ID and persistent storage. Do not retransmit after an ambiguous outcome. No manual identity override is available for Q.

### AX3000Q OEM recovery

See [AX3000Q](AX3000Q.md) for automatic entry and two-stage installation.

On an isolated supported workstation select manufacturer restore and AX3000Q. The native picker accepts only the two reference .bin files (16.01.8 and 15.36.6). Matching bytes do not prove authenticity or recovery compatibility.
Use LAN1 only. Disconnect WAN, Wi-Fi and VPN. Start the Mac on ordinary DHCP without a manually added 192.168.1.100 alias. The WPS connection-only trial accepts compact r3 or r5 in Failsafe. It never issues a transfer receipt. This also supports testing r3 after reinstall when the ROM CGI reports invalid storage for data ID 0. Select the isolated connection and listen before powering on. A UDP 4919 hint can trigger one optional read-only check after about seven seconds. Use the LED and manual check when broadcasts are missing. Temporary addressing is journaled and restored after inspection.

Normal boot preflight checks the actual LAN peer, persistent storage, matching metadata and schema 6. The compact path requires 265 data LEBs, 502 free LEBs and 28440 KiB total on r3 `20261222T084748Z-252b729f6060` or r5 `20261222T135926Z-252b729f6060` or a registered build. It never reclaims space.

Only r5 or a registered image with 767 data LEBs and zero free LEBs can enter the expanded lab path. Stop after read-only inspection without a current backup and independent recovery equipment. The r5 WPS path was verified on macOS with 16.01.8. Windows installation and OEM restoration of the registered r6 build were reported successful by the operator on 2026-12-23. This does not cover the r5 WPS path on Windows. The first isolated SSH connection uses temporary trust on first use. Later checks and preparation require that exact SSH host key, adapter, peer and bootloader MAC. Both mount namespaces must show a read-only squashfs root without mounted data. Verify the kernel/rootfs/data layout (IDs 0/1/2 and 36/52/767 LEBs), ROM CGI digest and U-Boot identity. The desktop confirmation permanently deletes only rootfs_data and creates an empty 265 LEB volume at ID 2. A read-only check alone cannot authorize this. On uncertain results keep power and LAN1 connected, stop and investigate. Never automatically repeat a write or reboot.

Require a verified 502 free LEBs before the separate RESET sequence. Verify the LED, bootloader peer and transfer consent. After the transfer, manually verify version, reset, save a test SSID, reboot, confirm persistence and restore the Mac network. No automatic reboot into Failsafe is implemented for Q.

## AX3000SM

All existing local image verification and transfer safeguards remain required.

1. Download the successful AX3000SM Beta build directory, including `firmware-manifest.json`, the original Factory image and the matching Sysupgrade image. Keep all three in the same folder.
2. In **Install test firmware directly**, choose AX3000SM, acknowledge the risk and select `firmware-manifest.json`. The native picker checks the successful Beta/develop build, complete ROM build ID, device, both filenames, sizes and SHA-256 digests. It rejects ambiguous files or mismatches before transfer. The manifest is local developer-trusted metadata, not a signature or hardware certification.
3. Review the extracted build ID and filenames before continuing. Advanced manual selection still requires the full `YYYYMMDDTHHMMSSZ-<git-short-sha>` build ID, both trusted SHA-256 values and both original images. Cancelled or invalid selection clears both images. No Hub request is made. Each image remains subject to the existing size and cache lifetime limits.
4. Follow the existing direct Ethernet, temporary IP, U-Boot RESET/LED and discovery instructions. Verify the physical model and the selected image, and explicitly start the installation. No data reclamation or OpenWrt WPS Failsafe step is used in this Factory path. Never automatically retry an ambiguous transfer.
5. Wait for settling, PC networking restoration and the normal read-only web identity check. The ROM build ID and model must match the expected identity for automatic confirmation. AX3000SM requires schema 5, matching bootloader and LAN identity, matching ROM build ID and persistent storage; no manual override is permitted. A reported mismatch shows the actual validated build ID. If factory_pending is reported, export and install the verified companion Sysupgrade using the existing separate workflow.
6. For a recovery pilot image, keep WAN disconnected and LAN1/UART attached. Verify the ROM files and pilot marker and perform the non-destructive recovery checks separately. Successful Factory installation does not demonstrate successful automatic Failsafe entry.

Only the native file dialog selects a path; the renderer supplies build metadata, not paths, URLs or file bytes. The Hub resolver still validates its own fixed HTTPS Stable manifest. The native transfer requires the explicitly selected source to match the cached image type and consumes it once; OEM recovery continues to require its separate one-use receipt. No new IPC filesystem permissions or dependencies are needed.
