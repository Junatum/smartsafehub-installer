# Official binary release readiness

The source is a Developer Preview. This document is a release gate, not a release workflow; CI still does not publish or upload binaries.

- [ ] Verify all supported router recovery profiles physically (including unsuccessful transfer and network restoration) on the supported OS/architecture combinations; keep `recovery_verified=false` until validation.
- [ ] Run Full CI for the exact release commit and review results.
- [ ] Complete dependency and asset audit and preserve the corresponding source, required notices and scripts for the exact binaries.
- [ ] Confirm the Hub download API controls and verify firmware integrity policy. HTTPS and SHA-256 are not an independent publisher signature; evaluate a separately trusted signed manifest before production.
- [ ] Provision Windows code-signing and Apple Developer ID credentials in an isolated trusted release environment. Never expose credentials to PR or ordinary CI jobs. Do not use test/self-signed certificates as official signing identities.
- [ ] Sign the final Windows executable using SignTool or the approved signing provider with SHA-256 and trusted timestamp; verify with `signtool verify /pa /v <exe>`.
- [ ] For macOS, define an official distributable app/package (current no-bundle build alone is not a finalized distribution format), sign with Developer ID, notarize and staple where supported; verify Gatekeeper on a clean Mac.
- [ ] For Linux, publish the signed release manifest/checksums with a documented trusted public verification key. Publish SHA-256 for final artifacts after signing/notarization, not before.
- [ ] Document supported models/OS, version, source tag/commit, recovery and reporting instructions; keep Developer Preview warning until physical and release validation completes.

No certificate, signing private key, release asset, or production signing workflow is introduced here. Public source visibility and official binary release remain independent.
