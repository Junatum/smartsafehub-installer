// Turns fixed native messages into everyday wording for display only.
// Program state, retry rules and diagnostics keep using the original message.
import {SUPPORT_EMAIL} from './legal.ts';

export const supportGuide=`문의할 때는 아래의 ‘진단 정보 다운로드’로 저장한 파일을 ${SUPPORT_EMAIL}으로 보내 주세요.`;
const CONNECT='공유기 전원이 켜져 있고 케이블이 LAN1에 꽂혀 있는지 확인하고, Wi-Fi와 VPN을 꺼 주세요.';
const CONTACT=`계속되면 아래의 ‘진단 정보 다운로드’로 저장한 파일을 ${SUPPORT_EMAIL}으로 보내 주세요.`;
export const ERASE_UNKNOWN='기존 데이터 삭제가 이미 시작되었을 수 있습니다. 전원과 LAN1 케이블을 그대로 두고, 다시 시도하거나 공유기를 재시작하지 마세요. '+supportGuide;
const GENERIC=`작업을 마치지 못했습니다. ${CONNECT} ${CONTACT}`;

// Words that a home user should not need to know. LAN1, WAN, WPS, RESET and LED are printed on the router.
export const JARGON=/LEB|UBI|ARP|\bMAC\b|SSH|\bAPI\b|TFTP|UART|U-?Boot|Failsafe|Sysupgrade|Factory|manifest|SHA-?256|\bROM\b|build_id|overlay|DHCP|\bIP\b|IPv4|LuCI|JSON|HTTP|OEM|UAC|PowerShell|npm |docs\/|\bping\b|\bGUI\b|\broot\b|\bUDP\b|iproute2|polkit|osascript|ubirmvol|DNS|Host Key|라우팅|인터페이스|어댑터|서브넷|볼륨|부트로더|게이트웨이|호스트|채널|직렬화|무결성|인덱스|난수|디렉터리|잠금|세션|\[[A-Za-z_]+(?::[A-Za-z0-9_]+)?\]/;

// Errors raised before any change, which the ‘자동으로 바꾸기’ button can resolve. The code must
// lead the message, so a failure that only mentions it later never offers the button.
const ADDRESS_FIXABLE=/^\[Q_DHCP\]|^\[win_network_baseline(?!_interface_count)|^IPv4 설정 또는 DHCP Client ID/;
export function needsAutomaticAddress(error:unknown):boolean {
  return typeof error==='string'&&ADDRESS_FIXABLE.test(error);
}

const rules:[RegExp,string][]=[
  [/\[Q_OEM\]/,'이미 제조사 펌웨어가 설치되어 있습니다.'],
  [ADDRESS_FIXABLE,'PC의 유선 연결이 주소를 자동으로 받도록 설정되어 있지 않아 멈췄습니다. ‘자동으로 바꾸기’를 눌러 주세요.'],
  [/win_network_dhcp|자동 설정 변경을 확인하지/,`PC의 유선 연결을 자동으로 바꾸지 못했습니다. PC의 네트워크 설정에서 유선 연결이 주소를 자동으로 받도록(DHCP) 직접 바꾼 뒤 다시 확인해 주세요. ${CONTACT}`],
  [/\[Q_UNKNOWN\]/,'공유기가 요청을 처리했는지 확인하지 못했습니다. 전원을 켜 둔 채 다시 시도하지 말고 공유기 상태를 먼저 확인해 주세요.'],
  [/TFTP 전송 결과|전송 작업이 중단/,'펌웨어가 모두 전달됐는지 확인하지 못했습니다. 전원을 끄지 말고 공유기 상태를 확인해 주세요. 자동으로 다시 보내지 않습니다.'],
  [/RECOVERY_APPROVAL_EXPIRED/,'승인할 수 있는 시간이 지나 중단했습니다.'],
  [/RECOVERY_KEY_MISSING|OEM 저장공간 복원 계약/,'지금 설치된 펌웨어에서는 자동 준비를 사용할 수 없습니다. ‘버튼으로 직접 준비’를 이용해 주세요.'],
  [/RECOVERY_KEY_FORBIDDEN|API 접근을 거부/,'공유기가 자동 준비를 허용하지 않았습니다. 관리자 비밀번호를 설정했다면 공유기 웹사이트에서 SmartSafeHub를 최신 버전으로 업데이트한 뒤 다시 시도하거나, 아래의 ‘버튼으로 직접 준비’를 이용해 주세요.'],
  [/공유기 인증 실패|비밀번호 인증을 확인/,'공유기 관리자 비밀번호가 맞지 않거나 공유기가 아직 켜지는 중입니다. 확인한 뒤 다시 입력해 주세요.'],
  [/ADMIN|win_network_admin/,'관리자 권한이 필요합니다. 프로그램을 다시 실행하고 Windows의 권한 요청에서 ‘예’를 눌러 주세요.'],
  [/탐색 권한이 거부|로컬 네트워크 접근/,'이 프로그램이 공유기에 연결하도록 허용해 주세요. Mac에서는 시스템 설정 → 개인정보 보호 및 보안 → 로컬 네트워크에서 허용할 수 있습니다.'],
  [/관리자 인증을 취소/,'관리자 승인이 취소되었습니다. 다시 시도한 뒤 승인해 주세요.'],
  [/이전 관리자 권한 요청/,`이전 관리자 승인 요청이 끝나지 않았을 수 있습니다. 열려 있는 승인 창을 모두 닫아 주세요. PC 설정을 되돌리는 데 필요한 기록은 보관하고 있습니다. ${CONTACT}`],
  [/관리자 인증에 실패|관리자 인증 요청 결과|관리자 권한 세션|관리자 인증 후/,`관리자 승인을 마치지 못했습니다. 다시 시도한 뒤 승인 창을 확인해 주세요. ${CONTACT}`],
  [/관리자 인증 도구|인증 도구를 확인/,'이 PC에서 관리자 승인 창을 열 수 없습니다. 관리자 계정으로 로그인했는지 확인해 주세요.'],
  [/방화벽/,'Windows 방화벽이 설치에 필요한 통신을 막고 있거나 설정을 정리하지 못했습니다. ‘PC 설정 되돌리기’가 보이면 먼저 누르고, 보안 프로그램이 막고 있지 않은지 확인해 주세요.'],
  [/win_network_config_changed|네트워크 서비스 또는 위치가 변경|기존 (?:DHCP|네트워크) 설정이 변경|수동 설정이 변경|수동 변경되어/,'PC의 네트워크 설정이 도중에 바뀌어 자동으로 되돌리지 못했습니다. PC의 유선 네트워크 설정을 직접 확인해 주세요. 되돌리는 데 필요한 기록은 보관하고 있습니다.'],
  [/win_network_(?:pending|rollback)|이전 네트워크 설정을 먼저|이전 복구 기록|복구 기록이 남아/,'이전에 바꾼 PC 설정이 아직 남아 있습니다. ‘PC 설정 되돌리기’를 먼저 눌러 주세요.'],
  [/win_network_baseline|DHCP Client ID|DHCP 주소 또는 추가/,'이 PC의 유선 네트워크 설정은 안전하게 바꾸고 되돌릴 수 없어 그대로 두었습니다. PC의 유선 네트워크 설정에서 주소를 자동으로 받도록(DHCP) 바꾼 뒤 다시 시도해 주세요.'],
  [/충돌|이미 사용 중입니다|이미 사용 중|win_network_(?:address_in_use|subnet_conflict)|게이트웨이 경로만/,'다른 네트워크 연결과 겹칩니다. Wi-Fi와 VPN을 끄고, 공유기와 연결한 케이블을 뺀 다른 유선 연결을 모두 분리해 주세요.'],
  [/다른 기기|대상 변경|대상이 변경|대상 연결이 달라|연결 정보가 일치하지|복구 대상 주소|동일한 복구 MAC|연결이 달라졌/,'처음 확인한 공유기와 다른 기기가 연결되었을 수 있어 중단했습니다. LAN1에 연결된 공유기를 확인하고 처음부터 다시 시작해 주세요.'],
  [/win_network_adapter|어댑터가 변경|어댑터 변경|어댑터 이름|유선 어댑터를 다시|일시적으로 끊어/,'유선 연결이 끊어졌거나 바뀌었습니다. 처음에 사용한 LAN 케이블이나 USB 어댑터를 다시 연결해 주세요.'],
  [/win_network_boot_|직접 연결 경로|직접 경로|유선 경로|LAN1 연결과 공유기 주소|LAN1 직결|LAN1 주소|공유기 정보를 읽지|Failsafe 대상|Failsafe 주소|Failsafe SSH/,`공유기와 연결하지 못했습니다. ${CONNECT}`],
  [/공유기 웹사이트를 안전하게|확인된 공유기 웹사이트/,`공유기 웹사이트를 열지 못했습니다. ${CONNECT} 주소는 192.168.1.1입니다.`],
  [/제조사 관리 페이지 연결/,`제조사 관리 페이지에 연결하지 못했습니다. 공유기가 아직 켜지는 중일 수 있으니 잠시 후 다시 시도해 주세요. ${CONNECT}`],
  [/win_network_|임시 (?:고정 )?IP|부팅 확인용|네트워크 (?:조회|작업|명령|서비스)/,`PC의 네트워크 연결을 준비하지 못했습니다. ${CONNECT} ‘PC 설정 되돌리기’가 보이면 먼저 눌러 주세요.`],
  [/원본 \.bin과/,'선택한 모델의 제조사 펌웨어가 아닙니다. 그 모델의 16.01.8 또는 15.36.6 버전 원본 파일을 선택해 주세요.'],
  [/TFTP 용량|TFTP 전송 용량/,'선택한 파일이 비어 있거나 너무 큽니다. 올바른 펌웨어 파일인지 확인해 주세요.'],
  [/파일 유효 시간|파일 준비 유효|파일 만료|이미 사용했거나/,'준비한 파일의 사용 시간이 부족합니다. 파일을 다시 준비해 주세요.'],
  [/무결성 확인/,'받은 펌웨어 파일이 손상되었습니다. 다시 다운로드해 주세요.'],
  [/LEB|UBI|overlay|ubirmvol|U-Boot|저장공간 (?:변경|최적화 조건)|부트로더|부트 주소|Failsafe (?:인증|상태|재검증)|OpenWrt|Q_IDENTITY|RECOVERY_INSPECT_REMOTE|자동 복구 지원 검사|복원 준비 결과가 사전|복구 MAC/,`공유기의 상태가 지원하는 조건과 맞지 않아 중단했습니다. ${CONTACT}`],
  [/RECOVERY_INSPECT_|RECOVERY_KEY_|보안 연결|재부팅 후 선택한|재접속 시간|정상 부팅 확인 시간|자동 복구 SSH/,`공유기를 확인하는 중 연결이 끊어졌습니다. ${CONNECT}`],
  [/Sysupgrade|추가 이미지/,'추가 설치 파일을 준비하지 못했습니다. 처음부터 다시 진행해 주세요.'],
];
// The erase command may have run. This always wins over every other cause.
const eraseUnknown=/삭제가 시작되었을 수|삭제 결과 불명|삭제 결과 수신 후|삭제 완료 후|복원 준비 (?:작업 )?결과를 확인|자동 복원 결과를 확인|이미 복원 준비를 시도/;
const restored=' 기존 PC 네트워크 설정을 자동 복원했습니다.';

export function plainError(raw:unknown):string {
  const text=(typeof raw==='string'?raw:String(raw)).trim();
  if(!text)return '';
  const pcRestored=text.endsWith(restored);
  const restoreFailed=/자동 복원 실패:|\[win_network_rollback\]$|PC (?:설정 복원 실패|네트워크를 복원하지)/.test(text);
  const cause=text.split(' 자동 복원 실패:')[0].replace(restored,'').trim();
  let main:string;
  if(eraseUnknown.test(text))main=ERASE_UNKNOWN;
  else {
    const rule=rules.find(([pattern])=>pattern.test(cause));
    main=rule?rule[1]:JARGON.test(cause)?GENERIC:cause;
    if(rule||main===GENERIC){
      if(/삭제(?:하지|를 시작하지| 명령을 보내지| 요청은 보내지)/.test(cause))main+=' 데이터는 삭제하지 않았습니다.';
      if(/비밀번호를 공유기에 보내지/.test(cause))main+=' 비밀번호는 공유기에 보내지 않았습니다.';
      if(/자동 요청을 반복하지|자동 복구 요청 이후|세션 만료/.test(cause))main+=' 공유기 전원을 켜 둔 채 5분 정도 기다린 뒤, 정상으로 켜졌는지 확인하기 전에는 다시 시도하지 마세요.';
    }
  }
  if(restoreFailed)return main+' PC 설정은 아직 되돌리지 못했습니다. ‘PC 설정 되돌리기’를 눌러 주세요.';
  return pcRestored?main+' PC 설정은 원래대로 돌려놓았습니다.':main;
}
// Kept for the diagnostic file, so that support can still see the exact cause.
export function originalError(raw:unknown):string {
  const text=typeof raw==='string'?raw.trim():String(raw);
  return plainError(raw)===text?'':text;
}

// Windows only: the current PC address cannot reach the router, so the same read-only
// check may run once with a temporary address. Other failures must stop.
export function needsTemporaryAddress(error:unknown):boolean {
  return typeof error==='string'&&/^\[win_network_boot_(?:address|route|arp|neighbor)\]/.test(error);
}
