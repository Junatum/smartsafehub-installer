export function pilotHostKeyValid(key:string):boolean {
 return /^AAAAC3NzaC1lZDI1NTE5AAAAI[A-Za-z0-9+/]{43}$/.test(key) && key.length===68;
}
const stages:Record<string,string>={support:'정상 SSH 인증 및 ROM 지원 확인 중…',arming:'일회성 자동 복구 요청 저장 중…',reconnecting:'공유기 재부팅 및 복구 SSH 재접속 중…',ready:'자동 복구 환경 확인 완료 · 취소 요청 중…',returning:'정상 부팅 및 관리자 인증 재확인 중…',inspecting:'읽기 전용 UBI 및 U-Boot MAC 검사 중…',approval:'데이터 삭제 동의 대기 중…',preparing:'기존 복원 엔진으로 공간 확보 중…'};
export function pilotStageLabel(stage:string):string {return Object.prototype.hasOwnProperty.call(stages,stage)?stages[stage]:'자동 복구 시험 중…';}
