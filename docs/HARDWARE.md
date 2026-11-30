# Hardware verification / release gates

현재 두 모델 모두 `recovery_verified=false`. AX3000SE 공개 문서의 복구 주소/파일명과 AX3000SM의 미검증 후보를 기본 빌드에서 사용합니다. AX3000SM은 macOS에서 설치 및 타이머 성공 사례가 보고되었습니다(0.1.12, 2026-11-29). 반복 설치, 오류 복원 및 다른 운영체제 검증 후에만 공식 일반 사용자용 실행 파일을 배포합니다. 이전 사용자 경험의 `192.168.1.2`는 별도 후보로 기록하고 실제 프로필로 자동 폴백하지 않습니다. [RECOVERY.md](RECOVERY.md)

참조:
- https://lists.infradead.org/pipermail/lede-commits/2025-September/026883.html (AX3000SM factory OEM recovery)
- https://openwrt.org/toh/iptime/ax3000se (AX3000SE)
- https://openwrt.org/toh/iptime/a3004t (후속 다단계 지원)

## 실물 검증 항목 (두 모델 각각)

- 모델/하드웨어 revision/순정 펌웨어 버전, OEM 복구 도우미 버전 기록
- 전원과 RESET 동작, LED 상태, 사용 LAN 포트 기록
- OEM 도우미 및 기존 수동 설치에서 사용되는 PC IP/mask, 공유기 IP, TFTP 방향, 포트, 파일명, WRQ/RRQ 및 추가 핸드셰이크 확인
- 복구 모드의 모델 식별 신호와 잘못된 이미지 방지 조건 확인
- Windows 내장 NIC 및 USB LAN, 다중 NIC/Wi-Fi/가상 NIC 환경에서 읽기 전용 조회 검증
- 다음 단계 IP 관리 구현 후 DHCP/고정 IP/취소/프로세스 종료/재부팅 복구 검증
- 유효 이미지, 손상 이미지, 모델 불일치, SHA-256 불일치, 인터넷 단절, TFTP timeout 및 실제 부팅 실패 테스트
- 설치 후 제품과 모델/버전 확인 및 기존 PC 설정 복원

기본 빌드는 AX3000SM/SE의 연결 검색 및 실제 전송을 지원합니다. 개발 중 테스트는 여분 장비에서만 수행합니다. 제품 배포 전 모든 필수 검증을 기록하고 통과해야 합니다.
