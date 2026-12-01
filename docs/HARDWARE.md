# Hardware verification and release gates

Both models currently have `recovery_verified=false`. Default builds use the recovery address and filename from AX3000SE public documentation, also used as an unverified candidate for AX3000SM. A successful AX3000SM installation and timer operation on macOS were reported during pre-public development (November 29, 2026). Official end-user binaries require repeated installation, failure recovery and validation on other platforms. The previously reported `192.168.1.2` is recorded separately and is not an automatic fallback. See [Recovery](RECOVERY.md).

References:
- https://lists.infradead.org/pipermail/lede-commits/2025-September/026883.html (AX3000SM factory OEM recovery)
- https://openwrt.org/toh/iptime/ax3000se (AX3000SE)
- https://openwrt.org/toh/iptime/a3004t (future multi-stage support)

## Physical verification (each model separately)

- Record model, hardware revision, stock firmware and OEM recovery utility versions.
- Record power and RESET behavior, LED state and LAN port used.
- Confirm PC IP/mask, router IP, TFTP direction, port, filename, WRQ/RRQ and any additional handshake from the OEM utility and manual installation procedure.
- Verify recovery-mode model identification signals and wrong-image prevention.
- Verify read-only discovery with Windows built-in/USB Ethernet, multiple NICs, Wi-Fi and virtual NICs.
- Verify DHCP/static IP, cancellation, process termination and reboot recovery.
- Test valid and damaged images, model mismatch, SHA-256 mismatch, internet loss, TFTP timeout and actual boot failure.
- Confirm the installed product, model and release, and restoration of original PC settings.

Default builds support recovery discovery and actual transfer for AX3000SM/SE. Use spare equipment only during development. Record and pass all required checks before official distribution. See [Hardware test procedure](HARDWARE-TEST.md).
