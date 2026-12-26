const stages:Record<string,string>={security_check:'공유기 연결 확인 중…',network_dhcp:'PC 설정 확인 중…',network_manual:'PC 설정 확인 중…',network_unknown:'PC 설정 확인 중…',support:'관리자 비밀번호 확인 중…',arming:'공유기 준비 중…',reconnecting:'공유기를 다시 시작하고 연결하는 중…',ready:'확인 완료 · 공유기를 원래대로 다시 켜는 중…',returning:'공유기가 정상으로 켜졌는지 확인 중…',inspecting:'공유기 상태 확인 중…',inspect_retry:'공유기에 다시 연결하는 중…',waiting_return:'삭제하지 않고 중단 · 공유기가 다시 켜지기를 기다리는 중…',normal_api_returned:'공유기가 다시 켜졌습니다. 웹사이트에서 직접 확인해 주세요.',approval:'데이터 삭제 동의 대기 중…',preparing:'기존 데이터를 삭제하고 복원을 준비하는 중…'};
export function pilotStageLabel(stage:string):string {return Object.prototype.hasOwnProperty.call(stages,stage)?stages[stage]:'공유기 확인 중…';}

// Local conservative UI timer (not the router's authoritative session clock).
export function pilotRemaining(start:number,now:number,limit:number):number {return Math.max(0,Math.ceil((start+limit*1000-now)/1000));}
