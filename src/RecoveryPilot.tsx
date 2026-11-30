import { useEffect, useRef, useState } from 'preact/hooks';
import { listen } from '@tauri-apps/api/event';
import { pilotHostKeyValid, pilotStageLabel } from './recovery-pilot.ts';

export function RecoveryPilot({busy,blocked,run,restore,restoreBlocked}:{busy:boolean;blocked:boolean;run:(hostKey:string,password:string,isolated:boolean)=>Promise<void>;restore:(hostKey:string,password:string,isolated:boolean)=>Promise<boolean>;restoreBlocked:boolean}){
 const [isolated,setIsolated]=useState(false),[hostKey,setHostKey]=useState(''),[stage,setStage]=useState(''),[result,setResult]=useState<'idle'|'success'|'failed'>('idle'),[error,setError]=useState('');
 const password=useRef<HTMLInputElement>(null),running=useRef(false);
 useEffect(()=>{const sub=listen<string>('pilot-progress',e=>{if(running.current)setStage(pilotStageLabel(e.payload));});return ()=>{void sub.then(f=>f()).catch(()=>{});};},[]);
 async function start(actual=false){
   if(running.current||busy||blocked||(actual&&restoreBlocked)||!isolated||!pilotHostKeyValid(hostKey.trim())||!password.current?.value)return;
   running.current=true;setResult('idle');setError('');setStage('선택한 유선 네트워크 확인 중…');
   const secret=password.current.value;password.current.value='';
   try{if(actual){await restore(hostKey.trim(),secret,isolated);setStage('');}else{await run(hostKey.trim(),secret,isolated);setStage('');setResult('success');}}
   catch(e){setStage('');setResult('failed');setIsolated(false);setError(typeof e==='string'?e:'자동 복구 시험 결과를 확인하지 못했습니다.');}
   finally{running.current=false;}
 }
 return <section class="info failsafe-guide pilot-panel" aria-label="자동 Failsafe 진입">
   <strong>자동 Failsafe 진입</strong>
   <p>AX3000SM 시험 ROM에서만 지원합니다. 관리자 인증 후 자동 재부팅하고 복구 상태를 확인한 뒤 자동으로 취소하여 정상 부팅으로 돌아옵니다. 비파괴 시험 버튼은 공식 펌웨어 복원을 실행하지 않습니다.</p>
   <label class="check"><input type="checkbox" checked={isolated} disabled={busy||blocked} onChange={e=>setIsolated(e.currentTarget.checked)}/>정상 부팅된 시험 기기의 LAN1에 PC를 직접 연결했고 WAN·Wi-Fi·VPN 및 다른 네트워크를 분리했습니다.</label>
   <label>검증된 공유기 SSH Ed25519 공개키 (Base64)
     <input type="text" value={hostKey} maxLength={100} spellcheck={false} autoComplete="off" disabled={busy||blocked} placeholder="AAAAC3NzaC1lZDI1NTE5AAAAI…" onInput={e=>setHostKey(e.currentTarget.value)}/>
   </label>
   <details class="muted"><summary>공개키 확인 방법 (UART)</summary><p><code>dropbearkey -y -f /etc/dropbear/dropbear_ed25519_host_key</code></p><p>신뢰할 수 있는 UART에서 확인한 ssh-ed25519 뒤의 Base64 부분만 입력하세요. SSH 접속에서 처음 받은 키를 그대로 신뢰하지 않습니다.</p></details>
   <label>공유기 관리자 비밀번호<input ref={password} type="password" maxLength={512} autoComplete="off" disabled={busy||blocked} placeholder="공유기 root 비밀번호"/></label>
   <p class="muted">공유기 비밀번호는 시험 중 한 번만 입력합니다. PC의 임시 IP 변경을 위한 운영체제 관리자 인증은 별도입니다.</p>
   <button class="primary" disabled={busy||blocked||!isolated||!pilotHostKeyValid(hostKey.trim())} onClick={()=>void start()}>{busy?'자동 복구 시험 중…':'자동 진입 및 정상 복귀 시험'}</button>
   <p class="error">공식 펌웨어 복원 준비는 별도로 활성화된 시험 ROM에서만 가능합니다. 읽기 전용 검사 후 별도의 확인 창에서 동의해야 기존 데이터가 영구 삭제됩니다.</p>
   <button class="primary" disabled={busy||blocked||restoreBlocked||!isolated||!pilotHostKeyValid(hostKey.trim())} onClick={()=>void start(true)}>자동 진입 및 복원 공간 확보</button>
   {stage&&<p role="status" aria-live="polite">{stage} 전원 및 LAN1 연결을 유지하세요.</p>}
   {result==='success'&&<p class="failsafe-success" role="status">✓ 자동 복구 진입, 제한된 SSH 상태 확인, 취소 및 정상 부팅, PC 네트워크 복원 완료. 데이터를 삭제하지 않았습니다.</p>}
   {result==='failed'&&<p class="error" role="alert">{error} 자동 요청을 다시 보내기 전에 정상 부팅을 직접 확인하세요.</p>}
   <p class="muted">정상 부팅 확인 후 기존 수동 WPS 안내로 전환할 수 있습니다. 자동 시험 결과로 데이터 삭제 권한을 부여하지 않습니다.</p>
 </section>;
}
