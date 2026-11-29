# 설치 확인 API (Installer 0.1.22)

GET http://192.168.1.1/cgi-bin/smartsafehub-install-status

```json
{"schema":2,"device_code":"iptime-ax3000sm","build_id":"20260913T070000Z-abcdef123456"}
```

공유기 웹사이트 0.2.35-r3 이상. 제품 릴리스 버전은 Hub에서 게시할 때 결정되므로 ROM의 build_id를 검증된 Factory 매니페스트의 build_id와 비교한다. 제품 버전 표시는 매니페스트를 사용한다. 이전 schema 1 및 API 미지원은 수동 확인 경로를 유지하며 알려진 불일치는 응답이 사라져도 수동 성공으로 우회하지 않는다.

공유기 측은 기본 LAN IPv4 소켓 주소, LAN 상태 및 직접 연결 역방향 경로를 검사하고 ROM과 실제 보드 이름을 확인한다. 기본 fw4 WAN/게스트 입력 차단이 전제이며 특수 SNAT/브리지 환경의 실제 ingress 검증은 별도 실물 테스트가 필요하다.

Installer는 기존 네트워크 복원, 선택 어댑터 및 MAC 재확인, 고정 HTTP 주소, 공개 UI 연속 확인, 프록시/리다이렉트 금지, 2048 bytes 제한을 유지한다. API는 인증된 장치 증명이 아니며 실패 시 펌웨어 재전송하지 않는다.
