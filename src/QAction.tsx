import {useRef,useState} from 'preact/hooks';

type Props={upgrade:boolean;disabled:boolean;busy:boolean;run:(password:string)=>void};
export function QAction({upgrade,disabled,busy,run}:Props){
 const input=useRef<HTMLInputElement>(null);
 const [isolated,setIsolated]=useState(false);
 const [filled,setFilled]=useState(false);
 function submit(){
   const field=input.current;
   if(disabled||busy||!isolated||!field?.value)return;
   const password=field.value;
   field.value='';
   setFilled(false);
   run(password);
 }
 return <section class="info q-action">
    <strong>{upgrade?'2단계 · Sysupgrade로 저장공간 확장':'버튼 없이 Failsafe로 진입'}</strong>
    <p>{upgrade?'공유기 웹사이트에서 관리자 비밀번호를 먼저 설정하세요. 같은 빌드의 이미지를 검증하고 설정 보존을 요청합니다. 중요한 정보는 먼저 백업하세요.':'관리자 인증 후 공유기를 한 번 재부팅하고 연결을 자동 확인합니다. WPS나 RESET을 누르지 마세요. 설정 삭제는 이후 별도로 승인합니다.'}</p>
    <label class="check"><input type="checkbox" checked={isolated} disabled={disabled||busy} onChange={e=>setIsolated(e.currentTarget.checked)}/>WAN과 다른 LAN, Wi-Fi, VPN을 끄고 PC와 LAN1만 연결했습니다.</label>
    <div class="q-submit">
     <label>공유기 관리자 비밀번호 <input ref={input} type="password" autocomplete="off" maxLength={512} disabled={disabled||busy}
      onInput={e=>setFilled(!!e.currentTarget.value)}/></label>
     <button class="primary" disabled={disabled||busy||!isolated||!filled} onClick={submit}>{busy?'확인 중…':upgrade?'설치 전 최종 확인':'자동 Failsafe 시작'}</button>
    </div>
 </section>;
}
