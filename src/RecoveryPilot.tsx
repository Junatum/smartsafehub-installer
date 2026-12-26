import { useEffect, useRef, useState } from 'preact/hooks';
import { listen } from '@tauri-apps/api/event';
import { Problem } from './Problem.tsx';
import { pilotStageLabel, pilotRemaining } from './recovery-pilot.ts';

export function RecoveryPilot({busy,blocked,run,restore,restoreBlocked}:{busy:boolean;blocked:boolean;run:(password:string,isolated:boolean)=>Promise<void>;restore:(password:string,isolated:boolean)=>Promise<boolean>;restoreBlocked:boolean}){
 const [isolated,setIsolated]=useState(false),[hasPassword,setHasPassword]=useState(false),[stage,setStage]=useState(''),[result,setResult]=useState<'idle'|'success'|'failed'>('idle'),[error,setError]=useState('');
 const password=useRef<HTMLInputElement>(null),running=useRef(false),armedAt=useRef<number|null>(null);
 const [phase,setPhase]=useState(''),[remaining,setRemaining]=useState(0);
 useEffect(()=>{if(!busy||!phase||armedAt.current===null)return;const tick=()=>setRemaining(pilotRemaining(armedAt.current??performance.now(),performance.now(),phase==='waiting_return'?330:240));tick();const timer=window.setInterval(tick,1000);return ()=>window.clearInterval(timer);},[busy,phase]);
 useEffect(()=>{const sub=listen<string>('pilot-progress',e=>{if(running.current){if(e.payload==='reconnecting')armedAt.current=performance.now();setPhase(e.payload);setStage(pilotStageLabel(e.payload));}});return ()=>{void sub.then(f=>f()).catch(()=>{});};},[]);
 async function start(actual=false){
   if(running.current||busy||blocked||(actual&&restoreBlocked)||!isolated||!password.current?.value)return;
   running.current=true;armedAt.current=null;setPhase('');setResult('idle');setError('');setStage('유선 연결 확인 중…');
   const secret=password.current.value;password.current.value='';setHasPassword(false);
   try{if(actual){await restore(secret,isolated);setStage('');}else{await run(secret,isolated);setStage('');setResult('success');}}
   catch(e){setStage('');setResult('failed');setIsolated(false);setError(typeof e==='string'?e:'결과를 확인하지 못했습니다.');}
   finally{running.current=false;armedAt.current=null;setPhase('');}
 }
 return <section class="guide-columns pilot-layout" aria-label="공유기 자동 준비">
   <aside class="guide-panel"><h2>진행 순서</h2><ol class="guide-steps"><li>공유기 관리자 비밀번호 확인</li><li>공유기를 다시 시작해 상태 확인</li><li>동의하면 기존 데이터 삭제</li></ol><p class="muted">공유기의 버튼은 누르지 마세요. 전원과 LAN1 연결을 유지하세요.</p></aside>
   <section class="info failsafe-guide pilot-panel"><h2>공유기 자동 준비</h2>
   <div class="pilot-fields"><label class="check"><input type="checkbox" checked={isolated} disabled={busy||blocked} onChange={e=>setIsolated(e.currentTarget.checked)}/>Wi-Fi와 VPN을 끄고 다른 케이블을 모두 뺀 뒤, PC와 공유기 LAN1만 직접 연결했습니다.</label>
   <label class="pilot-password-field">공유기 관리자 비밀번호<input ref={password} type="password" maxLength={512} autoComplete="off" disabled={busy||blocked} onInput={e=>setHasPassword(e.currentTarget.value.length>0)}/></label></div>
   <div class="pilot-note"><p class="muted">공유기 웹사이트에서 사용하는 관리자 비밀번호입니다. 이번 작업에만 사용하며 저장하지 않습니다.</p></div>
   <div class="pilot-danger">먼저 확인만 합니다. 이후 별도 승인 창에서 동의하면 기존 데이터가 영구 삭제됩니다.</div>
   <div class="pilot-actions"><button class="primary" disabled={busy||blocked||restoreBlocked||!isolated||!hasPassword} onClick={()=>void start(true)}>공유기 준비 시작</button></div>
   {stage&&<p role="status" aria-live="polite">{stage} 전원과 LAN1 연결을 유지하세요.</p>}
   {busy&&armedAt.current!==null&&['reconnecting','inspecting','inspect_retry','approval','waiting_return'].includes(phase)&&<p class="muted">{phase==='waiting_return'?'공유기가 다시 켜질 때까지 남은 시간':'승인할 수 있는 남은 시간'}: 약 {Math.floor(remaining/60)}분 {remaining%60}초</p>}
   {result==='success'&&<p class="failsafe-success" role="status">✓ 확인을 마쳤습니다. 공유기는 정상으로 켜졌고 PC 설정도 되돌렸습니다. 데이터는 삭제하지 않았습니다.</p>}
   {result==='failed'&&<Problem text={error} note="다시 시도하기 전에 공유기가 정상으로 켜졌는지 확인하세요."/>}
   </section>
   <div class="pilot-extra"><details class="muted"><summary>확인만 해보기 (데이터 삭제 없음)</summary><button class="subtle" disabled={busy||blocked||!isolated||!hasPassword} onClick={()=>void start()}>{busy?'확인 중…':'삭제하지 않고 확인만 하기'}</button></details></div>
 </section>;
}
