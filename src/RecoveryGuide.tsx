import { useEffect, useRef, useState } from 'preact/hooks';
import { invoke } from '@tauri-apps/api/core';
import type { Adapter } from './model.ts';
import { idleGuide, startGuide, manualGuide, observeLink, tickGuide, selectedLink, watching } from './recovery-guide.ts';
import { RecoveryIllustration } from './RecoveryIllustration.tsx';
import type { DiagnosticCode } from './diagnostics.ts';
import type { Guide, Link } from './recovery-guide.ts';

const POLL_MS=500;

export function RecoveryGuide({adapter,busy,ready,onReady,demo=false,windows=false,onDiagnostic,audio}:{adapter:Adapter;busy:boolean;ready:boolean;onReady:(v:boolean)=>void;demo?:boolean;windows?:boolean;onDiagnostic?:(code:DiagnosticCode)=>void;audio:{current:AudioContext|null}}){
  const [guide,setGuide]=useState(idleGuide),[link,setLink]=useState<Link>('unknown'),[soundFailed,setSoundFailed]=useState(false);
  const current=useRef<Guide>(guide),played=useRef(false),generation=useRef(0);
  const inFlight=useRef(false);
  function update(g:Guide){current.current=g;setGuide(g);}
  function unlockSound(){
    setSoundFailed(false);
    try{
      const ctx=audio.current??new AudioContext();audio.current=ctx;
      // Must be initiated from a user gesture, before asynchronous link polling.
      void ctx.resume().catch(()=>{if(audio.current===ctx)setSoundFailed(true);});
    }catch{setSoundFailed(true);}
  }
  function begin(manual:boolean,gesture=true){
    onReady(false);played.current=false;generation.current++;setLink('unknown');setSoundFailed(false);
    if(gesture)unlockSound();
    update(manual?manualGuide(performance.now()):startGuide(performance.now()));
  }
  // The parent mounts this guide only after the temporary IP has been applied (or in demo).
  // Do not restart on unrelated renders or when a probe temporarily sets busy.
  useEffect(()=>{
    if(!busy&&current.current.phase==='idle')begin(false,false);
  },[busy]);
  const isWatching=watching(guide),isRunning=isWatching||guide.phase==='buffer'||guide.phase==='countdown';
  useEffect(()=>{
    if(!isRunning)return;
    const timer=window.setInterval(()=>{const next=tickGuide(current.current,performance.now());if(next!==current.current)update(next);},100);
    return ()=>window.clearInterval(timer);
  },[isRunning]);
  useEffect(()=>{
    if(!isWatching||demo)return;
    let disposed=false,timer:number|undefined;
    async function poll(){
      if(disposed||!watching(current.current))return;
      if(!inFlight.current){
        inFlight.current=true;
        const id=generation.current;
        let value:Link='unknown';
        try{value=windows?await invoke<Link>('recovery_link',{index:adapter.index,guid:adapter.guid,mac:adapter.mac}):selectedLink(adapter,await invoke<Adapter[]>('list_adapters'));}catch{/* read failure is not power-off */}
        finally{inFlight.current=false;}
        if(!disposed&&id===generation.current&&watching(current.current)){
          setLink(value);update(observeLink(current.current,value,performance.now()));
        }
      }
      if(!disposed&&watching(current.current))timer=window.setTimeout(()=>void poll(),POLL_MS);
    }
    void poll();
    return ()=>{disposed=true;if(timer!==undefined)window.clearTimeout(timer);};
  },[isWatching,adapter,demo,windows]);
  useEffect(()=>{onDiagnostic?.(`reset_${guide.phase.replace('-','_')}` as DiagnosticCode);},[guide.phase]);
  function simulatedLink(value:Link){
    if(!demo||!watching(current.current))return;
    unlockSound();
    const now=performance.now();
    setLink(value);
    // The user explicitly simulates a stable edge; the real countdown still uses monotonic time.
    update(observeLink(observeLink(current.current,value,now-(value==='down'?1000:500)),value,now));
  }
  useEffect(()=>{
    if(guide.phase!=='done'||played.current)return;
    played.current=true;
    try{
      const ctx=audio.current;
      if(!ctx||ctx.state!=='running'){setSoundFailed(true);return;}
      // Two short notes, once, only after the full ten seconds have elapsed.
      const t=ctx.currentTime;
      for(const [offset,frequency] of [[0,660],[0.19,880]]){
        const tone=ctx.createOscillator(),gain=ctx.createGain(),at=t+offset;
        tone.frequency.value=frequency;tone.connect(gain);gain.connect(ctx.destination);
        gain.gain.setValueAtTime(0.001,at);gain.gain.exponentialRampToValueAtTime(0.12,at+0.025);
        gain.gain.exponentialRampToValueAtTime(0.001,at+0.16);
        tone.onended=()=>{tone.disconnect();gain.disconnect();};tone.start(at);tone.stop(at+0.17);
      }
    }catch{setSoundFailed(true);}
  },[guide.phase]);
  useEffect(()=>()=>{generation.current++;},[]);
  return <section class={`info recovery-guide ${ready?'guide-confirmed':''}`} aria-label="복구 모드 전원 감지">
    <strong>전원 연결 및 RESET 안내</strong>
    <p class="muted">{demo?'실제 장비를 조작하지 않는 연습입니다.':'LAN 케이블과 USB 어댑터는 연결한 채 유지하세요.'}</p>
    {!ready&&guide.phase!=='buffer'&&guide.phase!=='countdown'&&guide.phase!=='timeout'&&<RecoveryIllustration phase={guide.phase}/>}
    {guide.phase==='idle'&&<div class="guide-status"><h2>전원 연결 확인 준비 중</h2><p role="status">준비되면 자동으로 시작합니다.</p></div>}
    {guide.phase==='wait-off'&&<div class="guide-status" role="status"><h2>공유기 전원을 꺼주세요</h2><p>전원 케이블만 분리하세요. LAN은 연결해 두세요.</p></div>}
    {guide.phase==='wait-on'&&<div class="guide-status" role="status"><h2>RESET 버튼을 누른 채 전원을 연결하세요</h2><p>계속 누르세요. 연결이 확인되면 1초 후 10초 카운트다운을 시작합니다.</p></div>}
    {demo&&isWatching&&<button class="primary" onClick={()=>simulatedLink(guide.phase==='wait-off'?'down':'up')}>{guide.phase==='wait-off'?'전원 분리 체험':'RESET 누른 채 전원 연결 체험'}</button>}
    {isWatching&&<p class="muted" role="status">유선 연결: {link==='up'?'연결됨':link==='down'?'연결 끊김':'확인 중 또는 감지 불가'}</p>}
    {guide.phase==='buffer'&&<div class="guide-status" role="status"><h2>RESET 버튼을 계속 누르세요</h2><p>1초 후 10초 카운트다운을 시작합니다. 아직 버튼을 놓지 마세요.</p></div>}
    {guide.phase==='countdown'&&<div class="guide-status"><div class="guide-count" aria-label={`${guide.remaining}초 남음`}>{String(guide.remaining).padStart(2,'0')}<small>초</small></div><progress max={10} value={10-guide.remaining} aria-label="RESET 유지 시간"/><h2>RESET 버튼을 계속 누르세요</h2><p>10초가 지나면 알림음이 울립니다. CPU LED도 확인하세요.</p></div>}
    {guide.phase==='timeout'&&<div class="guide-status" role="status"><h2>유선 연결 변화를 확인하지 못했습니다</h2><p>연결 확인이 늦을 수 있습니다. 전원을 직접 확인한 뒤 수동 카운트다운을 시작하거나 안내를 다시 시작하세요.</p></div>}
    {guide.phase==='done'&&<div class="guide-status" role="status"><h2>버튼 유지 시간이 지났습니다</h2><p>CPU LED가 복구 모드 상태일 때만 RESET을 놓으세요. 아니면 계속 누르거나 제조사 안내를 확인하세요.</p></div>}
    {soundFailed&&<p class="muted" role="status">알림음을 재생할 수 없습니다. 화면의 완료 안내를 확인하세요.</p>}
    <div class="guide-actions">
    {guide.phase!=='buffer'&&guide.phase!=='countdown'&&guide.phase!=='done'&&<button class="subtle" disabled={busy} onClick={()=>begin(true)}>전원 연결 확인 · 수동 카운트다운</button>}
    {guide.phase!=='idle'&&<button class="subtle guide-reset" disabled={busy} onClick={()=>begin(false)}>안내 다시 시작</button>}
    </div>
    {guide.phase==='done'&&<label class="check"><input type="checkbox" disabled={busy} checked={ready} onChange={e=>onReady(e.currentTarget.checked)}/>{demo?'가상의 CPU LED 확인을 완료했습니다.':'CPU LED가 복구 모드 상태임을 확인하고 RESET을 놓았습니다.'}</label>}
  </section>;
}
