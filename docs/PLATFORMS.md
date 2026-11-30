# macOS / Linux 지원 (0.1.22)

AX3000SM/SE 여분 기기의 실물 검증을 위한 개발판이다. 기본 빌드에서 실제 전송을 지원하며 실물 검증 전에는 공식 일반 사용자용 실행 파일을 배포하지 않는다. 소스 공개와는 별개이다. AX3000SM은 SE와 동일한 기존 TFTP 후보를 사용하며 macOS에서 한 차례 설치 성공이 보고되었다. 반복 검증 및 다른 환경 확인은 필요하다. 공통 Hub API, SHA-256, TFTP 및 부팅 확인은 Windows와 같다. 운영 중인 공유기, 원격 접속 중인 PC, 관리형 네트워크에서 테스트하지 않는다.

공통 개발 환경은 Node.js 24.x이다. nvm 사용 시 프로젝트 루트에서 `nvm install` 및 `nvm use`로 `.nvmrc`의 버전을 적용한다. 아래 명령 실행 전 `node -v`로 v24.x를 확인한다.

## macOS (Apple Silicon / Intel)

Xcode Command Line Tools, Rust stable, Node.js 24.x가 필요하다. macOS는 시스템 WKWebView를 사용한다. 개발 도구 안내: https://v2.tauri.app/start/prerequisites/.

```sh
xcode-select --install # 미설치인 경우에만
npm install
npm test
npm run check
cargo test -p installer-engine
npm run build:macos
cargo test -p smartsafehub-installer
./target/release/smartsafehub-installer
```

위 기본 빌드에서 임시 IP 적용/복원과 ARP 검색을 먼저 검증한다. 이후 같은 앱에서 명시적인 설치 확인을 거쳐 AX3000SM/SE의 실제 전송을 테스트할 수 있다.

`sudo`로 앱을 시작하지 않는다. IP 추가/제거와 기존 동적 ARP 캐시 삭제에만 macOS 인증 창이 뜬다. 권한 요청을 취소하면 해당 명령이 실패하고 복구 상태를 유지/확인한다. 같은 사용자 계정에서 복원한다. macOS의 로컬 네트워크 접근 허용 요청이 있으면 신뢰하는 자체 빌드에 대해서만 허용한다. 회사 정책이나 Gatekeeper를 우회하지 않는다. .app/DMG, 공증, 배포 서명은 아직 범위 밖이다.

## Linux (Ubuntu 24.04 x64 우선, 기타 배포판 미검증)

Node.js 24.x, Rust stable, GUI 데스크톱 세션, WebKitGTK 4.1 및 동작하는 polkit 그래픽 인증 에이전트가 필요하다. Ubuntu 개발 환경 예:

```sh
sudo apt-get install libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev iproute2 iputils-ping pkexec xdg-utils
npm install
npm test
npm run build:linux
cargo test -p smartsafehub-installer
./target/release/smartsafehub-installer
```

위 기본 빌드에서 실제 전송을 테스트할 수 있다. GUI를 sudo/root로 실행하지 않는다. 네트워크 변경 시 `/usr/bin/pkexec`가 고정된 시스템 `ip` 명령만 승격한다. 인증 에이전트가 없거나 승인 실패 시 변경을 수행할 수 없다. NetworkManager/systemd-networkd가 주소를 제거할 수 있으므로 주소·경로 확인 실패 시 전송하지 않는다. 영구 프로파일이나 서비스 설정을 수정하지 않는다. AppImage/DEB/RPM 배포는 추후 작업이다.

## 네트워크 설정 및 복원

| 항목 | macOS | Linux |
| --- | --- | --- |
| 물리 LAN 목록 | networksetup의 Ethernet/LAN 포트 + ifconfig | iproute2 JSON + sysfs 물리 Ethernet 검사 |
| 설치 주소 | 192.168.0.100/24 보조 IPv4 | 192.168.0.100/24 보조 IPv4 |
| 권한 | osascript 관리자 인증, 고정된 ifconfig/arp | pkexec, 고정된 ip address/neigh |
| 복원 | 해당 IPv4 alias만 제거 | 해당 IPv4 주소만 제거 |
| 기존 DHCP, 고정 IP, DNS, 게이트웨이 | 직접 변경하지 않음 | 직접 변경하지 않음 |
| 복구 후보 | 인터페이스/경로 검증, 동적 ARP 캐시 갱신 및 ping을 통한 ARP 유도 | 동일, iproute2 neighbor |
| 부팅 후 조회 | 기존 주소 중 192.168.1.x의 단일 직접 연결 경로와 동일 MAC | 동일 |

다른 어댑터에 192.168.0.0/24와 겹치는 주소가 있으면 적용을 거부한다. 펌웨어를 먼저 다운로드한 뒤 Wi-Fi/VPN 및 다른 LAN 연결을 끊는다. macOS에서는 선택한 Ethernet의 기존 /24 주소와 다를 때만 같은 대역 alias를 추가할 수 있다. 이미 192.168.0.100을 사용하는 경우는 변경하지 않는다. Linux에서는 primary 삭제 시 secondary 주소가 함께 제거될 수 있으므로 선택한 LAN도 복구 대역에 기존 주소가 있으면 거부한다. 설치 도중 동일 대역의 다른 주소가 생긴 Linux에서도 자동 제거를 중단한다. 기존 네트워크의 임대 갱신이나 OS의 라우팅 변화 자체를 막지는 못한다. 보조 IP 적용으로 연결이 일시 단절될 수 있다.

초기 복구 주소/파일명은 기존 AX3000SE 공개 문서 값이다. 실제 기기 주소가 다르거나 ARP가 응답하지 않으면 전송하지 않는다. ARP 응답은 모델 및 복구 모드의 증명이 아니므로 LED 및 실물 라벨을 확인한다. ARP 응답 후 전송 직전 다시 동일 MAC/선택 어댑터/경로를 확인하며, 캐시 삭제 시 추가 인증이 발생할 수 있다. 인증 창이 떠 있는 동안 케이블이나 USB 어댑터를 교체하지 않는다. macOS/Linux 모두 일부 USB Ethernet 모델(포트명이 Ethernet/LAN이 아닌 경우 포함)과 특수 라우팅, VPN, 가상 네트워크는 미지원 또는 보수적으로 차단될 수 있다.

## 강제 종료 및 복구 기록

`~/.smartsafehub-installer/` (0700) 아래 `network-recovery.json` (0600)과 `instance.lock`을 사용한다. 변경 전 어댑터 이름/index/MAC, 기존 IPv4 주소 및 prefix를 기록한다. 동일 계정에서 중복 실행을 막는다. 다른 계정 간 동시 작업은 지원하지 않는다. 정상 창 닫기와 앱 종료 이벤트에서 복원을 시도하며, 네트워크 작업/전송/대기 중 종료를 막는다. macOS Cmd+Q/Dock 종료는 Tauri/OS 버전에 따라 종료 이벤트를 받지 못할 수 있으므로 실물 시험 중에는 반드시 앱의 복원 버튼으로 먼저 복원한다. 강제 종료 직후 복원을 보장하지 않는다.

권한 요청 도중 강제 종료되면 `authorization-in-flight`가 남아 새 변경과 자동 복원을 차단할 수 있다. 이는 종료된 GUI에서 이미 시작한 권한 요청이 나중에 실행되는 상황을 방지하기 위한 보수적 정책이다. 이때 남은 인증 창을 **취소**하고, 관련 osascript/pkexec 및 네트워크 명령이 종료되었음을 직접 확인한다. 앱을 종료한 상태에서 기록을 확인한 다음 `authorization-in-flight` 파일만 제거하고 동일 계정으로 재실행해 복원한다. 확인할 수 없으면 자동 처리를 재개하지 않는다. `network-recovery.json`은 직접 제거하지 않는다. 저장 도중 강제 종료되어 `network-recovery.tmp`만 남은 경우에도 변경이 없음을 확인한 뒤 해당 임시 파일만 제거한다. 어댑터가 분리되거나 index/name/MAC이 바뀌었거나 임시 주소의 prefix가 변경되었으면 자동 복원을 중단하고 기록을 유지한다. 기존 주소 및 게이트웨이/DNS를 덮어쓰지 않는다.

자동 복원이 실패하면 먼저 기존 설정을 기록과 비교하고 정확한 임시 주소만 제거할 수 있는지 확인한다. macOS 조회: `networksetup -listallhardwareports`, `ifconfig en5`, `route -n get 192.168.0.1`, `arp -n -i en5 192.168.0.1`. Linux 조회: `ip -j address show`, `ip route get 192.168.0.1 from 192.168.0.100`, `ip neigh show`. en5는 예시다. 다른 주소나 영구 설정을 삭제하거나 DHCP를 무조건 재설정하지 않는다. 임시 주소가 OS에 의해 사라졌다면 앱에서 복원을 실행해 저널을 정리한다. DHCP 주소가 아직 192.168.1.x로 재할당되지 않으면 자동 웹 화면 검사가 실패할 수 있으므로 복원 완료 후 해당 인터페이스에서 DHCP 임대를 갱신하고 직접 확인한다.

## CI 및 실물 검증

기본 CI는 Windows, macOS ARM64 (`macos-15`), Intel (`macos-15-intel`), Ubuntu 24.04 x64를 각각 빌드하고 실제 NIC를 변경하지 않는 테스트를 실행한다. CI는 빌드 결과물을 업로드하지 않으므로 실물 검증에는 위 로컬 소스 빌드를 사용한다. Gatekeeper/OS 보안 정책은 우회하지 않는다.

1. 일반 빌드에서 유선 어댑터 목록, 인증 취소, DHCP와 고정 IP의 보조 주소 추가 및 복원, 창 닫기, USB 분리 후 복구를 검사한다.
2. 시험 장비 및 순정 복구 수단을 확보한 뒤 [HARDWARE-TEST.md](HARDWARE-TEST.md) 순서로 같은 기본 빌드의 실제 전송을 검증한다.
3. 최종 ACK는 설치 완료가 아니다. 120초 대기 후 네트워크 복원, 동일 MAC 및 웹 화면 검사, 실제 모델/릴리스 대조를 진행한다.
4. 인증·주소·ARP·경로·TFTP 오류가 나면 해당 단계에서 중단한다. 자동 재전송하지 않는다. 장치 전원은 유지한다.

macOS AX3000SM 설치 및 RESET 타이머 성공 사례가 보고되었다(0.1.12, 2026-11-29). Linux 및 기타 조합, 실패 후 복원은 추가 검증이 필요하다. 참조: [macOS ifconfig](https://man.freebsd.org/cgi/man.cgi?query=ifconfig&manpath=macOS+26.7), [macOS arp](https://manp.gs/mac/8/arp), [Linux ip-address](https://man7.org/linux/man-pages/man8/ip-address.8.html), [polkit pkexec](https://man.archlinux.org/man/pkexec.1.en).

### 복구 모드 전원 안내

세 플랫폼에서 기존 유선 어댑터 조회의 링크 상태를 사용한다. LAN 직결을 유지한 상태에서 전원 차단과 복구를 감지하며 실제 전원 인가와 링크 활성화에는 지연이 있을 수 있다. 자동 감지에 실패하면 수동 카운트다운을 사용한다. Web Audio를 사용할 수 없는 경우 화면의 완료 안내를 따른다. macOS에서 어댑터가 사라지거나 USB 장치를 교체하면 전원 차단으로 판단하지 않는다.
