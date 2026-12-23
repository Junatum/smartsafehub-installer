import { useEffect, useRef, useState } from 'preact/hooks';
import { invoke } from '@tauri-apps/api/core';

type Hint = 'idle'|'waiting'|'press'|'received'|'manual';
export function FailsafeGuide({q=false,busy,blocked,verified,error,verify,reset,audio}:{q?:boolean;busy:boolean;blocked:boolean;verified:boolean;error:string;verify:(isolated:boolean)=>void;reset:()=>void;audio:{current:AudioContext|null}}){
 const [isolated,setIsolated]=useState(false),[hint,setHint]=useState<Hint>('idle'),[listening,setListening]=useState(false);
 const generation=useRef(0);
 const [auto,setAuto]=useState(false);
 const latest=useRef(verify);
 latest.current=verify;
 // Only a user-selected, non-destructive check can follow the UDP hint.
 useEffect(()=>{
   if(!q||!auto||!isolated||busy||blocked||verified||hint!=='received')return;
   const id=generation.current;
   const timer=window.setTimeout(()=>{
     if(generation.current!==id)return;
     generation.current++;setHint('manual');setAuto(false);latest.current(true);
   },4500);
   return ()=>window.clearTimeout(timer);
 },[q,auto,isolated,busy,blocked,verified,hint]);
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
  <strong>{q?'AX3000Q · WPS로 Failsafe 진입':'2. 수동 WPS 진입 (대체 방법)'}</strong>
  <p class="muted">{q?'관리자 승인 후 임시 IP를 설정하고 SSH로 상태를 확인합니다. 직접 추가한 192.168.1.100 주소는 먼저 해제하세요.':'자동 진입이 안 될 때 사용하세요.'} 지금은 WPS만 누르세요. RESET은 다음 U-Boot 복구 단계에서 사용합니다.</p>
  <div class="failsafe-connection" aria-label="PC와 공유기 LAN1 직결 개념도">
    <span>PC</span><span class="failsafe-wire" aria-hidden="true"/><span>LAN1</span><span class="muted">WAN 분리</span>
  </div>
  <label class="check"><input type="checkbox" checked={isolated} disabled={busy||blocked} onChange={e=>{generation.current++;setHint('idle');reset();setAuto(false);setIsolated(e.currentTarget.checked);}}/>PC를 {q?'AX3000Q':'AX3000SM'}의 LAN1에 직접 연결했고, WAN·Wi-Fi·VPN 및 다른 네트워크를 분리했습니다.</label>
  {!verified&&<>
   <div class="failsafe-instructions">
    <div><b>1</b><span>전원 케이블만 분리하세요. LAN1은 유지하세요.</span></div>
    <div><b>2</b><span>아래 감지를 시작한 뒤 버튼을 누르지 말고 전원을 연결하세요.</span></div>
    <div><b>3</b><span>CPU LED(상태 표시등)가 빠르게 깜빡이면 <strong>WPS를 짧게 한 번</strong> 눌렀다 놓으세요. 매우 빠르게 계속 깜빡이는지 확인하세요.</span></div>
   </div>
   <div class={`failsafe-cue ${hint==='press'?'failsafe-press':''}`} role="status" aria-live={hint==='press'?'assertive':'polite'}>
    {hint==='idle'?'전원을 끈 다음 감지를 시작하세요.':hint==='waiting'?'부팅 신호 대기 중 (최대 45초) · 전원을 연결하고 CPU LED를 보세요.':hint==='press'?'지금 WPS 버튼을 짧게 누르세요! 이 신호는 버튼을 누를 시점을 알려줄 뿐, 진입 성공을 뜻하지 않습니다.':hint==='received'&&q&&auto?'잠시 후 연결만 자동 확인합니다.':hint==='received'?'부팅 신호를 받았습니다. LED가 매우 빠르게 깜빡이면 연결 확인을 누르세요. 놓쳤다면 전원을 껐다 켜세요.':'LED를 보며 수동으로 진입하세요. 신호가 없어도 진입할 수 있습니다.'}
   </div>
   {q&&<label class="check"><input type="checkbox" disabled={!isolated||busy||blocked||listening} checked={auto} onChange={e=>setAuto(e.currentTarget.checked)}/>부팅 신호 감지 약 7초 후 임시 IP를 설정하고 연결만 자동 확인합니다. 삭제나 전송은 하지 않습니다.</label>}
   <div class="website-actions"><button class="primary" disabled={!isolated||busy||blocked||listening} onClick={()=>void start()}>{listening?'부팅 신호 감지 중…':hint==='idle'?'부팅 신호 감지 시작':'부팅 신호 다시 감지'}</button><button class="subtle" disabled={!isolated||busy||blocked} onClick={manual}>수동 LED 안내 / 이미 진입함</button></div>
   <p class="muted">LED가 먼저 빠르게 깜빡이면 감지를 기다리지 말고 WPS를 누르세요. 일반 부팅되었다면 전원 분리부터 다시 시작하세요.</p>
   <button class="primary" disabled={!isolated||busy||blocked} onClick={()=>{generation.current++;setHint('manual');verify(isolated);}}>{busy?'복구 연결 확인 중…':'복구 연결 확인 (삭제 없음)'}</button>
   {error&&<p class="error" role="alert">{error} LAN1과 LED 상태를 확인하세요. 데이터 삭제는 수행하지 않았습니다.</p>}
  </>}
  {verified&&<><p class="failsafe-success" role="status">✓ {q?'AX3000Q':'AX3000SM'} 복구 연결 및 안전 검사 완료</p><p>전원과 LAN1 연결을 유지하세요. 아직 사용자 데이터는 삭제하지 않았습니다.</p><button class="subtle" disabled={busy||blocked} onClick={()=>{manual();}}>진입 안내 다시 보기</button></>}
  <details class="muted"><summary>연결이 되지 않을 때</summary><p>LAN1 연결을 확인하고 WAN·다른 LAN·Wi-Fi·VPN은 분리하세요. 일반 부팅되었다면 전원을 껐다 켜세요. RESET이나 mount_root는 사용하지 마세요. 방화벽 등으로 부팅 신호를 놓칠 수 있습니다. 연결 검사 시 임시 IP(192.168.1.100)를 사용하며 Windows에서는 내장 SSH를 사용합니다. macOS와 Linux에서는 시스템 OpenSSH가 필요합니다. 검사 후 PC 설정을 복원합니다.</p></details>
 </section>;
}
