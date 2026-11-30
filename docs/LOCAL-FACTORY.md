# Local Factory installation (developer preview)

This is an explicit AX3000SM-only test path for locally built SmartSafeHub Factory images. It does not enable automatic OpenWrt Failsafe restoration or certify a recovery pilot. Use a spare, isolated router with UART and a known recovery method. Back up settings; a Factory installation may reset them or fail to boot. Do not use the local path as a substitute for the consumer Stable download or OEM restoration.

1. Build the AX3000SM Factory image using the normal SmartSafeHub build pipeline and keep the original basename ending in `iptime_ax3000sm-squashfs-factory.bin`. Do not rename a Sysupgrade, initramfs, OEM or other-model image to satisfy the filename check.
2. Obtain the exact ROM `build_id` from the corresponding build's `usr/share/smartsafehub/firmware.json`, and Factory SHA-256 from the trusted build output. For your own trusted build, calculate the digest on the build machine before copying the image:

   ```sh
   sha256sum openwrt-*-iptime_ax3000sm-squashfs-factory.bin
   ```

   Unpublished test builds do not have to be assigned a Hub release version. Use the matching image only. The checksum detects differences from the supplied build digest; it is not a signature. The filename check is not a content or hardware compatibility inspection.
3. Start the native Installer and select **Install test firmware directly**, AX3000SM, then Next. Acknowledge the installation risk, enter the two build metadata values, and choose the original `.bin` using the native picker. No Hub request or Internet download is made. Invalid or cancelled selection clears the previous cached image. The image must be nonempty and at most 32 MiB minus 1024 bytes. It remains in memory for up to 15 minutes before transfer.
4. Follow the existing direct Ethernet, temporary IP, U-Boot RESET/LED and discovery instructions. Verify the physical model and the selected image, and explicitly start the installation. No data reclamation or OpenWrt WPS Failsafe step is used in this Factory path. Never automatically retry an ambiguous transfer.
5. Wait for settling, PC networking restoration and the normal read-only web identity check. The ROM build ID and model must match the expected identity for automatic confirmation. If the identity is unavailable, verify the actual model and exact ROM build ID (for example via UART) and confirm manually. A reported mismatch blocks completion.
6. For a recovery pilot image, keep WAN disconnected and LAN1/UART attached. Verify the ROM files and pilot marker and perform the non-destructive recovery checks separately. Successful Factory installation does not demonstrate successful automatic Failsafe entry.

Only the native file dialog selects a path; the renderer supplies build metadata, not paths, URLs or file bytes. The Hub resolver still validates its own fixed HTTPS Stable manifest. The native transfer requires the explicitly selected source to match the cached image type and consumes it once; OEM recovery continues to require its separate one-use receipt. No new IPC filesystem permissions or dependencies are needed.
