import { useEffect, useRef, useState } from 'preact/hooks';
import { invoke } from '@tauri-apps/api/core';
import { Problem } from './Problem.tsx';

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
 return <section class="info failsafe-guide" aria-label="버튼으로 공유기 준비">
  <strong>버튼으로 직접 준비</strong>
  {!verified&&<>
   <p class="muted">자동으로 되지 않을 때 사용하세요. 지금은 WPS 버튼만 누르고, RESET은 다음 단계에서 사용합니다.</p>
   <label class="check"><input type="checkbox" checked={isolated} disabled={busy||blocked} onChange={e=>{generation.current++;setHint('idle');reset();setAuto(false);setIsolated(e.currentTarget.checked);}}/>Wi-Fi와 VPN을 끄고 다른 케이블을 모두 뺀 뒤, PC와 {q?'AX3000Q':'AX3000SM'}의 LAN1만 연결했습니다.</label>
   <div class="failsafe-instructions">
    <div><b>1</b><span>전원 케이블만 빼세요. LAN1은 그대로 두세요.</span></div>
    <div><b>2</b><span>‘안내 시작’을 누른 뒤, 공유기 버튼은 누르지 말고 전원을 연결하세요.</span></div>
    <div><b>3</b><span>CPU LED(상태 표시등)가 빠르게 깜빡이면 <strong>WPS를 짧게 한 번</strong> 눌렀다 놓으세요. 더 빠르게 계속 깜빡이면 준비된 것입니다.</span></div>
   </div>
   <div class={`failsafe-cue ${hint==='press'?'failsafe-press':''}`} role="status" aria-live={hint==='press'?'assertive':'polite'}>
    {hint==='idle'?'전원을 끈 다음 안내를 시작하세요.':hint==='waiting'?'공유기가 켜지기를 기다리는 중 (최대 45초) · 전원을 연결하고 CPU LED를 보세요.':hint==='press'?'지금 WPS 버튼을 짧게 누르세요! 누를 때를 알려주는 안내이며, 준비가 끝났다는 뜻은 아닙니다.':hint==='received'&&q&&auto?'잠시 후 자동으로 확인합니다.':hint==='received'?'CPU LED가 매우 빠르게 깜빡이면 ‘준비됐는지 확인’을 누르세요. 놓쳤다면 전원을 껐다 켜세요.':'CPU LED를 보면서 WPS를 누르세요. 이미 빠르게 깜빡이면 ‘준비됐는지 확인’을 누르세요.'}
   </div>
   {q&&<label class="check"><input type="checkbox" disabled={!isolated||busy||blocked||listening} checked={auto} onChange={e=>setAuto(e.currentTarget.checked)}/>WPS를 누른 뒤 자동으로 확인합니다. 데이터 삭제나 설치는 하지 않습니다.</label>}
   <div class="website-actions"><button class={hint==='idle'?'primary':'subtle'} disabled={!isolated||busy||blocked||listening} onClick={()=>void start()}>{listening?'기다리는 중…':hint==='idle'?'안내 시작':'안내 다시 시작'}</button><button class="subtle" disabled={!isolated||busy||blocked} onClick={manual}>이미 빠르게 깜빡여요</button>
   <button class={hint==='idle'?'subtle':'primary'} disabled={!isolated||busy||blocked} onClick={()=>{generation.current++;setHint('manual');verify(isolated);}}>{busy?'확인 중…':'준비됐는지 확인 (삭제 없음)'}</button></div>
   <Problem text={error} note="기존 데이터는 그대로입니다."/>
  </>}
  {verified&&<><p class="failsafe-success" role="status">✓ {q?'AX3000Q':'AX3000SM'} 준비 완료</p><p>전원과 LAN1 연결을 유지하세요. 아직 데이터는 삭제하지 않았습니다.</p><button class="subtle" disabled={busy||blocked} onClick={()=>{manual();}}>안내 다시 보기</button></>}
  {!verified&&<details class="muted"><summary>연결이 되지 않을 때</summary><p>LAN1만 연결되어 있는지 확인하세요. 공유기가 평소처럼 켜졌다면 전원을 빼고 처음부터 다시 하세요. CPU LED가 먼저 빠르게 깜빡이면 안내를 기다리지 말고 바로 WPS를 누르세요. RESET은 누르지 마세요. PC 설정은 확인할 때만 잠시 바꾸고 되돌립니다.</p></details>}
 </section>;
}
