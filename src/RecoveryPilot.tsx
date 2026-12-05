import { useEffect, useRef, useState } from 'preact/hooks';
import { listen } from '@tauri-apps/api/event';
import { pilotStageLabel, pilotRemaining } from './recovery-pilot.ts';

export function RecoveryPilot({busy,blocked,run,restore,restoreBlocked}:{busy:boolean;blocked:boolean;run:(password:string,isolated:boolean)=>Promise<void>;restore:(password:string,isolated:boolean)=>Promise<boolean>;restoreBlocked:boolean}){
 const [isolated,setIsolated]=useState(false),[hasPassword,setHasPassword]=useState(false),[stage,setStage]=useState(''),[result,setResult]=useState<'idle'|'success'|'failed'>('idle'),[error,setError]=useState('');
 const password=useRef<HTMLInputElement>(null),running=useRef(false),armedAt=useRef<number|null>(null);
 const [phase,setPhase]=useState(''),[remaining,setRemaining]=useState(0);
 useEffect(()=>{if(!busy||!phase||armedAt.current===null)return;const tick=()=>setRemaining(pilotRemaining(armedAt.current??performance.now(),performance.now(),phase==='waiting_return'?330:240));tick();const timer=window.setInterval(tick,1000);return ()=>window.clearInterval(timer);},[busy,phase]);
 useEffect(()=>{const sub=listen<string>('pilot-progress',e=>{if(running.current){if(e.payload==='reconnecting')armedAt.current=performance.now();setPhase(e.payload);setStage(pilotStageLabel(e.payload));}});return ()=>{void sub.then(f=>f()).catch(()=>{});};},[]);
 async function start(actual=false){
   if(running.current||busy||blocked||(actual&&restoreBlocked)||!isolated||!password.current?.value)return;
   running.current=true;armedAt.current=null;setPhase('');setResult('idle');setError('');setStage('선택한 유선 네트워크 확인 중…');
   const secret=password.current.value;password.current.value='';setHasPassword(false);
   try{if(actual){await restore(secret,isolated);setStage('');}else{await run(secret,isolated);setStage('');setResult('success');}}
   catch(e){setStage('');setResult('failed');setIsolated(false);setError(typeof e==='string'?e:'자동 복구 결과를 확인하지 못했습니다.');}
   finally{running.current=false;armedAt.current=null;setPhase('');}
 }
 return <section class="guide-columns pilot-layout" aria-label="자동 Failsafe 진입">
   <aside class="guide-panel"><h2>진행 순서</h2><ol class="guide-steps"><li>공유기 관리자 인증</li><li>자동 Failsafe 진입 및 읽기 전용 검사</li><li>별도 승인 후 복원 공간 확보</li></ol><p class="muted">자동 복원을 지원하는 AX3000SM 펌웨어에서만 사용하세요. 전원 및 LAN1 연결을 유지하세요.</p></aside>
   <section class="info failsafe-guide pilot-panel"><h2>자동 진입 준비</h2>
   <div class="pilot-fields"><label class="check"><input type="checkbox" checked={isolated} disabled={busy||blocked} onChange={e=>setIsolated(e.currentTarget.checked)}/>공유기의 LAN1에 PC를 케이블로 직접 연결했고 WAN·Wi-Fi·VPN 및 다른 네트워크를 분리했습니다. (스위치나 허브를 사용하지 마세요.)</label>
   <label class="pilot-password-field">공유기 관리자 비밀번호<input ref={password} type="password" maxLength={512} autoComplete="off" disabled={busy||blocked} placeholder="공유기 관리자 비밀번호" onInput={e=>setHasPassword(e.currentTarget.value.length>0)}/></label></div>
   <div class="pilot-note"><p class="muted">공유기 웹사이트에서 root 관리자 비밀번호를 먼저 설정하세요. 한 번 입력한 비밀번호는 이번 복구 요청의 보안 연결에서만 사용하며 저장하지 않습니다. PC 네트워크 변경을 위한 운영체제 관리자 인증은 별도입니다.</p></div>
   <div class="pilot-danger">읽기 전용 검사 후 별도 승인 창에서 동의하면 기존 데이터가 영구 삭제됩니다.</div>
   <div class="pilot-actions"><button class="primary" disabled={busy||blocked||restoreBlocked||!isolated||!hasPassword} onClick={()=>void start(true)}>자동 복구 시작</button></div>
   {stage&&<p role="status" aria-live="polite">{stage} 전원 및 LAN1 연결을 유지하세요.</p>}
   {busy&&armedAt.current!==null&&['reconnecting','inspecting','inspect_retry','approval','waiting_return'].includes(phase)&&<p class="muted">{phase==='waiting_return'?'정상 부팅 API 관측 대기 한도':'Installer 삭제 승인 안전 한도'}: 약 {Math.floor(remaining/60)}분 {remaining%60}초 · 공유기의 실제 세션 시간과 다를 수 있습니다.</p>}
   {result==='success'&&<p class="failsafe-success" role="status">✓ 자동 복구 진입, 제한된 SSH 상태 확인, 취소 및 정상 부팅, PC 네트워크 복원 완료. 데이터를 삭제하지 않았습니다.</p>}
   {result==='failed'&&<p class="error" role="alert">{error} 자동 요청을 다시 보내기 전에 정상 부팅을 직접 확인하세요.</p>}
   </section>
   <div class="pilot-extra"><details class="muted"><summary>개발자용 비파괴 진입 시험</summary><button class="subtle" disabled={busy||blocked||!isolated||!hasPassword} onClick={()=>void start()}>{busy?'자동 복구 시험 중…':'자동 진입 및 정상 복귀 시험'}</button></details>
   <details class="muted"><summary>수동 진입 및 비파괴 시험 안내</summary><p>정상 부팅 확인 후 수동 WPS 안내로 전환할 수 있습니다. 자동 시험 결과로 데이터 삭제 권한을 부여하지 않습니다.</p></details></div>
 </section>;
}
