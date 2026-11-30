# Installer repository instructions

- Tauri 2 + Rust + Preact/TypeScript/Vite. Keep platform-specific networking separate from common engine.
- Windows x64, macOS ARM64/Intel and Linux x64 support. No separate installer required for the development binaries; system WebView prerequisites are explicit. On Unix keep GUI unprivileged, request authorization only for fixed OS network operations, use temporary IPv4 aliases and retain the recovery journal on ambiguous failures.
- Use one default build for AX3000SM/SE installation on supported operating systems; do not add a separate experimental feature or workflow. Require explicit operator confirmation, validated firmware, and recovery session checks before transfer. Source may be published under GPL-3.0-or-later after the asset/history review; do not publish official end-user binaries until physical verification is complete; use spare isolated routers during development. AX3000SM uses the SE recovery profile as an unverified candidate. Keep recovery_verified=false until physical validation.
- Never use Sysupgrade as a Factory image. Stable only for consumer initial installation.
- Do not add arbitrary shell commands, remote web content, or broad IPC permissions. Avoid secrets and token URLs in logs.
- Use Node.js 24.x only for frontend development, tests and builds. Keep `.nvmrc`, `package.json` engines, `.npmrc` engine-strict, CI setup-node and development documentation consistent.
- CI validates builds and tests only; do not upload build artifacts from CI workflows. Use read-only permissions, GitHub-hosted runners, ordinary pull_request events, pinned action commit SHAs, and no secrets in PR jobs. Keep checkout credentials disabled. Never use pull_request_target or workflow_run to execute untrusted PR code.
- No checked-in frontend build output, target, or node_modules. Add regression tests, version changes and CHANGELOG entries for releases.
- Firmware metadata must come from the fixed Hub HTTPS endpoint with TLS validation; never accept arbitrary URLs or hashes from IPC. Verify model, image kind, size, SHA-256 and expiry before use. No separate firmware signing key is required.
- Final ACK and public login shell are not proof of firmware version or reboot. Hold the network operation lock during post-ACK settling and restoration; never bypass TLS or follow local redirects. Manual confirmation must be explicitly labeled.
- Recovery power guidance uses selected-adapter link transitions only, never treats missing adapters as power-off, and requires explicit LED confirmation after the countdown. A timer or sound must never authorize automatic firmware transfer.
- After explicit LED acknowledgment, discover the recovery candidate automatically; never automatically transmit firmware. Keep a user-confirmed install action and show MAC only as diagnostics.
- Show overall workflow progress separately from ACK bytes; on ambiguous transfer error retain the operation lock during settling, attempt network restoration, and preserve the journal if restoration fails.

- Keep installer navigation and footer actions visible within the WebView at minimum window size. Scroll long step content and network recovery notices in a shared middle region; reset its scroll position on step changes. Do not solve overflow by increasing the window height alone.

- 기본 창(1160×720)에서는 정상 설치 단계의 주요 안내와 필수 조작을 스크롤 없이 볼 수 있도록 컴팩트하게 배치한다. 긴 오류, 상세 정보, 작은 창에서는 스크롤을 유지하고 안전 확인을 숨기지 않는다.

- 실제 설치와 시뮬레이션은 현재 모드 문구, 아이콘, 색상 및 전환 대상이 명시된 버튼으로 구분한다. 시뮬레이션은 실제 설정 변경을 수행하지 않으며 진행 중 또는 네트워크 복원 대기 중 모드 전환 제한을 유지한다.

### 설치 자동화 및 진단
- 실제 설치의 펌웨어 검증, LAN 직결 및 임시 네트워크 변경 동의, 복구 LED 확인, 마지막 설치 동의를 생략하지 않는다. 연결된 어댑터가 하나일 때만 자동 선택한다.
- 시뮬레이션은 실제 다운로드, 네트워크 변경, 펌웨어 전송을 호출하지 않는다. 진단 내보내기는 허용된 이벤트와 상대 시간만 포함하고 토큰, 주소, 원문 오류 및 자격 증명을 저장하지 않는다.
- 공유기 설치 상태 API는 모델 및 실제 펌웨어 릴리스의 정확한 일치만 인정한다. 불일치 후 응답 누락을 성공으로 처리하지 않는다. 이전 펌웨어는 직접 확인을 지원한다.
