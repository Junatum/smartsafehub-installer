# Official binary release readiness

For 1.2.0, the public compatibility scope is AX3000SM, and AX3000Q and AX3000SE on Windows and macOS. See [release instructions](RELEASE.md) for the packaging and publishing procedure. This checklist remains a release gate; CI still does not publish or upload binaries. Historical test notes below describe earlier development, not additional confirmed public support.

- [ ] Verify all advertised router recovery profiles physically (including unsuccessful transfer and network restoration) on the supported OS/architecture combinations; keep `recovery_verified=false` until validation.
- [ ] Publish a Stable AX3000Q release on the Hub and complete one installation and restoration of that exact release with the final signed Installer on each platform passed to `--approve` for both models.
- [ ] Complete the same check on a physical AX3000SE, starting with its bootloader product code and storage layout. See [AX3000Q and AX3000SE](AX3000Q.md#ax3000se).
- [ ] Run Full CI for the exact release commit and review results.
- [ ] Complete dependency and asset audit and preserve the corresponding source, required notices and scripts for the exact binaries.
- [ ] Confirm the Hub download API controls and verify firmware integrity policy. HTTPS and SHA-256 are not an independent publisher signature; evaluate a separately trusted signed manifest before production.
- [ ] Provision Windows code-signing and Apple Developer ID credentials in an isolated trusted release environment. Never expose credentials to PR or ordinary CI jobs. Do not use test/self-signed certificates as official signing identities.
- [ ] Sign the final Windows executable using SignTool or the approved signing provider with SHA-256 and trusted timestamp; verify with `signtool verify /pa /v <exe>`.
- [ ] For macOS, use the explicit DMG release build, sign with Developer ID, notarize and staple where supported; verify Gatekeeper on a clean Mac.
- [ ] For any future Linux distribution, publish the signed release manifest/checksums with a documented trusted public verification key. Publish SHA-256 for final artifacts after signing/notarization, not before.
- [ ] Document supported models/OS, version, source tag/commit, recovery and reporting instructions; keep Developer Preview warning until physical and release validation completes.

No certificate, signing private key, release asset, or production signing workflow is introduced here. Public source visibility and official binary release remain independent.

### AX3000SM automatic restore release candidate

The reported 2026-11-30 AX3000SM/macOS physical restoration succeeded with a manual `192.168.1.101/24` PC address plus the installer's temporary alias. The operator switched back to DHCP to inspect the OEM management page. This does not establish DHCP-only success or validate other OS/model combinations. The new candidate prefers automatic RAM entry on a restore-enabled ROM; manual WPS remains available and U-Boot RESET/TFTP still requires physical action and explicit consent. LuCI r8 exposes a read-only, LAN1-gated public-key bootstrap endpoint on matching Pilot ROMs; the Installer fetches the key automatically before sending the password exclusively over pinned SSH. No web login or key copy is needed. The operator must directly cable the PC to LAN1 and disconnect other networks; the HTTP bootstrap is not cryptographically authenticated and cannot exclude an inline adversary. Missing route, neighbor, port or key evidence stops automatic recovery; manual WPS remains available. OEM page navigation checks the selected direct LAN route to `192.168.0.1`; it does not prove OEM identity or modify static/DHCP configuration. Repeat only the changed cancellation and DHCP restore paths on spare hardware before release. Both general recovery verification flags remain false.

Review the [Installer legal disclosure and release prerequisites](LEGAL-RELEASE.md) before distributing an end-user binary. Local notices alone do not complete the corresponding-source, license, hardware-revision or privacy obligations.
