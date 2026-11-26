# Installer repository instructions

- Tauri 2 + Rust + Preact/TypeScript/Vite. Keep platform-specific networking separate from common engine.
- Windows x64, macOS ARM64/Intel and Linux x64 lab support. No separate installer required for the development binaries; system WebView prerequisites are explicit. On Unix keep GUI unprivileged, request authorization only for fixed OS network operations, use temporary IPv4 aliases and retain the recovery journal on ambiguous failures.
- Never enable actual firmware transfer in normal builds until physical verification and model/firmware trust checks are implemented. The explicitly compiled `lab-transfer` feature permits isolated, operator-confirmed AX3000SM/SE testing only; never publish this build or use it with an in-service router. AX3000SM uses the SE recovery profile as an experimental candidate, not a verified protocol. Keep recovery_verified=false until physical validation.
- Never use Sysupgrade as a Factory image. Stable only for consumer initial installation.
- Do not add arbitrary shell commands, remote web content, or broad IPC permissions. Avoid secrets and token URLs in logs.
- Use Node.js 24.x only for frontend development, tests and builds. Keep `.nvmrc`, `package.json` engines, `.npmrc` engine-strict, CI setup-node and development documentation consistent.
- CI validates builds and tests only; do not upload build artifacts from normal or lab workflows.
- No checked-in frontend build output, target, or node_modules. Add regression tests, version changes and CHANGELOG entries for releases.
- Firmware metadata must come from the fixed Hub HTTPS endpoint with TLS validation; never accept arbitrary URLs or hashes from IPC. Verify model, image kind, size, SHA-256 and expiry before use. No separate firmware signing key is required.
- Final ACK and public login shell are not proof of firmware version or reboot. Hold the network operation lock during post-ACK settling and restoration; never bypass TLS or follow local redirects. Manual confirmation must be explicitly labeled.
