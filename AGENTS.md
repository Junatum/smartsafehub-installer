# Installer repository instructions

- Tauri 2 + Rust + Preact/TypeScript/Vite. Keep platform-specific networking separate from common engine.
- Windows x64, macOS ARM64/Intel and Linux x64 support. No separate installer required for the development binaries; system WebView prerequisites are explicit. On Unix keep GUI unprivileged, request authorization only for fixed OS network operations, use temporary IPv4 aliases and retain the recovery journal on ambiguous failures.
- Use one default build for AX3000SM/SE installation on supported operating systems; do not add a separate experimental feature or workflow. Require explicit operator confirmation, verified SmartSafeHub installation firmware (or explicitly acknowledged local OEM restore bytes), and recovery session checks before transfer. Source may be published under GPL-3.0-or-later after the asset/history review; do not publish official end-user binaries until physical verification is complete; use spare isolated routers during development. AX3000SM uses the SE recovery profile as an unverified candidate. Keep recovery_verified=false until physical validation.
- Never use Sysupgrade as a Factory image. Stable only for consumer initial installation.
- Do not add arbitrary shell commands, remote web content, or broad IPC permissions. Avoid secrets and token URLs in logs.
- Use Node.js 24.x only for frontend development, tests and builds. Keep `.nvmrc`, `package.json` engines, `.npmrc` engine-strict, CI setup-node and development documentation consistent.
- CI validates builds and tests only; do not upload build artifacts from CI workflows. Use read-only permissions, GitHub-hosted runners, ordinary pull_request events, pinned action commit SHAs, and no secrets in PR jobs. Keep checkout credentials disabled. Never use pull_request_target or workflow_run to execute untrusted PR code.
- No checked-in frontend build output, target, or node_modules. Add regression tests, version changes and CHANGELOG entries for releases.
- SmartSafeHub installation firmware metadata must come from the fixed Hub HTTPS endpoint with TLS validation; never accept arbitrary URLs or hashes from IPC. Verify model, image kind, size, SHA-256 and expiry before use. The current protocol does not require a separate firmware signing key; independent release signing is a separate security improvement.
- Final ACK and public login shell are not proof of firmware version or reboot. Hold the network operation lock during post-ACK settling and restoration; never bypass TLS or follow local redirects. Manual confirmation must be explicitly labeled.
- Recovery power guidance uses selected-adapter link transitions only, never treats missing adapters as power-off, and requires explicit LED confirmation after the countdown. A timer or sound must never authorize automatic firmware transfer.
- After explicit LED acknowledgment, discover the recovery candidate automatically; never automatically transmit firmware. Keep a user-confirmed install action and show MAC only as diagnostics.
- Show overall workflow progress separately from ACK bytes; on ambiguous transfer error retain the operation lock during settling, attempt network restoration, and preserve the journal if restoration fails.

- Keep installer navigation and footer actions visible within the WebView at minimum window size. Scroll long step content and network recovery notices in a shared middle region; reset its scroll position on step changes. Do not solve overflow by increasing the window height alone.
- At the default 1160×720 window size, keep normal installation guidance and required actions compact enough to see without scrolling. Preserve scrolling for long errors, details and small windows; never hide safety confirmations.
- Distinguish real installation and simulation through current-mode text, icons, colors and a button naming the target mode. Simulation must not change real settings; retain mode-switch restrictions during operations or pending restoration.

### Installation automation and diagnostics
- Never bypass SmartSafeHub installation firmware verification, direct LAN and temporary network change consent, recovery LED confirmation or final installation consent. Auto-select only when exactly one adapter is connected.
- Simulation must not invoke real downloads, network changes or firmware transfer. Diagnostic exports contain only allowlisted events and relative times, never tokens, addresses, raw errors or credentials.
- The router installation status API accepts only an exact model and actual firmware release identity match. Never treat a missing response after a mismatch as success. Support manual confirmation for older firmware.

- Manufacturer firmware restoration is a separate explicit native workflow: the operator obtains and chooses the correct recovery-compatible image and acknowledges brick/data-loss risk. Do not fetch OEM firmware or claim authenticity or compatibility checks; enforce transport bounds, selected profile binding, expiry, existing recovery safety gates and manual boot confirmation. Never allow local OEM images in the Hub install path.
