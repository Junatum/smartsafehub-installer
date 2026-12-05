const stages:Record<string,string>={security_check:'공유기 보안 연결 확인 중…',network_dhcp:'기존 자동 IP 설정 유지 중…',network_manual:'기존 수동 IP 설정 유지 중…',network_unknown:'기존 네트워크 설정 확인 중…',support:'관리자 인증 및 복구 지원 확인 중…',arming:'자동 복구 준비 중…',reconnecting:'공유기 재부팅 및 다시 연결 중…',ready:'복구 모드 확인 완료 · 정상 부팅으로 복귀 요청 중…',returning:'정상 부팅 및 관리자 인증 재확인 중…',inspecting:'저장공간과 기기 주소 안전 검사 중…',inspect_retry:'검사 전 연결 오류 · 같은 공유기에 다시 연결 중…',waiting_return:'삭제 전 오류 · 정상 부팅 확인 중…',normal_api_returned:'같은 공유기의 정상 부팅 응답 확인 · 실제 화면 확인 필요',approval:'데이터 삭제 동의 대기 중…',preparing:'복원에 필요한 저장공간 준비 중…'};
export function pilotStageLabel(stage:string):string {return Object.prototype.hasOwnProperty.call(stages,stage)?stages[stage]:'자동 복구 시험 중…';}

// Local conservative UI timer (not the router's authoritative session clock).
export function pilotRemaining(start:number,now:number,limit:number):number {return Math.max(0,Math.ceil((start+limit*1000-now)/1000));}
