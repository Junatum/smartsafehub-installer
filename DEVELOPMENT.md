# Development

## Development toolchain

Node.js 24.x, npm 및 Rust stable을 사용한다. nvm 사용 시 `nvm install`, `nvm use`로 `.nvmrc`를 적용하고 `node -v`로 확인한다. CI는 `.nvmrc`를 읽는다. npm은 `engine-strict=true`와 `engines.node`로 다른 Node.js 메이저 버전에서의 의존성 설치를 거부한다. Node.js 24의 기본 TypeScript 타입 제거 기능을 사용하므로 `npm test`에 실험적 플래그가 필요하지 않다.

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

TFTP는 512바이트 기본 블록, ACK 재시도, 서버 TID 고정, 마지막 빈 블록, 에러 처리, 최대 크기 제한을 지원합니다. 옵션 협상(OACK), RRQ 서버, 제조사 사설 핸드셰이크는 구현하지 않았습니다. 최종 ACK는 플래시 완료가 아닙니다. 공개 배포 전에 제조사 복구 프로토콜 및 실제 설치를 검증해야 합니다.

0.1.14: 복원 후 기본 URL/LuCI 공개 화면 자동 확인 및 읽기 전용 재확인, 완료 화면 WAN 연결 안내.
