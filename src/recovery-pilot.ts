const stages:Record<string,string>={security_check:'공유기 보안 연결 확인 중…',network_dhcp:'기존 DHCP 설정 유지 중…',network_manual:'기존 수동 IP 설정 유지 중…',network_unknown:'기존 네트워크 설정 확인 중…',support:'관리자 인증 및 복구 지원 확인 중…',arming:'일회성 자동 복구 요청 저장 중…',reconnecting:'공유기 재부팅 및 복구 SSH 재접속 중…',ready:'자동 복구 환경 확인 완료 · 취소 요청 중…',returning:'정상 부팅 및 관리자 인증 재확인 중…',inspecting:'읽기 전용 UBI 및 U-Boot MAC 검사 중…',inspect_retry:'명령 전송 전 연결 오류 · 동일 장비 읽기 전용 검사 재접속 중…',waiting_return:'삭제 전 실패 · 기존 정상 부팅 API 확인 중…',normal_api_returned:'기존 Host Key의 정상 부팅 API 응답 확인 · 실제 화면 확인 필요',approval:'데이터 삭제 동의 대기 중…',preparing:'기존 복원 엔진으로 공간 확보 중…'};
export function pilotStageLabel(stage:string):string {return Object.prototype.hasOwnProperty.call(stages,stage)?stages[stage]:'자동 복구 시험 중…';}

// Local conservative UI timer (not the router's authoritative session clock).
export function pilotRemaining(start:number,now:number,limit:number):number {return Math.max(0,Math.ceil((start+limit*1000-now)/1000));}
