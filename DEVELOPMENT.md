# Development

## Development toolchain

Node.js 24.x, npm 및 Rust stable을 사용한다. nvm 사용 시 `nvm install`, `nvm use`로 `.nvmrc`를 적용하고 `node -v`로 확인한다. CI는 `.nvmrc`를 읽는다. npm은 `engine-strict=true`와 `engines.node`로 다른 Node.js 메이저 버전에서의 의존성 설치를 거부한다. Node.js 24의 기본 TypeScript 타입 제거 기능을 사용하므로 `npm test`에 실험적 플래그가 필요하지 않다.

## CI 실행 정책 (0.1.26)

- Quick CI: `develop`, `main`, `production` 브랜치 push 및 모든 PR에서 실행한다. 다른 작업 브랜치는 PR을 열면 검증되며, PR이 없는 경우에는 Actions에서 수동 실행할 수 있다. 통합 브랜치 간 PR은 merge 결과를 별도로 검사할 수 있다.
- Full CI: 모든 태그 push 또는 Actions → Installer CI → Run workflow에서 `full`을 선택(기본값)하면 실행한다. `full`을 해제하면 Quick CI만 실행한다. 배포 전에는 동일한 커밋에서 Full CI가 성공해야 한다.
- Quick CI는 Ubuntu에서 Node 테스트 및 공통 Rust 엔진 테스트, 프론트엔드 타입 검사/빌드를 수행한다. Windows의 PowerShell 네트워크 모의 테스트는 모든 실행에서 유지한다.
- Full CI는 공통 테스트 통과 후 Windows x64, macOS ARM64/Intel, Ubuntu x64의 기본 Release 빌드와 네이티브 Rust 테스트를 실행한다. 프론트엔드는 Tauri 빌드 훅으로 플랫폼별 한 번만 빌드하고 생성된 dist를 네이티브 테스트에 재사용한다. Windows Release UAC 매니페스트 검증을 유지한다.
- PR 이외의 실행에서는 npm 다운로드 캐시를 사용하고, Rust 의존성 컴파일 캐시는 PR에서도 복원하되 저장은 PR 이외의 실행에서만 수행한다. `npm ci`와 `cargo test --locked`를 사용하여 잠금 파일을 준수한다. 누적 변경 범위를 검사하는 동일 PR의 오래된 CI만 취소한다. 직접 push는 각 push의 이전 SHA를 기준으로 검사하므로 검증 누락 방지를 위해 실행별 독립 그룹을 사용한다. 수동 실행과 태그 검증도 취소하지 않는다. 배포용 결과물은 업로드하지 않는다.
- 자동 네이티브 검증: Windows PowerShell 백엔드는 Windows, Unix 네트워크 모듈은 macOS ARM64/Linux, 공통 Rust/Tauri 및 의존성 설정은 Windows/macOS ARM64/Linux를 검사한다. Windows UAC 또는 공유 네이티브 빌드 설정 변경은 Windows Release와 UAC 검사도 실행한다. CI 정책 변경 및 변경 범위 확인 실패 시 Intel을 포함한 전체 Release 검증을 실행한다. 알려진 프론트엔드/문서/Node 테스트 변경은 Quick CI로 처리한다(단 CI 정책 테스트 제외). 변경 범위는 push의 이전 커밋 또는 PR의 base와 실제 checkout 결과를 비교하며 이름 변경 시 양쪽 경로를 검사한다.
- 수동 `full=false`는 명시적으로 Quick CI만 실행한다. 자동 선택이 모든 플랫폼의 Release 호환성을 보장하지 않으므로 배포 전에는 반드시 동일 커밋의 Full CI를 실행한다. 실물 검증은 기존 지침대로 별도로 수행한다.

CSS 수치·클래스·배치 순서 검사는 일반 Node 테스트에서 제거한다. 선택 레이아웃 QA와 실제 설치 동의, 모드 전환 제한, 펌웨어 검증은 유지한다. Hub fixture 및 HTTP 요청 계약은 실제 Rust 엔진에서 검사한다.

- CI 정책 테스트는 임시 Git 저장소에서 실제 플래너 CLI와 `GITHUB_OUTPUT`을 검사한다. PR 누적 변경, 직접 push의 증분 변경, 잘못된 SHA/이벤트 및 수동/태그 전체 검증을 포함한다.
- 설치 안전 테스트는 UI 이벤트 핸들러와 버튼이 공유하는 상태 가드 및 자동 준비 함수를 직접 실행한다. 자동 준비 중복 호출, 시뮬레이션, LED 및 최종 동의, 유효한 펌웨어, 임시 IP 및 모드 전환 제한을 검증한다.
- 네이티브 테스트는 복구 대상 MAC과 세션 확인, 실패 알림 및 복원 순서, 복원 실패 시 원래 오류 유지, 설치 ID 불일치 보존, 진단 이벤트의 제한과 개인정보 필드 거부를 실제 함수로 검사한다. IPC 연결, 잠금 범위, 고정 URL 및 사용자 경고 등 통합 계약의 소스 검사도 유지한다.
- 모든 신규 테스트는 기존 `npm test`, `cargo test --locked` 경로에서 실행한다. 추가 Runner, 브라우저 설치, 외부 서비스 요청이나 실제 NIC 변경은 필요하지 않다.

## 공개 저장소 운영 및 CI 보안

- 소스는 GPL-3.0-or-later Developer Preview이며, 공식 일반 사용자용 실행 파일의 배포는 실물 검증 완료 후 별도로 결정한다. 모델의 `recovery_verified` 상태는 공개 여부와 무관하다.
- CI는 `contents: read`, GitHub-hosted runner, `pull_request` 이벤트를 사용한다. checkout의 `persist-credentials: false`를 모든 Job에 적용하고, 외부 Action은 공식 저장소에서 확인한 전체 커밋 SHA로 고정한다. Rust stable은 runner의 `rustup`으로 직접 설치한다. SHA 고정은 Action 코드에 대한 것이며 Rust/Node 툴체인까지 완전하게 재현 가능한 빌드를 보장하지는 않는다.
- PR에는 npm 다운로드 캐시를 사용하지 않고 Rust 캐시는 복원 전용으로 사용한다. 캐시에 비밀 정보나 서명키를 저장하지 않는다. 빌드 스크립트 이름은 환경변수로 전달하고 허용 목록으로 검증한다. `pull_request_target`, `workflow_run`을 통해 외부 PR 코드를 실행하거나 비밀 정보를 전달하지 않는다.
- Action 업데이트는 공식 릴리스와 커밋을 확인하고 SHA 및 버전 주석을 함께 변경한다. 추가 자동 스케줄/Runner는 사용하지 않는다.
- 공개 전 운영 체크리스트는 [PUBLIC-REPOSITORY.md](docs/PUBLIC-REPOSITORY.md)를 참고한다. GitHub 저장소 설정은 소스 변경만으로 적용되지 않는다.

## Architecture

- `src/`: Preact UI, `model.ts`의 순수 상태 전이, 브라우저 시뮬레이션.
- `engine/`: OS 중립 Rust 크레이트, ipTIME 모델 카탈로그 및 TFTP WRQ, HTTPS 다운로드, SHA-256 검증.
- `src-tauri/`: 로컬 IPC, OS별 플랫폼 계층. Windows는 고정된 PowerShell/netsh 명령으로 조회 및 제한된 DHCP/고정 IP 트랜잭션을 수행. macOS/Linux는 unix_network 모듈에서 보조 주소, 필요 시 시스템 인증 및 scoped ARP를 처리한다.
- `tests/`: Node 테스트. 엔진과 플랫폼 모듈의 Rust 단위 테스트는 소스에 포함.

## Milestones

1. **0.1.0**: 기반 프로젝트, UI, 읽기 전용 조회, TFTP 단위 엔진, Windows CI.
2. **0.1.1 (부분 구현)** Windows 네트워크 트랜잭션: 안정적인 인터페이스 GUID/LUID 확인, 관리자 권한 요청, 기존 DHCP/IPv4/경로/DNS 상태 저장, 복구 저널 및 강제종료 후 복원. 다른 어댑터는 수정 금지. DHCP/고정 IP 각각 실물/VM 검증. 사용자 지정 복구 프로필 허용 금지. 현재 일반 DHCP에 한정, 관리자 수동 실행, ActiveStore 테스트 IP, 종료 및 다음 실행 복구를 구현. 0.1.2에서 일반 고정 IP의 ActiveStore 보조 주소 방식과 release EXE 시작 시 UAC 매니페스트를 추가. 기존 schema 1 DHCP 기록과 호환. 실제 Windows 검증은 후속 작업. [NETWORK.md](docs/NETWORK.md).
   고정 IP 보조 주소는 SkipAsSource=true이므로 이후 복구 통신은 반드시 해당 설치용 주소에 명시적으로 bind한다(기존 TFTP 엔진은 local 인자를 받음). Release UI 전체가 승격되므로 원격 콘텐츠 및 임의 명령 IPC 금지.
3. 실물 AX3000SM/SE 복구 모드 조사: OEM 복구 도우미 패킷 및 기존 수동 설치 방법 비교. 장치별 TFTP 방향과 주소 확정. 실제 기기 모델 식별이 확실하지 않으면 전송 금지.
4. **0.1.3 (클라이언트 구현)**: Stable Factory 다운로드 및 해시/크기 검증, 엄격한 URL 제한, 인메모리 캐시. 인터넷 분리 전에 다운로드. 0.1.4에서는 Hub 1.4.213의 기존 Firmware Resolve API에 `purpose: install` POST로 연동. 0.1.4에서 별도 운영 키 의존성을 제거하고 고정 HTTPS 서버와 SHA-256을 검증 기준으로 사용한다. 서버와 해시가 함께 변조되는 위협은 별도의 독립 릴리스 서명 없이 방어할 수 없다. [HUB-API.md](docs/HUB-API.md).
5. **0.1.5 (복구 주소 후보 검색 및 실험실 전송)**: Windows ARP 후보 검색, 전송 직전 동일 어댑터/저널/MAC 재검사, 검증된 펌웨어 일회성 소비, 명시적인 소스 IP 및 TFTP 파일명, ACK 진행률, 전송 중 복원/종료 차단. AX3000SE 실험실 feature만 허용; AX3000SM은 프로토콜 검증 필요. [RECOVERY.md](docs/RECOVERY.md).
6. **0.1.6 (설치 후 검증)**: ACK 후 120초 대기, 기존 네트워크 복원, 선택한 NIC에서 동일 MAC 및 공개 웹 UI 확인, 명시적 모델/버전 실물 대조. 실제 재부팅 증명 및 자동 모델/릴리스 식별은 추후 공개 검증 계약이 필요. [HARDWARE-TEST.md](docs/HARDWARE-TEST.md).
7. **0.1.7 (macOS/Linux 개발 지원)**: 유선 어댑터 조회, 보조 IPv4와 복구 기록, 필요한 시스템 명령만 관리자 권한 요청, ARP 및 부팅 확인, 플랫폼별 CI. AX3000SE 실험실 빌드만 쓰기 허용. [PLATFORMS.md](docs/PLATFORMS.md).
8. **0.1.8 (CI 개선)**: 일반 및 수동 실험실 CI는 빌드·테스트만 수행하고 빌드 결과물은 업로드하지 않는다. 실물 테스트는 로컬 빌드를 사용한다.
9. **0.1.9 (Node.js 개발 환경 통일)**: Node.js 24.x를 로컬과 CI의 공통 기준으로 설정하고 관련 문서와 회귀 테스트를 갱신한다.
10. **0.1.10 (AX3000SM 실험실 전송)**: AX3000SM도 `lab-transfer`에서만 SE와 동일한 미검증 후보 프로필로 전송할 수 있다. 양 모델의 실물 검증 상태는 변경하지 않으며 일반 빌드는 전송 잠금을 유지한다.
11. **0.1.11 (기본 설치 통합)**: AX3000SM/SE의 전송을 기본 빌드로 통합하고 별도 실험실 feature와 워크플로를 제거한다. 기존 설치 동의, 모델·펌웨어·연결 검증 및 복원 정책은 유지한다. 실물 검증 상태는 그대로 두고 검증 완료 후 공개 배포한다.
12. **0.1.12 (복구 모드 전원 안내)**: 기존 읽기 전용 어댑터 조회를 재사용해 DOWN/UP 순서를 감지하고, 단조 시계 기반 10초 카운트다운 및 완료 알림음을 제공한다. 수동 대체 경로와 LED 확인을 제공하며 실제 전송 조건은 유지한다.
13. **0.1.13 (실물 테스트 UX 개선)**: LED 확인 뒤 자동 검색, 전체 단계별 진행률, 성공·실패 시 기존 네트워크 자동 복원 및 복구 상태 표시. AX3000SM macOS 1회 성공 보고를 기록하고 추가 검증을 유지한다.
12. macOS, Linux, Windows 실사용 검증, A3004T, 코드 서명 및 웹사이트 변경.

TFTP는 512바이트 기본 블록, ACK 재시도, 서버 TID 고정, 마지막 빈 블록, 에러 처리, 최대 크기 제한을 지원합니다. 옵션 협상(OACK), RRQ 서버, 제조사 사설 핸드셰이크는 구현하지 않았습니다. 최종 ACK는 플래시 완료가 아닙니다. 공식 일반 사용자용 실행 파일 배포 전에 제조사 복구 프로토콜 및 실제 설치를 검증해야 합니다.

0.1.14: 복원 후 기본 URL/LuCI 공개 화면 자동 확인 및 읽기 전용 재확인, 완료 화면 WAN 연결 안내.

0.1.15: 설치 화면 문구 정리, 기본 창 1160×840 및 양방향 LAN 연결 표시. 설치 안전 조건과 자동 복원·웹 재확인은 유지한다.

0.1.17: 시작 창은 1160×720, 최소 크기는 650×600을 유지한다. 헤더·단계 표시·하단 버튼은 창 안에 유지하고 네트워크 상태 및 단계 본문을 공통 스크롤 영역에 표시한다. 단계가 바뀌면 스크롤 위치를 초기화한다.

기본 창(1160×720)에서는 정상 설치의 현재 단계와 필수 조작이 스크롤 없이 보이도록 우선 배치한다. 넓은 창에서는 준비·설치 결과를 2열, 어댑터를 격자로 구성하고, 작은 창이나 긴 오류·상세 정보는 기존 스크롤 영역을 사용한다.

0.1.18: 실제 설치/시뮬레이션 공통 안내는 본문 스크롤 영역 밖, 하단 버튼 바로 위에 표시한다. 네트워크 복원 상태와 단계별 안전 안내는 기존 위치에 유지한다.

0.1.19: 상단 현재 모드와 전환 대상 버튼을 분리하고, 시뮬레이션에 청색 계열을 적용한다. 기존 하단 공통 안내와 실제 설치 안전 조건은 유지한다.

0.1.20: 상단 헤더와 단계 표시, 단계 표시와 본문 사이의 간격을 각각 16px로 유지한다. 높이 650px 이하에서는 각각 12px로 줄인다. 좌우 정렬 및 나머지 간격은 유지한다.

0.1.21: 자동 펌웨어 준비는 모델별 동의 방문에 한 번만 시작하며 실패 시 명시적으로 재시도한다. 실제 설치는 검증이 완료되어야 다음 단계로 이동하고 IP 변경 직전에도 유효성을 확인한다. 연결된 유선 어댑터가 하나이면 자동 선택하되 LAN 직결 확인과 최종 전송 동의는 유지한다. 시뮬레이션은 별도 타이머와 가상 링크만 사용한다. 진단 JSON은 명시적 저장 시에만 생성하며 허용된 이벤트 코드와 상대 시간만 기록한다. 공유기 API 계약은 docs/INSTALL-STATUS-API.md를 참고한다.

선택 레이아웃 QA: 별도 Python 환경에 Playwright/Chromium을 준비한 뒤 `python tests/layout-qa.py` (시스템 Chromium 사용 시 `CHROMIUM_PATH=/usr/bin/chromium`). 대표 HTML과 실제 CSS의 배치 검사이며 Preact 또는 Tauri 실기기 E2E 검증을 대체하지 않는다.

0.1.22: 설치 확인 schema 2는 실제 ROM build_id와 검증된 Factory 매니페스트를 비교한다. 제품 버전은 Hub 매니페스트로 표시한다.
