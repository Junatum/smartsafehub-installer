# Local Factory installation (developer preview)

This is an explicit test path for locally built AX3000SM, AX3000Q and AX3000SE Beta images. AX3000Q and AX3000SE require macOS or Windows. Recovery is a separate operation. Use a spare, isolated router with UART and a known recovery method. Back up settings; a Factory installation may reset them or fail to boot. Do not use the local path as a substitute for the consumer Stable download or OEM restoration.

Use `npm run tauri -- dev` in the repository. Production builds hide this task.

## AX3000Q and AX3000SE

1. Keep the trusted Beta build folder from the pipeline with both images and `firmware-manifest.json`. The manifest must be a successful `develop`/`beta` build marked `review_requested`.
2. In **Install test firmware directly**, choose the model, accept the risk and select `firmware-manifest.json`. The native picker checks the model, complete build ID, filenames, sizes and SHA-256 of both images. There is no manual digest entry for these models.
3. Continue with the steps in [AX3000Q installation and recovery](AX3000Q.md#installation). No manual identity override is available.

## AX3000SM

All existing local image verification and transfer safeguards remain required.

1. Download the successful AX3000SM Beta build directory, including `firmware-manifest.json`, the original Factory image and the matching Sysupgrade image. Keep all three in the same folder.
2. In **Install test firmware directly**, choose AX3000SM, acknowledge the risk and select `firmware-manifest.json`. The native picker checks the successful Beta/develop build, complete ROM build ID, device, both filenames, sizes and SHA-256 digests. It rejects ambiguous files or mismatches before transfer. The manifest is local developer-trusted metadata, not a signature or hardware certification.
3. Review the extracted build ID and filenames before continuing. Advanced manual selection still requires the full `YYYYMMDDTHHMMSSZ-<git-short-sha>` build ID, both trusted SHA-256 values and both original images. Cancelled or invalid selection clears both images. No Hub request is made. Each image remains subject to the existing size and cache lifetime limits.
4. Follow the existing direct Ethernet, temporary IP, U-Boot RESET/LED and discovery instructions. Verify the physical model and the selected image, and explicitly start the installation. No data reclamation or OpenWrt WPS Failsafe step is used in this Factory path. Never automatically retry an ambiguous transfer.
5. Wait for settling, PC networking restoration and the normal read-only web identity check. The ROM build ID and model must match the expected identity for automatic confirmation. AX3000SM requires schema 5, matching bootloader and LAN identity, matching ROM build ID and persistent storage; no manual override is permitted. A reported mismatch shows the actual validated build ID. If factory_pending is reported, export and install the verified companion Sysupgrade using the existing separate workflow.
6. For a recovery pilot image, keep WAN disconnected and LAN1/UART attached. Verify the ROM files and pilot marker and perform the non-destructive recovery checks separately. Successful Factory installation does not demonstrate successful automatic Failsafe entry.

Only the native file dialog selects a path; the renderer supplies build metadata, not paths, URLs or file bytes. The Hub resolver still validates its own fixed HTTPS Stable manifest. The native transfer requires the explicitly selected source to match the cached image type and consumes it once; OEM recovery continues to require its separate one-use receipt. No new IPC filesystem permissions or dependencies are needed.
