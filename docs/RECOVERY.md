# ipTIME recovery discovery & lab transport (0.1.10)

**Not a consumer release.** Use spare hardware and an isolated, directly connected physical Ethernet adapter on Windows, macOS or Linux. Do not use a production router or a remotely administered PC. Restore prior network journals before testing. The normal CI EXE does not transfer firmware. No hardware result has been recorded yet.

| Model | PC candidate / prefix | Router candidate | TFTP | Gate |
| --- | --- | --- | --- | --- |
| AX3000SE | 192.168.0.100/24 | 192.168.0.1 | UDP 69 WRQ, remote filename `ipTIME_FIRM_WARE`, octet | documented; lab feature only |
| AX3000SM | 192.168.0.100/24 (candidate) | 192.168.0.1 (candidate) | OEM recovery wizard documented; raw WRQ not confirmed; same UDP 69/filename candidate as SE | experimental; lab feature only |

Sources: [OpenWrt AX3000SE](https://openwrt.org/toh/iptime/ax3000se), [AX3000SM factory image commit](https://lists.infradead.org/pipermail/lede-commits/2025-September/026883.html), [Microsoft SendARP](https://learn.microsoft.com/en-us/windows/win32/api/iphlpapi/nf-iphlpapi-sendarp), [Get-NetNeighbor](https://learn.microsoft.com/en-us/powershell/module/nettcpip/get-netneighbor).

The selected Ethernet interface must own the temporary address, be Up, have a matching GUID/MAC/index and active journal from this process, have a preferred (DAD) source address and direct on-link route, and have no other-interface overlapping route. For each discovery attempt, the backend checks the selected peer's neighbor entry, refuses permanent entries, removes at most that single dynamic cached entry, calls SendARP with the explicit source address, and checks the selected interface's Reachable neighbor and MAC. Up to five attempts are made. This does not send WRQ/RRQ or claim that a responding IP is a bootloader; ordinary firmware may answer ARP as well. No automatic model detection, no OUI inference, no automatic address fallbacks. A different bootloader IP requires source/profile changes after physical verification. Legacy `192.168.1.2` journals are restore-only.

## Build and verify

Prerequisites: Hub 1.4.213 SHA-256 patch deployed, Windows 10/11, Rust, Node.js 24.x, MSVC and WebView2. First run:

```powershell
npm install
npm test
cargo test -p installer-engine
npm run build:windows
```

Normal executable allows discovery only. For an explicit local lab build after reviewing the protocol and using a spare AX3000SM or AX3000SE:

```powershell
npm run build:windows -- --features lab-transfer
```

Output path is the same as the normal build. Do not publish the lab EXE; rebuild without the feature before sharing any binary. The `lab-transfer` feature must not be added to the normal CI build. The native IPC checks both the model and the build feature; editing UI alone cannot enable transfer. AX3000SM is enabled only with this feature, using the unverified SE candidate profile; no physical verification is claimed.

## Lab sequence

1. Back up the existing router configuration and PC network information. Prepare the validated firmware while online. The Hub's metadata expires after at most 900 seconds, so restore the adapter and redownload if expired before transfer.
2. Disconnect WAN and other devices from the spare router; directly connect the selected PC Ethernet adapter to a router LAN port. Disconnect conflicting networks. Confirm the actual model on its label.
3. Apply the temporary IP in the wizard; for documented AX3000SE recovery, hold RESET while powering on and continue for more than 10 seconds until the CPU LED stops blinking. Release and search for the recovery candidate. If the address does not respond, do not try a different address or flash blindly. Record observed behavior. For AX3000SM, consult the OEM procedure and compare OEM wizard traffic if possible before testing raw TFTP; stop if the observed protocol differs.
4. Record observed candidate MAC and compare the physical device, LED and wiring. A MAC is not reliable model identification. Only the lab build permits explicit transfer confirmation for AX3000SM/SE. The SM operator must also acknowledge the unverified protocol.
5. Native code rechecks the current session, interface, route, MAC and firmware model/expiry before sending. It consumes the verified image from RAM. The socket binds to 192.168.0.100, sends WRQ for `ipTIME_FIRM_WARE` to 192.168.0.1:69, and requires ACK 0 followed by per-block ACKs from the selected TID. No arbitrary filenames, URL, or bytes supplied by the UI. Bounded retransmission per packet; no automatic full-image retry; overall transfer deadline approximately ten minutes (checked between blocks). Progress is acknowledged bytes and may reach 100% before a required final empty block is acknowledged.
6. While transferring, do not interrupt power, RESET, cabling or network settings. Normal window close is rejected while the network operation lock is held. A forced shutdown or device disconnect cannot be prevented. Failure is ambiguous: the device may have received some or all bytes. Do not power cycle or automatically retry; observe the device and follow its recovery procedure. A final ACK is NOT verification of the flash or a successful reboot. On successful final ACK, v0.1.6 and later wait 120 seconds, restores the original PC configuration, then checks the public web shell on the isolated wired connection. A failed transfer still requires operator observation before manual restore. See [HARDWARE-TEST.md](HARDWARE-TEST.md) for manual model/version verification and failure handling.

No Windows firewall changes are made. A local firewall or OEM protocol variant may prevent discovery or transfer. Do not disable the firewall globally. Record the actual errors and use narrowly scoped rules only if needed after validation.

## Verification checklist

- [ ] Normal build rejects actual transfer on both models; lab AX3000SE accepts the documented profile and lab AX3000SM accepts the experimental candidate, both with manual confirmation; unsupported models reject.
- [ ] Physical recovery LED, source/target IP, port, WRQ filename, response TID, model recognition and exact Factory file verified separately for each model/revision.
- [ ] No response, wrong adapter, cable unplugged, duplicate IP, changed MAC, wrong route, previous-session journal, static neighbor, expired image, wrong model and invalid hash all tested.
- [ ] Windows DHCP and static alias preservation, restoration of legacy journal, UAC and firewall behavior.
- [ ] TFTP ACK 0, error packet, lost ACK, wrong TID, exact-block empty terminator, timeout, interruption and final ACK without successful boot.
- [ ] Successful post-flash boot and product/model/version verification; no public build before actual hardware validation.

macOS/Linux use the same guarded AX3000SM/SE lab profiles; see [PLATFORMS.md](PLATFORMS.md) for permissions, scoped ARP, and OS-specific recovery.
