# AX3000SM OEM recovery pilot

This is an engineering preview, not a certified recovery procedure. Only an Installer change is required; no changes to SmartSafeHub firmware, LuCI, Hub, pipeline or U-Boot. Test on spare hardware with UART and a known recovery path available. AX3000SE OEM restore is disabled; installation is unchanged.

## Preconditions and workflow

- Back up settings and user data. The procedure permanently deletes `rootfs_data`, including installed apps. Select the original recovery-compatible manufacturer file yourself. The Installer does not verify OEM origin, model, format or compatibility.
- Disconnect WAN, Wi-Fi and all other networks; connect exactly one physical LAN interface directly to the target. Ensure the host has OpenSSH and no competing route to either recovery subnet.
- Select AX3000SM and the OEM file. Enter OpenWrt Failsafe using the boot-time button window, not U-Boot recovery. Verify the actual failsafe LED/button behavior on the specific firmware. Do not run `mount_root`.
- Confirm the risk and start preparation. The Installer journals a temporary `192.168.1.100/24` address, checks route/ARP, and invokes a fixed script on `root@192.168.1.1` over SSH. Failsafe must allow the default unauthenticated root session. A temporary host key store is used; trust is based on physical isolation, not cryptographic device identity. No passwords, keys, OEM bytes or external URLs are sent over SSH.
- The script checks the exact board, Failsafe marker, read-only SquashFS, mount namespaces, UBI geometry, expected volume names/IDs and health, free space, and installed `ubirmvol` and `fw_printenv`. It reads the bootloader Ethernet MAC using the observed AX3000SM environment layout (128 KiB non-redundant environment in a 512 KiB partition); invalid or unreadable environment blocks deletion. This layout and tool availability must be physically verified.
- Only `rootfs_data` is removed. The script checks its absence, increased available PEBs and unchanged retained volume metadata. The byte-count bound is conservative transport-space screening, not a proof of OEM storage requirements. It never erases MTD or writes environment variables. A failed or ambiguous operation is not automatically retried.
- After preparation and host network restoration, apply the ordinary recovery address `192.168.0.100/24` and follow the automatically started RESET guide to enter U-Boot at `192.168.0.1` directly, **without normal OpenWrt boot**. Normal boot can recreate the overlay. The Installer cannot inspect NAND in U-Boot; this transition depends on explicit operator confirmation. The same cached image, adapter, bootloader MAC and one-use receipt are required; receipt is not durable across app restarts. The selected image expires after 15 minutes.
- Transfer once, wait for recording and reboot, restore host networking, and manually verify the manufacturer's management interface and firmware version. An ACK is not a successful flash.

## Hardware validation

First inspect existing firmware in Failsafe: `cat /tmp/sysinfo/board_name`, `cat /proc/self/mountinfo`, `cat /proc/1/mountinfo`, `cat /proc/mtd`, `ls /sys/class/ubi`, `command -v ubirmvol`, `command -v fw_printenv`. Verify actual Failsafe SSH and LED behavior. Capture UART from before preparation through final OEM boot, including the bootloader write logs. Confirm that kernel/rootfs and backup volumes are intact before TFTP, and `rootfs_data` is absent after preparation. Test interruption and network journal restoration on each OS. Do not publish until repeated round trips succeed. Existing boot-loop devices that cannot enter OpenWrt Failsafe need a separate verified recovery procedure; this is not a UART replacement for those devices.

Fixture tests do not access actual flash: `npm test`. Rust unit tests: `cargo test --locked --workspace`.
