import {useRef,useState} from 'preact/hooks';

type Props={upgrade:boolean;disabled:boolean;busy:boolean;run:(password:string)=>void;openSite?:()=>void;siteReady?:boolean};
export function QAction({upgrade,disabled,busy,run,openSite,siteReady=false}:Props){
 const input=useRef<HTMLInputElement>(null);
 const [isolated,setIsolated]=useState(false);
 const [filled,setFilled]=useState(false);
 function submit(){
   const field=input.current;
   if(disabled||busy||(upgrade&&!isolated)||!field?.value)return;
   const password=field.value;
   field.value='';
   setFilled(false);
   run(password);
 }
 return <section class="info q-action">
    {!upgrade&&<strong>공유기 자동 준비</strong>}
    <p>{upgrade?'공유기 웹사이트에서 관리자 비밀번호를 먼저 설정하고, 아래에 같은 비밀번호를 입력하세요.':'공유기 관리자 비밀번호를 입력하면 공유기를 한 번 다시 시작해 자동으로 준비합니다. 공유기의 버튼은 누르지 마세요. 아직 데이터는 삭제하지 않습니다.'}</p>
    {openSite&&<button class="subtle q-site" disabled={!siteReady} onClick={openSite}>공유기 웹사이트 열기 <span aria-hidden="true">↗</span></button>}
    {upgrade&&<label class="check"><input type="checkbox" checked={isolated} disabled={disabled||busy} onChange={e=>setIsolated(e.currentTarget.checked)}/>Wi-Fi와 VPN을 끄고 다른 케이블을 모두 뺀 뒤, PC와 공유기 LAN1만 연결했습니다.</label>}
    <div class="q-submit">
     <label>공유기 관리자 비밀번호 <input ref={input} type="password" autocomplete="off" maxLength={512} disabled={disabled||busy}
      onInput={e=>setFilled(!!e.currentTarget.value)}/></label>
     <button class="primary" disabled={disabled||busy||(upgrade&&!isolated)||!filled} onClick={submit}>{busy?'진행 중…':upgrade?'저장공간 넓히기':'공유기 준비 시작'}</button>
    </div>
 </section>;
}
