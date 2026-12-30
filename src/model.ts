export type Device = {code:string; model:string; profile:string; recoveryVerified:boolean; transferSupported?:boolean};
export type Adapter = {index:number; name:string; description:string; status:string; mac:string; guid:string};
export const demoDevices: Device[] = [
  {code:'iptime-ax3000sm',model:'ipTIME AX3000SM',profile:'iptime_ax3000sm',recoveryVerified:false},
  {code:'iptime-ax3000se',model:'ipTIME AX3000SE',profile:'iptime_ax3000se',recoveryVerified:false,transferSupported:true},
  {code:'iptime-ax3000q',model:'ipTIME AX3000Q',profile:'iptime_ax3000q',recoveryVerified:false,transferSupported:true}
];
// Public selection is intentionally narrower than the native development catalog.
// Add a model only after its installation workflow has been validated for release.
const PUBLIC_DEVICE_CODES: ReadonlySet<string> = new Set(['iptime-ax3000sm']);
// Display order, independent of the native catalog order.
const DEVICE_ORDER: readonly string[] = ['iptime-ax3000q','iptime-ax3000se','iptime-ax3000sm'];
export function publicDevices(devices: readonly Device[]): Device[] {
  return devices.filter(d=>PUBLIC_DEVICE_CODES.has(d.code)||
    (isQ(d.code)&&d.profile===d.code.replaceAll('-','_')&&d.transferSupported===true))
    .sort((a,b)=>DEVICE_ORDER.indexOf(a.code)-DEVICE_ORDER.indexOf(b.code));
}
export const Q_MODEL = 'iptime-ax3000q';
export const SE_MODEL = 'iptime-ax3000se';
// Same board and storage layout, so both models follow the same steps.
export function isQ(code:string|undefined):boolean {
  return code===Q_MODEL || code===SE_MODEL;
}
// Fixed native category, issued before any PC network change or router command.
export function oemAlreadyInstalled(error:unknown):boolean {
  return typeof error==='string'&&error.startsWith('[Q_OEM] ');
}
export function requiresIdentity(code:string):boolean {
  return code==='iptime-ax3000sm' || isQ(code);
}
export const demoAdapters: Adapter[] = [{index:1,name:'이더넷 (예시)',description:'USB Gigabit Ethernet · 가상 데이터',status:'Up',mac:'00-00-00-00-00-00',guid:'00000000-0000-0000-0000-000000000000'}];
export const steps = ['공유기 선택','설치 준비','케이블 연결','공유기 준비','펌웨어 설치','마침'] as const;
export type Wizard = {step:number; device:string; consent:boolean; adapter:number|null; connected:boolean; recovery:boolean};
export const initial = (): Wizard => ({step:0,device:'',consent:false,adapter:null,connected:false,recovery:false});
export function canNext(s: Wizard, devices: Device[], adapters: Adapter[], demo: boolean, firmwareReady=false, simulationDone=false): boolean {
  switch(s.step) {
    case 0: return devices.some(d=>d.code===s.device);
    case 1: return s.consent && firmwareReady;
    case 2: return s.connected && adapters.some(a=>a.index===s.adapter && a.status.toLowerCase()==='up');
    case 3: return demo && s.recovery; // Native transfer uses a separate explicit guarded action.
    case 4: return demo && simulationDone;
    default:return false;
  }
}
export function next(s: Wizard, devices: Device[], adapters: Adapter[], demo: boolean, firmwareReady=false, simulationDone=false): Wizard {
  return canNext(s,devices,adapters,demo,firmwareReady,simulationDone)?{...s,step:s.step+1}:s;
}
export function chooseDevice(s: Wizard, code:string): Wizard {return {...initial(),step:s.step,device:code};}
export function connectedAdapters(adapters:Adapter[]):Adapter[]{return adapters.filter(a=>a.status.toLowerCase()==='up'&&!!a.guid&&!!a.mac);}
export function autoAdapter(adapters:Adapter[]):number|null{const eligible=connectedAdapters(adapters);return eligible.length===1?eligible[0].index:null;}
export function chooseAdapter(s: Wizard, index:number|null): Wizard {return {...s,adapter:index,connected:false,recovery:false};}

export type NetworkStatus = {pending:boolean; elevated:boolean; supported:boolean; peerMac?:string|null};
export function canApplyNetwork(s:Wizard, devices:Device[], adapters:Adapter[], demo:boolean, status:NetworkStatus|null, confirmed:boolean):boolean {
  return !demo && status?.supported===true && status.elevated && !status.pending && confirmed && s.step===3 && s.consent && s.connected && devices.some(d=>d.code===s.device) && adapters.some(a=>a.index===s.adapter && a.status.toLowerCase()==='up' && !!a.guid && !!a.mac);
}

export type FirmwareInfo = {deviceCode:string; buildId?:string; version:string; filename:string; sizeBytes:number; expiresAt:number; sha256:string};
export function isFirmwareReady(info:FirmwareInfo|null, code:string, now:number):boolean {
  return info!==null && info.deviceCode===code && Number.isFinite(now) && Number.isSafeInteger(info.expiresAt) && info.expiresAt>now && Number.isSafeInteger(info.sizeBytes) && info.sizeBytes>0 && /^[a-f0-9]{64}$/.test(info.sha256);
}

export function canTransfer(s:Wizard, device:Device|undefined, status:NetworkStatus|null, peer:string, confirmed:boolean, firmwareReady:boolean, active:boolean):boolean {
  return s.step===3 && s.consent && s.connected && active && firmwareReady && confirmed && device?.code===s.device && device.transferSupported===true && status?.pending===true && status.elevated && status.supported && /^([0-9A-Fa-f]{2}-){5}[0-9A-Fa-f]{2}$/.test(peer);
}

export type BootReport = {expectedBuildId?:string; actualBuildId?:string|null; expectedVersion:string; expectedModel:string; expectedSha256:string; peerMac:string; recoveryMac?:string; networkRestored:boolean; observation:string; detail:string; identity?:string; storage?:string;routeCheck?:string;identityCheck?:string;shellCheck?:string;overlayMetadata?:string;allocation?:{overlay_lebs:number;available_lebs:number;overlay_total_kib:number}|null};
export function bootVerified(report:BootReport):boolean {
  return report.observation==='shell_ready' || (report.observation==='identity_ready' && report.identity==='match');
}
export function storageReady(report:BootReport):boolean {
  return !requiresIdentity(report.expectedModel) || (report.storage==='persistent' && report.identity==='match' && report.networkRestored && bootVerified(report));
}
export function canConfirmInstallation(report:BootReport|null, net:NetworkStatus|null, model:string, version:string, confirmed:boolean):boolean {
  return !!report && !qExpansionRequired(report) && net?.pending===false && report.observation!=='stock_manual' && storageReady(report) && report.identity!=='mismatch' && ((report.identity==='match' && report.networkRestored && bootVerified(report)) || (model===report.expectedModel && version.trim()===report.expectedVersion && confirmed));
}

export function canConfirmLocalFactory(report:BootReport|null, net:NetworkStatus|null, model:string, buildId:string, confirmed:boolean):boolean {
  return !!report && !qExpansionRequired(report) && !!report.expectedBuildId && net?.pending===false && report.observation!=='stock_manual' && storageReady(report) && report.identity!=='mismatch' && ((report.identity==='match' && report.networkRestored && bootVerified(report)) || (model===report.expectedModel && buildId===report.expectedBuildId && confirmed));
}

export function shouldAutoProbe(step:number,demo:boolean,active:boolean,net:NetworkStatus|null,ledConfirmed:boolean,busy:boolean,phase:string,started=false):boolean {
  return !started&&step===3&&!demo&&active&&net?.pending===true&&ledConfirmed&&!busy&&phase==='idle';
}

// A failed discovery is not a failed flash. Retrying requires the same active
// temporary-IP session and explicit LED confirmation; native probe revalidates it.
export function canRetryRecoveryProbe(step:number,demo:boolean,active:boolean,net:NetworkStatus|null,ledConfirmed:boolean,busy:boolean,phase:string,firmwareReady:boolean):boolean {
  return step===3&&!demo&&active&&net?.pending===true&&net.elevated&&net.supported&&ledConfirmed&&!busy&&phase==='failed'&&firmwareReady;
}

// Overall workflow milestones, not a measurement of bytes written to flash.
export function installationProgress(bytes:{acknowledged:number;total:number},boot:{stage:string;remaining:number},state:string,report:BootReport|null,net:NetworkStatus|null,transferNotStarted=false) {
  const fraction=bytes.total>0?Math.max(0,Math.min(1,bytes.acknowledged/bytes.total)):0;
  const elapsed=1-Math.max(0,Math.min(1,boot.remaining/120));
  if(state==='acked'){
    if(report?.observation==='stock_manual')return {percent:99,completed:2,current:2,label:'제조사 펌웨어 확인 필요'};
    if(net?.pending!==false)return {percent:80,completed:2,current:2,label:'PC 설정 확인 필요'};
    if(report?.identity==='mismatch')return {percent:99,completed:3,current:3,label:'모델 또는 펌웨어가 다릅니다'};
    if(report&&requiresIdentity(report.expectedModel)&&report.identity!=='match')return {percent:99,completed:3,current:3,label:'공유기 모델 및 펌웨어 확인 필요'};
    if(report && !storageReady(report))return {percent:99,completed:3,current:3,label:report.storage==='factory_pending'?'2단계 설치 필요':'저장공간 확인 필요'};
    if(report && qExpansionRequired(report))return {percent:99,completed:3,current:3,label:'2단계 저장공간 확장 필요'};
    if(report && bootVerified(report))return {percent:100,completed:4,current:-1,label:report.identity==='match'?'설치 확인 완료':'직접 확인 필요'};
    return {percent:report?.observation==='restore_failed'?90:99,completed:3,current:3,label:'직접 확인 필요'};
  }
  if(state==='failed'&&transferNotStarted)return {percent:0,completed:0,current:-1,label:net?.pending===false?'시작 전 중단 · PC 설정 복원 완료':'시작 전 중단 · PC 설정 확인 필요'};
  if(state==='failed')return {percent:Math.min(59,Math.floor(fraction*60)),completed:0,current:-1,label:net?.pending===false?'설치 중단 · PC 설정 복원 완료':'설치 중단 · PC 설정 확인 필요'};
  switch(boot.stage){
    case 'revalidating':return {percent:0,completed:0,current:0,label:'공유기 다시 확인'};
    case 'settling':return {percent:60+Math.floor(elapsed*20),completed:1,current:1,label:'공유기에 설치하는 중'};
    case 'restoring':return {percent:80,completed:2,current:2,label:'PC 설정 되돌리는 중'};
    case 'checking_temporary':return {percent:80+Math.min(9,Math.floor(elapsed*10)),completed:2,current:2,label:'설치 확인 중'};
    case 'restoring_verified':return {percent:90,completed:3,current:3,label:'PC 설정 되돌리는 중'};
    case 'checking':return {percent:90+Math.min(9,Math.floor(elapsed*10)),completed:3,current:3,label:'설치 확인 중'};
    case 'failure_settling':return {percent:Math.min(59,Math.floor(fraction*60)),completed:0,current:-1,label:'결과 확인을 위해 기다리는 중'};
    case 'failure_restoring':return {percent:Math.min(59,Math.floor(fraction*60)),completed:0,current:2,label:'설치 중단 · PC 설정 되돌리는 중'};
    default:return {percent:Math.floor(fraction*60),completed:0,current:0,label:'펌웨어 보내는 중'};
  }
}

export function simulationProgress(elapsedMs:number){
 const elapsed=Math.max(0,elapsedMs);
 const percent=Math.min(100,Math.floor(elapsed/100));
 const completed=percent>=100?4:percent>=90?3:percent>=80?2:percent>=60?1:0;
 return {percent,completed,current:completed===4?-1:completed,label:completed===4?'시뮬레이션 처리 완료':['펌웨어 보내는 중','공유기에 설치하는 중','PC 설정 되돌리는 중','공유기 웹사이트 확인 중'][completed]};
}

// Action guards are used by the actual UI handlers, not just by button rendering.
export type ActionState = {native:boolean; demo:boolean; busy:boolean; firmwareBusy:boolean; networkBlocked:boolean};
export function canSwitchMode(a:ActionState):boolean {
  return a.native && !a.busy && !a.firmwareBusy && !a.networkBlocked;
}
// Completion is terminal for real installation/restoration, not for simulation.
export function canCloseCompleted(s:Wizard,a:ActionState):boolean {
  return s.step===5 && !a.demo && canSwitchMode(a);
}
export function canOpenRouterWebsite(s:Wizard, report:BootReport|null, net:NetworkStatus|null, a:ActionState, transferState:string):boolean {
  return canSwitchMode(a) && !a.demo && (s.step===4 || s.step===5) && transferState==='acked' && !!report && report.expectedModel===s.device && net?.pending===false;
}
export function canPrepareFirmware(s:Wizard,a:ActionState,preparing:boolean):boolean {
  return s.step===1 && canSwitchMode(a) && !a.demo && s.consent && !!s.device && !preparing;
}
// Mark the attempt before invoking the action, including failed attempts. Reset only
// when leaving the consent step (or when the UI explicitly clears the firmware).
export function autoPrepareFirmware(s:Wizard,a:ActionState,ready:boolean,preparing:boolean,attempt:{current:string},prepare:()=>void):void {
  if(s.step!==1||!s.consent){attempt.current='';return;}
  if(ready||!canPrepareFirmware(s,a,preparing)||attempt.current===s.device)return;
  attempt.current=s.device;
  prepare();
}
export function canStartTransfer(s:Wizard,device:Device|undefined,status:NetworkStatus|null,peer:string,confirmed:boolean,ready:boolean,active:boolean,a:ActionState,ledConfirmed:boolean,hasRequest:boolean):boolean {
  return a.native && !a.demo && !a.busy && !a.firmwareBusy && ledConfirmed && hasRequest && canTransfer(s,device,status,peer,confirmed,ready,active);
}
export function canStartNetworkApply(s:Wizard,devices:Device[],adapters:Adapter[],status:NetworkStatus|null,a:ActionState,ready:boolean):boolean {
  return a.native && !a.busy && !a.firmwareBusy && ready && canApplyNetwork(s,devices,adapters,a.demo,status,s.connected);
}

// Filename suffix and transport checks are not OEM authenticity or format validation.
export const STOCK_MAX_BYTES=32*1024*1024-1024;
export const STOCK_EXTENSIONS=['.bin','.img','.trx','.chk','.fw','.ubi','.itb'] as const;
export const STOCK_FILE_ACCEPT=STOCK_EXTENSIONS.join(',');
export function stockFileExtension(name:string):string|null {
  const dot=name.lastIndexOf('.');
  if(dot<=0||/[\\/\x00-\x1f\x7f]/.test(name))return null;
  const suffix=name.slice(dot);
  // ASCII case-insensitive suffix only; no trimming or MIME fallback.
  return STOCK_EXTENSIONS.find(ext=>ext===suffix.toLowerCase()&&/^\.[A-Za-z]+$/.test(suffix))??null;
}
export function qExpanded(report:BootReport):boolean{
  const a=report.allocation;
  return isQ(report.expectedModel) && storageReady(report) && report.overlayMetadata==='matches' &&
    !!a && a.overlay_lebs===767 && a.available_lebs===0 && Number.isInteger(a.overlay_total_kib) &&
    a.overlay_total_kib>=65536 && a.overlay_total_kib<=95108;
}
// Firmware expands storage on the first boot. If it did not, step two is required.
export function qExpansionRequired(report:BootReport|null):boolean {
  return !!report && isQ(report.expectedModel) && storageOptimizationAvailable(report);
}
export function storageOptimizationAvailable(report:BootReport|null):boolean {
  const a=report?.allocation;
  if(report&&isQ(report.expectedModel))return storageReady(report)&&report.overlayMetadata==='matches'&&
    a?.overlay_lebs===265&&a.available_lebs===502&&a.overlay_total_kib===28440;
  return !!report&&report.expectedModel==='iptime-ax3000sm'&&report.identity==='match'&&bootVerified(report)&&report.storage==='persistent'&&report.overlayMetadata==='matches'&&!!a&&Number.isInteger(a.overlay_lebs)&&a.overlay_lebs>0&&a.overlay_lebs<=880&&Number.isInteger(a.available_lebs)&&a.available_lebs>=64&&a.available_lebs<=880-a.overlay_lebs&&Number.isInteger(a.overlay_total_kib)&&a.overlay_total_kib>0&&a.overlay_total_kib<=a.overlay_lebs*124;
}
export function canPrepareSysupgrade(report:BootReport|null, net:NetworkStatus|null):boolean {
  return !!report && (report.expectedModel==='iptime-ax3000sm'||(isQ(report.expectedModel)&&storageOptimizationAvailable(report))) && report.networkRestored && net?.pending===false && bootVerified(report) && report.identity==='match' && (report.storage==='factory_pending'||storageOptimizationAvailable(report));
}
// The verified pair shares an expiry. Factory bytes are consumed before stage two.
export function qUpgradeReady(report:BootReport|null,net:NetworkStatus|null,build:string|null|undefined,expires:number,now:number):boolean {
  return !!build && !!report && isQ(report.expectedModel) && report.expectedBuildId===build && report.actualBuildId===build &&
    canPrepareSysupgrade(report,net) && Number.isSafeInteger(expires) && Number.isSafeInteger(now) && expires-now>=150;
}
export type LocalFactoryMetadata = {buildId:string; sha256:string; sysupgradeSha256:string};
export function canSelectLocalManifest(s:Wizard,a:ActionState,preparing:boolean):boolean {
  return requiresIdentity(s.device) && canSelectStock(s,a,preparing);
}
export function canSelectLocalFactory(s:Wizard,a:ActionState,preparing:boolean,m:LocalFactoryMetadata):boolean {
  return !isQ(s.device) && canSelectLocalManifest(s,a,preparing) &&
    /^[0-9]{8}T[0-9]{6}Z-[a-f0-9]{7,40}$/.test(m.buildId) && /^[a-fA-F0-9]{64}$/.test(m.sha256) && /^[a-fA-F0-9]{64}$/.test(m.sysupgradeSha256) && m.sha256.toLowerCase()!==m.sysupgradeSha256.toLowerCase();
}
export function canSelectStock(s:Wizard,a:ActionState,preparing:boolean):boolean {
  return s.step===1 && canPrepareFirmware(s,a,preparing);
}
export function stockFileAllowed(size:number):boolean {
  return Number.isSafeInteger(size)&&size>0&&size<=STOCK_MAX_BYTES;
}
export function canConfirmStock(report:BootReport|null,net:NetworkStatus|null,code:string,confirmed:boolean,reset=false,oemReservedPebs=0):boolean {
  return !!report && report.observation==='stock_manual' && report.expectedModel===code && net?.pending===false && confirmed && (reset || ((code==='iptime-ax3000sm' || isQ(code)) && oemReservedPebs===265));
}
