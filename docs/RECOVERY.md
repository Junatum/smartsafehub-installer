# ipTIME recovery discovery & firmware transport

**Not a consumer release.** Use spare hardware and an isolated, directly connected physical Ethernet adapter on Windows, macOS or Linux. Do not use a production router or a remotely administered PC. Restore prior network journals before testing. The default executable supports transfer for both supported models after explicit confirmation. Do not publish official end-user binaries before hardware validation. One successful AX3000SM installation on macOS (0.1.12, 2026-11-29) and successful RESET countdown were reported by the operator; repeatability, cleanup and other platforms remain to be validated.

| Model | PC candidate / prefix | Router candidate | TFTP | Protocol validation |
| --- | --- | --- | --- | --- |
| AX3000SE | 192.168.0.100/24 | 192.168.0.1 | UDP 69 WRQ, remote filename `ipTIME_FIRM_WARE`, octet | documented; physical validation pending |
| AX3000SM | 192.168.0.100/24 (candidate) | 192.168.0.1 (candidate) | OEM recovery wizard documented; same UDP 69/filename candidate as SE; one reported successful transfer | one reported macOS success; repeatability and other platforms pending |

Sources: [OpenWrt AX3000SE](https://openwrt.org/toh/iptime/ax3000se), [AX3000SM factory image commit](https://lists.infradead.org/pipermail/lede-commits/2025-September/026883.html), [Microsoft SendARP](https://learn.microsoft.com/en-us/windows/win32/api/iphlpapi/nf-iphlpapi-sendarp), [Get-NetNeighbor](https://learn.microsoft.com/en-us/powershell/module/nettcpip/get-netneighbor).

The selected Ethernet interface must own the temporary address, be Up, have a matching GUID/MAC/index and active journal from this process, have a preferred (DAD) source address and direct on-link route, and have no other-interface overlapping route. For each discovery attempt, the backend checks the selected peer's neighbor entry, refuses permanent entries, removes at most that single dynamic cached entry, calls SendARP with the explicit source address, and checks the selected interface's Reachable neighbor and MAC. Up to five attempts are made. This does not send WRQ/RRQ or claim that a responding IP is a bootloader; ordinary firmware may answer ARP as well. No automatic model detection, no OUI inference, no automatic address fallbacks. A different bootloader IP requires source/profile changes after physical verification. Legacy `192.168.1.2` journals are restore-only.

## Build and verify

Prerequisites: Initial-install API introduced in Hub 1.4.213 deployed, Windows 10/11, Rust, Node.js 24.x, MSVC and WebView2. First run:

```powershell
npm ci
npm test
cargo test --locked -p installer-engine
npm run build:windows
```

The default build supports both models; no second build is needed. On macOS and Linux use the corresponding build command in [PLATFORMS.md](PLATFORMS.md). The native IPC checks the supported OS, model, explicit confirmation, recovery session and verified firmware. AX3000SM uses the existing SE candidate profile; the reported macOS success does not establish universal compatibility. Official end-user binaries require hardware validation.

## Hardware verification sequence

1. Back up the existing router configuration and PC network information. Prepare the validated firmware while online. The Hub's metadata expires after at most 900 seconds, so restore the adapter and redownload if expired before transfer.
2. Disconnect WAN and other devices from the spare router; directly connect the selected PC Ethernet adapter to a router LAN port. Disconnect conflicting networks. Confirm the actual model on its label.
3. Apply the temporary IP in the wizard; for documented AX3000SE recovery, hold RESET while powering on and continue for more than 10 seconds until the CPU LED stops blinking. The power detection guide starts automatically after the temporary IP is applied; keep the direct LAN cable attached and power off. After the stable link-down prompt, hold RESET and reconnect power. Stable link-up starts the ten-second countdown; a two-note completion sound plays only after the full interval, if audio is available. The countdown is a conservative guide, not a power sensor or bootloader proof. If link-up is delayed until RESET release or a transition is not observed within 60 seconds, use the manual countdown after confirming power is connected. Check the model-specific CPU LED state before releasing RESET, then acknowledge the LED state in the UI; recovery candidate discovery starts automatically, once per confirmation. If the address does not respond, do not try a different address or flash blindly. Record observed behavior. For AX3000SM, consult the OEM procedure and compare OEM wizard traffic if possible before testing raw TFTP; stop if the observed protocol differs.
4. The candidate MAC is available under connection details; compare the physical device, LED and wiring. A MAC is not reliable model identification. The default build permits explicit transfer confirmation for AX3000SM/SE. Both models require explicit operator confirmation of model, CPU LED, direct LAN connection, backup and installation risk. Release still requires physical validation.
5. Native code rechecks the current session, interface, route, MAC and firmware model/expiry before sending. It consumes the verified image from RAM. The socket binds to 192.168.0.100, sends WRQ for `ipTIME_FIRM_WARE` to 192.168.0.1:69, and requires ACK 0 followed by per-block ACKs from the selected TID. No arbitrary filenames, URL, or bytes supplied by the UI. Bounded retransmission per packet; no automatic full-image retry; overall transfer deadline approximately ten minutes (checked between blocks). The overall workflow bar allocates 0–60% to acknowledged bytes, 60–80% to settling, 80–90% to verified PC network restoration and 90–99% to web checks. It is not a measurement of flash write progress; only an automatically observed shell reaches 100%, and manual model/version confirmation remains required.
6. While transferring, do not interrupt power, RESET, cabling or network settings. Normal window close is rejected while the network operation lock is held. A forced shutdown or device disconnect cannot be prevented. Failure is ambiguous: the device may have received some or all bytes. Do not power cycle or automatically retry; observe the device and follow its recovery procedure. A final ACK is NOT verification of the flash or a successful reboot. On successful final ACK, v0.1.6 and later wait 120 seconds, restores the original PC configuration, then checks the public web shell on the isolated wired connection. On TFTP errors, hold the same operation lock and wait the conservative 120 seconds before attempting PC restoration; never retry the entire image automatically. A failed preflight restores immediately when the current session is validated. Failed automatic discovery retains the temporary IP for explicit retry or cancellation. Restore failure retains the journal and offers a manual retry. Keep power connected and inspect the device even after PC restoration. See [HARDWARE-TEST.md](HARDWARE-TEST.md) for manual model/version verification and failure handling.

No Windows firewall changes are made. A local firewall or OEM protocol variant may prevent discovery or transfer. Do not disable the firewall globally. Record the actual errors and use narrowly scoped rules only if needed after validation.

## Verification checklist

- [ ] Default build supports the documented AX3000SE profile and unverified AX3000SM candidate, both with manual confirmation; unsupported models reject.
- [ ] Physical recovery LED, source/target IP, port, WRQ filename, response TID, model recognition and exact Factory file verified separately for each model/revision.
- [ ] No response, wrong adapter, cable unplugged, duplicate IP, changed MAC, wrong route, previous-session journal, static neighbor, expired image, wrong model and invalid hash all tested.
- [ ] Windows DHCP and static alias preservation, restoration of legacy journal, UAC and firewall behavior.
- [ ] TFTP ACK 0, error packet, lost ACK, wrong TID, exact-block empty terminator, timeout, interruption and final ACK without successful boot.
- [ ] Successful post-flash boot and product/model/version verification; no official end-user binary release before actual hardware validation.

macOS/Linux use the same guarded AX3000SM/SE recovery profiles; see [PLATFORMS.md](PLATFORMS.md) for permissions, scoped ARP, and OS-specific recovery.

## Link detection details

The wizard reuses the read-only `list_adapters` IPC on Windows, macOS and Linux. It polls serially with a 500 ms delay after each query, compares the originally selected index/GUID/MAC, requires down observations spanning at least 1 s followed by up observations spanning at least 500 ms, and uses the WebView monotonic `performance.now()` clock for the 10 s countdown. Actual polling latency depends on the OS. Unknown or missing adapters and failed queries do not count as link-down. The 60 s limit applies independently to waiting for each transition. No sound plays at the start or each second; The existing temporary-IP apply (or simulation navigation) gesture primes local Web Audio for completion, with visual fallback when unavailable. Restart discards previous observations and immediately starts a new detection cycle; network restoration or leaving the screen cancels pending UI monitoring. The countdown and LED acknowledgment do not replace backend checks or start TFTP automatically.

## Post-boot website confirmation

After restoring the PC network, the installer automatically probes the fixed LuCI and root HTTP URLs, without following redirects, using the selected Ethernet source and original recovery MAC. Two consecutive shell observations are required. If DHCP is delayed or the first window expires, use the website-only recheck button after network restoration; it performs two fresh guarded checks and never sends firmware or changes IP settings. A different MAC, HTTPS-only response, or unsuitable original static IP may require manual confirmation. The result and completion screens offer a default-browser shortcut to the fixed `http://192.168.1.1/` address. When the public shell has not been confirmed, the manual shortcut checks the selected adapter, direct non-overlapping route and responding neighbor without requiring the recovery MAC or known shell. Opening the address is not installation verification; confirm the actual SmartSafeHub screen, model and version. If the route is unsafe or unavailable, opening is blocked. Keep WAN disconnected until the final screen; then connect the internet cable to WAN and keep the PC on LAN. The installer does not claim WAN link or internet connectivity.

### TFTP failure diagnostics

A WRQ or outstanding DATA block has at most eight send attempts with a two-second attempt budget and a 600-second overall transfer deadline. Duplicate/stale ACKs do not trigger immediate resends; after ACK 0 the peer transfer ID is pinned. Whole-image retransmission is never automatic. The opt-in JSON `report.tftp` records the final summary before the 120-second safety wait: exact ACK bytes, last acknowledged block, failed block (0 means WRQ), retry/timeout counts, elapsed time, numeric peer error code and allowlisted socket error category. A missing final empty DATA ACK can leave all bytes acknowledged without confirming TFTP completion. Neither bytes nor a final ACK prove flash completion. Compare the report with the UART trace and keep power connected until device state is understood. A summary is absent when transfer has not reached the TFTP engine or is still in progress.
