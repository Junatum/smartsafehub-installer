import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { listen } from '@tauri-apps/api/event';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { Q_MODEL, localDevices, requiresIdentity, canNext, next, initial, chooseDevice, chooseAdapter, steps, demoDevices, demoAdapters, publicDevices, canStartNetworkApply, isFirmwareReady, canStartTransfer, canSwitchMode, canCloseCompleted, canPrepareFirmware, autoPrepareFirmware, canConfirmInstallation, canOpenRouterWebsite, installationProgress, shouldAutoProbe, canRetryRecoveryProbe, autoAdapter, connectedAdapters, simulationProgress, canSelectStock, stockFileAllowed, stockFileExtension, STOCK_FILE_ACCEPT, canConfirmStock, canSelectLocalFactory, canSelectLocalManifest, canConfirmLocalFactory } from './model.ts';
import { qUpgradeReady, canPrepareSysupgrade, bootVerified, storageOptimizationAvailable } from './model.ts';
import type { Device, Adapter, NetworkStatus, FirmwareInfo, BootReport, LocalFactoryMetadata } from './model.ts';
import {QAction} from './QAction';
import {localInstallDevices,qExpanded,qInstallTask,oemAlreadyInstalled} from './model';
import qPhoto from './assets/iptime-ax3000q.webp';
import sm from './assets/iptime-ax3000sm.webp';
import se from './assets/iptime-ax3000se.webp';
import a3004t from './assets/iptime-a3004t.webp';
import ax3000t from './assets/xiaomi-ax3000t.webp';
import mt300nv2 from './assets/gl-mt300n-v2.webp';
import './style.css';
import { addDiagnostic, windowsNetworkFailure, decodeTransferFailure, decodeProbeFailure, parseTftpSummary, recoveryKeyFailure, recoveryInspectFailure, canResetRecoveryKeyFailure, bootDiagnosticCodes } from './diagnostics.ts';
import type { DiagnosticCode, DiagnosticEvent, TftpSummary } from './diagnostics.ts';
import { RecoveryGuide } from './RecoveryGuide.tsx';
import { FailsafeGuide } from './FailsafeGuide.tsx';
import { RecoveryPilot } from './RecoveryPilot.tsx';
import { LegalInfo } from './LegalInfo.tsx';
import { INDEPENDENCE_NOTICE, RISK_COMMON, INSTALL_RISKS, RESTORE_RISKS, LIABILITY_NOTICE, DOWNLOAD_NOTICE, INSTALL_PRIVACY_NOTICE, INSTALLER_LOCAL_NOTICE } from './legal.ts';
const images:Record<string,string>={
  'iptime-ax3000q':qPhoto,
  'iptime-ax3000sm':sm,
  'iptime-ax3000se':se,
  'iptime-a3004t':a3004t,
  'xiaomi-ax3000t':ax3000t,
  'gl-mt300n-v2':mt300nv2,
};
const futureDevices=[
  {code:Q_MODEL,model:'ipTIME AX3000Q'},
  {code:'iptime-ax3000se',model:'ipTIME AX3000SE'},
  {code:'iptime-a3004t',model:'ipTIME A3004T'},
  {code:'xiaomi-ax3000t',model:'Xiaomi AX3000T'},
  {code:'gl-mt300n-v2',model:'GL-MT300N-V2'},
] as const;
// Development sessions offer every local model; see localInstallDevices for the Windows AX3000Q exception.
const LOCAL_FACTORY_DEV = import.meta.env.DEV;
const native = isTauri();
function App(){
 const [demo,setDemo]=useState(!native),[catalog,setCatalog]=useState<Device[]>(native?[]:publicDevices(demoDevices)),[adapters,setAdapters]=useState<Adapter[]>(native?[]:demoAdapters),[state,setState]=useState(initial),[busy,setBusy]=useState(false),[error,setError]=useState(''),[catalogError,setCatalogError]=useState(''),[platform,setPlatform]=useState('browser');
 const [sshNotices,setSshNotices]=useState('');
 const [stock,setStock]=useState(false),[localFactory,setLocalFactory]=useState(false);
 const [localMetadata,setLocalMetadata]=useState<LocalFactoryMetadata>({buildId:'',sha256:'',sysupgradeSha256:''});
 const recoveryAudio=useRef<AudioContext|null>(null);
 // Prime completion audio from the existing explicit navigation/apply gesture.
 // Autoplay restrictions must not prevent automatic link monitoring.
 function primeRecoveryAudio(){
   try{const ctx=recoveryAudio.current??new AudioContext();recoveryAudio.current=ctx;void ctx.resume().catch(()=>{});}catch{/* visual countdown remains available */}
 }
 useEffect(()=>()=>{const ctx=recoveryAudio.current;recoveryAudio.current=null;if(ctx)void ctx.close().catch(()=>{});},[]);
 const [stockPrepared,setStockPrepared]=useState<{availablePebs:number;releasedPebs:number;oemReservedPebs:number}|null>(null),[failsafeConfirmed,setFailsafeConfirmed]=useState(false),[stockDirectBoot,setStockDirectBoot]=useState(false),[stockPrepError,setStockPrepError]=useState('');
 const [qStage,setQStage]=useState<'normal'|'inspect'|'expanded'>('normal');
 const [qAuto,setQAuto]=useState(false),[qManual,setQManual]=useState(false);
 const [qExpires,setQExpires]=useState(0);
 const [qScheduled,setQScheduled]=useState(false);
 const [qMessage,setQMessage]=useState('');
 const [pilotMode,setPilotMode]=useState(true);
 const [failsafeVerified,setFailsafeVerified]=useState(false),[failsafeError,setFailsafeError]=useState('');
 function resetFailsafe(){setFailsafeVerified(false);setFailsafeConfirmed(false);setFailsafeError('');}
 useEffect(()=>{if(state.step!==3){setQStage('normal');setQAuto(false);setQManual(false);resetFailsafe();setPilotMode(true);}},[state.step,demo,state.device,state.adapter,stock]);
 const diagnostics=useRef<DiagnosticEvent[]>([]),started=useRef(performance.now());
 const [diagnosticMessage,setDiagnosticMessage]=useState('');
 const tftpSummaryRef=useRef<TftpSummary|null>(null),[tftpSummary,setTftpSummary]=useState<TftpSummary|null>(null);
 function resetTftp(){tftpSummaryRef.current=null;setTftpSummary(null);}
 function acceptTftp(value:unknown){const summary=parseTftpSummary(value);if(summary){tftpSummaryRef.current=summary;setTftpSummary(summary);}}
 useEffect(()=>{if(!native)return;const subscription=listen<string>('firewall-status',e=>{if(['win_firewall_ready','win_firewall_clean','win_firewall_prepare_failed','win_firewall_cleanup_failed'].includes(e.payload))record(e.payload as DiagnosticCode);});return ()=>{void subscription.then(f=>f()).catch(()=>{});};},[]);
 useEffect(()=>{if(!native)return;const subscription=listen('transfer-socket-ready',()=>record('transfer_socket_ready'));return ()=>{void subscription.then(f=>f()).catch(()=>{});};},[]);
 useEffect(()=>{if(!native)return;const subscription=listen<unknown>('tftp-summary',e=>acceptTftp(e.payload));return ()=>{void subscription.then(f=>f()).catch(()=>{});};},[]);
 function record(code:DiagnosticCode){diagnostics.current=addDiagnostic(diagnostics.current,code,performance.now()-started.current);}
 useEffect(()=>{if(!native)return;const sub=listen<string>('pilot-progress',e=>{if(['network_dhcp','network_manual','network_unknown','support','arming','reconnecting','inspecting','inspect_retry','approval','preparing','ready','returning','waiting_return','normal_api_returned'].includes(e.payload))record(`pilot_${e.payload}` as DiagnosticCode);});return ()=>{void sub.then(f=>f()).catch(()=>{});};},[]);
 function recordPilotFailure(e:unknown){const keyFailure=recoveryKeyFailure(e)??recoveryInspectFailure(e);if(keyFailure){record(keyFailure);return;}if(typeof e!=='string')return;const patterns:[string,DiagnosticCode][]=[['유선 연결이 일시적으로 끊어','pilot_link_down'],['직접 연결 경로','pilot_route_gap'],['임시 IP가 유실','pilot_alias_lost'],['임시 IP를 찾지 못','pilot_alias_lost'],['충돌','pilot_conflict']];const match=patterns.find(([text])=>e.includes(text));if(match)record(match[1]);}
 function resetDiagnostics(){resetTftp();diagnostics.current=[];started.current=performance.now();setDiagnosticMessage('');}
 async function saveDiagnostics(){
   const report={mode:demo?'simulation':stock?'restore':'install',model:state.device||null,events:diagnostics.current,...(!demo&&tftpSummaryRef.current?{tftp:tftpSummaryRef.current}:{})};
   try{
     if(native){const filename=await invoke<string>('diagnostics_save',{report});setDiagnosticMessage(`다운로드 폴더에 저장했습니다: ${filename}`);}
     else{const url=URL.createObjectURL(new Blob([JSON.stringify({schema:1,version:'1.0.35',platform:'browser',report},null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=`smartsafehub-diagnostics-${Date.now()}.json`;a.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);setDiagnosticMessage('진단 정보 다운로드를 요청했습니다.');}
   }catch{setDiagnosticMessage(native?'진단 정보를 다운로드하지 못했습니다. 다운로드 폴더의 접근 권한을 확인하고 다시 시도해 주세요.':'진단 정보 다운로드에 실패했습니다. 다시 시도해 주세요.');}
 }
 const [simDownload,setSimDownload]=useState(0),[simElapsed,setSimElapsed]=useState(0);
 const autoAttempt=useRef(''),preparing=useRef(false);
 const [firmware,setFirmware]=useState<FirmwareInfo|null>(null),[firmwareError,setFirmwareError]=useState(''),[firmwareBusy,setFirmwareBusy]=useState(false),[clock,setClock]=useState(()=>Math.floor(Date.now()/1000));
 useEffect(()=>{const id=window.setInterval(()=>setClock(Math.floor(Date.now()/1000)),1000);return ()=>window.clearInterval(id);},[]);
 const platformLabel=platform==='windows'?'Windows':platform==='macos'?'macOS':platform==='linux'?'Linux':platform==='browser'?'브라우저 미리보기':platform;
 const unixPlatform=platform==='macos'||platform==='linux';
 const qStock=stock&&state.device===Q_MODEL;
 const localTargets=native&&!demo?localInstallDevices(catalog,LOCAL_FACTORY_DEV,platform):[];
 const devices=demo?publicDevices(catalog):stock?localDevices(catalog):localFactory?localTargets:publicDevices(catalog);
 const deviceSelectionCards=localFactory?devices:[...devices,...futureDevices.filter(candidate=>!devices.some(existing=>existing.code===candidate.code))];
 const deviceAvailable=(code:string)=>devices.some(d=>d.code===code);
 // A Beta-only registry must not open the Stable path. Use the local test manifest instead.
 const qLocalInstall=localTargets.some(d=>d.code===Q_MODEL);
 const qInstallTarget=qInstallTask(catalog,qLocalInstall);
 const qOemPresent=qStock&&oemAlreadyInstalled(stockPrepError);
 const authHelp=platform==='macos'?'필요한 경우 PC 관리자 인증을 다시 요청합니다.':platform==='linux'?'네트워크 변경 또는 복원 시 관리자 인증을 승인해 주세요.': '설치 프로그램을 다시 실행하고 Windows 관리자 권한 요청을 승인하세요.';
 const firmwareReady=isFirmwareReady(firmware,state.device,clock);
 function resetRecoveryDiscovery(){setGuideReady(false);setGuideSession(v=>v+1);setActive(false);probeStarted.current=false;setPeer('');setFlashConfirmed(false);setStockDirectBoot(false);setProbeState('idle');}
 async function clearFirmware(){
   if(native&&!demo)await invoke('firmware_clear');
   resetRecoveryDiscovery();autoAttempt.current='';setSimDownload(0);setSimElapsed(0);
   setQMessage('');setQScheduled(false);setQExpires(0);setFirmware(null);setFirmwareError('');setStockPrepared(null);setFailsafeConfirmed(false);setStockDirectBoot(false);setStockPrepError('');setLocalMetadata({buildId:'',sha256:'',sysupgradeSha256:''});
 }
 async function selectDevice(code:string){
   if(busy||firmwareBusy||!devices.some(d=>d.code===code)||code===state.device||(stock&&!requiresIdentity(code)))return;
   setBusy(true);
   try{await clearFirmware();resetDiagnostics();setState(s=>chooseDevice(s,code));}catch(e){setFirmwareError(String(e));}finally{setBusy(false);}
 }
 async function prepareFirmware(){
   if(stock||localFactory||!canPrepareFirmware(state,actionState,preparing.current))return;
   preparing.current=true;record('firmware_start');setFirmware(null);setFirmwareError('');setFirmwareBusy(true);
   try{const info=await invoke<FirmwareInfo>('firmware_prepare',{code:state.device,confirmed:state.consent});const now=Math.floor(Date.now()/1000);setClock(now);if(!isFirmwareReady(info,state.device,now))throw new Error('펌웨어 준비 결과를 확인하지 못했습니다.');setFirmware(info);record('firmware_ready');}
   catch(e){setFirmwareError(String(e));record('firmware_failed');}finally{preparing.current=false;setFirmwareBusy(false);}
 }
 async function selectStock(){
   if(!stock||!canSelectStock(state,actionState,preparing.current))return;
   preparing.current=true;setFirmwareBusy(true);setFirmware(null);setFirmwareError('');record('firmware_start');
   try{
     const info=await invoke<FirmwareInfo|null>('stock_prepare',{code:state.device,confirmed:state.consent});
     if(info===null)return; // Cancel is not a preparation failure; no earlier image remains.
     const now=Math.floor(Date.now()/1000);setClock(now);
     if(!isFirmwareReady(info,state.device,now)||!stockFileExtension(info.filename)||!stockFileAllowed(info.sizeBytes))throw new Error('펌웨어 파일 준비에 실패했습니다.');
     setFirmware(info);record('firmware_ready');
   }catch(e){setFirmwareError(String(e));record('firmware_failed');}finally{preparing.current=false;setFirmwareBusy(false);}
 }
 async function selectLocalFactory(){
   if(stock||!localFactory||!canSelectLocalFactory(state,actionState,preparing.current,localMetadata))return;
   preparing.current=true;setFirmwareBusy(true);setFirmware(null);setFirmwareError('');record('firmware_start');
   try{
     const info=await invoke<FirmwareInfo|null>('local_factory_prepare',{code:state.device,...localMetadata,confirmed:state.consent});
     if(info===null)return;
     const now=Math.floor(Date.now()/1000);setClock(now);
     if(!isFirmwareReady(info,state.device,now)||info.buildId!==localMetadata.buildId||info.sha256!==localMetadata.sha256.toLowerCase())throw new Error('시험 펌웨어 준비 결과가 입력한 빌드 정보와 일치하지 않습니다.');
     setFirmware(info);record('firmware_ready');
   }catch(e){setFirmwareError(String(e));record('firmware_failed');}finally{preparing.current=false;setFirmwareBusy(false);}
 }
 async function selectLocalManifest(){
   if(stock||!localFactory||!canSelectLocalManifest(state,actionState,preparing.current))return;
   preparing.current=true;setFirmwareBusy(true);setFirmware(null);setFirmwareError('');record('firmware_start');
   try{
     const info=await invoke<FirmwareInfo|null>('local_manifest_prepare',{code:state.device,confirmed:state.consent});
     if(info===null)return;
     const now=Math.floor(Date.now()/1000);setClock(now);
     if(!isFirmwareReady(info,state.device,now)||!info.buildId)throw new Error('시험 펌웨어 manifest 검증 실패');
     setFirmware(info);record('firmware_ready');
   }catch(e){setFirmwareError(String(e));record('firmware_failed');}finally{preparing.current=false;setFirmwareBusy(false);}
 }
 async function resetLocalFactory(){
   if(!localFactory||state.step!==1||!canSwitchMode(actionState)||preparing.current)return;
   setBusy(true);try{await clearFirmware();}catch(e){setFirmwareError(String(e));}finally{setBusy(false);}
 }
 async function selectTask(restore:boolean,local=false){
   if((local&&!localTargets.length)||!canSwitchMode(actionState)||demo||state.step!==0||(stock===restore&&localFactory===local))return;
   await changeTask(restore,local);
 }
 // The read-only check found OEM firmware. Leave restore without touching the router.
 async function installFromOem(){
   if(!qOemPresent||!qInstallTarget||!canSwitchMode(actionState)||demo||state.step!==3||stockPrepared)return;
   await changeTask(false,qInstallTarget==='local',Q_MODEL);
 }
 async function changeTask(restore:boolean,local:boolean,code=''){
   setBusy(true);
   try{await clearFirmware();setStock(restore);setLocalFactory(local);setState(initial());if(code)setState(s=>chooseDevice(s,code));resetDiagnostics();setBootReport(null);setSysupgradeFile(null);setOptimizationApproved(false);setOptimizationBefore(null);setOptimizationNeedsRecheck(false);setTransferState('idle');setTransferNotStarted(false);setNetError('');setNetMessage('');setObserved(false);}
   catch(e){setFirmwareError(String(e));}finally{setBusy(false);}
 }
 useEffect(()=>{ if(native){invoke<Device[]>('list_devices').then(catalog=>setCatalog(catalog)).catch(()=>setCatalogError('지원 모델 목록을 불러오지 못했습니다.'));invoke<string>('platform_info').then(setPlatform).catch(()=>setPlatform('unknown'));}},[]);
 async function scan(){setBusy(true);setError('');setAdapters([]);setState(s=>chooseAdapter(s,null));try{const list=demo?demoAdapters:await invoke<Adapter[]>('list_adapters');setAdapters(list);setState(s=>chooseAdapter(s,autoAdapter(list)));record(connectedAdapters(list).length?'adapter_found':'adapter_missing');}catch(e){setError(String(e));record('adapter_failed');}finally{setBusy(false);}}
 useEffect(()=>{if(state.step===2)void scan();if(state.step===0){setStockPrepared(null);setFailsafeConfirmed(false);setStockDirectBoot(false);setStockPrepError('');}},[state.step,demo]);
 const [net,setNet]=useState<NetworkStatus|null>(null),[netError,setNetError]=useState(''),[netMessage,setNetMessage]=useState('');
 async function refreshNetwork(){try{setNet(await invoke<NetworkStatus>('network_status'));return true;}catch(e){setNet(null);setNetError(String(e));return false;}}
 useEffect(()=>{if(!native)return;void refreshNetwork();const unlisten=listen<string>('network-restore-error',e=>{setNetError(e.payload);void refreshNetwork();});return ()=>{void unlisten.then(f=>f()).catch(()=>{});};},[]);
 async function networkAction(action:'apply'|'restore'){
   if(busy||firmwareBusy||demo)return;
   const selected=adapters.find(a=>a.index===state.adapter);
   if(action==='apply'&&((stock&&!stockPrepared)||!selected||!canStartNetworkApply(state,devices,adapters,net,actionState,firmwareReady)))return;
   if(action==='apply')primeRecoveryAudio();
   record(action==='apply'?'network_apply':'restore_start');setBusy(true);setNetError('');setNetMessage('');setGuideReady(false);setGuideSession(v=>v+1);probeStarted.current=false;setPeer('');setFlashConfirmed(false);setStockDirectBoot(false);setProbeState('idle');
   try{const result=action==='apply'?await invoke<NetworkStatus>('network_apply',{request:{model:state.device,index:selected!.index,guid:selected!.guid,mac:selected!.mac}}):await invoke<NetworkStatus>('network_restore');setNet(result);if(action==='restore'&&result.pending)throw '복구 기록이 남아 있습니다. 기존 PC 설정 복원을 다시 실행해 주세요.';if(action==='restore'&&transferState==='acked')setBootReport(r=>r?{...r,networkRestored:true}:r);if(action==='apply'&&(!result.pending||!result.supported||!result.elevated))throw '임시 네트워크 설정을 확인하지 못했습니다.';record(action==='apply'?'network_applied':'restored');setActive(action==='apply');setPeer('');setFlashConfirmed(false);setNetMessage(action==='apply'?'임시 네트워크 설정을 확인했습니다. 전원 감지를 자동으로 시작합니다.':'기존 네트워크 설정을 복원했습니다. DHCP 연결은 IP 재할당까지 시간이 걸릴 수 있습니다.');}
   catch(e){if(String(e).includes('[Q_DHCP]'))record('q_dhcp_required');record(action==='apply'?'network_failed':'restore_failed');for(const code of windowsNetworkFailure(e))record(code);setNetError(String(e));setActive(false);await refreshNetwork();}finally{setBusy(false);}
 }
 const [bootReport,setBootReport]=useState<BootReport|null>(null),[bootProgress,setBootProgress]=useState({stage:'',remaining:0}),[actualModel,setActualModel]=useState(''),[actualVersion,setActualVersion]=useState(''),[actualBuildId,setActualBuildId]=useState(''),[observed,setObserved]=useState(false),[stockReset,setStockReset]=useState(false),[stockSaved,setStockSaved]=useState(false);
 useEffect(()=>{if(!native)return;const subscription=listen<{stage:string;remaining:number}>('boot-progress',e=>{setBootProgress(e.payload);if(e.payload.stage==='revalidating')record('recovery_revalidate_start');if(e.payload.stage==='transferring')record('transfer_io_start');});return ()=>{void subscription.then(f=>f()).catch(()=>{});};},[]);
 const [webCheckMessage,setWebCheckMessage]=useState('');
 const [sysupgradeFile,setSysupgradeFile]=useState<FirmwareInfo|null>(null);
 const [optimizationApproved,setOptimizationApproved]=useState(false);
 const [optimizationBefore,setOptimizationBefore]=useState<number|null>(null);
 const [optimizationNeedsRecheck,setOptimizationNeedsRecheck]=useState(false);
 const optimizationAvailable=storageOptimizationAvailable(bootReport);
 async function exportSysupgrade(){
   if(stock||demo||busy||(transferState!=='acked'&&transferState!=='resumed')||!canPrepareSysupgrade(bootReport,net)||(optimizationAvailable&&!optimizationApproved))return;
   setBusy(true);setWebCheckMessage('');
   try{const file=await invoke<FirmwareInfo|null>('sysupgrade_export',{optimizationApproved:optimizationAvailable&&optimizationApproved,expectedAllocation:optimizationAvailable?bootReport?.allocation:null});if(file){setSysupgradeFile(file);if(optimizationAvailable&&bootReport?.allocation){setOptimizationBefore(v=>v??bootReport.allocation!.overlay_total_kib);setOptimizationNeedsRecheck(true);record('storage_optimization_exported');}record('stage_two_exported');}}
   catch(e){setWebCheckMessage(String(e));}finally{setBusy(false);}
 }
 function recordBootReport(report:BootReport){
   record(report.observation==='shell_ready'?'web_ready':'web_unconfirmed');
   if(report.overlayMetadata==='stale'&&report.identity==='match')record('overlay_metadata_stale');
   if(storageOptimizationAvailable(report))record('storage_optimization_available');
   record(report.identity==='match'?'identity_match':report.identity==='mismatch'?'identity_mismatch':'identity_unavailable');
   if(requiresIdentity(report.expectedModel)&&report.identity==='match')record(report.storage==='factory_pending'?'storage_factory_pending':report.storage==='persistent'?'storage_persistent':report.storage==='volatile'?'storage_volatile':report.storage==='invalid'?'storage_invalid':report.storage==='initializing'?'storage_initializing':'storage_unknown');
   for(const code of bootDiagnosticCodes(report))record(code);
 }
 function acceptBootRecheck(report:BootReport){
   if(bootReport?.storage==='factory_pending'&&report.identity==='match'&&bootVerified(report)&&report.storage==='persistent')record('stage_two_storage_ready');
   if(optimizationBefore!==null&&report.identity==='match'&&bootVerified(report)&&report.storage==='persistent'&&report.allocation&&report.allocation.overlay_total_kib>optimizationBefore){record('storage_optimization_expanded');}
   if(qScheduled&&qExpanded(report))record('q_upgrade_verified');
   if(report.identity==='match'&&bootVerified(report)&&report.storage==='persistent'&&report.networkRestored&&(!qScheduled||qExpanded(report)))setOptimizationNeedsRecheck(false);
   setOptimizationApproved(false);setBootReport(report);setActualModel('');setActualVersion('');setObserved(false);recordBootReport(report);
   setWebCheckMessage(report.identity==='match'&&bootVerified(report)?'공유기의 모델과 ROM 빌드 응답을 확인했습니다.':'설치 검증을 완료하지 못했습니다. 아래 검증 상태를 확인하세요.');
 }
 async function recheckWebsite(){
   if(stock||busy||demo||!bootReport||net?.pending!==false||(transferState!=='acked'&&transferState!=='resumed'))return;
   setBusy(true);setWebCheckMessage('공유기 설치 상태를 다시 확인하고 있습니다.');
   try{acceptBootRecheck(await invoke<BootReport>('boot_recheck'));}
   catch(e){record('web_unconfirmed');setOptimizationApproved(false);setWebCheckMessage(String(e));}finally{setBusy(false);}
 }
 const [probeState,setProbeState]=useState<'idle'|'searching'|'found'|'failed'>('idle');
 const probeStarted=useRef(false);
 const [guideSession,setGuideSession]=useState(0),[guideReady,setGuideReady]=useState(false),[active,setActive]=useState(false),[peer,setPeer]=useState(''),[flashConfirmed,setFlashConfirmed]=useState(false),[transferState,setTransferState]=useState<'idle'|'sending'|'acked'|'resumed'|'failed'>('idle'),[progress,setProgress]=useState({acknowledged:0,total:0}),[transferNotStarted,setTransferNotStarted]=useState(false);
 useEffect(()=>{if(!native)return;const subscription=listen<{acknowledged:number;total:number}>('recovery-progress',e=>setProgress(e.payload));return ()=>{void subscription.then(f=>f()).catch(()=>{});};},[]);
 function request(){const a=adapters.find(a=>a.index===state.adapter);return a?{model:state.device,index:a.index,guid:a.guid,mac:a.mac}:null;}
 async function runRecoveryPilot(password:string,isolated:boolean){
   const r=request();
   if(!r||!pilotMode||!isolated||!stock||demo||!native||busy||firmwareBusy||networkBlocked||stockPrepared||stockPrepError||!state.connected||state.step!==3||r.model!=='iptime-ax3000sm'||!net?.supported||!net.elevated)throw '자동 복구 시험 조건을 확인하세요.';
   resetFailsafe();setBusy(true);setNetError('');setNetMessage('');
   try{await invoke('recovery_pilot_test',{request:r,isolated,password});}
   finally{await refreshNetwork();setBusy(false);}
 }
 async function runAutoRestore(password:string,isolated:boolean){
   const r=request();
   if(!r||!pilotMode||!isolated||!stock||demo||!native||busy||firmwareBusy||networkBlocked||stockPrepared||stockPrepError||!firmwareReady||!state.consent||!state.connected||state.step!==3||r.model!=='iptime-ax3000sm'||!net?.supported||!net.elevated)throw '자동 복원 조건을 확인하세요.';
   resetFailsafe();resetRecoveryDiscovery();setBusy(true);setNetError('');setNetMessage('');record('stock_recovery_prepare_start');
   try{const result=await invoke<{availablePebs:number;releasedPebs:number;oemReservedPebs:number}|null>('stock_prepare_auto',{request:r,isolated,password});
     if(result){setStockPrepared(result);record('stock_recovery_prepared');if(result.oemReservedPebs===265)record('stock_oem_volume_prepared');return true;}
     setNetMessage('데이터 삭제를 취소하고 정상 부팅 및 PC 설정 복원을 확인했습니다.');return false;
   }catch(e){recordPilotFailure(e);setStockPrepError(String(e));record('stock_recovery_prepare_failed');throw e;}
   finally{await refreshNetwork();setBusy(false);}
 }
 async function verifyStockFailsafe(isolated:boolean){
   const r=request();
   if(!r||(pilotMode&&!qStock)||!isolated||!stock||demo||!native||busy||firmwareBusy||networkBlocked||stockPrepared||stockPrepError||!state.connected||state.step!==3||(qStock?(!firmwareReady||qStage==='normal'||r.model!==Q_MODEL):r.model!=='iptime-ax3000sm')||!net?.supported||!net.elevated)return;
   resetFailsafe();setBusy(true);setNetError('');setNetMessage('');record('failsafe_verify_start');
   try{await invoke('stock_verify_failsafe',{request:r,isolated});setFailsafeVerified(true);record('failsafe_verified');}
   catch(e){if(String(e).includes('[Q_DHCP]'))record('q_dhcp_required');setFailsafeError(String(e));record('failsafe_verify_failed');}
   finally{await refreshNetwork();setBusy(false);}
 }
 async function resumeQ(){
   const r=request();
   if(!resumeReady||!r||!firmware)return;
   setBusy(true);setError('');
   try{
     const report=await invoke<BootReport>('q_resume',{request:r,confirmed:true});
     if(!qUpgradeReady(report,net,approvedQ(report.expectedBuildId),firmware.expiresAt,Math.floor(Date.now()/1000))||report.expectedSha256!==firmware.sha256)
       throw new Error('이전 화면에서 같은 빌드를 다시 준비하세요.');
     setQExpires(firmware.expiresAt);setTransferState('resumed');acceptBootRecheck(report);
     setState(s=>({...s,step:4}));
   }catch(e){setError(String(e));}
   finally{setBusy(false);}
 }
 async function runQ(password:string,upgrade:boolean){
   const r=request();
   if(!native||demo||!r||r.model!==Q_MODEL||busy||networkBlocked||firmwareBusy||!state.connected||!state.consent)return;
   if(upgrade?(stock||state.step!==4||!optimizationApproved||qScheduled||!qUpgradeReady(bootReport,net,approvedQ(bootReport?.expectedBuildId),qExpires,Math.floor(Date.now()/1000))):
     (!firmwareReady||!stock||state.step!==3||!qAuto||qManual||qStage!=='expanded'||!!stockPrepared||failsafeVerified))return;
   setBusy(true);setQMessage('');setFailsafeError('');record(upgrade?'q_upgrade_start':'q_auto_start');
   try{
     await invoke('q_action',{request:r,isolated:true,upgrade,password});
     if(!upgrade){setFailsafeConfirmed(false);setFailsafeVerified(true);record('q_auto_ready');record('failsafe_verified');return;}
     record('q_upgrade_scheduled');setQScheduled(true);setOptimizationNeedsRecheck(true);
     setOptimizationBefore(bootReport?.allocation?.overlay_total_kib??null);
     setQMessage('설치 요청을 보냈습니다. 전원을 유지하세요. 재부팅 후 저장공간을 자동 확인합니다.');
     for(let i=0;i<12;i++){
       await new Promise(resolve=>window.setTimeout(resolve,i===0?30000:10000));
       const report=await invoke<BootReport>('boot_recheck').catch(()=>null);
       if(report?.identity==='mismatch'){setBootReport(report);break;}
       if(report&&qExpanded(report)&&report.expectedBuildId===bootReport?.expectedBuildId){
         acceptBootRecheck(report);setOptimizationNeedsRecheck(false);record('q_upgrade_verified');
         setQMessage('재부팅 후 동일 빌드와 767 LEB 확장 구성을 확인했습니다.');return;
       }
     }
     record('q_outcome_unknown');setQMessage('설치 완료를 확인하지 못했습니다. 전원을 유지하고 웹사이트 다시 확인만 진행하세요.');
   }catch(e){
     const message=String(e);setQMessage(message);
     if(message.includes('[Q_DHCP]'))record('q_dhcp_required');
     if(message.includes('[Q_UNKNOWN]')){
       record('q_outcome_unknown');
       if(upgrade){setQScheduled(true);setOptimizationNeedsRecheck(true);}
       else setStockPrepError(message);
     }else record(upgrade?'q_upgrade_failed':'q_auto_failed');
   }finally{await refreshNetwork();setBusy(false);}
 }
 async function checkQStock(temporary=false){
   const r=request();
   if(!r||!qStock||r.model!==Q_MODEL||demo||!native||busy||firmwareBusy||networkBlocked||stockPrepared||!firmwareReady||!state.consent||!state.connected||state.step!==3)return;
   setBusy(true);setStockPrepError('');setQMessage('');
   try{
     const [result,automatic]=await invoke<[{availablePebs:number;releasedPebs:number;oemReservedPebs:number}|null,boolean]>('stock_prepare_q',{request:r,confirmed:state.consent,temporary});
     if(result===null){setQAuto(automatic);setQManual(!automatic);setQStage('expanded');record('q_check_expanded');record('q_before_767_free_0');}
     else{setStockPrepared(result);record('q_check_compact');}
   }catch(e){for(const code of windowsNetworkFailure(e))record(code);if(String(e).includes('[Q_DHCP]'))record('q_dhcp_required');record(oemAlreadyInstalled(e)?'q_oem_present':'q_check_failed');setStockPrepError(String(e));}
   finally{if(temporary)await refreshNetwork();setBusy(false);}
 }
 async function prepareStockRecovery(){
   const r=request();
   if(!r||(pilotMode&&!qStock)||!stock||demo||!native||busy||firmwareBusy||networkBlocked||stockPrepared||stockPrepError||!failsafeVerified||!failsafeConfirmed||!firmwareReady||!state.consent||!state.connected||state.step!==3||(qStock?(qStage!=='expanded'||r.model!==Q_MODEL):r.model!=='iptime-ax3000sm'))return;
   setBusy(true);setStockPrepError('');setNetError('');setNetMessage('');record('stock_recovery_prepare_start');
   try{
     const result=await invoke<{availablePebs:number;releasedPebs:number;oemReservedPebs:number}>('stock_prepare_recovery',{request:r,confirmed:failsafeConfirmed});
     setStockPrepared(result);record('stock_recovery_prepared');
     if(qStock&&result.availablePebs===502&&result.oemReservedPebs===265&&result.releasedPebs===767)record('q_after_265_free_502');
   }catch(e){setStockPrepError(String(e));resetFailsafe();record('stock_recovery_prepare_failed');}
   finally{await refreshNetwork();setBusy(false);}
 }
 // Search only after the operator has checked the LED; never use the normal boot response.
 async function findRecovery(){
   const r=request();if(!r||(stock&&!stockPrepared)||!native||!shouldAutoProbe(state.step,demo,active,net,guideReady,busy,probeState,probeStarted.current))return;
   probeStarted.current=true;record('probe_start');setProbeState('searching');setBusy(true);setPeer('');setFlashConfirmed(false);setStockDirectBoot(false);setNetError('');setNetMessage('');
   try{
     const result=await invoke<NetworkStatus>('recovery_probe',{request:r});setNet(result);
     if(!result.pending||!result.supported||!result.elevated)throw '임시 IP 설정을 확인하지 못했습니다. 기존 PC 설정을 확인해 주세요.';
     if(!result.peerMac){record('probe_no_response');setProbeState('failed');setNetError('선택한 유선 연결에서 공유기(192.168.0.1)의 응답을 확인하지 못했습니다.');return;}
     setPeer(result.peerMac);setProbeState('found');record('probe_found');
   }catch(e){
     const failure=decodeProbeFailure(e);record('probe_failed');if(failure.code!=='probe_failed')record(failure.code);
     setProbeState('failed');setNetError(failure.message);
     // Native discovery may repair a missing macOS alias once and refresh ARP.
     // Do not start another privileged operation after failure or cancellation.
     try{const status=await invoke<NetworkStatus>('network_status');setNet(status);if(!status.pending||!status.supported||!status.elevated){setActive(false);setGuideReady(false);}}
     catch{setNet(null);setActive(false);setGuideReady(false);}
   }finally{setBusy(false);}
 }
 function retryRecovery(){
   if(!canRetryRecoveryProbe(state.step,demo,active,net,guideReady,busy,probeState,firmwareReady))return;
   probeStarted.current=false;setPeer('');setFlashConfirmed(false);setStockDirectBoot(false);setNetError('');setNetMessage('');setProbeState('idle');
 }
 useEffect(()=>{
   if((!stock||stockPrepared)&&shouldAutoProbe(state.step,demo,active,net,guideReady,busy,probeState,probeStarted.current))void findRecovery();
 },[state.step,demo,active,net?.pending,guideReady,busy,probeState,stock,stockPrepared]);
 async function transfer(){
   const r=request();if(!r||(stock&&(!stockPrepared||!stockDirectBoot))||!canStartTransfer(state,device,net,peer,flashConfirmed,firmwareReady,active,actionState,guideReady,!!r))return;
   resetTftp();record('transfer_start');setTransferNotStarted(false);setBusy(true);setWebCheckMessage('');setBootReport(null);setSysupgradeFile(null);setOptimizationApproved(false);setOptimizationBefore(null);setOptimizationNeedsRecheck(false);setBootProgress({stage:'',remaining:0});setActualModel('');setActualVersion('');setActualBuildId('');setObserved(false);setStockReset(false);setStockSaved(false);setTransferState('sending');setNetError('');setNetMessage('');setProgress({acknowledged:0,total:firmware?.sizeBytes??0});setState(s=>({...s,step:4}));
   try{const report=await invoke<BootReport>('recovery_transfer',{request:r,expectedMac:peer,confirmed:flashConfirmed,restoreStock:stock,stockDirectBoot:stock&&stockDirectBoot,localFactory:localFactory});setQExpires(!stock&&r.model===Q_MODEL?firmware?.expiresAt??0:0);setBootReport(report);setTransferState('acked');if(!report.networkRestored&&(!stock||report.detail))record('restore_failed');if(stock){if(report.networkRestored)record('restored');if(report.shellCheck==='boot_shell_other')record('stock_http_ready');else record('stock_http_unconfirmed');record('stock_manual_required');}else{recordBootReport(report);if(report.networkRestored)record('restored');}if(report.networkRestored){setActive(false);setNetMessage('기존 네트워크 설정을 복원했습니다.');}else if(!stock||report.detail){setNetError('기존 네트워크 자동 복원을 완료하지 못했습니다. 복구 기록을 유지하므로 상단의 복원 버튼으로 다시 시도해 주세요.');}}
   catch(e){if(e&&typeof e==='object'&&'tftp' in e)acceptTftp(e.tftp);const failure=decodeTransferFailure(e);record(failure.code);if(failure.transferNotStarted)record('transfer_not_started');record('transfer_failed');setTransferNotStarted(failure.transferNotStarted);setTransferState('failed');setNetError(failure.message);}
   finally{setFirmware(null);setPeer('');setFlashConfirmed(false);setActive(false);await refreshNetwork();setBusy(false);}
 }
 // Only the legacy checking event is emitted after restoration; temporary checking retains the journal.
 useEffect(()=>{if(transferState==='sending'&&bootProgress.stage==='checking'){setNet(n=>n?{...n,pending:false}:n);setActive(false);setNetMessage('기존 네트워크 설정을 복원했습니다.');}},[transferState,bootProgress.stage]);
 useEffect(()=>{if(transferState==='sending'&&bootProgress.stage){if(bootProgress.stage==='settling')record('transfer_acked');if(bootProgress.stage==='checking')record('restored');if(!['revalidating','transferring'].includes(bootProgress.stage))record(`boot_${bootProgress.stage}` as DiagnosticCode);}},[transferState,bootProgress.stage]);
 useEffect(()=>{if(transferState==='failed'&&!busy&&net)record(net.pending?'restore_failed':'restored');},[transferState,busy,net?.pending]);
 async function openRouterWebsite(){
   if(stock||!canOpenRouterWebsite(state,bootReport,net,actionState,transferState))return;
   setBusy(true);setNetError('');
   try{await invoke('boot_open');}catch(e){setNetError(String(e));}finally{setBusy(false);}
 }
 async function openStockWebsite(){
   if(!stock||!native||demo||busy||transferState!=='acked'||bootReport?.observation!=='stock_manual'||!net)return;
   setBusy(true);setNetError('');
   try{await invoke('stock_boot_open');record('stock_http_ready');}catch(e){record('stock_http_unconfirmed');setNetError(String(e));}finally{setBusy(false);}
 }
 const installProgress=installationProgress(progress,bootProgress,transferState,bootReport,net,transferNotStarted);
 const networkBlocked=native&&(net===null||net.pending);
 const skipStockReset=!qStock&&stockPrepared?.oemReservedPebs===265;
 const stockVerification=stock&&transferState==='acked'&&bootReport?.observation==='stock_manual';
 const heldStock=stockVerification&&!bootReport?.networkRestored&&!bootReport?.detail;
 const actionState={native,demo,busy,firmwareBusy,networkBlocked};
 const websiteOpenReady=!stock&&canOpenRouterWebsite(state,bootReport,net,actionState,transferState);
 // Successful status is already shown in the active guide or the installation result. Keep errors and recovery prompts visible.
 const showNetMessage=!!netMessage&&!(net?.pending&&active&&!netError)&&!(net?.pending===false&&!netError&&bootReport&&(state.step===4||state.step===5)&&netMessage==='기존 네트워크 설정을 복원했습니다.');
 // A single automatic attempt per consent/model visit. Failures are retried only explicitly.
 useEffect(()=>{
   if(localFactory)return;
   if(stock)return;
   autoPrepareFirmware(state,actionState,firmwareReady,preparing.current,autoAttempt,()=>void prepareFirmware());
 },[state.step,state.consent,state.device,demo,busy,firmwareBusy,networkBlocked,firmwareReady,stock,localFactory]);
 useEffect(()=>{
   if(!demo||state.step!==1||!state.consent)return;
   if(simDownload>=100)return;
   const start=performance.now();record('firmware_start');
   const id=window.setInterval(()=>{const value=Math.min(100,Math.floor((performance.now()-start)/20));setSimDownload(value);if(value===100){record('firmware_ready');window.clearInterval(id);}},50);
   return ()=>window.clearInterval(id);
 },[demo,state.step,state.consent]);
 useEffect(()=>{if(!demo||state.step!==4)return;setSimElapsed(0);record('transfer_start');const start=performance.now();const id=window.setInterval(()=>{const elapsed=performance.now()-start;setSimElapsed(elapsed);if(elapsed>=10000){window.clearInterval(id);record('web_ready');}},100);return ()=>window.clearInterval(id);},[demo,state.step]);
 useEffect(()=>{if(state.step===5)record('finish');},[state.step]);
 useEffect(()=>{if(demo&&state.step===3&&state.recovery)record('reset_led_confirmed');},[demo,state.step,state.recovery]);
 useEffect(()=>{if(!demo||state.step!==4)return;const stage=simulationProgress(simElapsed).current;if(stage===1){record('transfer_acked');record('boot_settling');}else if(stage===2)record('boot_restoring');else if(stage===3){record('restored');record('boot_checking');}},[demo,state.step,simulationProgress(simElapsed).current]);
 const simulatedProgress=simulationProgress(simElapsed);
 const readyForNext=demo?simDownload===100:firmwareReady;
 const eligibleAdapters=connectedAdapters(adapters);
 const device=devices.find(d=>d.code===state.device);
 const selectedAdapter=adapters.find(a=>a.index===state.adapter);
 const lanPortLabel=requiresIdentity(state.device)?'공유기 LAN1':'공유기 LAN';
 function approvedQ(id?:string){
   return id&&device?.qBuilds?.includes(id)?id:undefined;
 }
 const resumeVisible=native&&!demo&&!stock&&state.step===2&&state.device===Q_MODEL&&!!approvedQ(firmware?.buildId);
 const resumeReady=resumeVisible&&firmwareReady&&!busy&&!firmwareBusy&&!networkBlocked&&state.consent&&state.connected&&
   !!selectedAdapter&&eligibleAdapters.includes(selectedAdapter)&&(firmware?.expiresAt??0)-clock>=150;
 const qReady=qUpgradeReady(bootReport,net,approvedQ(bootReport?.expectedBuildId),qExpires,clock);
 const lanPortGuide=demo?'아래는 가상 연결 예시입니다.':`공유기의 WAN(인터넷) 케이블을 분리하고 ${requiresIdentity(state.device)?'LAN1':'LAN 포트'}에 PC를 직접 연결하세요.`;
 const lanPortConsent=demo?'예시 LAN 연결을 확인했습니다.':`공유기 ${requiresIdentity(state.device)?'LAN1':'LAN'}과 PC를 직접 연결했으며 다른 네트워크 장비는 분리했습니다. 임시 네트워크 변경과 일시적인 인터넷 단절에 동의합니다.`;
 function confirmGuide(ready:boolean){if(ready)record('reset_led_confirmed');probeStarted.current=false;setProbeState('idle');setGuideReady(ready);setPeer('');setFlashConfirmed(false);setStockDirectBoot(false);}
 async function switchMode(){if(!canSwitchMode(actionState))return;setBusy(true);try{await clearFirmware();setGuideReady(false);setActive(false);setPeer('');setFlashConfirmed(false);setTransferState('idle');setTransferNotStarted(false);setBootReport(null);setSysupgradeFile(null);setOptimizationApproved(false);setOptimizationBefore(null);setOptimizationNeedsRecheck(false);setBootProgress({stage:'',remaining:0});resetDiagnostics();setDemo(v=>!v);setStock(false);setLocalFactory(false);setState(initial());setAdapters([]);setError('');}catch(e){setFirmwareError(String(e));}finally{setBusy(false);}}
 async function closeCompleted(){
   if(!canCloseCompleted(state,actionState))return;
   setBusy(true);setNetError('');
   try{await invoke('close_installer');}
   catch{setNetError('설치 프로그램을 종료하지 못했습니다. 잠시 후 다시 시도하세요.');}
   finally{setBusy(false);}
 }
 function resetKeyFailure(manual:boolean){if(busy||networkBlocked||!stock||stockPrepared||!canResetRecoveryKeyFailure(stockPrepError))return;resetRecoveryDiscovery();resetFailsafe();setStockPrepError('');setPilotMode(!manual);}
 function back(){if((!demo&&state.step===5)||networkBlocked||firmwareBusy||(stock&&stockPrepared&&(!qStock||stockPrepared.releasedPebs>0)&&state.step===3))return;if(qStock&&state.step===3){setStockPrepared(null);setStockPrepError('');setFirmware(null);setState(s=>({...s,step:1,consent:false,recovery:false}));resetRecoveryDiscovery();return;}setError('');resetFailsafe();resetRecoveryDiscovery();if(canResetRecoveryKeyFailure(stockPrepError))setStockPrepError('');setState(s=>({...s,step:Math.max(0,s.step-1),consent:s.step<=2?false:s.consent,recovery:false}));}
 return <div class="shell" data-step={state.step} data-mode={demo?'simulation':stock?'restore':'install'}>
  <header><div class="brand"><div class="logo" aria-hidden="true"><svg viewBox="0 0 32 32"><path d="M16 3 27 7v8c0 7-5 12-11 14C10 27 5 22 5 15V7Z" fill="none" stroke="currentColor" stroke-width="2.5"/><path d="m10 16 4 4 8-9" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg></div><div><strong>SmartSafeHub</strong><small>INSTALLER · 1.0.35</small></div></div><div class="mode-controls"><div class="mode-indicator" role="status"><svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">{demo?<><rect x="2.5" y="3" width="15" height="11" rx="2"/><path d="M7 17h6m-3-3v3m-2-11 5 2.5L8 11Z"/></>:<><rect x="3" y="9" width="14" height="7" rx="2"/><path d="M5 9V3m10 6V3M6 12.5h1m3 0h1"/></>}</svg><span><small>현재 모드</small><strong>{stock?'제조사 펌웨어 복원':localFactory?'시험 펌웨어 설치':<>{demo?'시뮬레이션':'실제 설치'}</>}</strong></span></div><button class="subtle mode-switch" onClick={switchMode} disabled={!canSwitchMode(actionState)||(stock&&!!stockPrepared&&(!qStock||stockPrepared.releasedPebs>0)&&state.step===3)}>{demo?'실제 설치로 전환':'시뮬레이션으로 전환'}<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 5h12l-3-3M14 11H2l3 3"/></svg></button></div></header>
  <nav aria-label="설치 단계">{(stock?['공유기 선택','복원 준비','연결 확인','복구 모드','펌웨어 전송','마침']:steps).map((s,i)=><div key={s} class={`step ${i===state.step?'current':i<state.step?'done':''}`} aria-current={i===state.step?'step':undefined}><span>{i<state.step?'✓':i+1}</span><small>{s}</small></div>)}</nav>
  <div class="wizard-content" key={state.step} tabIndex={0} aria-label="설치 단계 내용">
  {native&&!demo&&(net===null||net.pending||!!netError||showNetMessage)&&<section class="network-status" aria-label="네트워크 복구 상태">
   {net===null&&<div class="row"><span>네트워크 상태를 확인해야 합니다.</span><button class="subtle" disabled={busy} onClick={async()=>{setBusy(true);setNetError('');await refreshNetwork();setBusy(false);}}>상태 확인</button></div>}
   {net?.pending&&<div class="network-status-row"><div><strong>{heldStock?'제조사 펌웨어 확인을 위해 임시 연결을 유지 중입니다.':active?'복구용 임시 네트워크가 사용 중입니다.':'복원이 필요한 네트워크 설정이 있습니다.'}</strong><p>{heldStock?'공장 초기화 및 설정 유지 확인을 끝낸 후 PC 설정을 복원하세요.':active?'전송 또는 작업 종료 시 기존 PC 네트워크 설정을 복원합니다.':(platform==='windows'?'같은 유선 어댑터를 연결하고 기존 네트워크 및 임시 방화벽 설정을 정리하세요.':'같은 유선 어댑터를 연결하고 기존 네트워크 설정을 복원하세요.')} {!active&&authHelp}</p></div><button class="primary" disabled={busy||!net.elevated} onClick={()=>void networkAction('restore')}>{busy?'처리 중…':stockVerification?'확인 종료 · PC 설정 복원':active&&state.step===3?'작업 중단 · PC 설정 복원':'기존 설정 복원'}</button></div>}
   {netError&&<p class="error" role="alert">{netError}</p>}{showNetMessage&&<p role="status">{netMessage}</p>}
  </section>}
  <main>
   <div class="step-kicker">{state.step+1} / 6 · {(stock?['공유기 선택','복원 준비','연결 확인','복구 모드','펌웨어 전송','마침']:steps)[state.step]}</div>
   {state.step===0&&<><h1>어떤 공유기를 사용하시나요?</h1>{native&&!demo&&<div class="task-choice" aria-label="작업 선택"><button class={!stock&&!localFactory?'primary':'subtle'} aria-pressed={!stock&&!localFactory} disabled={busy||networkBlocked} onClick={()=>void selectTask(false)}>SmartSafeHub 설치</button>{localTargets.length>0&&<button class={localFactory?'primary':'subtle'} aria-pressed={localFactory} disabled={busy||firmwareBusy||networkBlocked} onClick={()=>void selectTask(false,true)}>시험 펌웨어 직접 설치</button>}<button class={stock?'primary':'subtle'} aria-pressed={stock} disabled={busy||networkBlocked} onClick={()=>void selectTask(true)}>제조사 펌웨어 복원</button></div>}{localFactory&&<p class="error">시험용 Factory 설치입니다. 여분의 공유기에서만 사용하세요.</p>}{stock&&<p class="error">{deviceAvailable(Q_MODEL)?'AX3000SM과 AX3000Q':'AX3000SM'}의 제조사 펌웨어 복원을 지원합니다. 제조사 펌웨어를 직접 준비해 주세요. 잘못된 파일을 전송하면 공유기가 고장날 수 있습니다.</p>}<div class="guide-columns device-layout"><section class="guide-panel"><h2>모델명 확인</h2><p>그림은 참고용이며 모델명을 확인해주세요</p><p class="muted">본체 라벨의 하드웨어 버전도 확인하세요.</p><p class="muted">지원 예정 모델은 아직 설치할 수 없습니다.</p>{qLocalInstall&&!stock&&!localFactory&&!deviceAvailable(Q_MODEL)&&<p class="muted">AX3000Q 시험 빌드는 ‘시험 펌웨어 직접 설치’에서 선택하세요.</p>}</section><div class="devices">{deviceSelectionCards.map(d=>{const available=deviceAvailable(d.code);const disabled=networkBlocked||busy||!available||(stock&&!requiresIdentity(d.code));const label=available?(stock?(d.code==='iptime-ax3000sm'?'제조사 펌웨어 복원 지원':'AX3000Q 제조사 복원'):localFactory?'시험 설치 대상':'초기 지원 대상'):d.code===Q_MODEL&&!stock?'정식 펌웨어 준비 중':(d.code==='iptime-ax3000se'?'지원 준비 중':'추후 지원 예정');return <button key={d.code} class={`device ${available?'':'upcoming'} ${!available&&d.code===Q_MODEL?'validation-pending':''} ${state.device===d.code?'selected':''}`} aria-pressed={state.device===d.code} disabled={disabled} onClick={()=>available&&void selectDevice(d.code)}><img src={images[d.code]} alt={d.model}/><strong>{d.model}</strong><small>{label}</small></button>;})}</div></div><p class="independence-notice">{INDEPENDENCE_NOTICE}</p>{catalogError&&<p class="error">{catalogError}</p>}{firmwareError&&<p class="error" role="alert">{firmwareError}</p>}</>}
   {state.step===1&&stock&&<><h1>제조사 펌웨어 복원 준비</h1>{qStock&&<p class="error">AX3000Q 제조사 복원 · 16.01.8 또는 15.36.6 원본 .bin만 선택하세요. 파일 일치는 복원 성공을 보장하지 않습니다. 복구 수단이 없다면 읽기 전용 점검에서 멈추세요.</p>}<p>{device?.model}</p><p class="independence-notice">{INDEPENDENCE_NOTICE}</p><div class="guide-columns prep-columns legal-prep-columns"><section class="info guide-panel legal-risk-panel"><strong>복원 전 확인</strong><p class="error" role="alert"><strong>경고: 잘못된 펌웨어를 설치하면 공유기가 영구적으로 고장날 수 있습니다.</strong></p><ul class="legal-risks">{[...RISK_COMMON,...RESTORE_RISKS].map(t=><li key={t}>{t}</li>)}</ul></section><div class="legal-prep-action"><div class="info"><strong>위험 확인</strong><p class="muted">{LIABILITY_NOTICE}</p><p class="muted">{INSTALLER_LOCAL_NOTICE}</p><label class="check"><input type="checkbox" checked={state.consent} disabled={busy||firmwareBusy} onChange={e=>setState(s=>({...s,consent:e.currentTarget.checked}))}/>모델·하드웨어 버전과 복원 파일의 호환성 및 백업을 확인했고, 기기 고장 및 데이터 삭제 위험에 동의합니다. 개인정보 처리 안내도 확인했습니다.</label></div><div class="info action-panel"><section class="stock-file" aria-label="제조사 펌웨어 파일 선택"><strong>제조사 펌웨어 파일 선택</strong><div class="stock-picker"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h8l4 4v14H6zM14 3v5h4M9 13h6m-6 4h6"/></svg><div class="stock-picker-name" aria-live="polite"><strong>{firmware?.filename??'펌웨어 파일을 선택하세요'}{qStock&&firmware&&' · '+firmware.version}</strong><small>{firmwareBusy?'파일 선택 및 준비 중…':firmware&&firmwareReady?`${(firmware.sizeBytes/1048576).toFixed(2)} MiB · 선택 완료`:firmware?'준비 시간 만료 · 다시 선택 필요':'선택된 파일 없음'}</small></div><button type="button" class="subtle" disabled={!canSelectStock(state,actionState,preparing.current)} onClick={()=>void selectStock()}>{firmwareBusy?'처리 중…':firmware?'다시 선택':'파일 선택'}</button></div></section><p class="muted">지원 확장자: {STOCK_FILE_ACCEPT.replaceAll(',',', ')} · 압축 파일은 먼저 해제하세요. 파일 형식만으로 호환성을 판단할 수 없습니다.</p>{firmware&&firmwareReady&&<div class="firmware-ready"><strong>파일 준비 완료 · 호환성 직접 확인 필요</strong><p>{Math.max(0,Math.ceil((firmware.expiresAt-clock)/60))}분 이내 전송 시작</p></div>}{firmware&&!firmwareReady&&<p class="error">파일 준비 시간이 만료되었습니다. 다시 선택하세요.</p>}{firmwareError&&<p class="error" role="alert">{firmwareError}</p>}</div></div></div></>}
   {state.step===1&&!stock&&<><h1>설치를 준비해 주세요</h1><p>{device?.model} · {localFactory?'시험 Factory 설치':'최초 설치'}</p><p class="independence-notice">{INDEPENDENCE_NOTICE}</p><div class="compact-columns prep-columns legal-prep-columns"><section class="info guide-panel legal-risk-panel"><strong>설치 전 확인</strong><p>{localFactory?'LAN1 직결용 케이블과 로컬 빌드 폴더를 준비하세요.':'LAN 케이블을 준비하고, 정식 펌웨어 다운로드 전 인터넷 연결을 확인하세요.'}</p><ul class="legal-risks">{[...RISK_COMMON,...INSTALL_RISKS].map(t=><li key={t}>{t}</li>)}{state.device==='iptime-ax3000sm'&&<li>최초 부팅 시 저장공간이 자동 초기화될 수 있습니다. 별도 펌웨어 설치는 일반적으로 필요하지 않습니다.</li>}</ul></section><div class="legal-prep-action"><div class="info"><strong>위험 확인</strong><p class="muted">{LIABILITY_NOTICE}</p><details class="muted" open><summary>개인정보 및 보호 통계 안내</summary><p>{INSTALL_PRIVACY_NOTICE}</p><p>{INSTALLER_LOCAL_NOTICE}</p></details>{!demo&&!localFactory&&<p class="muted">{DOWNLOAD_NOTICE}</p>}<label class="check"><input type="checkbox" checked={state.consent} disabled={firmwareBusy||busy} onChange={e=>setState(s=>({...s,consent:e.currentTarget.checked}))}/>모델·하드웨어 버전의 호환성을 확인했습니다. 기존 설정이 초기화될 수 있음을 확인했고, 필요한 설정은 백업했습니다. 위 설치 위험과 개인정보 처리 안내를 확인했습니다.{state.device==='iptime-ax3000sm'&&' 저장공간 자동 초기화 및 기존 데이터 삭제 가능성에도 동의합니다.'}</label></div>
    {demo?<div class="info firmware-panel"><strong>펌웨어 준비 미리보기</strong><p>실제 다운로드 없이 설치 준비를 체험합니다.</p><progress max={100} value={simDownload} aria-label="가상 펌웨어 준비 진행률"/><p role="status">{simDownload===100?'✓ 가상 다운로드 및 검증 완료':state.consent?`${simDownload}% · 가상 다운로드 및 검증 중`:'설치 동의를 기다리고 있습니다.'}</p></div>:localFactory?<section class="info firmware-panel local-factory-panel" aria-label="시험 펌웨어 직접 설치"><strong>로컬 Factory 펌웨어</strong><p class="error">직접 빌드한 동일 {device?.model} 릴리스의 Factory 및 Sysupgrade와 신뢰할 수 있는 두 SHA-256을 사용하세요. 파일명과 해시 일치만 확인하며 호환성이나 서명을 보증하지 않습니다.</p><p>신뢰할 수 있는 직접 빌드 결과의 firmware-manifest.json을 선택하세요. 같은 폴더의 두 이미지, 크기, SHA-256, 모델 및 전체 Build ID를 자동 확인합니다. manifest 자체의 출처나 서명을 보증하지 않습니다.</p><button class="primary" disabled={!canSelectLocalManifest(state,actionState,preparing.current)} onClick={()=>void selectLocalManifest()}>{firmware?'Manifest 다시 선택':'firmware-manifest.json 선택'}</button>{state.device!==Q_MODEL&&<details class="muted"><summary>고급: 빌드 정보 및 파일 직접 입력</summary><div class="local-factory-fields"><label>ROM build_id<input type="text" value={localMetadata.buildId} maxLength={128} disabled={busy||firmwareBusy||!!firmware} onInput={e=>setLocalMetadata({...localMetadata,buildId:e.currentTarget.value})}/></label><label>Factory SHA-256<input type="text" value={localMetadata.sha256} maxLength={64} disabled={busy||firmwareBusy||!!firmware} onInput={e=>setLocalMetadata({...localMetadata,sha256:e.currentTarget.value})}/></label><label>Sysupgrade SHA-256<input type="text" value={localMetadata.sysupgradeSha256} maxLength={64} disabled={busy||firmwareBusy||!!firmware} onInput={e=>setLocalMetadata({...localMetadata,sysupgradeSha256:e.currentTarget.value})}/></label></div><button class="subtle" disabled={!canSelectLocalFactory(state,actionState,preparing.current,localMetadata)} onClick={()=>void selectLocalFactory()}>Factory 및 Sysupgrade 직접 선택</button></details>}
     {firmwareBusy&&<p role="status">파일 선택 및 SHA-256 확인 중…</p>}
     {firmware&&<div class="firmware-ready"><strong>{firmwareReady?'✓ 빌드 SHA-256 일치':'파일 준비 시간 만료'}</strong><p class="firmware-filename">{firmware.filename} · {(firmware.sizeBytes/1048576).toFixed(2)} MiB</p><p class="firmware-filename">ROM build_id: {firmware.buildId}</p><small>{Math.max(0,Math.ceil((firmware.expiresAt-clock)/60))}분 이내 전송 시작</small></div>}
     {firmwareError&&<p class="error" role="alert">{firmwareError}</p>}
     <div class="row">{firmware&&<button class="subtle" disabled={busy||firmwareBusy||networkBlocked} onClick={()=>void resetLocalFactory()}>빌드 정보 변경</button>}</div><p class="muted">manifest와 같은 폴더의 두 파일을 확인합니다. 직접 선택도 가능합니다. Sysupgrade는 TFTP에 사용하지 않습니다.</p></section>:<section class="info firmware-panel" aria-label="설치용 펌웨어 준비"><div class="row"><strong>최신 정식 펌웨어</strong><span class="muted">최초 설치용</span></div>
     <p>펌웨어를 다운로드하고 파일이 손상되지 않았는지 확인합니다. 추가 설치 파일도 함께 준비합니다.</p>
     {firmwareBusy&&<div role="status"><progress aria-label="펌웨어 다운로드 및 검증 진행 중"/><p>펌웨어 다운로드 및 확인 중…</p></div>}
     {firmwareReady&&firmware&&<div role="status" class="firmware-ready"><strong>✓ 파일 검사 완료</strong><p>버전 {firmware.version} · {(firmware.sizeBytes/1048576).toFixed(2)} MiB</p><p class="firmware-filename">{firmware.filename}</p><small>사용 가능 시간: {Math.max(0,Math.ceil((firmware.expiresAt-clock)/60))}분 · 이후 다시 다운로드 필요</small></div>}
     {firmware&&!firmwareReady&&<p role="status">설치 정보가 만료되었습니다. 다시 다운로드해 주세요.</p>}
     {firmwareError&&<p class="error" role="alert">{firmwareError}</p>}
     <button class="primary" disabled={!canPrepareFirmware(state,actionState,preparing.current)} onClick={()=>void prepareFirmware()}>{firmwareBusy?'검증 중…':firmwareReady?'다시 다운로드':firmwareError?'다시 시도':'펌웨어 준비'}</button>
     <p class="muted">설치에 동의하면 자동으로 다운로드합니다.</p></section>}</div></div></>}
   {state.step===2&&<><h1>유선 연결을 확인합니다</h1><p>{lanPortGuide}</p>{state.device===Q_MODEL&&platform==='macos'&&<p class="info">Mac의 유선 IPv4를 DHCP 사용으로 설정하고 수동 IP 별칭을 제거하세요. 필요한 임시 주소는 Installer가 설정하고 복원합니다.</p>}<div class="guide-columns connection-layout"><section class="guide-panel"><h2>케이블 연결</h2>{!demo&&state.device==='iptime-ax3000sm'&&<div class="info port-tip"><strong>AX3000SM 연결 안내</strong><p>전송이 끝날 때까지 <strong>LAN1</strong> 연결을 유지하세요. WAN은 분리하고 스위치·허브는 사용하지 마세요.</p></div>}<div class="connection"><span>PC</span><i aria-hidden="true"></i><span>{lanPortLabel}</span></div></section><section class="info action-panel"><div class="row"><strong>유선 랜 어댑터</strong><button class="subtle" disabled={busy} onClick={scan}>{busy?'조회 중…':'새로고침'}</button></div>{!busy&&!adapters.length&&<p>유선 랜 어댑터를 찾지 못했습니다.</p>}{eligibleAdapters.length===1&&<p class="success-text" role="status">✓ 연결된 어댑터를 자동 선택했습니다.</p>}{!busy&&eligibleAdapters.length===0&&<p>{requiresIdentity(state.device)?'LAN1 케이블':'LAN 케이블'}을 연결한 뒤 새로고침을 눌러주세요.</p>}<div class="adapter-grid">{eligibleAdapters.map(a=><button key={a.index} disabled={busy||networkBlocked||a.status.toLowerCase()!=='up'} class={`adapter ${a.index===state.adapter?'selected':''}`} aria-pressed={a.index===state.adapter} onClick={()=>setState(s=>chooseAdapter(s,a.index))}><span><strong>{a.name}</strong><small>{a.description}</small></span><span>{a.status==='Up'?'연결됨':a.status}</span></button>)}</div>{adapters.length>eligibleAdapters.length&&<details class="muted"><summary>연결되지 않은 어댑터 ({adapters.length-eligibleAdapters.length})</summary><div class="adapter-grid">{adapters.filter(a=>!eligibleAdapters.includes(a)).map(a=><div key={a.index} class="adapter"><span>{a.name}</span><small>{a.status}</small></div>)}</div></details>}{platform==='windows'&&eligibleAdapters.length===0&&!busy&&<p class="muted">인터넷이나 DNS 연결은 필요하지 않습니다. Windows에서 유선 연결을 확인한 뒤 새로고침을 눌러주세요.</p>}{error&&<p role="alert" class="error">{error}</p>}<label class="check"><input type="checkbox" checked={state.connected} disabled={state.adapter===null||busy||networkBlocked} onChange={e=>setState(s=>({...s,connected:e.currentTarget.checked}))}/>{lanPortConsent}</label>
    {resumeVisible&&<div class="info"><strong>이 빌드의 Factory를 이미 설치하셨나요?</strong>
     <p>정상 부팅된 공유기에서 빌드와 저장공간만 확인합니다. RESET을 누르지 마세요.</p>
     <button class="primary" disabled={!resumeReady} onClick={()=>void resumeQ()}>2단계 이어서 진행</button>
     {(firmware?.expiresAt??0)-clock<150&&<p role="alert">이전 화면에서 파일을 다시 준비하세요.</p>}
    </div>}</section></div></>}
   {state.step===3&&<><h1>복구 모드 연결</h1><p>{device?.model} · WAN은 분리하고 PC와 {requiresIdentity(state.device)?'LAN1':'LAN'}의 직접 연결을 유지하세요.</p>{demo?<RecoveryGuide audio={recoveryAudio} adapter={demoAdapters[0]} busy={false} ready={state.recovery} demo onDiagnostic={record} onReady={v=>setState(s=>({...s,recovery:v}))}/>:<>{qStock&&!stockPrepared&&qStage==='normal'&&<section class="info">
     <strong>AX3000Q 읽기 전용 점검</strong>
     <p>공유기를 정상 부팅한 상태로 LAN1에 직결하세요. RESET을 누르지 마세요. 공유기의 설정과 저장공간은 변경하지 않습니다.</p>
     {platform==='windows'&&<>
       <p>유선 IPv4는 자동(DHCP)으로 두세요. 선택한 PC 어댑터에 192.168.1.100을 임시로 적용하고 점검 후 기존 설정으로 복원합니다.</p>
       <button class="primary" disabled={busy||networkBlocked||!firmwareReady||!state.connected} onClick={()=>void checkQStock(true)}>임시 IP로 점검</button>
     </>}
     <button class={platform==='windows'?'subtle':'primary'} disabled={busy||networkBlocked||!firmwareReady||!state.connected} onClick={()=>void checkQStock()}>{platform==='windows'?'현재 IP로 점검':'읽기 전용 점검'}</button>
     <button class="subtle" disabled={busy||networkBlocked||!firmwareReady} onClick={()=>{resetFailsafe();setStockPrepError('');setQStage('inspect');}}>WPS 연결 시험만 진행</button>
     <p class="muted">연결 시험은 확장 전 기기 전용입니다. Failsafe 상태만 확인하고 삭제와 전송은 하지 않습니다.</p>
     {qOemPresent?<div class="info" role="status"><strong>이미 제조사 펌웨어가 설치되어 있습니다</strong>
       <p>192.168.0.1에서 ipTIME AX3000Q 제조사 펌웨어를 확인했습니다. 복원할 필요가 없으며 공유기와 PC 설정은 변경하지 않았습니다.</p>
       {qInstallTarget?<button class="primary" disabled={!canSwitchMode(actionState)} onClick={()=>void installFromOem()}>{qInstallTarget==='local'?'시험 펌웨어 설치로 전환':'SmartSafeHub 설치로 전환'}</button>:<p>AX3000Q용 정식 SmartSafeHub 펌웨어는 아직 준비 중이라 이 버전에서는 설치할 수 없습니다.</p>}
     </div>:stockPrepError&&<p class="error" role="alert">{stockPrepError}</p>}
     {!firmwareReady&&<p>복원 준비로 돌아가 파일을 다시 선택하세요.</p>}
   </section>}
   {qStock&&!stockPrepared&&qStage!=='normal'&&<>
     {qStage==='expanded'&&!failsafeVerified&&<p class="info">확장 구성 확인 · 설정 볼륨 767 LEB · 미할당 0 LEB. 먼저 삭제 없이 연결을 확인합니다.</p>}
     {qAuto&&!failsafeVerified&&!stockPrepError&&<>
       {!qManual&&<QAction upgrade={false} disabled={networkBlocked||!firmwareReady} busy={busy} run={p=>void runQ(p,false)}/>}
       <button class="subtle" disabled={busy||networkBlocked} onClick={()=>{setQManual(!qManual);setQMessage('');resetFailsafe();}}>{qManual?'자동 진입으로 돌아가기':'WPS로 직접 진입'}</button>
       {qMessage&&<p class="error" role="alert">{qMessage}</p>}
     </>}
     {qAuto&&!qManual&&failsafeVerified&&<p class="info">자동 Failsafe 연결 확인 완료 · 설정은 유지 중입니다.</p>}
     {!stockPrepError&&(!qAuto||qManual)&&<FailsafeGuide q busy={busy} blocked={networkBlocked||!firmwareReady||!net?.supported||!net.elevated} verified={failsafeVerified} error={failsafeError} verify={v=>void verifyStockFailsafe(v)} reset={resetFailsafe} audio={recoveryAudio}/>}
     {qStage==='inspect'&&failsafeVerified&&<p class="info">연결 시험 완료 · 데이터 변경 없음. 시험을 종료하고 공유기를 정상 부팅하세요.</p>}
     {qStage==='expanded'&&failsafeVerified&&<section class="info">
       <strong>복원 공간 확보 · 기존 설정 삭제</strong>
       <p class="error">기존 설정과 앱을 영구 삭제한 뒤 빈 265 LEB 볼륨을 만듭니다. 실패하면 공유기가 부팅되지 않을 수 있습니다. 복구 장비가 없다면 여기서 멈추세요.</p>
       <label class="check"><input type="checkbox" checked={failsafeConfirmed} disabled={busy||networkBlocked} onChange={e=>setFailsafeConfirmed(e.currentTarget.checked)}/>백업과 독립적인 복구 수단을 준비했고, 데이터 영구 삭제에 동의합니다.</label>
       <button class="primary" disabled={busy||networkBlocked||!firmwareReady||!failsafeConfirmed} onClick={()=>void prepareStockRecovery()}>삭제 전 최종 확인</button>
     </section>}
     {stockPrepError&&<p role="alert" class="error">{stockPrepError}</p>}
     {stockPrepError.startsWith('삭제를 취소했습니다.')&&<button class="subtle" disabled={busy||networkBlocked} onClick={()=>{resetFailsafe();setStockPrepError('');}}>삭제 없이 연결 다시 확인</button>}
     {!firmwareReady&&<p class="error">파일 준비 시간이 만료되었습니다. 삭제를 시도하지 않았다면 정상 부팅 후 파일을 다시 선택하세요.</p>}
   </>}
   {qStock&&stockPrepared&&stockPrepared.releasedPebs>0&&<div class="info"><strong>복원 공간 확보 완료 · 기존 데이터 삭제됨</strong><p>빈 데이터 볼륨 265 LEB, 미할당 502 LEB를 확인했습니다. 일반 부팅하지 말고 임시 네트워크 설정 후 RESET 복구 안내를 따르세요.</p></div>}
   {qStock&&stockPrepared&&stockPrepared.releasedPebs===0&&<div class="info"><strong>AX3000Q 점검 통과 · 기존 데이터 유지 중</strong><p>지원 빌드와 LAN 주소가 일치합니다. 저장공간은 265 LEB, 미할당 공간은 502 LEB입니다. 복구 장비가 없으면 여기서 종료하세요.</p></div>}
   {stock&&!qStock&&!stockPrepared&&<>{!stockPrepError&&<><section class="recovery-mode-panel" aria-label="복구 방법 선택"><div class="method-choice" aria-label="Failsafe 진입 방식"><button class={`method-toggle ${pilotMode?'active':''}`} aria-pressed={pilotMode} disabled={busy||networkBlocked} onClick={()=>{resetFailsafe();setPilotMode(true);}}><strong>자동 진입 <small class="recommended">권장</small></strong><small>자동 복구 지원 펌웨어에서 사용</small></button><button class={`method-toggle ${!pilotMode?'active':''}`} aria-pressed={!pilotMode} disabled={busy||networkBlocked} onClick={()=>{resetFailsafe();setPilotMode(false);}}><strong>수동 WPS 진입</strong><small>자동 진입을 사용할 수 없을 때</small></button></div></section>{pilotMode?<RecoveryPilot busy={busy} blocked={networkBlocked||!net?.supported||!net.elevated} run={runRecoveryPilot} restore={runAutoRestore} restoreBlocked={!firmwareReady||!state.consent}/>:<FailsafeGuide busy={busy} blocked={networkBlocked||!net?.supported||!net.elevated} verified={failsafeVerified} error={failsafeError} verify={v=>void verifyStockFailsafe(v)} reset={resetFailsafe} audio={recoveryAudio}/>}</>}{!pilotMode&&failsafeVerified&&!stockPrepError&&<div class="info stock-space-panel"><strong>2. 제조사 펌웨어 복원 공간 확보</strong><p class="error">기존 설정·앱·사용자 데이터가 영구 삭제됩니다. 진행 전에 반드시 백업하세요.</p><label class="check"><input type="checkbox" checked={failsafeConfirmed} disabled={busy||networkBlocked} onChange={e=>setFailsafeConfirmed(e.currentTarget.checked)}/>확인한 AX3000SM의 기존 데이터를 영구 삭제하는 데 동의합니다.</label><button class="primary" disabled={busy||networkBlocked||!firmwareReady||!failsafeVerified||!failsafeConfirmed||!state.connected||!net?.elevated||!net?.supported} onClick={()=>void prepareStockRecovery()}>{busy?'복원 준비 중…':'복원 공간 확보 시작 (데이터 삭제)'}</button></div>}{stockPrepError&&<div class="info"><p class="error" role="alert">{stockPrepError} 상태를 점검하기 전에는 전원을 끄거나 재시도하지 마세요. 자동 재시도하지 않습니다.</p>{canResetRecoveryKeyFailure(stockPrepError)&&<><p>정상 부팅 및 연결 상태를 확인한 후 진행 방식을 다시 선택하세요.</p><div class="task-choice"><button class="subtle" disabled={busy||networkBlocked} onClick={()=>resetKeyFailure(false)}>자동 진입 다시 준비</button><button class="subtle" disabled={busy||networkBlocked} onClick={()=>resetKeyFailure(true)}>수동 WPS 안내로 이동</button></div></>}</div>}{!firmwareReady&&<p class="error">파일 준비 시간이 만료되었습니다. 복원 준비 화면으로 돌아가 파일을 다시 선택하세요.</p>}</>}{stock&&!qStock&&stockPrepared&&<div class="info"><strong>1. 복원 공간 확보 완료</strong><p>사용 가능한 공간: {(stockPrepared.availablePebs*126976/1048576).toFixed(2)} MiB · 기존 데이터 삭제 완료{stockPrepared.oemReservedPebs===265?' · 제조사 펌웨어용 빈 저장공간 32 MiB 준비 완료':' · 수동 초기화 필요'}</p><p class="error">일반 OpenWrt로 부팅하면 확보한 공간이 사라질 수 있습니다. 임시 네트워크를 설정한 뒤 안내에 따라 RESET을 누른 채 전원을 연결해 U-Boot 복구 모드로 바로 진입하세요.</p></div>}{(!stock||stockPrepared)&&!(active&&net?.pending)&&<div class="info"><strong>{platformLabel} 임시 네트워크 설정</strong><details class="muted"><summary>네트워크 세부 정보</summary><p>PC 192.168.0.100 / 24 · 복구 주소 192.168.0.1</p></details><p>{unixPlatform?'기존 PC 설정을 보관한 뒤 임시 연결을 설정합니다. 다른 네트워크는 분리하세요.':'기존 PC 설정을 보관하고 복구용 주소를 설정합니다. 다른 네트워크는 분리하세요.'}</p>{(unixPlatform||(net?.supported&&!net.elevated))&&<p>{authHelp}</p>}{net&&!net.supported&&<p class="error">이 PC에는 네트워크 변경에 필요한 인증 도구가 없습니다.</p>}<button class="primary" disabled={(stock&&!stockPrepared)||!canStartNetworkApply(state,devices,adapters,net,actionState,firmwareReady)} onClick={()=>void networkAction('apply')}>{busy?'처리 중…':'임시 네트워크 설정'}</button>{!firmwareReady&&<p class="error">{stock?'파일 준비 시간이 만료되었습니다. 기존 설정 복원 후 복원 준비에서 파일을 다시 선택하세요.':localFactory?'시험 파일이 만료되었습니다. 설치 준비로 돌아가 다시 선택하세요.':'펌웨어가 만료되었습니다. 설치 준비로 돌아가 다시 다운로드하세요.'}</p>}</div>}{active&&net?.pending&&selectedAdapter&&<RecoveryGuide audio={recoveryAudio} key={`${guideSession}:${state.device}:${selectedAdapter.guid}`} adapter={selectedAdapter} windows={platform==='windows'} busy={busy} ready={guideReady} onReady={confirmGuide} onDiagnostic={record}/>}{(!stock||stockPrepared)&&(guideReady||probeState==='failed')&&<div class="info recovery-result"><strong>복구 연결 확인</strong>
    {probeState==='idle'||probeState==='searching'?<p role="status">공유기 연결 확인 중… {platform==='macos'?'연결 상태를 최대 10회 확인합니다. ':''}{unixPlatform?'인증 창이 나타나면 승인해 주세요.':''}</p>:probeState==='failed'?<><p role="status">복구 연결 확인에 실패했습니다. 아직 펌웨어를 전송하지 않았습니다.</p>{active&&net?.pending?<><p>LAN 연결과 복구 LED를 확인하고 Wi-Fi/VPN을 분리한 뒤 다시 확인하세요. 중단하려면 위의 PC 설정 복원을 선택하세요.</p>{platform==='macos'&&<p class="muted">다시 확인하면 필요한 임시 주소를 한 번 복구합니다. 관리자 인증 창을 승인하고 앱의 로컬 네트워크 접근 권한도 확인하세요.</p>}<button class="primary" disabled={!canRetryRecoveryProbe(state.step,demo,active,net,guideReady,busy,probeState,firmwareReady)} onClick={retryRecovery}>복구 연결 다시 확인</button>{!firmwareReady&&<p class="error">펌웨어 준비 시간이 만료되었습니다. 기존 PC 설정을 복원하고 파일을 다시 준비하세요.</p>}</>:<p>위의 네트워크 상태를 확인하고 필요한 경우 기존 PC 설정을 복원하세요.</p>}</>:<p class="success-text" role="status">✓ 공유기 응답을 확인했습니다.</p>}
    {peer&&<details class="muted"><summary>연결 세부 정보</summary><p>공유기 네트워크 주소(MAC): {peer} · 응답만으로 모델과 복구 모드를 확인할 수는 없습니다.</p></details>}
    {probeState==='found'&&device?.transferSupported&&<>{stock&&firmware&&<p class="firmware-filename">선택한 복원 파일: {firmware.filename}{qStock&&' · '+firmware.version}</p>}{localFactory&&firmware&&<p class="firmware-filename">선택한 시험 Factory: {firmware.filename} · {firmware.buildId}</p>}{stock&&<label class="check"><input type="checkbox" checked={stockDirectBoot} disabled={busy||!stockPrepared||!peer} onChange={e=>setStockDirectBoot(e.currentTarget.checked)}/>{qStock?'점검한 AX3000Q를 같은 어댑터에 유지하고 RESET으로 복구 모드에 진입했습니다.':'공간 확보 후 일반 OpenWrt 부팅 없이 같은 공유기의 U-Boot 복구 모드로 바로 진입했습니다.'}</label>}<label class="check"><input type="checkbox" checked={flashConfirmed} disabled={busy||!peer} onChange={e=>setFlashConfirmed(e.currentTarget.checked)}/>{stock?'공유기 하단 모델과 선택한 제조사 펌웨어 파일이 일치함을 직접 확인했습니다. 잘못된 파일은 기기를 영구적으로 고장낼 수 있으며 복원 위험을 이해하고 동의합니다.':localFactory?`선택한 시험 Factory 이미지와 ${device?.model} 실물 모델이 일치함을 직접 확인했으며 펌웨어 설치 위험을 이해하고 동의합니다.`:'공유기 하단 모델명이 선택한 모델과 일치하며 펌웨어 설치 위험을 이해하고 동의합니다.'} LAN 직결과 복구 LED 상태를 유지하세요.{platform==='windows'&&' 전송 중 이 프로그램의 복구용 통신만 방화벽에서 임시 허용하고 종료 후 제거합니다.'}</label><button class="primary" disabled={(stock&&(!stockPrepared||!stockDirectBoot))||!canStartTransfer(state,device,net,peer,flashConfirmed,firmwareReady,active,actionState,guideReady,!!request())} onClick={()=>void transfer()}>{stock?'제조사 펌웨어 복원 시작':'펌웨어 설치 시작'}</button>{!firmwareReady&&<p>{stock?'기존 설정 복원 후 파일을 다시 선택하세요.':localFactory?'전송 전에 시험 파일을 다시 준비하세요.':'전송 전에 유효한 펌웨어를 준비해야 합니다. 복원 후 다시 다운로드해 주세요.'}</p>}</>}
    {probeState==='found'&&!device?.transferSupported&&<p class="muted">현재 기기 또는 운영체제에서는 펌웨어 전송을 지원하지 않습니다.</p>}
    </div>}</>}</>}
   {state.step===4&&(demo?<><h1>자동 설치 미리보기</h1><p>실제 실행 결과가 아닙니다.</p><div class="info install-progress"><div class="row"><strong>{simulatedProgress.label}</strong><strong class="progress-percent">{simulatedProgress.percent}%</strong></div><progress max={100} value={simulatedProgress.percent} aria-label="가상 설치 진행률"/><div class="install-stages">{['펌웨어 전송','펌웨어 설치 및 부팅 대기','PC 네트워크 복원','공유기 웹사이트 확인'].map((label,i)=><div key={label} class={`install-stage ${simulatedProgress.completed>i?'complete':simulatedProgress.current===i?'running':''}`}><span class="install-stage-marker" aria-hidden="true">{simulatedProgress.completed>i?'✓':i+1}</span><span class="install-stage-label">{label}</span><small class="install-stage-status">{simulatedProgress.completed>i?'완료':simulatedProgress.current===i?'진행 중':''}</small></div>)}</div><p>실제 펌웨어 및 네트워크 설정은 변경하지 않습니다.</p></div></>:<><h1>{transferState==='resumed'?'2단계 이어서 진행':transferState==='sending'?(bootProgress.stage==='settling'||bootProgress.stage==='failure_settling'?'공유기 처리 대기':bootProgress.stage==='restoring'||bootProgress.stage==='restoring_verified'||bootProgress.stage==='failure_restoring'?'PC 네트워크 복원 중':bootProgress.stage==='checking'?'공유기 웹사이트 확인 중':bootProgress.stage==='transferring'?'펌웨어 전송 중':'복구 대상 재확인 중'):transferState==='acked'?(stock?'제조사 펌웨어 복원 결과 확인':'설치 결과 확인'):transferNotStarted?'펌웨어 전송 전 중단':'전송 결과 확인 필요'}</h1><div class={`install-layout ${bootReport?'compact-columns result-columns':''}`}><div class="info install-progress">
    {transferState==='resumed'?<p>공유기에 설치된 빌드를 확인했습니다. Factory 전송을 건너뛰었습니다.</p>:<>
    <div class="row"><strong>{installProgress.label}</strong><strong class="progress-percent">{installProgress.percent}%</strong></div>
    <progress max={100} value={installProgress.percent} aria-label="전체 설치 처리 진행률"/>
    <p class="muted">전체 작업 진행률입니다. 실제 펌웨어 기록량은 알 수 없습니다.</p>
    <div class="install-stages">{['펌웨어 전송','펌웨어 설치 및 부팅 대기',(platform==='macos'||platform==='windows')&&requiresIdentity(state.device)?(stock?'제조사 펌웨어 확인':'공유기 연결 및 확인'):'PC 네트워크 복원',(platform==='macos'||platform==='windows')&&requiresIdentity(state.device)?'PC 설정 복원·최종 확인':stock?'제조사 펌웨어 직접 확인':'공유기 웹사이트 확인'].map((label,i)=><div key={label} class={`install-stage ${installProgress.completed>i?'complete':installProgress.current===i?'running':''}`}><span class="install-stage-marker" aria-hidden="true">{installProgress.completed>i?'✓':i+1}</span><span class="install-stage-label">{label}</span><small class="install-stage-status">{installProgress.completed>i?'완료':installProgress.current===i&&transferState==='sending'?'진행 중':''}</small></div>)}</div>
    {tftpSummary&&tftpSummary.outcome!=='completed'&&<p role="status">공유기가 응답한 전송량: {tftpSummary.acknowledgedBytes.toLocaleString()} / {tftpSummary.imageSize.toLocaleString()} 바이트{tftpSummary.failedBlock!==null?` · 실패 블록 ${tftpSummary.failedBlock}`:''}. 실제 기록량은 확인할 수 없습니다.</p>}
    <details class="muted"><summary>전송 세부 정보</summary><p>응답을 확인한 전송량: {(tftpSummary?.acknowledgedBytes??progress.acknowledged).toLocaleString()} / {(tftpSummary?.imageSize??progress.total).toLocaleString()} 바이트</p>{tftpSummary&&<p>결과: {tftpSummary.outcome} · 마지막 응답 번호: {tftpSummary.lastAckBlock??'없음'} · 다시 보냄: {tftpSummary.retransmissions}회 · 응답 시간 초과: {tftpSummary.ackTimeouts}회 · 전송 시간: {(tftpSummary.elapsedMs/1000).toFixed(2)}초{tftpSummary.peerErrorCode!==null?` · 장치 오류 코드 ${tftpSummary.peerErrorCode}`:''}{tftpSummary.ioErrorKind?` · 네트워크 오류 ${tftpSummary.ioErrorKind}`:''}</p>}</details></>}<p class="error">{transferState==='failed'&&transferNotStarted?'펌웨어 전송을 시작하지 않았습니다. 공유기 상태와 연결을 확인한 뒤 처음부터 진행하세요.':stockVerification?'제조사 펌웨어 부팅을 직접 확인하기 전에는 전원을 끄거나 RESET을 누르지 마세요.':'공유기의 전원을 끄거나 RESET을 누르지 마세요.'}</p>
    {transferState==='sending'&&<p role="status">{bootProgress.stage==='settling'?`마지막 응답 수신. 공유기 설치·부팅 대기: 약 ${bootProgress.remaining}초 남음.`:bootProgress.stage==='failure_settling'?`전송 결과를 확인하지 못했습니다. 약 ${bootProgress.remaining}초 대기합니다. 자동 재전송하지 않습니다.`:bootProgress.stage==='restoring'||bootProgress.stage==='restoring_verified'||bootProgress.stage==='failure_restoring'?'기존 IP 설정을 자동으로 복원하고 있습니다. 인증 창을 승인해 주세요.':(bootProgress.stage==='checking'||bootProgress.stage==='checking_temporary')?`공유기 웹사이트 확인 중… 약 ${bootProgress.remaining}초 남음.`:bootProgress.stage==='transferring'?'펌웨어를 전송하고 있습니다.':'전송 전 공유기와 연결을 다시 확인합니다. 필요한 경우 관리자 인증을 승인하세요.'}</p>}
    {platform==='windows'&&transferState==='failed'&&tftpSummary?.outcome==='ack_timeout'&&tftpSummary.failedBlock===0&&<p class="muted">공유기의 첫 전송 응답을 받지 못했습니다. 기존 네트워크 복원을 확인한 뒤 유선 연결과 Windows 방화벽 또는 보안 프로그램의 차단 정책을 확인하세요. 방화벽 전체를 끄지 마세요.</p>}
    {transferState==='failed'&&<p role="status">자동 재전송하지 않습니다. 공유기 상태를 직접 확인하세요. {net?.pending===false?'기존 PC 네트워크 설정은 복원되었습니다.':'복원 상태를 확인하고 필요한 경우 기존 설정 복원을 다시 실행하세요.'}</p>}
    {transferState==='acked'&&<p>{bootReport&&bootVerified(bootReport)?(bootReport.identity==='match'?'공유기 모델과 설치된 펌웨어 빌드가 준비한 정보와 일치합니다.':localFactory?'SmartSafeHub 웹사이트의 응답을 확인했습니다. 실제 모델과 ROM build_id를 확인하세요.':'SmartSafeHub 웹사이트의 응답을 확인했습니다. 실제 모델과 버전을 확인하세요.'):'펌웨어 전송 응답을 받았습니다. 설치와 재부팅이 끝났는지는 아직 확인되지 않았습니다.'}</p>}</div>
    {stock&&bootReport&&<div class="info"><strong>제조사 펌웨어 복원 결과</strong><p>기존 PC 네트워크: {net?.pending===false?'복원 확인':'관리 페이지 확인용 임시 네트워크 또는 복원 대기'}</p><p>대상 모델: {device?.model}{qStock&&firmware&&" · "+firmware.version}</p>{bootReport.detail&&<p class="error">{bootReport.detail}</p>}<p>{bootReport.shellCheck==='boot_shell_other'?'제조사 웹사이트 응답을 확인했습니다.':'제조사 웹사이트 응답을 확인하지 못했습니다.'} 실제 모델·버전 및 설정 저장 여부는 직접 확인해야 합니다.</p><p>WAN을 분리하고 LAN1에 직접 연결하세요. 접속이 안 되면 PC의 유선 IP 설정을 확인하세요.</p><div class="website-actions"><button class="primary" disabled={busy||!net} onClick={()=>void openStockWebsite()}>제조사 관리 페이지 열기 ↗</button><small>기본 주소: 192.168.0.1 · 웹 응답만으로 복원 성공을 확정할 수는 없습니다.</small></div>
    <label class="check"><input type="checkbox" checked={observed} disabled={busy||!net} onChange={e=>{setObserved(e.currentTarget.checked);setStockReset(false);setStockSaved(false);}}/>제조사 펌웨어 관리 화면이 열리고 선택한 모델과 버전으로 정상 부팅된 것을 직접 확인했습니다.</label>
    {skipStockReset&&<div class="info"><strong>제조사 펌웨어 저장공간 준비 완료</strong><p>RESET을 누르지 말고 먼저 Wi-Fi 이름을 바꾸고 저장하세요. 재부팅 후 변경한 이름이 유지되는지 확인하세요.</p><p>설정이 유지되지 않으면 아래 공장 초기화 안내를 따르세요. 설정 유지 확인은 필수입니다.</p></div>}
    <details class="info" open={!skipStockReset}><summary>{skipStockReset?'설정 저장 실패 시 공장 초기화 (대체 방법)':'필수 · 제조사 펌웨어 공장 초기화'}</summary><p>제조사 펌웨어가 정상 부팅된 것을 먼저 확인하세요. 펌웨어 전송 또는 기록 중에는 RESET을 누르지 마세요.</p><ol><li>제조사 펌웨어 실행 중 RESET 버튼을 약 10초간 눌러 CPU LED가 빠르게 깜빡이면 손을 떼세요.</li><li>초기화와 재부팅이 완료될 때까지 전원을 유지하세요. 기존 설정은 모두 삭제됩니다.</li><li>관리 페이지에서 테스트용 Wi-Fi 이름을 변경·저장한 뒤 정상 재부팅하세요.</li><li>재부팅 후 변경한 이름이 유지되는지 확인하세요. 유지되지 않으면 복원 완료로 처리하지 마세요.</li></ol>
    <label class="check"><input type="checkbox" checked={stockReset} disabled={busy||!observed} onChange={e=>{setStockReset(e.currentTarget.checked);setStockSaved(false);if(e.currentTarget.checked)record('stock_reset_confirmed');}}/>공장 초기화를 수행하고 제조사 펌웨어가 다시 부팅된 것을 확인했습니다.</label></details>
    <label class="check"><input type="checkbox" checked={stockSaved} disabled={busy||!observed||(!stockReset&&!skipStockReset)} onChange={e=>{setStockSaved(e.currentTarget.checked);if(e.currentTarget.checked)record('stock_persistence_confirmed');}}/>설정을 저장하고 재부팅한 뒤 변경 사항이 유지되는 것을 확인했습니다.</label>
    {net?.pending&&<button class="primary" disabled={busy||!observed||(!stockReset&&!skipStockReset)||!stockSaved} onClick={()=>void networkAction('restore')}>검증 완료 · 기존 PC 설정 복원</button>}
    <button class="primary" disabled={busy||networkBlocked||!canConfirmStock(bootReport,net,state.device,observed,stockReset,stockSaved,stockPrepared?.oemReservedPebs)} onClick={()=>{if(!busy&&!networkBlocked&&canConfirmStock(bootReport,net,state.device,observed,stockReset,stockSaved,stockPrepared?.oemReservedPebs)){record('stock_manual_confirmed');setState(s=>({...s,step:5}));}}}>복원 확인 완료</button></div>}
    {!stock&&bootReport&&<div class="info"><strong>설치 검증 결과</strong><p>기존 네트워크: {net?.pending===false?'복원 확인':bootReport.networkRestored?'복원 처리 완료 · 상태 재확인 필요':'복원 실패 · 복구 기록 확인 필요'}</p><p role="status">웹사이트 자동 확인: {bootReport.observation==='identity_ready'?'설치 상태 확인 · 웹 화면 미확인':bootReport.observation==='shell_ready'?'SmartSafeHub 웹사이트 응답 확인':bootReport.observation==='redirect'?'다른 주소로 이동됨 · 직접 확인 필요':bootReport.observation==='other_page'?'다른 웹 응답 · 직접 확인 필요':'자동 확인 불가 · 직접 확인 필요'}</p>{bootReport.detail&&<p class="error">{bootReport.detail}</p>}<p>예상 모델: {bootReport.expectedModel}{!localFactory&&<> · 예상 펌웨어 버전: {bootReport.expectedVersion}</>}</p>{(localFactory||bootReport.identity==='mismatch')&&<p class="firmware-filename">예상 ROM build_id: {bootReport.expectedBuildId}</p>}{bootReport.actualBuildId&&<p class="firmware-filename">실제 ROM build_id: {bootReport.actualBuildId}</p>}<details class="muted"><summary>설치 세부 정보</summary><p class="firmware-filename">SHA-256: {bootReport.expectedSha256}</p><p>복구 모드 MAC: {bootReport.recoveryMac??bootReport.peerMac}</p><p>현재 확인된 MAC: {bootReport.peerMac}</p><p>기본 주소 후보: http://192.168.1.1/ (LAN 직결 상태에서 확인)</p><p>네트워크: {bootReport.routeCheck??'미확인'} · API: {bootReport.identityCheck??'미확인'} · 화면: {bootReport.shellCheck??'미확인'}</p><p>저장공간: {bootReport.storage??'unknown'}</p></details>
    {bootReport.routeCheck==='boot_route_peer_mismatch'&&<p class="error" role="alert">복구 때와 다른 공유기 주소(MAC)가 확인되었습니다. 올바른 공유기에 연결했는지 확인하세요.</p>}
    {bootReport.routeCheck==='boot_route_missing'&&<p class="error" role="alert">공유기와의 직접 연결을 확인하지 못했습니다. Wi-Fi/VPN을 끄고 유선 IP 설정을 확인하세요.</p>}
    {bootReport.routeCheck==='boot_route_permission'&&<p class="error" role="alert">PC가 로컬 네트워크 접근을 차단했습니다. 설치 프로그램의 접근 권한을 확인한 뒤 다시 확인하세요.</p>}
    {bootReport.overlayMetadata==='stale'&&bootReport.identity==='match'&&<p class="error" role="status">이전 펌웨어 정보가 남아 있습니다. 기존 설정이나 앱도 남아 있을 수 있으니 초기화가 필요하면 먼저 백업하세요.</p>}
    {requiresIdentity(bootReport.expectedModel)&&bootReport.identityCheck==='boot_http_schema5_unsupported'&&<p class="error">설치 상태 확인 기능(schema 5)을 지원하는 새 펌웨어인지 확인하세요.</p>}
    {requiresIdentity(bootReport.expectedModel)&&bootVerified(bootReport)&&bootReport.identity==='match'&&bootReport.storage==='persistent'&&<p role="status">설정을 저장할 공간이 확인되어 필수 추가 설치는 필요하지 않습니다.{bootReport.allocation&&<> 전체 저장공간: {(bootReport.allocation.overlay_total_kib/1024).toFixed(1)} MiB.{!optimizationAvailable&&bootReport.allocation.available_lebs<64&&' 추가 최적화가 필요하지 않습니다.'}</>}</p>}
    {(!bootVerified(bootReport)||bootReport.identity!=='match'||(requiresIdentity(bootReport.expectedModel)&&bootReport.storage!=='persistent'))&&<p class="muted">LAN 직접 연결을 유지하세요. 최초 설치 파일을 다시 전송하지 않습니다.</p>}
    <div class="website-actions"><button class="primary" disabled={!websiteOpenReady} onClick={()=>void openRouterWebsite()}>공유기 웹사이트 열기 <span aria-hidden="true">↗</span></button>{(!bootVerified(bootReport)||bootReport.identity!=='match'||(requiresIdentity(bootReport.expectedModel)&&bootReport.storage!=='persistent')||optimizationAvailable||optimizationBefore!==null)&&<button class="subtle" disabled={busy||networkBlocked} onClick={()=>void recheckWebsite()}>웹사이트 다시 확인</button>}</div>
    {bootReport.observation!=='shell_ready'&&<p class="muted website-hint">기본 주소: 192.168.1.1 · 실제 SmartSafeHub 화면인지 확인하세요.</p>}
    {webCheckMessage&&<p role="status">{webCheckMessage}</p>}
    {bootReport.expectedModel===Q_MODEL&&qMessage&&<p class="info" role="status">{qMessage}</p>}
    {!qScheduled&&canPrepareSysupgrade(bootReport,net)&&<section class="info" aria-label="2단계 Sysupgrade 설치"><strong>{optimizationAvailable?'저장공간 추가 최적화 (고급 · 선택)':'2단계 · 설정 저장공간 준비'}</strong>{optimizationAvailable&&bootReport.allocation?<><p>현재 전체 {(bootReport.allocation.overlay_total_kib/1024).toFixed(1)} MiB · 추가 할당 가능 {(bootReport.allocation.available_lebs*124/1024).toFixed(1)} MiB (파일시스템 실제 증가량은 다를 수 있습니다).</p><p>자동 최적화가 적용되지 않았거나 추가 할당 가능 공간이 남아 있습니다. 현재 상태로 설치를 완료할 수 있습니다. 꼭 필요한 경우에만 같은 빌드의 추가 설치 파일을 사용하세요. 기존 설정, 앱 및 사용자 데이터가 삭제될 수 있으므로 먼저 백업하세요.</p><label class="check"><input type="checkbox" checked={optimizationApproved} disabled={busy||networkBlocked} onChange={e=>setOptimizationApproved(e.currentTarget.checked)}/>백업을 완료했고 설정 초기화 가능성을 확인했습니다.</label>
    {bootReport.expectedModel===Q_MODEL&&approvedQ(bootReport.expectedBuildId)&&(qReady?<QAction upgrade disabled={!optimizationApproved||networkBlocked} busy={busy} run={p=>void runQ(p,true)}/>:<p role="alert">2단계 파일의 남은 시간 또는 빌드 정보를 확인하세요. 처음으로 돌아가 같은 빌드를 다시 준비한 뒤 연결 확인에서 ‘2단계 이어서 진행’을 누르세요.</p>)}</>:<p>최초 부팅을 확인했습니다. 설정을 저장하려면 검증된 같은 빌드의 추가 설치 파일(Sysupgrade)을 공유기 웹사이트에서 설치하세요.</p>}<button class="primary" disabled={busy||networkBlocked||(optimizationAvailable&&!optimizationApproved)} onClick={()=>void exportSysupgrade()}>검증된 추가 설치 파일 저장</button>{sysupgradeFile&&<><p class="firmware-filename">{sysupgradeFile.filename}</p><details><summary>SHA-256</summary><p class="firmware-filename">{sysupgradeFile.sha256}</p></details><ol><li>WAN을 분리하고 LAN 직결을 유지하세요. 공유기 웹사이트를 열어 임시 관리자 비밀번호를 설정하세요.</li><li>업데이트 메뉴에서 저장한 파일을 업로드하고 표시된 SHA-256이 위 값과 같은지 확인하세요.</li><li>{bootReport.expectedModel===Q_MODEL?'현재 설정 유지 옵션을 선택하고 설치하세요.':'현재 설정 유지 옵션을 해제하고 설치하세요. 임시 관리자 비밀번호도 초기화됩니다.'} 전원을 끄거나 RESET을 누르지 마세요.</li><li>재부팅이 끝나면 이 화면에서 웹사이트 다시 확인을 누르세요. {optimizationAvailable?'전체 저장공간이 증가했는지 확인하세요.':'영구 저장공간이 확인되기 전에는 완료할 수 없습니다.'}</li></ol></>}</section>}
    {!qScheduled&&optimizationNeedsRecheck&&<p role="status">추가 설치 파일을 저장했습니다. 설치를 마치거나 설치하지 않기로 결정한 뒤 웹사이트를 다시 확인하세요.</p>}
    {optimizationBefore!==null&&!optimizationNeedsRecheck&&bootReport.identity==='match'&&bootVerified(bootReport)&&bootReport.storage==='persistent'&&bootReport.allocation&&<p role="status">{bootReport.allocation.overlay_total_kib>optimizationBefore?`저장공간 증가 확인: ${(optimizationBefore/1024).toFixed(1)} → ${(bootReport.allocation.overlay_total_kib/1024).toFixed(1)} MiB`:'저장공간 증가를 아직 확인하지 못했습니다. 재부팅 후 다시 확인하거나 최적화 없이 완료하세요.'}</p>}
    {requiresIdentity(bootReport.expectedModel)&&bootReport.identity!=='match'&&bootReport.identity!=='mismatch'?<p class="error" role="alert">공유기 모델과 펌웨어를 확인하지 못했습니다. 저장공간도 아직 확인하지 못했습니다. 연결을 확인한 뒤 다시 확인하세요.</p>:requiresIdentity(bootReport.expectedModel)&&bootReport.storage!=='persistent'&&bootReport.identity==='match'&&bootReport.storage!=='factory_pending'?<p class="error" role="alert">{bootReport.storage==='volatile'||bootReport.storage==='invalid'?'설정 저장공간이 준비되지 않았습니다. 재부팅하면 설정이 사라질 수 있습니다.':'설정 저장공간을 확인하지 못했습니다. 이전 펌웨어에서는 확인 기능이 없을 수 있습니다.'} 설치를 완료할 수 없습니다. 펌웨어를 다시 전송하지 않고 웹사이트를 다시 확인하세요.</p>:bootReport.storage==='factory_pending'?<p role="status">1단계 완료 · 추가 설치 및 설정 저장공간 확인 필요</p>:bootReport.identity==='match'?<p class="success-text" role="status">✓ 공유기 모델 및 펌웨어 자동 확인 완료{requiresIdentity(bootReport.expectedModel)&&' · 설정 저장공간 확인 완료'}</p>:bootReport.identity==='mismatch'?<p class="error" role="alert">공유기가 반환한 모델 또는 펌웨어 빌드가 예상 정보와 다릅니다. 완료할 수 없습니다. 웹사이트를 다시 확인하세요.</p>:<><p>{localFactory?'WAN을 분리한 채 실제 모델과 ROM build_id를 직접 확인하세요.':'WAN을 분리한 채 실제 모델과 버전을 직접 확인하세요.'}</p>
    <div class="confirmation-fields"><label>확인한 모델 <select value={actualModel} disabled={busy||networkBlocked} onChange={e=>setActualModel(e.currentTarget.value)}><option value="">모델 선택</option>{devices.map(d=><option key={d.code} value={d.code}>{d.model}</option>)}</select></label>
    {!localFactory&&<label>확인한 펌웨어 버전 <input type="text" value={actualVersion} disabled={busy||networkBlocked} onInput={e=>setActualVersion(e.currentTarget.value)} placeholder="예: 1.0.0"/></label>}{localFactory&&<label>확인한 ROM build_id<input type="text" value={actualBuildId} disabled={busy||networkBlocked} onInput={e=>setActualBuildId(e.currentTarget.value)}/></label>}</div>{localFactory&&<p class="muted">UART에서 /rom/usr/share/smartsafehub/firmware.json 의 build_id를 직접 확인하세요.</p>}
    <label class="check"><input type="checkbox" checked={observed} disabled={busy||networkBlocked} onChange={e=>setObserved(e.currentTarget.checked)}/>{localFactory?'실제 SmartSafeHub 화면과 기기의 모델·ROM build_id를 직접 확인했습니다.':'실제 SmartSafeHub 화면과 기기의 모델·펌웨어 버전을 직접 확인했습니다.'}</label></>}
    <button class="primary" disabled={busy||optimizationNeedsRecheck||!(localFactory?canConfirmLocalFactory(bootReport,net,actualModel,actualBuildId,observed):canConfirmInstallation(bootReport,net,actualModel,actualVersion,observed))} onClick={()=>{if(!busy&&!optimizationNeedsRecheck&&transferState==='acked'&&(localFactory?canConfirmLocalFactory(bootReport,net,actualModel,actualBuildId,observed):canConfirmInstallation(bootReport,net,actualModel,actualVersion,observed)))setState(s=>({...s,step:5}));}}>{optimizationNeedsRecheck?'다시 확인 필요':optimizationAvailable&&!(optimizationBefore!==null&&bootReport.allocation&&bootReport.allocation.overlay_total_kib>optimizationBefore)?'최적화 없이 완료':bootReport.identity==='match'?'설치 확인 완료':'직접 확인 완료'}</button></div>}</div></>)}
   {state.step===5&&stock&&<div class="finish finish-stock"><div class="finish-icon">✓</div><h1>제조사 펌웨어 복원 확인 완료</h1><p>{device?.model}</p><p>펌웨어 전송 및 기존 PC 네트워크 설정 복원이 완료되었습니다.</p><p>제조사 펌웨어의 정상 부팅 및 재부팅 후 설정 유지 여부는 사용자가 직접 확인했습니다.{stockReset&&' 공장 초기화 후 정상 부팅도 확인했습니다.'}</p><div class="info finish-next"><strong>다음 단계</strong><p>제조사 안내에 따라 공유기 관리자 비밀번호와 인터넷 연결을 설정하세요. SmartSafeHub 기능과 설정은 유지되지 않을 수 있습니다.</p></div></div>}
   {state.step===5&&!stock&&<div class="finish"><div class="finish-icon">✓</div>{demo?<><h1>미리보기를 완료했습니다</h1><p>실제 펌웨어 설치는 수행하지 않았습니다.</p><p class="muted">공유기나 컴퓨터 설정은 변경되지 않았습니다.</p></>:<><h1>설치 확인 완료</h1><p>{device?.model} · {localFactory?bootReport?.expectedBuildId:bootReport?.expectedVersion}</p><p>{bootReport?.identity==='match'?'기존 네트워크 설정을 복원했고 모델 및 펌웨어 빌드가 일치했습니다.':localFactory?'기존 네트워크 설정을 복원했고 모델 및 ROM build_id를 직접 확인했습니다.':'기존 네트워크 설정을 복원했고 모델 및 버전을 직접 확인했습니다.'}</p>{localFactory?<div class="info finish-next"><strong>시험 펌웨어 검증</strong><p>WAN을 분리한 상태로 LAN1 직결 및 UART를 유지하세요. ROM 내 시험 표식과 자동 복구 진입·정상 부팅 복귀를 비파괴 시험 가이드에 따라 확인하세요. 설치 완료만으로 자동 복구 기능의 검증이 끝난 것은 아닙니다.</p></div>:<div class="info finish-next"><strong>인터넷 연결 및 초기 설정</strong><ol><li>인터넷 케이블은 <strong>WAN(인터넷) 포트</strong>에 연결하고, PC는 LAN 포트에 그대로 연결하세요.</li><li>공유기 웹사이트에서 관리자 비밀번호와 인터넷 연결을 설정하세요.</li><li>WAN 연결 후 인터넷과 시간 설정이 안정될 때까지 몇 분간 기다리세요. 이후 업데이트와 SafeShield 보호 상태를 확인하세요.</li></ol><p class="muted"><strong>최초 연결 시 참고:</strong> 초기에는 인터넷이 연결되어도 업데이트나 SafeShield 차단 목록 설치가 실패할 수 있습니다. 재설치하지 말고 잠시 후 다시 확인하세요.</p><p class="muted">인터넷 연결을 직접 확인하세요. 오류가 계속되면 공유기 웹사이트의 진단 기능을 이용하세요.</p></div>}<div class="website-actions finish-actions"><button class="primary" disabled={!websiteOpenReady} onClick={()=>void openRouterWebsite()}>공유기 웹사이트 열기 <span aria-hidden="true">↗</span></button></div><p class="muted website-hint">기본 주소: 192.168.1.1 · 기본 브라우저에서 열립니다.{bootReport?.observation!=='shell_ready'?' 실제 SmartSafeHub 화면인지 확인하세요.':''}</p></>}</div>}

  {diagnosticMessage&&<p class="muted" role="status">{diagnosticMessage}</p>}
  </main>
  </div>
  <div class="notice" role="status"><strong>{demo?'시뮬레이션 모드':stock?'제조사 펌웨어 복원':'실제 설치'}</strong><span>{demo?'실제 공유기와 PC 설정을 변경하지 않습니다. 설치 연습용입니다.':stock?'잘못된 펌웨어로 공유기가 고장날 수 있습니다. 전송 중 전원을 끄지 마세요.':'설치 중 공유기 설정이 초기화되거나 인터넷 연결이 일시적으로 끊길 수 있습니다.'}</span></div>
  <footer><button class="subtle" disabled={state.step===0||(!demo&&(state.step===4||state.step===5))||(stock&&!!stockPrepared&&(!qStock||stockPrepared.releasedPebs>0)&&state.step===3)||busy||firmwareBusy||networkBlocked} onClick={back}>이전</button><div class="footer-tools"><small>{platformLabel}</small><LegalInfo windows={native&&platform==='windows'} sshNotices={sshNotices} disabled={busy||firmwareBusy||active} loadSshNotices={()=>{if(!sshNotices)void invoke<string>('openssh_notices').then(setSshNotices).catch(()=>setSshNotices('라이선스 정보를 읽지 못했습니다.'));}}/>{state.step>0&&<button class="diagnostic-button" onClick={()=>void saveDiagnostics()}>진단 정보 다운로드</button>}</div>{!demo&&state.step===4?<button class="primary" disabled={busy||networkBlocked} onClick={()=>{setState(initial());resetDiagnostics();setTransferState('idle');setTransferNotStarted(false);setWebCheckMessage('');setBootReport(null);setNetMessage('');setNetError('');setBootProgress({stage:'',remaining:0});}}>처음으로</button>:state.step===5?(demo?<button class="primary" disabled={busy||networkBlocked} onClick={()=>{setSimDownload(0);setSimElapsed(0);resetDiagnostics();setState(initial());}}>처음으로</button>:<button class="primary" disabled={!canCloseCompleted(state,actionState)} onClick={()=>void closeCompleted()}>종료</button>):<button class="primary" disabled={busy||firmwareBusy||networkBlocked||!canNext(state,devices,adapters,demo,readyForNext,simulatedProgress.percent===100)} onClick={()=>{if(demo&&state.step===2)primeRecoveryAudio();if(demo&&state.step===3)setSimElapsed(0);setState(s=>next(s,devices,adapters,demo,readyForNext,simulatedProgress.percent===100));}}>{state.step===4?'미리보기 마치기':'다음'}</button>}</footer>
 </div>;
}
render(<App/>,document.getElementById('app')!);
