# macOS and Linux support

Development builds for physical validation with spare AX3000SM/SE devices. Actual transfer is supported in default builds, but official end-user binaries require physical validation. Source publication is a separate decision. AX3000SM uses the existing SE TFTP profile as an unverified candidate; one macOS installation has been reported successful, but repeated tests and other environments remain pending. Hub API, SHA-256, TFTP and boot verification are shared with Windows. Do not test on production routers, remotely accessed PCs or managed networks.

Use Node.js 24.x. With nvm, run `nvm install` and `nvm use` from the project root. Confirm v24.x with `node -v` before running the commands below.

## macOS (Apple Silicon and Intel)

Requires Xcode Command Line Tools, Rust stable and Node.js 24.x. macOS uses system WKWebView. See https://v2.tauri.app/start/prerequisites/.

```sh
xcode-select --install # Only if not installed
npm ci
npm test
npm run check
cargo test --locked -p installer-engine
npm run build:macos
cargo test --locked -p smartsafehub-installer
./target/release/smartsafehub-installer
```

First verify temporary IP application/restoration and ARP discovery in the default build. Then test actual AX3000SM/SE transfer in the same app with explicit installation consent.

Do not launch the app with `sudo`. macOS authorization is requested only for IP addition/removal and existing dynamic ARP cache deletion. Canceling authentication fails that command; retain/check recovery state. Restore using the same account. If macOS requests local network access, allow it only for a trusted local build. Do not bypass organizational policies or Gatekeeper. Official .app/DMG packaging, notarization and signing remain outside the current build scope.

One administrator prompt covers a whole installation or restoration. The first network change starts a root helper through AppleScript, and later steps reuse it: router preparation, data deletion, the bootloader connection, the boot check and the final PC settings restoration. Every request still needs the operation lock, a saved network journal and the authorization marker.

The helper is bound to the selected wired adapter, its network service and the Installer process when it starts. It accepts fixed verbs for the `192.168.1.100`/`.101` and `192.168.0.100`/`.101` addresses, the matching ARP entries and the return to DHCP. It reads requests from a private directory and writes results only inside a new root-owned directory under `/private/var/run`. A process of the same user could request one of these fixed commands while the helper runs, but no other command. The password is never seen or saved by the Installer, and the router password is separate.

The approval ends after the final restoration, after step 2, when the user leaves the task, or when the app closes. The helper also exits by itself when the Installer process or the request directory disappears, and after one hour. A new prompt appears after that limit, a cancelled prompt, an unclear result, a different adapter or a relaunch. An ambiguous command is never replayed, and its marker and the recovery journal are retained. An approval given after the request has timed out runs nothing. Ordinary bootloader discovery can re-add a missing journaled alias once after RESET. If a prompt or the helper is interrupted, cancel any outstanding prompt and follow the recovery procedure below. Do not run the GUI as root.

## Linux (Ubuntu 24.04 x64 first; other distributions unverified)

Requires Node.js 24.x, Rust stable, a GUI desktop session, WebKitGTK 4.1 and a working graphical polkit authentication agent. Example Ubuntu setup:

```sh
sudo apt-get install libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev iproute2 iputils-ping pkexec xdg-utils
npm ci
npm test
npm run build:linux
cargo test --locked -p smartsafehub-installer
./target/release/smartsafehub-installer
```

Actual transfer is supported in the default build. Do not run the GUI as sudo/root. Network changes elevate only fixed system `ip` commands through `/usr/bin/pkexec`. Without an authentication agent or successful authorization, changes cannot proceed. NetworkManager/systemd-networkd may remove addresses; do not transfer if address/route checks fail. Persistent profiles and services are not modified. AppImage/DEB/RPM distribution is future work.

## Network configuration and restoration

| Item | macOS | Linux |
| --- | --- | --- |
| Physical LAN enumeration | Ethernet/LAN ports from networksetup + ifconfig | iproute2 JSON + sysfs physical Ethernet checks |
| Installation IP | 192.168.0.100/24 secondary IPv4 | 192.168.0.100/24 secondary IPv4 |
| Authorization | osascript admin authentication, fixed ifconfig/arp | pkexec, fixed ip address/neigh |
| Restoration | Remove only the exact IPv4 alias | Remove only the exact IPv4 address |
| Original DHCP, static IP, DNS, gateway | Not directly modified | Not directly modified |
| Recovery candidate | Validate interface/route, refresh dynamic ARP and induce ARP with ping | Same, via iproute2 neighbor |
| Post-boot discovery | Single directly connected route from restored 192.168.1.x address and same MAC; explicit LAN MAC recheck only for AX3000SM local trial images | Same |

Reject addresses overlapping 192.168.0.0/24 on other adapters. Download firmware first, then disconnect Wi-Fi/VPN and other LAN connections. macOS may add a same-subnet alias only when it differs from the selected Ethernet's existing /24 address. Do not modify an existing 192.168.0.100. On Linux, deleting a primary address can remove secondary addresses, so reject an existing recovery-subnet address even on the selected LAN. Stop automatic removal if another address appears on that subnet during Linux installation. The app cannot prevent lease renewal or OS routing changes. Adding an alias may temporarily interrupt communications.

Recovery address/filename come from AX3000SE public documentation. Do not transfer if actual address differs or ARP fails. ARP is not proof of model or recovery mode; verify LED and physical label. Recheck MAC, adapter and route immediately before transfer; clearing the ARP cache may require additional authentication. Do not change cabling or USB adapters during authentication. Some USB Ethernet models (including ports not named Ethernet/LAN), special routing, VPN and virtual networks may be unsupported or conservatively rejected on both platforms.

## Forced termination and recovery journal

Use `network-recovery.json` (0600) and `instance.lock` under `~/.smartsafehub-installer/` (0700). Record adapter name/index/MAC, existing IPv4 addresses and prefixes before changes. Prevent concurrent execution under the same account; cross-account concurrency is unsupported. Attempt restoration on normal close and exit events; block exit during network operations, transfer and settling. macOS Cmd+Q/Dock exit may not deliver an exit event depending on Tauri/OS version. During physical tests, always restore explicitly with the app's restore button first. Forced termination does not guarantee immediate restoration.

Forced termination during authorization may leave `authorization-in-flight`, blocking new changes and automatic restoration. This prevents an already started authorization request from executing after the GUI has exited. **Cancel** remaining authorization prompts and manually verify that associated osascript/pkexec and network commands have terminated. With the app closed, inspect the journal, remove only `authorization-in-flight` and restart under the same account to restore. If this cannot be verified, do not resume automated processing. Do not remove `network-recovery.json` manually. If only `network-recovery.tmp` remains after interruption during saving, confirm no changes occurred before removing only the temporary file. Stop automatic restoration and retain the journal if the adapter disconnects, index/name/MAC changes or temporary address prefix changes. Never overwrite existing addresses, gateway or DNS.

If automatic restoration fails, compare existing settings with the journal and confirm only the exact temporary address can be removed. macOS inspection: `networksetup -listallhardwareports`, `ifconfig en5`, `route -n get 192.168.0.1`, `arp -n -i en5 192.168.0.1`. Linux inspection: `ip -j address show`, `ip route get 192.168.0.1 from 192.168.0.100`, `ip neigh show`. en5 is an example. Do not delete other addresses/persistent settings or unconditionally reset DHCP. If the OS already removed the temporary address, use app restoration to clear the journal. If DHCP has not yet assigned a 192.168.1.x address, automatic web verification may fail; after restoration renew DHCP on that interface and verify manually.

## CI and hardware validation

Full CI builds Windows, macOS ARM64 (`macos-15`), Intel (`macos-15-intel`) and Ubuntu 24.04 x64 and runs tests without modifying actual NICs. Quick CI selects native jobs based on changed paths; see [Development](../DEVELOPMENT.md). CI does not upload binaries; use local builds for hardware tests. Do not bypass Gatekeeper/OS security policies.

1. In the default build, verify wired adapter enumeration, authorization cancellation, DHCP/static alias addition and restoration, normal close and recovery after USB disconnection.
2. Obtain spare equipment and OEM recovery methods, then follow [Hardware test procedure](HARDWARE-TEST.md) for actual transfer in the same default build.
3. Final ACK is not completion. Wait 120 seconds, restore networking, check the direct route and neighbor before and after each probe. Verify the actual model/build independently of login HTML with two consistent observations. AX3000SM requires the ROM schema 5 endpoint and both MAC matches; no legacy fallback or manual peer override. AX3000SE retains schema 4/legacy checks.
4. Stop on authorization, address, ARP, route or TFTP errors. Do not automatically retransmit. Keep router power connected.

Successful AX3000SM installation and RESET timer operation on macOS were reported during pre-public development (November 29, 2026). Linux, other combinations and restoration after failure still require verification. References: [macOS ifconfig](https://man.freebsd.org/cgi/man.cgi?query=ifconfig&manpath=macOS+26.7), [macOS arp](https://manp.gs/mac/8/arp), [Linux ip-address](https://man7.org/linux/man-pages/man8/ip-address.8.html), [polkit pkexec](https://man.archlinux.org/man/pkexec.1.en).

## Recovery mode power guidance

All three platforms use link state from existing read-only adapter discovery. Keep LAN directly connected while detecting link loss and recovery; actual power-on and link activation may differ. If automatic detection fails, use the manual countdown. If Web Audio is unavailable, follow the visual completion message. Missing macOS adapters or USB device replacement do not count as power-off.

### macOS recovery revalidation

Before starting TFTP, the installer rechecks the selected Ethernet route and recovery peer. It inspects the numeric ARP table and deletes only a single dynamic entry for the target on the selected interface, using the scope shown by macOS. No authorization is requested for deletion if the entry is absent. Static, proxy, duplicate, or other-interface target entries block recovery. Incomplete entries contain no usable MAC and are not deleted. If a deletion command fails after authorization, a new successful lookup must show that no resolved MAC remains (absent or incomplete); cancellation, unknown authorization outcomes, and lookup errors are not ignored. macOS discovery refreshes the cache only on the first attempt, and subsequent bounded retries recheck the journal, adapter and route without deleting the neighbor again. Final transfer still performs a separate fresh verification. The installer then probes again and verifies the expected MAC before transfer.

ARP deletion and removal of the temporary address reuse the task approval; the macOS dialog appears again only when that approval has ended. The installer never stores a password or runs the GUI as root. Diagnostic exports contain categorical errors rather than raw command output. A native pre-transfer failure explicitly reports that the firmware transfer did not start; once the transfer routine is entered, an error or a zero ACK count does not prove that no firmware data reached the router. The existing safe settling and no-automatic-retransmission behavior remains in place. Hardware validation is still required on each supported platform.

If discovery fails before any firmware transfer, the active journal is kept for an explicit retry. No automatic PC network restoration is triggered by discovery failure alone. Cancel the operation using the PC settings restore button when appropriate. On macOS, LED-confirmed discovery rechecks the same adapter, address ownership and conflicts, and re-adds a missing 192.168.0.100/24 alias at most once. Cancellation, changed adapter, conflicts and unexpected prefixes block recovery. It waits for a direct scoped route before ARP; final transfer checks again without repairing the alias. The TFTP UDP socket is bound to the verified Ethernet interface using IP_BOUND_IF before sending any packet. For AX3000SM macOS plain DHCP, the temporary service mode now changes to manual as described below. Other alias-only paths do not change DHCP, DNS or persistent settings. Use ifconfig to verify the address. Apply rollback, normal exit and transfer cleanup remain unchanged. Diagnostics distinguish no response and native authorization/ARP failures.

### Troubleshooting a U-Boot TFTP listener that is not discovered (macOS)

A serial `Listening for TFTP transfer on 192.168.0.1` line indicates that the bootloader is waiting for a transfer, not that the PC can reach it. Repeated `T` / retry messages are not a transfer success. macOS discovery binds ping to both the selected Ethernet interface and the temporary source IP. It checks up to ten times, with a three-second ping deadline per attempt and a short pause; administrator authorization is separate. On macOS the final peer check uses the same bounded discovery; other platforms retain their existing single final probe. No TFTP request or firmware data is sent during discovery.

If discovery still fails, keep the temporary address active and check the selected interface (replace `en5` with the interface selected in Installer). Run only read-only checks:

```sh
/sbin/ifconfig en5
/sbin/route -n get -ifscope en5 192.168.0.1
/sbin/ping -n -b en5 -S 192.168.0.100 -c 3 -t 5 192.168.0.1
/usr/sbin/arp -n -a
```

The temporary IP must exist and the interface-scoped route must be direct on the selected interface. The unscoped route may differ; SSH Failsafe and normal browser checks still require their existing unscoped route checks. An incomplete ARP entry means no usable MAC has been learned. A ping timeout alone is not proof of missing ARP. Check macOS local network permissions if applicable, and use a direct LAN port, not WAN. Export diagnostics before canceling. Do not manually add a static ARP entry or bypass peer verification. To distinguish a missing wire reply from an OS cache issue, optionally capture ARP traffic with `sudo tcpdump -ni en5 arp` during a retry, then stop with Ctrl-C. The capture is not part of the diagnostic export.

### AX3000SM macOS network lifecycle (1.0.10)

For an unambiguous ordinary DHCP Ethernet service with an empty DHCP Client ID, save the network service name, current network location, selected physical adapter identity and original addresses in journal schema 2. Before changing the service, reject conflicting addresses, multiple IPv4 addresses and unknown/custom DHCP modes. Use `networksetup -setmanual` with the fixed `.101/24` address for the recovery subnet and no usable gateway (`0.0.0.0`); the existing `.100/24` alias remains the source for recovery traffic. Both fixed commands and alias/ARP operations reuse the journal-bound authorization worker where available. Manual IPv4 services retain their existing settings. DNS, IPv6 and other adapters are not directly changed.

After Factory ACK and the full 120-second safety hold, add a journaled `.1.100/24` alias only if needed and perform the existing two-sample schema 5 identity and storage check before restoring the original PC settings. The special pending-journal read-only route is available only inside the native lock-held transaction. The original DHCP mode is restored with `networksetup -setdhcp <service> Empty`; a new lease may take time or be absent. The original lease address itself is not guaranteed. A manually changed service/location/address, ambiguous authorization or failed cleanup retains the journal and blocks a new transfer. Schema 1 alias-only journals are still accepted. No privilege escalation is needed for HTTP verification.

After OEM ACK and safety hold, the AX3000SM macOS transaction hands off only the management connection, revokes transfer authority and leaves the journal active until manual confirmation or explicit cleanup. Confirm the manufacturer boot, and perform a factory reset when the Installer requires it, before PC settings restoration and final completion. A normal app close restores the network, but forced termination requires relaunch/recovery. For a crash during atomic journal update, inspect `network-recovery.json` first; do not delete it. An orphaned `.update` file may be removed only after confirming no pending command and after preserving the authoritative journal.

Physical verification required: ordinary DHCP with no Client ID, manual .0/.1 addresses, service names containing spaces, different adapter/location, authorization cancellation, app exit/disconnect, reattachment and DHCP reallocation. If any custom service configuration cannot be identified, use an isolated manual IPv4 connection instead. Native macOS behavior must be tested before distributing binaries. Windows and Linux networking behavior is unchanged.
