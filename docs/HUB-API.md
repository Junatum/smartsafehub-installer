# 기존 Firmware Resolve API 최초 설치 계약 v1

Hub 1.4.213 / Installer 0.1.4. 기존 공유기의 Sysupgrade 요청 및 응답은 그대로 유지하며 별도의 URL을 만들지 않는다. 기존 다운로드 경로, 토큰 및 철회 정책을 재사용한다.

## 요청

`POST https://www.smartsafehub.com/api/v1/firmware/resolve` (`Content-Type: application/json`)

```json
{"schema":1,"device_code":"iptime-ax3000sm","channel":"stable","purpose":"install"}
```

`purpose` 누락 또는 `upgrade`는 기존 업데이트 응답이다. `install`은 로그인 없이 Stable AX3000SM/SE만 허용한다. `current_build_id`는 생략하거나 빈 문자열이어야 한다. Beta, 미지원 모델 및 잘못된 요청은 HTTP 400, 공개 릴리스/Factory 부재 또는 잘못된 메타데이터는 HTTP 503을 반환한다. 성공한 production/stable 공개 승인 릴리스 중 최신 버전에서 정확히 하나의 Factory 이미지를 선택한다. 최신 릴리스가 잘못된 경우 이전 릴리스로 자동 폴백하지 않는다. 응답은 `Cache-Control: private, no-store`로 반환한다. 실제 파일 존재 여부는 다운로드 시, 바이트 해시는 Installer에서 확인한다.

## 응답

HTTP 200의 본문은 아래 JSON 객체 자체이다. 별도의 서명이나 Base64 래퍼는 없다. HTTPS 서버 인증을 신뢰하며, 파일 자체는 제공된 SHA-256으로 검증한다.

```json
{
  "schema": 1,
  "device_code": "iptime-ax3000sm",
  "profile": "iptime_ax3000sm",
  "channel": "stable",
  "image_kind": "factory",
  "build_id": "example-build",
  "version": "1.0.0",
  "filename": "openwrt-iptime_ax3000sm-squashfs-factory.bin",
  "size_bytes": 10000000,
  "sha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  "issued_at": 1800000000,
  "expires_at": 1800000900,
  "download_url": "https://www.smartsafehub.com/firmware/download/iptime-ax3000sm/stable/example-build/openwrt-iptime_ax3000sm-squashfs-factory.bin/?token=example"
}
```

위는 형식 예시이며 실제 펌웨어 정보가 아니다. 필드 누락, 추가 필드, 중복 필드, 잘못된 타입은 실패한다. 서버는 실제 `build_id`, `release_version`(X.Y.Z), `filename`, `size_bytes`, `sha256`을 사용한다. 경로 구성요소는 ASCII 영숫자 및 `._-`만 허용한다(단독 `.`/`..` 금지). 실제 build_id는 128자, 파일명은 200자 이하. `sha256`은 소문자 64자리 hex. `issued_at` 및 `expires_at`은 UTC Unix 초 정수, 만료는 발급 후 최대 900초 및 토큰 만료 이내. Installer는 미래 발급 시각 최대 60초 오차를 허용하고 만료를 다운로드 전후 및 향후 사용 직전에 확인한다.

## 다운로드 및 검증

- 고정 Hub HTTPS POST → 응답 필드/모델/채널/이미지 종류/유효 기간/다운로드 URL 검사 → HTTPS GET → 정확한 바이트 수 및 SHA-256 확인 → 만료 재검사 → 메모리 보관.
- URL은 `www.smartsafehub.com` HTTPS 기본 포트, 정확한 `/firmware/download/<device_code>/stable/<build_id>/<filename>/` 경로와 `token` 1개만 허용한다. Django URL 인코딩된 토큰을 허용한다. URL 토큰은 UI 및 오류/로그에 기록하지 않는다.
- HTTP 200만 허용하고 리다이렉트, 프록시, 압축 응답, 사용자 지정 URL은 차단한다. HTTPS TLS 인증서 검증은 유지한다. 연결 10초, 요청별 전체 180초 제한. 메타데이터 32 KiB, 파일 최대 `tftp::MAX_IMAGE`(32 MiB - 1024 B). Content-Length가 없어도 제한된 읽기로 검사한다.
- 실패하면 이전 캐시도 제거한다. 모델 전환/모드 전환/프로그램 종료 시 메모리 캐시를 폐기한다. 실제 파일 시스템에 저장하지 않고 UI에는 파일명, 버전, 크기, 해시, 만료만 전달한다. 0.1.5에서는 실험실 전용 AX3000SE 전송 IPC가 검증된 메모리 캐시만 소비한다. 일반 빌드에서는 차단한다. 다운로드 중 종료하면 파일은 남지 않는다. 이후 설치 시점에는 모델 및 만료를 다시 검증하고, 가능하면 서버의 폐기 정책을 온라인 준비 시 재확인해야 한다.

## 운영 및 제한

Hub 1.4.213 서버 패치 배포 후 Installer 0.1.4 이상을 빌드한다. 별도 운영 키 생성, 환경변수, 공개키 등록은 필요 없다. 기존 Django 다운로드 토큰 서명 및 만료 정책은 유지한다. HTTPS 서버와 DB의 SHA-256 정보가 신뢰 기준이므로 서버와 해시가 동시에 변조되면 독립적으로 탐지할 수 없다. 펌웨어 릴리스의 독립 서명 및 Windows EXE 코드 서명은 별도 작업이다. 이미 다운로드한 파일의 오프라인 철회는 보장하지 않는다. 실제 Factory 다운로드 및 실물 기기 검증은 남아 있다. 일반 빌드의 TFTP 전송 잠금은 유지한다. 0.1.10부터 AX3000SM/SE 실험실 빌드 검증은 [RECOVERY.md](RECOVERY.md)를 참고한다.
