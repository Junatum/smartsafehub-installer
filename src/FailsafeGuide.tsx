import { useEffect, useRef, useState } from 'preact/hooks';
import { invoke } from '@tauri-apps/api/core';

type Hint = 'idle'|'waiting'|'press'|'received'|'manual';
export function FailsafeGuide({busy,blocked,verified,error,verify,reset,audio}:{busy:boolean;blocked:boolean;verified:boolean;error:string;verify:(isolated:boolean)=>void;reset:()=>void;audio:{current:AudioContext|null}}){
 const [isolated,setIsolated]=useState(false),[hint,setHint]=useState<Hint>('idle'),[listening,setListening]=useState(false);
 const generation=useRef(0);
 useEffect(()=>()=>{generation.current++;},[]);
 useEffect(()=>{if(hint!=='press')return;const timer=window.setTimeout(()=>setHint('received'),2500);return ()=>window.clearTimeout(timer);},[hint]);
 function cue(){
   try{const ctx=audio.current;if(!ctx||ctx.state!=='running')return;const tone=ctx.createOscillator(),gain=ctx.createGain(),now=ctx.currentTime;tone.frequency.value=880;gain.gain.value=.12;tone.connect(gain);gain.connect(ctx.destination);tone.start(now);tone.stop(now+.25);tone.onended=()=>{tone.disconnect();gain.disconnect();};}catch{/* LED guide remains available */}
 }
 async function start(){
   if(!isolated||busy||blocked||listening)return;
   reset();const id=++generation.current;setListening(true);setHint('waiting');
   try{const ctx=audio.current??new AudioContext();audio.current=ctx;void ctx.resume().catch(()=>{});}catch{/* sound is optional */}
   try{const found=await invoke<boolean>('failsafe_window_hint',{isolated});if(id!==generation.current)return;setHint(found?'press':'manual');if(found)cue();}
   catch{if(id===generation.current)setHint('manual');}
   finally{setListening(false);}
 }
 function manual(){generation.current++;reset();setHint('manual');}
 return <section class="info failsafe-guide" aria-label="OpenWrt Failsafe 진입 안내">
  <strong>2. 수동 WPS 진입 (대체 방법)</strong>
  <p class="muted">자동 진입이 어렵거나 실패했을 때만 사용하세요. 지금은 WPS 버튼만 사용합니다. RESET은 다음 U-Boot 단계에서 사용합니다.</p>
  <div class="failsafe-connection" aria-label="PC와 공유기 LAN1 직결 개념도">
    <span>PC</span><span class="failsafe-wire" aria-hidden="true"/><span>LAN1</span><span class="muted">WAN 분리</span>
  </div>
  <label class="check"><input type="checkbox" checked={isolated} disabled={busy||blocked} onChange={e=>{generation.current++;setHint('idle');reset();setIsolated(e.currentTarget.checked);}}/>PC를 AX3000SM의 LAN1에 직접 연결했고, WAN·Wi-Fi·VPN 및 다른 네트워크를 분리했습니다.</label>
  {!verified&&<>
   <div class="failsafe-instructions">
    <div><b>1</b><span>공유기의 전원 케이블만 분리하세요. LAN1은 연결해 둡니다.</span></div>
    <div><b>2</b><span>아래 감지를 시작하고, 아무 버튼도 누르지 않은 채 전원을 연결하세요.</span></div>
    <div><b>3</b><span>CPU LED가 빠르게 점멸하면 <strong>WPS를 짧게 한 번</strong> 누르고 놓으세요. 매우 빠른 점멸이 계속되는지 확인하세요.</span></div>
   </div>
   <div class={`failsafe-cue ${hint==='press'?'failsafe-press':''}`} role="status" aria-live={hint==='press'?'assertive':'polite'}>
    {hint==='idle'?'전원을 끈 다음 감지를 시작하세요.':hint==='waiting'?'부팅 신호 대기 중 (최대 45초) · 전원을 연결하고 CPU LED를 보세요.':hint==='press'?'지금 WPS 버튼을 짧게 누르세요! 신호는 진입 시점의 힌트이며 성공 확인은 아닙니다.':hint==='received'?'부팅 신호를 받았습니다. 매우 빠른 LED 점멸을 확인한 뒤 연결 확인을 누르세요. 놓쳤다면 전원을 껐다 켜서 다시 시도하세요.':'LED를 보며 수동으로 진입하세요. 신호 미수신은 진입 실패를 의미하지 않습니다.'}
   </div>
   <div class="website-actions"><button class="primary" disabled={!isolated||busy||blocked||listening} onClick={()=>void start()}>{listening?'부팅 신호 감지 중…':hint==='idle'?'부팅 신호 감지 시작':'부팅 신호 다시 감지'}</button><button class="subtle" disabled={!isolated||busy||blocked} onClick={manual}>수동 LED 안내 / 이미 진입함</button></div>
   <p class="muted">신호보다 LED가 먼저 보이면 즉시 WPS를 누르세요. 감지를 기다릴 필요가 없습니다. 일반 부팅을 했다면 전원 분리부터 다시 시도하세요.</p>
   <button class="primary" disabled={!isolated||busy||blocked} onClick={()=>{generation.current++;setHint('manual');verify(isolated);}}>{busy?'Failsafe 확인 중…':'Failsafe 연결 확인 (삭제 없음)'}</button>
   {error&&<p class="error" role="alert">{error} LAN1과 LED 상태를 확인하세요. 데이터 삭제는 수행하지 않았습니다.</p>}
  </>}
  {verified&&<><p class="failsafe-success" role="status">✓ AX3000SM Failsafe 연결 확인 완료 · 읽기 전용 루트 및 overlay 미마운트 확인</p><p>전원과 LAN1 연결을 유지하세요. 아직 사용자 데이터는 삭제하지 않았습니다.</p><button class="subtle" disabled={busy||blocked} onClick={()=>{manual();}}>진입 안내 다시 보기</button></>}
  <details class="muted"><summary>연결이 되지 않을 때</summary><p>LAN1 포트를 확인하고, WAN·다른 LAN·Wi-Fi·VPN을 분리하세요. LED가 정상 부팅 상태라면 전원을 다시 껐다 켜세요. RESET을 누르거나 mount_root를 실행하지 마세요. UDP 신호는 방화벽 또는 IP 미할당 때문에 놓칠 수 있습니다. 연결 확인 시 PC에 임시 IP 192.168.1.100을 설정하고 SSH로 확인한 후 복원합니다. 시스템 OpenSSH가 필요합니다.</p></details>
 </section>;
}
