# Installer repository instructions

- Tauri 2 + Rust + Preact/TypeScript/Vite. Keep platform-specific networking separate from common engine.
- Windows x64, macOS ARM64/Intel and Linux x64 support. No separate installer required for the development binaries; system WebView prerequisites are explicit. On Unix keep GUI unprivileged, request authorization only for fixed OS network operations, use temporary IPv4 aliases and retain the recovery journal on ambiguous failures.
- Use one default build for AX3000SM/SE installation on supported operating systems; do not add a separate experimental feature or workflow. Require explicit operator confirmation, validated firmware, and recovery session checks before transfer. Do not publicly distribute until physical verification is complete; use spare isolated routers during development. AX3000SM uses the SE recovery profile as an unverified candidate. Keep recovery_verified=false until physical validation.
- Never use Sysupgrade as a Factory image. Stable only for consumer initial installation.
- Do not add arbitrary shell commands, remote web content, or broad IPC permissions. Avoid secrets and token URLs in logs.
- Use Node.js 24.x only for frontend development, tests and builds. Keep `.nvmrc`, `package.json` engines, `.npmrc` engine-strict, CI setup-node and development documentation consistent.
- CI validates builds and tests only; do not upload build artifacts from CI workflows.
- No checked-in frontend build output, target, or node_modules. Add regression tests, version changes and CHANGELOG entries for releases.
- Firmware metadata must come from the fixed Hub HTTPS endpoint with TLS validation; never accept arbitrary URLs or hashes from IPC. Verify model, image kind, size, SHA-256 and expiry before use. No separate firmware signing key is required.
- Final ACK and public login shell are not proof of firmware version or reboot. Hold the network operation lock during post-ACK settling and restoration; never bypass TLS or follow local redirects. Manual confirmation must be explicitly labeled.
- Recovery power guidance uses selected-adapter link transitions only, never treats missing adapters as power-off, and requires explicit LED confirmation after the countdown. A timer or sound must never authorize automatic firmware transfer.
- After explicit LED acknowledgment, discover the recovery candidate automatically; never automatically transmit firmware. Keep a user-confirmed install action and show MAC only as diagnostics.
- Show overall workflow progress separately from ACK bytes; on ambiguous transfer error retain the operation lock during settling, attempt network restoration, and preserve the journal if restoration fails.

- Keep installer navigation and footer actions visible within the WebView at minimum window size. Scroll long step content and network recovery notices in a shared middle region; reset its scroll position on step changes. Do not solve overflow by increasing the window height alone.

- 기본 창(1160×720)에서는 정상 설치 단계의 주요 안내와 필수 조작을 스크롤 없이 볼 수 있도록 컴팩트하게 배치한다. 긴 오류, 상세 정보, 작은 창에서는 스크롤을 유지하고 안전 확인을 숨기지 않는다.

- 실제 설치와 시뮬레이션은 현재 모드 문구, 아이콘, 색상 및 전환 대상이 명시된 버튼으로 구분한다. 시뮬레이션은 실제 설정 변경을 수행하지 않으며 진행 중 또는 네트워크 복원 대기 중 모드 전환 제한을 유지한다.
