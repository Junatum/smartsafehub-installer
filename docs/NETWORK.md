# Windows 네트워크 테스트 및 복구 (0.1.18)

macOS/Linux는 별도의 보조 IP 방식입니다. [PLATFORMS.md](PLATFORMS.md)를 참고하세요.

공개 설치가 아닌 개발 검증 전용. Windows 10/11 x64에서 테스트한다. 기본 빌드에서 실제 전송을 지원하지만 네트워크 테스트에서는 전송 버튼을 누르거나 공유기를 초기화하지 않는다. 일반 DHCP 및 활성/영구 설정이 일치하는 고정 IPv4 물리 Ethernet 어댑터를 지원한다. DHCP와 수동 주소가 혼합되거나 특수 경로가 있는 환경은 거부한다. Wi-Fi, VPN, 가상 어댑터, DNS, IPv6, 방화벽은 직접 변경하지 않는다.

## 사용 및 권한 요청

1. 여분의 PC/USB Ethernet 및 테스트 공유기를 준비한다. WAN 분리 및 LAN 직결. 현재 네트워크 설정을 별도로 기록한다. 원격 접속 중에는 실행하지 않는다.
2. 배포용 EXE를 더블 클릭하면 Windows가 시작 시 관리자 권한을 요청한다. 취소하거나 권한이 없으면 프로그램이 시작되지 않는다. 관리자 권한을 이미 가진 프로세스에서 실행하면 별도 요청이 없을 수 있다. 표준 계정은 관리자 자격 증명이 필요할 수 있다. UAC는 우회하지 않는다.
3. 모델 선택, 연결 확인, 복구 모드 화면에서 테스트 동의 후 임시 IP 적용. `192.168.0.100/24`는 AX3000SE 공개 문서에 따른 값이며 AX3000SM에는 후보로만 사용한다. 이전 `192.168.1.2/24` 저널은 복원에만 허용한다. 다른 IP를 입력할 수 없다. 같은 대역의 다른 연결 또는 기존 동일 주소가 감지되면 거부한다.
4. 기존 설정 복원 버튼 또는 일반 창 닫기로 복원. 실제 인터넷 연결 성공을 보장하지 않는다.

`build.rs`에서 Windows release 빌드에만 `requireAdministrator` 매니페스트를 내장한다. debug/tauri dev는 기본 매니페스트를 사용하므로 직접 관리자 권한으로 시작해야 네트워크 변경 테스트가 가능하다. 개발 서버에 연결하는 `tauri dev --release`는 사용하지 않는다. 현재는 단일 EXE 요구에 맞춰 배포용 GUI 전체를 승격한다. 외부 웹 콘텐츠, 임의 명령 실행 IPC를 제공하지 않고 시스템 PowerShell 모듈 경로만 사용한다. 향후 권한 분리 방식으로 개선할 수 있다. 코드 서명은 별도 작업이다.

## DHCP와 고정 IP 처리

| 항목 | DHCP | 고정 IPv4 |
| --- | --- | --- |
| 적용 | netsh `store=active`로 일시 전환 | `New-NetIPAddress`로 ActiveStore 보조 주소 추가 |
| 기존 주소 | DHCP 임대 중단 가능 | 그대로 보존 |
| 기본 게이트웨이 | 임시 설정은 없음 | 그대로 보존 |
| DNS | 직접 변경하지 않음, 임대 갱신 시 달라질 수 있음 | 직접 변경하지 않으며 기존 순서 비교 |
| 복원 | 기존 DHCP 활성화 | 정확한 보조 주소만 제거 |
| 저널 | schema 1 (0.1.1 호환) | schema 2, static-alias |

고정 IP 경로는 원래 활성/영구 수동 주소 및 prefix/SkipAsSource, 기본 경로/metric, DNS 순서를 비교한다. 수동 IP 여러 개는 활성/영구 값이 동일할 때 허용한다. OS 생성 Local 경로는 주소 추가/제거에 따라 바뀔 수 있으므로 비교에서 제외한다. 기타 수동 경로/혼합 구성은 거부한다. 임시 주소는 `SkipAsSource=true`로 생성하며, 차후 복구 통신은 반드시 이 주소에 명시적으로 bind해야 한다. AX3000SM/SE의 기본 설치 경로는 명시적으로 이 주소에 bind한다. 주소 추가로 연결된 서브넷 경로가 생기므로 인터넷 또는 기존 통신이 일시 중단될 가능성은 남는다.

## 복구 설계

- GUI는 index/GUID/MAC을 전달한다. 백엔드는 물리 Ethernet 목록에서 재조회하고 변경 전 현재 index와 Up 상태를 검증한다. 복원 때는 GUID/MAC으로 현재 index를 찾는다.
- 선택 어댑터의 DHCP, 활성/영구 주소 정보, 경로, DNS를 로컬 저널에 기록하고 Flush 후 rename. 저널 없이 수정하지 않는다.
- DHCP는 원래 DHCP 구성 확인 후 ActiveStore만 변경하며, 영구 저장소 상태와 DAD Preferred 및 기본 경로 제거를 확인한다. 예상치 못한 영구 변경은 원래 DHCP였고 변경의 소유권을 확인할 수 있을 때만 복구를 시도한다.
- 고정 IP는 DHCP/영구 설정을 변경하지 않고 설치용 주소만 추가한다. 추가 후 주소 DAD Preferred 및 기존 설정 보존을 검증한다. 원래 주소/게이트웨이/DNS/영구 설정이 달라지거나 임시 주소의 prefix/origin/SkipAsSource가 달라지면 자동 제거하지 않고 기록을 보존한다. 복원 후에도 비교를 수행하며, 이미 임시 주소가 없는 경우 원래 설정이 유지되었다면 기록을 정리한다. 예기치 않은 영구 변경은 자동 덮어쓰지 않는다.
- 실패 시 즉시 복원 시도. 실패하거나 어댑터가 분리되어 있으면 저널 보존. 다른 수동 설정을 덮어쓰지 않는다. 정상 종료는 진행 중인 작업이 있으면 닫기를 차단하고 작업이 끝난 뒤 재시도할 수 있다. 복원 실패 시 닫기를 차단한다(비관리자 개발 모드의 경우 재실행할 수 있게 닫기 허용).
- 강제 종료/전원 차단/OS 종료는 즉시 자동 복원할 수 없다. ActiveStore 변경은 재부팅으로 사라질 수 있으나, 재실행 후 확인해야 한다. 별도 상주 서비스/스케줄러 없음.
- `%LOCALAPPDATA%\SmartSafeHub\Installer\network-recovery.json`에 저널 보존. IP, MAC, DNS 등 로컬 네트워크 정보가 들어 있으며 서버 전송하지 않는다. 파일을 직접 수정하거나 삭제하지 않는다. 동일 관리자 계정의 동시 실행은 파일 잠금으로 차단한다. 다른 관리자 자격 증명으로 승격하면 해당 관리자 계정의 프로필을 사용하므로 복원도 반드시 같은 관리자 계정으로 수행한다. 별도 Windows 계정 간 동시 실행 및 저널 공유는 지원하지 않는다.
- PowerShell 시스템 cmdlet 호출이 OS 문제로 멈추면 UI가 종료 복원 대기 중 멈출 수 있다. 강제 종료 후 같은 관리자 계정으로 다시 실행하여 복구한다.

## 수동 복구 (자동 복원 실패 시)

같은 어댑터를 연결하고 다시 복원을 시도한다. 기존 DHCP 환경일 때만 Windows 설정의 해당 Ethernet 어댑터 IPv4 IP 할당을 자동(DHCP)으로 변경한다. 기존 고정 IP 환경에서는 DHCP 전환이나 전체 주소 초기화를 하지 않는다. 백업 내용과 현재 `Get-NetIPAddress`, `Get-NetRoute`, `Get-DnsClientServerAddress`를 확인하고 설치용 보조 주소만 제거할 수 있는지 관리자에게 확인한다. 사용자 설정과 충돌하거나 저널이 손상된 경우 수동 검토가 필요하다. 앱을 다시 실행해 복원 상태를 확인한다.

## 자동 테스트

`npm test`는 UI 상태와 네트워크/매니페스트 계약을 검사한다. Windows CI의 `tests/network-windows.ps1`은 Windows PowerShell 5.1 구문 분석 및 가상 어댑터의 네트워크 변경 및 복구 연결 시나리오를 실행하며 실제 NIC를 변경하지 않는다. `tests/uac-manifest.ps1`은 빌드된 PE의 내장 매니페스트를 Windows SDK로 추출해 `requireAdministrator` 및 `uiAccess=false`를 검사한다(실행 또는 실제 UAC 승인 없이). Rust 단위 테스트는 IPC 요청 및 결과 파싱을 검증한다.

## Windows 실물 검증 체크리스트 (미실행)

- [ ] Windows 10/11, 내장/USB Ethernet, UAC 승인·취소·표준 계정 관리자 자격 증명·이미 승격된 실행
- [ ] DHCP/고정 유선 어댑터에서 적용 전/후/복원 후 `Get-NetIPInterface`, `Get-NetIPAddress`, `Get-NetRoute`, `Get-DnsClientServerAddress` 비교 (ActiveStore/PersistentStore 각각)
- [ ] 고정 IP 한 개/여러 개, 기본 경로 있음/없음, DNS 여러 개, 같은 서브넷 및 다른 서브넷, 임시 주소와 동일한 주소, DHCP+수동 주소, 영구 경로, Wi-Fi 동일 대역: 보존/거부 확인
- [ ] 성공, DAD 실패, 백업 쓰기 실패, 적용 실패, 복원 실패, USB 분리, index 변경, 사용자 수동 설정 변경
- [ ] 창 닫기, 작업 관리자 강제 종료, 재부팅, 같은 관리자 계정으로 재실행, 동시 실행
- [ ] 0.1.1 DHCP 저널 복원, 일반 빌드의 펌웨어 전송이 UI 및 IPC에서 불가능한지 확인

공식 참조:
- https://learn.microsoft.com/en-us/windows-server/administration/windows-commands/netsh-interface
- https://learn.microsoft.com/en-us/powershell/module/nettcpip/new-netipaddress
- https://learn.microsoft.com/en-us/powershell/module/nettcpip/remove-netipaddress
- https://learn.microsoft.com/en-us/windows/win32/secbp/running-with-administrator-privileges
- https://docs.rs/tauri-build/latest/tauri_build/struct.WindowsAttributes.html

## 설치 종료 및 실패 시 자동 복원

복구 연결 검색 실패 시 PC 네트워크 복원을 시도합니다. TFTP 시작 이후 오류는 플래시 상태가 불확실하므로 120초 안전 대기 후 동일한 네트워크 작업 잠금에서 복원합니다. ACK 성공 시 기존과 같이 대기·복원·웹 확인 순서로 처리합니다. 복원 실패 또는 인증 취소 시 저널을 유지하고 수동 복원 재시도를 안내합니다. 강제 종료 시 즉시 복원을 보장하지 않으며 재실행 시 기존 저널을 복구해야 합니다.
