# SmartSafeHub Installer

Windows 10/11 x64, macOS Apple Silicon/Intel, Linux (Ubuntu 24.04 x64 우선)용 SmartSafeHub 설치 프로그램의 공개 개발판(Developer Preview, 0.1.27). Tauri 2, Rust, Preact, TypeScript, Vite를 사용합니다. AX3000SM macOS 설치 성공 및 RESET 타이머 정상 동작 사례가 사용자에 의해 보고되었습니다(0.1.12, 2026-11-29). 다른 환경과 반복 설치·실패 복원 검증은 아직 필요합니다.

**주의: 네트워크 변경과 AX3000SM/SE 펌웨어 전송을 실제로 수행하는 개발판입니다. 실물 검증을 마치기 전에는 프로젝트의 공식 일반 사용자용 실행 파일을 배포하지 않습니다. 여분의 공유기와 PC, 유선 어댑터로 테스트하세요.**

## 프로젝트 상태 / Project status

**Developer Preview — not a production release.** The source is intended for public review and contribution. The installer can change host networking and flash router firmware. Use a spare, isolated router and keep a recovery method available. Official end-user binaries are not released until hardware validation is complete. Both recovery profiles remain marked unverified.

- [개발 및 기여 / Contributing](CONTRIBUTING.md)
- [보안 취약점 제보 / Security](SECURITY.md)
- [브랜드 사용 / Trademarks](TRADEMARKS.md)
- [외부 구성 요소 및 자산 / Third-party notices](THIRD-PARTY-NOTICES.md)
- [공개 전 감사 절차 / Public repository checklist](docs/PUBLIC-REPOSITORY.md)

## 현재 범위

- ipTIME AX3000SM / AX3000SE 모델 선택 및 기존 제품 사진 (참고용, 실제 하단 모델명 확인; 이미지 권리 확인은 공개 전 필수)
- 6단계 한국어 설치 마법사와 명시적 시뮬레이션
- Windows 물리 유선 어댑터 조회, DHCP 및 일반 고정 IP 연결의 임시 IPv4 적용/복원 (고정 PowerShell 및 netsh 명령)
- CPU LED 확인 후 복구 주소 자동 검색(ARP), 모델별 전송 정책, AX3000SM/SE TFTP WRQ 전송 및 진행률
- Stable Factory 다운로드, HTTPS 기반 SHA-256/크기 검사 및 메모리 캐시 (Hub API 배포 필요)
- 전송·처리 대기·PC 설정 복원·웹 확인 단계별 전체 진행률, 오류 발생 시 자동 복원 시도, 모델·버전 수동 대조
- Windows x64 단일 EXE 및 macOS/Linux 네이티브 바이너리 개발 빌드 워크플로
- macOS/Linux 물리 유선 어댑터 조회, 관리자 인증을 통한 설치용 보조 IPv4 추가/제거, ARP 및 부팅 확인. [플랫폼별 안내](docs/PLATFORMS.md)

A3004T, Xiaomi AX3000T, GL-MT300N-V2는 이번 범위에 포함되지 않습니다.

## 개발

Node.js 24.x, npm, Rust stable이 필요합니다. Windows의 Tauri 빌드에는 Microsoft C++ Build Tools와 WebView2가 필요합니다. [공식 환경 안내](https://v2.tauri.app/start/prerequisites/).

로컬 및 CI는 `.nvmrc`의 Node.js 24 메이저 버전을 사용합니다. `package.json`과 `.npmrc`에서 다른 Node.js 메이저 버전의 의존성 설치를 차단합니다. nvm을 사용하는 macOS/Linux에서는 프로젝트 루트에서 `nvm install` 및 `nvm use`를 실행하세요. Windows에서는 Node.js 24.x를 설치하거나 사용하는 버전 관리 도구로 전환하세요. `node -v`가 `v24.`로 시작하는지 확인합니다.

```sh
node -v
npm ci
npm test
npm run check
npm run dev
```

브라우저 http://127.0.0.1:1420 에서 시뮬레이션을 실행합니다. 네이티브 개발은 `npm run tauri dev`, 공통 엔진 테스트는 `cargo test -p installer-engine`입니다. macOS/Linux 네이티브 빌드는 운영체제별 Tauri 개발 의존성이 필요합니다. GUI를 root로 실행하지 마세요. [플랫폼별 안내](docs/PLATFORMS.md).

Windows에서:

```powershell
npm run build:windows
```

결과: `target/release/smartsafehub-installer.exe` (Cargo workspace의 기본 target 경로). GitHub Actions의 Installer CI는 일반 변경에서 프론트엔드·공통 엔진·Windows 네트워크 모의 테스트를 실행합니다. 변경 파일에 따라 필요한 네이티브 테스트를 자동으로 실행하며, CI 정책 변경 또는 변경 범위 확인 실패 시 전체 검증을 수행합니다. 전체 플랫폼 Release 검증은 태그 push 또는 Actions의 수동 실행(`full=true`, 기본값)으로도 실행할 수 있습니다. 빌드 결과물은 업로드하지 않습니다. 실물 테스트용 실행 파일은 로컬에서 빌드하세요. MSI나 설치 프로그램 자체는 만들지 않습니다. WebView2 Runtime이 없는 PC에서는 별도 런타임 설치가 필요할 수 있습니다. 현재는 서명되지 않은 개발용 EXE입니다.

macOS에서 `npm run build:macos`, Linux에서 `npm run build:linux`를 실행한 후 `./target/release/smartsafehub-installer`를 실행합니다. 모든 플랫폼의 기본 빌드에서 실제 전송을 지원합니다. 네트워크 테스트는 펌웨어 전송 확인 버튼을 누르기 전에 수행할 수 있습니다.

## 제한 및 다음 단계

- 실물 기기에서 복구 IP, RESET/LED 절차, TFTP 방향, 대상 기기 식별, 쓰기 후 부팅을 검증해야 합니다.
- 최초 설치용 다운로드/무결성 검증 클라이언트를 구현했습니다. Hub 1.4.213의 기존 Firmware Resolve API에 `purpose: install`로 요청합니다. 서버 배포가 필요하며 별도 운영 키는 필요하지 않습니다. 기존 Sysupgrade 응답은 사용하지 않습니다. [HUB-API.md](docs/HUB-API.md)
- Windows 배포용 EXE는 시작 시 UAC를 자동 요청합니다. 일반 고정 IP는 기존 설정을 보존하면서 보조 주소를 추가합니다. 혼합 설정·특수 경로와 방화벽 변경은 지원하지 않습니다. 개발 모드에는 자동 승격을 적용하지 않습니다.
- 강제 종료 후 복구 기록이 남으면 같은 계정에서 앱을 다시 실행하여 복원합니다. macOS/Linux 권한 요청 도중 강제 종료된 경우 [PLATFORMS.md](docs/PLATFORMS.md)의 별도 확인이 필요합니다. 자세한 검증 및 수동 복구: [NETWORK.md](docs/NETWORK.md).
- AX3000SM/SE는 별도 기능 플래그 없이 기본 빌드에서 실제 전송을 지원합니다. AX3000SM은 SE의 주소와 TFTP 파일명을 미검증 후보로 사용합니다. 실물 검증을 마치기 전에는 프로젝트의 공식 일반 사용자용 실행 파일을 배포하지 않습니다. 최종 ACK는 설치/부팅 성공을 보장하지 않습니다. 실물 검증은 [HARDWARE-TEST.md](docs/HARDWARE-TEST.md), 복구 프로필은 [RECOVERY.md](docs/RECOVERY.md)를 참고하세요.
- npm/Cargo lockfile은 저장소에 포함됩니다. 의존성을 변경할 때 lockfile도 함께 갱신하세요.
- 소스 공개는 정식 출시 또는 실물 검증 완료를 의미하지 않습니다. 수정·재배포 권리는 아래 라이선스를 따릅니다.

상세 계획: [DEVELOPMENT.md](DEVELOPMENT.md), [검증 계획](docs/HARDWARE.md), [Hub API 계약 초안](docs/HUB-API.md).

### 복구 모드 전원 안내

임시 IP 적용 후 자동 감지를 시작하고 LAN 케이블은 유지한 채 공유기 전원만 분리합니다. RESET을 누른 채 전원을 연결하면 LAN 연결 복구 감지 후 10초 카운트다운이 시작되고, 시간이 모두 지나면 알림음이 한 번 울립니다. 전원 자체를 감지하는 기능은 아니며, LAN 활성화가 늦거나 감지되지 않으면 전원을 연결한 뒤 수동 10초 시작 버튼을 사용하세요. 소리가 나지 않으면 화면의 완료 안내를 확인하세요. CPU LED를 직접 확인하고 RESET을 놓은 뒤에만 복구 연결을 검색합니다.

설치 후 기존 PC 네트워크를 복원하고 SmartSafeHub 공개 화면을 자동 확인합니다. 자동 확인에 실패하면 웹사이트만 다시 확인할 수 있습니다. 모델·버전 확인 후 마지막 화면의 안내에 따라 인터넷 회선은 WAN에, PC는 LAN에 연결하고 초기 설정을 진행하세요.

### 설치 준비와 진단

설치 동의 시 펌웨어를 자동 다운로드합니다. 검증 성공 후 다음 단계로 진행할 수 있으며, 연결된 유선 어댑터가 하나이면 자동 선택합니다. `진단 정보 저장`은 설치 세션의 허용된 이벤트 및 상대 시간을 앱 데이터의 `diagnostics` 폴더(JSON)에 저장합니다. 서버로 전송하지 않습니다. 브라우저 시뮬레이션에서는 JSON 다운로드를 사용합니다. [설치 확인 API 계약](docs/INSTALL-STATUS-API.md)은 공유기 측 연동이 필요한 선택 기능입니다.

## 라이선스 / License

Copyright (c) 2026 Beomjun Kang and contributors (for their respective contributions).

SmartSafeHub Installer의 자체 소스 코드와 개발 문서는 GNU General Public License v3.0 또는 그 이후 버전(`GPL-3.0-or-later`)으로 제공됩니다. [LICENSE](LICENSE)에 전문이 있습니다. 프로그램은 어떠한 보증도 없이 제공되며, 라이선스에 따른 사용·수정·재배포 권리를 보장합니다.

First-party source code and documentation are licensed under GPL-3.0-or-later. Third-party components retain their own terms. The retained ipTIME product photographs are third-party assets, not licensed under this project’s GPL grant. See the manufacturer attribution and seller-material policy in the notices. Exact image provenance and permission for public source and binary redistribution must be confirmed before publication. See [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). Trademark use is separate from copyright permissions; see [TRADEMARKS.md](TRADEMARKS.md). The independent Hub service and downloaded firmware are not relicensed by this repository.
