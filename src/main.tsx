import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { listen } from '@tauri-apps/api/event';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { canNext, next, initial, chooseDevice, chooseAdapter, steps, demoDevices, demoAdapters, canApplyNetwork, isFirmwareReady, canTransfer, canConfirmInstallation, installationProgress, shouldAutoProbe } from './model.ts';
import type { Device, Adapter, NetworkStatus, FirmwareInfo, BootReport } from './model.ts';
import sm from './assets/iptime-ax3000sm.png';
import se from './assets/iptime-ax3000se.png';
import './style.css';
import { RecoveryGuide } from './RecoveryGuide.tsx';
const images:Record<string,string>={'iptime-ax3000sm':sm,'iptime-ax3000se':se};
const native = isTauri();
function App(){
 const [demo,setDemo]=useState(!native),[devices,setDevices]=useState<Device[]>(native?[]:demoDevices),[adapters,setAdapters]=useState<Adapter[]>(native?[]:demoAdapters),[state,setState]=useState(initial),[busy,setBusy]=useState(false),[error,setError]=useState(''),[catalogError,setCatalogError]=useState(''),[platform,setPlatform]=useState('browser');
 const [firmware,setFirmware]=useState<FirmwareInfo|null>(null),[firmwareError,setFirmwareError]=useState(''),[firmwareBusy,setFirmwareBusy]=useState(false),[clock,setClock]=useState(()=>Math.floor(Date.now()/1000));
 useEffect(()=>{const id=window.setInterval(()=>setClock(Math.floor(Date.now()/1000)),1000);return ()=>window.clearInterval(id);},[]);
 const platformLabel=platform==='windows'?'Windows':platform==='macos'?'macOS':platform==='linux'?'Linux':platform==='browser'?'브라우저 미리보기':platform;
 const unixPlatform=platform==='macos'||platform==='linux';
 const authHelp=platform==='macos'?'네트워크 변경 및 복원 시 macOS 관리자 인증 창을 승인해 주세요.':platform==='linux'?'네트워크 변경 및 복원 시 polkit 인증 창을 승인해 주세요.': '배포용 EXE를 다시 실행하고 Windows 권한 요청을 승인해 주세요.';
 const firmwareReady=isFirmwareReady(firmware,state.device,clock);
 async function clearFirmware(){
   if(native)await invoke('firmware_clear');
   setFirmware(null);setFirmwareError('');
 }
 async function selectDevice(code:string){
   if(busy||firmwareBusy||code===state.device)return;
   setBusy(true);
   try{await clearFirmware();setState(s=>chooseDevice(s,code));}catch(e){setFirmwareError(String(e));}finally{setBusy(false);}
 }
 async function prepareFirmware(){
   if(!native||demo||busy||firmwareBusy||networkBlocked||!state.consent||!state.device)return;
   setFirmware(null);setFirmwareError('');setFirmwareBusy(true);
   try{const info=await invoke<FirmwareInfo>('firmware_prepare',{code:state.device});const now=Math.floor(Date.now()/1000);setClock(now);if(!isFirmwareReady(info,state.device,now))throw new Error('펌웨어 준비 결과를 확인하지 못했습니다.');setFirmware(info);}
   catch(e){setFirmwareError(String(e));}finally{setFirmwareBusy(false);}
 }
 useEffect(()=>{ if(native){invoke<Device[]>('list_devices').then(setDevices).catch(()=>setCatalogError('지원 모델 목록을 불러오지 못했습니다.'));invoke<string>('platform_info').then(setPlatform).catch(()=>setPlatform('unknown'));}},[]);
 async function scan(){setBusy(true);setError('');setAdapters([]);setState(s=>chooseAdapter(s,null));try{setAdapters(demo?demoAdapters:await invoke<Adapter[]>('list_adapters'));}catch(e){setError(String(e));}finally{setBusy(false);}}
 useEffect(()=>{if(state.step===2)void scan();},[state.step,demo]);
 const [net,setNet]=useState<NetworkStatus|null>(null),[netError,setNetError]=useState(''),[netMessage,setNetMessage]=useState(''),[netConfirmed,setNetConfirmed]=useState(false);
 async function refreshNetwork(){try{setNet(await invoke<NetworkStatus>('network_status'));return true;}catch(e){setNet(null);setNetError(String(e));return false;}}
 useEffect(()=>{if(!native)return;void refreshNetwork();const unlisten=listen<string>('network-restore-error',e=>{setNetError(e.payload);void refreshNetwork();});return ()=>{void unlisten.then(f=>f()).catch(()=>{});};},[]);
 async function networkAction(action:'apply'|'restore'){
   if(busy||firmwareBusy||demo)return;
   const selected=adapters.find(a=>a.index===state.adapter);
   if(action==='apply'&&(!selected||!canApplyNetwork(state,devices,adapters,demo,net,netConfirmed)))return;
   setBusy(true);setNetError('');setNetMessage('');setGuideReady(false);setGuideSession(v=>v+1);probeStarted.current=false;setPeer('');setFlashConfirmed(false);setProbeState('idle');
   try{const result=action==='apply'?await invoke<NetworkStatus>('network_apply',{request:{model:state.device,index:selected!.index,guid:selected!.guid,mac:selected!.mac}}):await invoke<NetworkStatus>('network_restore');setNet(result);setActive(action==='apply');setPeer('');setFlashConfirmed(false);setNetMessage(action==='apply'?'임시 IP 적용을 확인했습니다. 전원 감지 안내를 시작하세요.':'기존 네트워크 설정을 복원했습니다. DHCP 연결은 IP 재할당까지 시간이 걸릴 수 있습니다.');setNetConfirmed(false);}
   catch(e){setNetError(String(e));setActive(false);await refreshNetwork();}finally{setBusy(false);}
 }
 const [bootReport,setBootReport]=useState<BootReport|null>(null),[bootProgress,setBootProgress]=useState({stage:'',remaining:0}),[actualModel,setActualModel]=useState(''),[actualVersion,setActualVersion]=useState(''),[observed,setObserved]=useState(false);
 useEffect(()=>{if(!native)return;const subscription=listen<{stage:string;remaining:number}>('boot-progress',e=>setBootProgress(e.payload));return ()=>{void subscription.then(f=>f()).catch(()=>{});};},[]);
 const [webCheckMessage,setWebCheckMessage]=useState('');
 async function recheckWebsite(){
   if(busy||demo||!bootReport||net?.pending!==false||transferState!=='acked')return;
   setBusy(true);setWebCheckMessage('공유기 웹사이트를 다시 확인하고 있습니다.');
   try{const report=await invoke<BootReport>('boot_recheck');setBootReport(report);setWebCheckMessage('SmartSafeHub 화면 응답을 확인했습니다.');}
   catch(e){setWebCheckMessage(String(e));}finally{setBusy(false);}
 }
 const [probeState,setProbeState]=useState<'idle'|'searching'|'found'|'failed'>('idle');
 const probeStarted=useRef(false);
 const [guideSession,setGuideSession]=useState(0),[guideReady,setGuideReady]=useState(false),[active,setActive]=useState(false),[peer,setPeer]=useState(''),[flashConfirmed,setFlashConfirmed]=useState(false),[transferState,setTransferState]=useState<'idle'|'sending'|'acked'|'failed'>('idle'),[progress,setProgress]=useState({acknowledged:0,total:0});
 useEffect(()=>{if(!native)return;const subscription=listen<{acknowledged:number;total:number}>('recovery-progress',e=>setProgress(e.payload));return ()=>{void subscription.then(f=>f()).catch(()=>{});};},[]);
 function request(){const a=adapters.find(a=>a.index===state.adapter);return a?{model:state.device,index:a.index,guid:a.guid,mac:a.mac}:null;}
 // Search only after the operator has checked the LED; never use the normal boot response.
 async function findRecovery(){
   const r=request();if(!r||busy||!active||!net?.pending||demo||!guideReady)return;
   if(probeStarted.current)return;
   probeStarted.current=true;setProbeState('searching');setBusy(true);setPeer('');setFlashConfirmed(false);setNetError('');setNetMessage('');
   try{
     const result=await invoke<NetworkStatus>('recovery_probe',{request:r});setNet(result);
     if(!result.pending||!result.peerMac)throw new Error('복구 모드 연결을 확인하지 못했습니다. 전원 및 LAN 연결을 확인해 주세요.');
     setPeer(result.peerMac);setProbeState('found');
   }catch(e){
     setProbeState('failed');setGuideReady(false);setActive(false);setNetConfirmed(false);setPeer('');setFlashConfirmed(false);
     setNetError(String(e));setNetMessage('기존 네트워크 설정을 자동으로 복원하고 있습니다. 인증 창을 승인해 주세요.');
     try{
       const restored=await invoke<NetworkStatus>('network_restore');setNet(restored);
       if(restored.pending)throw new Error('복구 기록이 남아 있습니다.');
       setNetMessage('기존 네트워크 설정을 복원했습니다. 연결 상태를 확인한 뒤 임시 IP 적용부터 다시 진행할 수 있습니다.');
     }catch(restoreError){setNetError(`${String(e)} · 자동 복원 실패: ${String(restoreError)}`);setNetMessage('복구 기록을 유지합니다. 기존 설정 복원을 다시 실행해 주세요.');await refreshNetwork();}
   }finally{setBusy(false);}
 }
 useEffect(()=>{
   if(shouldAutoProbe(state.step,demo,active,net,guideReady,busy,probeState))void findRecovery();
 },[state.step,demo,active,net?.pending,guideReady,busy,probeState]);
 async function transfer(){
   const r=request();if(!r||busy||demo||!canTransfer(state,device,net,peer,flashConfirmed,firmwareReady,active)||!guideReady)return;
   setBusy(true);setWebCheckMessage('');setBootReport(null);setBootProgress({stage:'',remaining:0});setActualModel('');setActualVersion('');setObserved(false);setTransferState('sending');setNetError('');setNetMessage('');setProgress({acknowledged:0,total:firmware?.sizeBytes??0});setState(s=>({...s,step:4}));
   try{const report=await invoke<BootReport>('recovery_transfer',{request:r,expectedMac:peer,confirmed:flashConfirmed});setBootReport(report);setTransferState('acked');if(report.networkRestored){setActive(false);setNetMessage('기존 네트워크 설정을 복원했습니다.');}else{setNetError('기존 네트워크 자동 복원을 완료하지 못했습니다. 복구 기록을 유지하므로 상단의 복원 버튼으로 다시 시도해 주세요.');}}
   catch(e){setTransferState('failed');setNetError(String(e));}
   finally{setFirmware(null);setPeer('');setFlashConfirmed(false);setActive(false);await refreshNetwork();setBusy(false);}
 }
 // The native checking event is emitted only after session.restore() has verified cleanup.
 useEffect(()=>{if(transferState==='sending'&&bootProgress.stage==='checking'){setNet(n=>n?{...n,pending:false}:n);setActive(false);setNetMessage('기존 네트워크 설정을 복원했습니다.');}},[transferState,bootProgress.stage]);
 const installProgress=installationProgress(progress,bootProgress,transferState,bootReport,net);
 const networkBlocked=native&&(net===null||net.pending);
 // Successful status is already shown in the active guide or the installation result. Keep errors and recovery prompts visible.
 const showNetMessage=!!netMessage&&!(net?.pending&&active&&!netError)&&!(net?.pending===false&&!netError&&bootReport&&(state.step===4||state.step===5)&&netMessage==='기존 네트워크 설정을 복원했습니다.');
 const device=devices.find(d=>d.code===state.device);
 const selectedAdapter=adapters.find(a=>a.index===state.adapter);
 function confirmGuide(ready:boolean){probeStarted.current=false;setProbeState('idle');setGuideReady(ready);setPeer('');setFlashConfirmed(false);}
 async function switchMode(){if(busy||firmwareBusy||networkBlocked)return;setBusy(true);try{await clearFirmware();setNetConfirmed(false);setGuideReady(false);setActive(false);setPeer('');setFlashConfirmed(false);setTransferState('idle');setBootReport(null);setBootProgress({stage:'',remaining:0});setDemo(v=>!v);setState(initial());setAdapters([]);setError('');}catch(e){setFirmwareError(String(e));}finally{setBusy(false);}}
 function back(){if(networkBlocked||firmwareBusy)return;setNetConfirmed(false);setError('');setState(s=>({...s,step:Math.max(0,s.step-1),recovery:false}));}
 return <div class="shell" data-mode={demo?'simulation':'install'}>
  <header><div class="brand"><div class="logo" aria-hidden="true"><svg viewBox="0 0 32 32"><path d="M16 3 27 7v8c0 7-5 12-11 14C10 27 5 22 5 15V7Z" fill="none" stroke="currentColor" stroke-width="2.5"/><path d="m10 16 4 4 8-9" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg></div><div><strong>SmartSafeHub</strong><small>INSTALLER · 0.1.19</small></div></div><div class="mode-controls"><div class="mode-indicator" role="status"><svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">{demo?<><rect x="2.5" y="3" width="15" height="11" rx="2"/><path d="M7 17h6m-3-3v3m-2-11 5 2.5L8 11Z"/></>:<><rect x="3" y="9" width="14" height="7" rx="2"/><path d="M5 9V3m10 6V3M6 12.5h1m3 0h1"/></>}</svg><span><small>현재 모드</small><strong>{demo?'시뮬레이션':'실제 설치'}</strong></span></div><button class="subtle mode-switch" onClick={switchMode} disabled={!native||busy||firmwareBusy||networkBlocked}>{demo?'실제 설치로 전환':'시뮬레이션으로 전환'}<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 5h12l-3-3M14 11H2l3 3"/></svg></button></div></header>
  <nav aria-label="설치 단계">{steps.map((s,i)=><div key={s} class={`step ${i===state.step?'current':i<state.step?'done':''}`} aria-current={i===state.step?'step':undefined}><span>{i<state.step?'✓':i+1}</span><small>{s}</small></div>)}</nav>
  <div class="wizard-content" key={state.step} tabIndex={0} aria-label="설치 단계 내용">
  {native&&!demo&&(net===null||net.pending||!!netError||showNetMessage)&&<section class="network-status" aria-label="네트워크 복구 상태">
   {net===null&&<div class="row"><span>네트워크 상태를 확인해야 합니다.</span><button class="subtle" disabled={busy} onClick={async()=>{setBusy(true);setNetError('');await refreshNetwork();setBusy(false);}}>상태 확인</button></div>}
   {net?.pending&&<div class="network-status-row"><div><strong>{active?'설치용 IP가 적용되어 있습니다.':'복원이 필요한 네트워크 설정이 있습니다.'}</strong><p>{active?'설치 작업 종료 시 기존 설정을 자동으로 복원합니다.':'같은 유선 어댑터를 연결하고 기존 네트워크 설정을 복원하세요.'} {net.elevated?(unixPlatform?authHelp:''):authHelp}</p></div><button class="primary" disabled={busy||!net.elevated} onClick={()=>void networkAction('restore')}>{busy?'처리 중…':'기존 설정 복원'}</button></div>}
   {netError&&<p class="error" role="alert">{netError}</p>}{showNetMessage&&<p role="status">{netMessage}</p>}
  </section>}
  <main>
   {state.step===0&&<><h1>어떤 공유기를 사용하시나요?</h1><p>공유기 하단의 모델명을 확인해 주세요.</p><div class="devices">{devices.map(d=><button key={d.code} class={`device ${state.device===d.code?'selected':''}`} aria-pressed={state.device===d.code} disabled={networkBlocked||busy} onClick={()=>void selectDevice(d.code)}><img src={images[d.code]} alt={d.model}/><strong>{d.model}</strong><small>초기 지원 대상</small></button>)}</div>{catalogError&&<p class="error">{catalogError}</p>}{firmwareError&&<p class="error" role="alert">{firmwareError}</p>}<p class="muted">A3004T 및 기타 기기는 추후 지원할 예정입니다.</p></>}
   {state.step===1&&<><h1>설치를 준비해 주세요</h1><p>{device?.model} · 최초 설치</p><div class="compact-columns prep-columns"><div class="info"><strong>실제 설치 전 필요한 준비</strong><ul><li>기존 공유기 설정을 백업하세요.</li><li>유선 LAN 케이블 또는 USB Ethernet 어댑터를 준비하세요.</li><li>인터넷 연결이 끊기기 전에 펌웨어를 준비하세요.</li></ul><label class="check"><input type="checkbox" checked={state.consent} disabled={firmwareBusy||busy} onChange={e=>setState(s=>({...s,consent:e.currentTarget.checked}))}/>초기 설치 시 기존 공유기 설정이 초기화될 수 있음을 확인했습니다.</label></div>
    {demo?<div class="info"><strong>펌웨어 준비 미리보기</strong><p>실제 다운로드 없이 무결성 검사 흐름을 확인합니다.</p></div>:<section class="info firmware-panel" aria-label="설치용 펌웨어 준비"><div class="row"><strong>최신 Stable 설치용 펌웨어</strong><span class="muted">Factory</span></div>
     <p>인터넷이 연결된 상태에서 다운로드하고, 파일의 크기 및 SHA-256을 확인합니다.</p>
     {firmwareBusy&&<div role="status"><progress aria-label="펌웨어 다운로드 및 검증 진행 중"/><p>설치 정보와 펌웨어를 다운로드하고 검증하고 있습니다.</p></div>}
     {firmwareReady&&firmware&&<div role="status" class="firmware-ready"><strong>✓ SHA-256 무결성 확인 완료</strong><p>버전 {firmware.version} · {(firmware.sizeBytes/1048576).toFixed(2)} MiB</p><p class="firmware-filename">{firmware.filename}</p><small>설치 정보 유효 시간: {Math.max(0,Math.ceil((firmware.expiresAt-clock)/60))}분 이내 · 메모리에 임시 보관</small></div>}
     {firmware&&!firmwareReady&&<p role="status">설치 정보가 만료되었습니다. 다시 다운로드해 주세요.</p>}
     {firmwareError&&<p class="error" role="alert">{firmwareError}</p>}
     <button class="primary" disabled={busy||firmwareBusy||networkBlocked||!state.consent} onClick={()=>void prepareFirmware()}>{firmwareBusy?'검증 중…':firmwareReady?'다시 다운로드':'펌웨어 준비'}</button>
     <p class="muted">펌웨어 없이도 네트워크 테스트는 가능합니다.</p></section>}</div></>}
   {state.step===2&&<><h1>유선 연결을 확인합니다</h1><p>{demo?'아래는 가상 연결 예시입니다.':'현재 컴퓨터의 유선 어댑터를 조회합니다. 대상 공유기의 WAN을 분리하고 LAN 포트에 PC를 직접 연결하세요.'}</p><div class="connection"><span>PC</span><i aria-hidden="true"></i><span>공유기 LAN</span></div><div class="row"><strong>유선 네트워크 어댑터</strong><button class="subtle" disabled={busy} onClick={scan}>{busy?'조회 중…':'새로고침'}</button></div>{!busy&&!adapters.length&&<p>조회된 유선 어댑터가 없습니다.</p>}<div class="adapter-grid">{adapters.map(a=><button key={a.index} disabled={busy||networkBlocked||a.status.toLowerCase()!=='up'} class={`adapter ${a.index===state.adapter?'selected':''}`} aria-pressed={a.index===state.adapter} onClick={()=>setState(s=>chooseAdapter(s,a.index))}><span><strong>{a.name}</strong><small>{a.description}</small></span><span>{a.status==='Up'?'연결됨':a.status}</span></button>)}</div>{error&&<p role="alert" class="error">{error}</p>}<label class="check"><input type="checkbox" checked={state.connected} disabled={state.adapter===null||busy||networkBlocked} onChange={e=>setState(s=>({...s,connected:e.currentTarget.checked}))}/>{demo?'예시 LAN 연결을 확인했습니다.':'공유기 LAN과 PC를 직접 연결하고 다른 네트워크 장비가 없음을 확인했습니다.'}</label></>}
   {state.step===3&&<><h1>복구 모드 연결</h1><p>{device?.model} · WAN은 분리하고 PC와 LAN의 직접 연결을 유지하세요.</p>{demo?<><p>RESET을 누른 채 전원을 연결하고, 10초 후 알림음을 듣고 CPU LED를 확인하는 단계입니다.</p><label class="check"><input type="checkbox" checked={state.recovery} onChange={e=>setState(s=>({...s,recovery:e.currentTarget.checked}))}/>가상의 복구 모드 확인을 완료했습니다.</label></>:<>{!(active&&net?.pending)&&<div class="info"><strong>{platformLabel} 임시 네트워크 설정</strong><details class="muted"><summary>네트워크 세부 정보</summary><p>PC 192.168.0.100 / 24 · 복구 주소 192.168.0.1</p></details><p>{unixPlatform?'기존 설정을 유지하고 임시 IP만 추가합니다. 충돌하는 네트워크는 분리하세요.':'DHCP는 임시 고정 IP로 전환하고, 고정 IP에는 보조 주소를 추가합니다. 충돌 네트워크는 분리하세요.'}</p>{(unixPlatform||(net?.supported&&!net.elevated))&&<p>{authHelp}</p>}{net&&!net.supported&&<p class="error">현재 시스템에 필요한 네트워크 인증 도구가 없습니다.</p>}<label class="check"><input type="checkbox" checked={netConfirmed} disabled={busy||networkBlocked} onChange={e=>setNetConfirmed(e.currentTarget.checked)}/>대상 유선 어댑터와 공유기 LAN의 직접 연결 및 일시적인 인터넷 단절을 확인했습니다.</label><button class="primary" disabled={busy||!canApplyNetwork(state,devices,adapters,demo,net,netConfirmed)} onClick={()=>void networkAction('apply')}>{busy?'처리 중…':'임시 IP 적용'}</button></div>}{active&&net?.pending&&selectedAdapter&&<RecoveryGuide key={`${guideSession}:${state.device}:${selectedAdapter.guid}`} adapter={selectedAdapter} busy={busy} ready={guideReady} onReady={confirmGuide}/>}{(guideReady||probeState==='failed')&&<div class="info recovery-result"><strong>복구 연결 확인</strong>
    {probeState==='idle'||probeState==='searching'?<p role="status">공유기 연결을 자동으로 확인하고 있습니다. {unixPlatform?'인증 창이 나타나면 승인해 주세요.':''}</p>:probeState==='failed'?<p role="status">복구 연결 확인에 실패했습니다. 위의 복원 결과를 확인해 주세요.</p>:<p class="success-text" role="status">✓ 공유기 응답을 확인했습니다.</p>}
    {peer&&<details class="muted"><summary>연결 세부 정보</summary><p>응답 MAC: {peer} · 네트워크 응답만으로 모델과 복구 모드를 확정할 수 없습니다.</p></details>}
    {probeState==='found'&&device?.transferSupported&&<><label class="check"><input type="checkbox" checked={flashConfirmed} disabled={busy||!peer} onChange={e=>setFlashConfirmed(e.currentTarget.checked)}/>공유기 모델과 CPU LED, LAN 직결 및 설정 백업을 확인했으며 펌웨어 설치 위험을 이해하고 동의합니다.</label><button class="primary" disabled={busy||!guideReady||!canTransfer(state,device,net,peer,flashConfirmed,firmwareReady,active)} onClick={()=>void transfer()}>펌웨어 설치 시작</button>{!firmwareReady&&<p>전송 전에 유효한 펌웨어를 준비해야 합니다. 복원 후 다시 다운로드해 주세요.</p>}</>}
    {probeState==='found'&&!device?.transferSupported&&<p class="muted">현재 기기 또는 운영체제에서는 펌웨어 전송을 지원하지 않습니다.</p>}
    </div>}</>}</>}
   {state.step===4&&(demo?<><h1>자동 설치 미리보기</h1><p>실제 실행 결과가 아닙니다.</p><div class="info">{['최신 Stable Factory 파일 준비 및 검증','PC 네트워크 설정 백업','복구 연결 및 기기 확인','펌웨어 전송','재부팅 및 SmartSafeHub 확인','PC 네트워크 설정 복원'].map((v,i)=><div class="preview" key={v}><span>{i+1}</span>{v}<small>예시</small></div>)}</div></>:<><h1>{transferState==='sending'?(bootProgress.stage==='settling'||bootProgress.stage==='failure_settling'?'공유기 처리 대기':bootProgress.stage==='restoring'||bootProgress.stage==='failure_restoring'?'PC 네트워크 복원 중':bootProgress.stage==='checking'?'공유기 웹사이트 확인 중':'펌웨어 전송 중'):transferState==='acked'?'설치 결과 확인':'전송 결과 확인 필요'}</h1><div class={`install-layout ${bootReport?'compact-columns result-columns':''}`}><div class="info install-progress">
    <div class="row"><strong>{installProgress.label}</strong><strong class="progress-percent">{installProgress.percent}%</strong></div>
    <progress max={100} value={installProgress.percent} aria-label="전체 설치 처리 진행률"/>
    <p class="muted">전체 처리 진행률이며 실제 플래시 기록률을 의미하지 않습니다.</p>
    <div class="install-stages">{['펌웨어 전송','펌웨어 기록 및 부팅 대기','PC 네트워크 복원','공유기 웹사이트 확인'].map((label,i)=><div key={label} class={`install-stage ${installProgress.completed>i?'complete':installProgress.current===i?'running':''}`}><span aria-hidden="true">{installProgress.completed>i?'✓':i+1}</span>{label}<small>{installProgress.completed>i?'완료':installProgress.current===i&&transferState==='sending'?'진행 중':''}</small></div>)}</div>
    <details class="muted"><summary>전송 세부 정보</summary><p>전송 데이터: {progress.acknowledged.toLocaleString()} / {progress.total.toLocaleString()} bytes ACK</p></details><p class="error">공유기의 전원을 끄거나 RESET을 누르지 마세요.</p>
    {transferState==='sending'&&<p role="status">{bootProgress.stage==='settling'?`마지막 ACK 수신. 플래시 처리 대기: 약 ${bootProgress.remaining}초 남음.`:bootProgress.stage==='failure_settling'?`전송 결과 불확실. 안전 대기: 약 ${bootProgress.remaining}초 남음. 자동 재전송하지 않습니다.`:bootProgress.stage==='restoring'||bootProgress.stage==='failure_restoring'?'기존 IP 설정을 자동으로 복원하고 있습니다. 인증 창을 승인해 주세요.':bootProgress.stage==='checking'?`선택한 유선 연결에서 웹 UI를 확인합니다. 약 ${bootProgress.remaining}초 남음.`:'펌웨어를 전송하고 있습니다.'}</p>}
    {transferState==='failed'&&<p role="status">자동 재전송하지 않습니다. 공유기 상태를 직접 확인하세요. {net?.pending===false?'기존 PC 네트워크 설정은 복원되었습니다.':'복원 상태를 확인하고 필요한 경우 기존 설정 복원을 다시 실행하세요.'}</p>}
    {transferState==='acked'&&<p>{bootReport?.observation==='shell_ready'?'공유기에서 SmartSafeHub 화면이 응답했습니다. 실제 설치된 모델과 버전을 확인해 주세요.':'펌웨어 전송 응답을 받았습니다. 플래시 및 재부팅 성공은 아직 확인되지 않았습니다.'}</p>}</div>
    {bootReport&&<div class="info"><strong>설치 검증 결과</strong><p>기존 네트워크: {net?.pending===false?'복원 확인':bootReport.networkRestored?'복원 처리 완료 · 상태 재확인 필요':'복원 실패 · 복구 기록 확인 필요'}</p><p role="status">웹사이트 자동 확인: {bootReport.observation==='shell_ready'?'SmartSafeHub 공개 화면 응답 확인':bootReport.observation==='redirect'?'리다이렉트 응답 · 직접 확인 필요':bootReport.observation==='other_page'?'다른 웹 응답 · 직접 확인 필요':'자동 확인 불가 · 직접 확인 필요'}</p>{bootReport.detail&&<p class="error">{bootReport.detail}</p>}<p>예상 모델: {bootReport.expectedModel} · 예상 펌웨어 버전: {bootReport.expectedVersion}</p><details class="muted"><summary>설치 세부 정보</summary><p class="firmware-filename">SHA-256: {bootReport.expectedSha256}</p><p>복구 대상 MAC: {bootReport.peerMac}</p><p>기본 주소 후보: http://192.168.1.1/ (LAN 직결 상태에서 확인)</p></details>
    {bootReport.observation!=='shell_ready'&&<><p class="muted">IP 할당이 늦을 수 있습니다. LAN을 유지하고 다시 확인하세요. 펌웨어는 다시 전송하지 않습니다.</p><button class="subtle" disabled={busy||networkBlocked} onClick={()=>void recheckWebsite()}>웹사이트 다시 확인</button></>}
    {webCheckMessage&&<p role="status">{webCheckMessage}</p>}
    {bootReport.observation==='shell_ready'&&<button class="primary" disabled={busy||networkBlocked} onClick={async()=>{setBusy(true);setNetError('');try{await invoke('boot_open');}catch(e){setNetError(String(e));}finally{setBusy(false);}}}>공유기 웹사이트 열기</button>}
    <p>WAN은 분리한 채 모델과 버전을 확인하세요. 확인할 수 없으면 완료하지 마세요.</p>
    <div class="confirmation-fields"><label>확인한 모델 <select value={actualModel} disabled={busy||networkBlocked} onChange={e=>setActualModel(e.currentTarget.value)}><option value="">모델 선택</option>{devices.map(d=><option key={d.code} value={d.code}>{d.model}</option>)}</select></label>
    <label>확인한 펌웨어 버전 <input type="text" value={actualVersion} disabled={busy||networkBlocked} onInput={e=>setActualVersion(e.currentTarget.value)} placeholder="예: 1.0.0"/></label></div>
    <label class="check"><input type="checkbox" checked={observed} disabled={busy||networkBlocked} onChange={e=>setObserved(e.currentTarget.checked)}/>실제 SmartSafeHub 화면과 기기의 모델·펌웨어 버전을 직접 확인했습니다.</label>
    <button class="primary" disabled={busy||!canConfirmInstallation(bootReport,net,actualModel,actualVersion,observed)} onClick={()=>setState(s=>({...s,step:5}))}>실물 확인 완료</button></div>}</div></>)}
   {state.step===5&&<div class="finish"><div class="finish-icon">✓</div>{demo?<><h1>미리보기를 완료했습니다</h1><p>실제 펌웨어 설치는 수행하지 않았습니다.</p><p class="muted">공유기나 컴퓨터 설정은 변경되지 않았습니다.</p></>:<><h1>실물 설치 확인을 완료했습니다</h1><p>{device?.model} · {bootReport?.expectedVersion}</p><p>기존 네트워크 설정을 복원했고 모델 및 버전을 직접 확인했습니다.</p><div class="info finish-next"><strong>인터넷 연결 및 초기 설정</strong><ol><li>인터넷 케이블은 <strong>WAN(인터넷) 포트</strong>에 연결하고, PC는 LAN 포트에 그대로 연결하세요.</li><li>공유기 웹사이트에서 관리자 비밀번호와 인터넷 연결을 설정하세요.</li><li>인터넷 연결 및 SafeShield 보호 상태를 확인하세요.</li></ol><p class="muted">WAN 연결 및 인터넷 작동 여부는 직접 확인해 주세요.</p></div></>}</div>}
  </main>
  </div>
  <div class="notice" role="status"><strong>{demo?'시뮬레이션 모드':'실제 설치'}</strong><span>{demo?'실제 공유기와 PC 설정을 변경하지 않습니다. 설치 과정을 미리 체험하는 모드입니다.':'설치 중 공유기 설정이 초기화되거나 인터넷 연결이 일시적으로 끊길 수 있습니다.'}</span></div>
  <footer><button class="subtle" disabled={state.step===0||(!demo&&state.step===4)||busy||firmwareBusy||networkBlocked} onClick={back}>이전</button><small>{platformLabel}</small>{!demo&&state.step===4?<button class="primary" disabled={busy||networkBlocked} onClick={()=>{setState(initial());setTransferState('idle');setWebCheckMessage('');setBootReport(null);setNetMessage('');setNetError('');setBootProgress({stage:'',remaining:0});}}>처음으로</button>:state.step===5?<button class="primary" onClick={()=>setState(initial())}>처음으로</button>:<button class="primary" disabled={busy||firmwareBusy||networkBlocked||!canNext(state,devices,adapters,demo)} onClick={()=>setState(s=>next(s,devices,adapters,demo))}>{state.step===4?'미리보기 마치기':state.step===1&&!demo?'네트워크 테스트':'다음'}</button>}</footer>
 </div>;
}
render(<App/>,document.getElementById('app')!);
