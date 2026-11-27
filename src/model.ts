export type Device = {code:string; model:string; profile:string; recoveryVerified:boolean; transferSupported?:boolean};
export type Adapter = {index:number; name:string; description:string; status:string; mac:string; guid:string};
export const demoDevices: Device[] = [
  {code:'iptime-ax3000sm',model:'ipTIME AX3000SM',profile:'iptime_ax3000sm',recoveryVerified:false},
  {code:'iptime-ax3000se',model:'ipTIME AX3000SE',profile:'iptime_ax3000se',recoveryVerified:false}
];
export const demoAdapters: Adapter[] = [{index:1,name:'이더넷 (예시)',description:'USB Gigabit Ethernet · 가상 데이터',status:'Up',mac:'00-00-00-00-00-00',guid:'00000000-0000-0000-0000-000000000000'}];
export const steps = ['공유기 선택','설치 준비','연결 확인','복구 모드','펌웨어 전송','마침'] as const;
export type Wizard = {step:number; device:string; consent:boolean; adapter:number|null; connected:boolean; recovery:boolean};
export const initial = (): Wizard => ({step:0,device:'',consent:false,adapter:null,connected:false,recovery:false});
export function canNext(s: Wizard, devices: Device[], adapters: Adapter[], demo: boolean): boolean {
  switch(s.step) {
    case 0: return devices.some(d=>d.code===s.device);
    case 1: return s.consent;
    case 2: return s.connected && adapters.some(a=>a.index===s.adapter && a.status.toLowerCase()==='up');
    case 3: return demo && s.recovery; // Native transfer uses a separate explicit guarded action.
    case 4: return demo;
    default:return false;
  }
}
export function next(s: Wizard, devices: Device[], adapters: Adapter[], demo: boolean): Wizard {
  return canNext(s,devices,adapters,demo)?{...s,step:s.step+1}:s;
}
export function chooseDevice(s: Wizard, code:string): Wizard {return {...initial(),step:s.step,device:code};}
export function chooseAdapter(s: Wizard, index:number|null): Wizard {return {...s,adapter:index,connected:false,recovery:false};}

export type NetworkStatus = {pending:boolean; elevated:boolean; supported:boolean; peerMac?:string|null};
export function canApplyNetwork(s:Wizard, devices:Device[], adapters:Adapter[], demo:boolean, status:NetworkStatus|null, confirmed:boolean):boolean {
  return !demo && status?.supported===true && status.elevated && !status.pending && confirmed && s.step===3 && s.consent && s.connected && devices.some(d=>d.code===s.device) && adapters.some(a=>a.index===s.adapter && a.status.toLowerCase()==='up' && !!a.guid && !!a.mac);
}

export type FirmwareInfo = {deviceCode:string; version:string; filename:string; sizeBytes:number; expiresAt:number; sha256:string};
export function isFirmwareReady(info:FirmwareInfo|null, code:string, now:number):boolean {
  return info!==null && info.deviceCode===code && Number.isFinite(now) && Number.isSafeInteger(info.expiresAt) && info.expiresAt>now && Number.isSafeInteger(info.sizeBytes) && info.sizeBytes>0 && /^[a-f0-9]{64}$/.test(info.sha256);
}

export function canTransfer(s:Wizard, device:Device|undefined, status:NetworkStatus|null, peer:string, confirmed:boolean, firmwareReady:boolean, active:boolean):boolean {
  return s.step===3 && s.consent && s.connected && active && firmwareReady && confirmed && device?.code===s.device && device.transferSupported===true && status?.pending===true && status.elevated && status.supported && /^([0-9A-Fa-f]{2}-){5}[0-9A-Fa-f]{2}$/.test(peer);
}

export type BootReport = {expectedVersion:string; expectedModel:string; expectedSha256:string; peerMac:string; networkRestored:boolean; observation:string; detail:string};
export function canConfirmInstallation(report:BootReport|null, net:NetworkStatus|null, model:string, version:string, confirmed:boolean):boolean {
  return !!report && net?.pending===false && model===report.expectedModel && version.trim()===report.expectedVersion && confirmed;
}
