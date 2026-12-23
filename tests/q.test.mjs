import test from 'node:test';
import assert from 'node:assert/strict';
import {Q_MODEL, localDevices, publicDevices, demoDevices, canSelectLocalManifest,
 canSelectLocalFactory, canConfirmLocalFactory} from '../src/model.ts';
const q={qStable:true,code:Q_MODEL,profile:'iptime_ax3000q',transferSupported:true};
test('Q is selectable on supported platforms with exact profile',()=>{
 const all=[...demoDevices,q];
 assert.deepEqual(publicDevices([{...q,qStable:false}]),[]);
 assert.deepEqual(publicDevices(all),[demoDevices[0],q]);
 assert.deepEqual(localDevices(all),[demoDevices[0],q]);
 assert.deepEqual(localDevices([{...q,transferSupported:false},{...q,profile:'iptime_ax3000sm'}]),[]);
});
test('Q requires a native manifest and consent',()=>{
 const s={step:1,device:Q_MODEL,consent:true};
 const a={native:true,demo:false,busy:false,firmwareBusy:false,networkBlocked:false};
 assert.equal(canSelectLocalManifest(s,a,false),true);
 assert.equal(canSelectLocalManifest({...s,consent:false},a,false),false);
 assert.equal(canSelectLocalManifest(s,{...a,demo:true},false),false);
 assert.equal(canSelectLocalFactory(s,a,false,{buildId:'20261222T010000Z-1234567',sha256:'a'.repeat(64),sysupgradeSha256:'b'.repeat(64)}),false);
});
test('Q cannot complete via manual confirmation or a volatile overlay',()=>{
 const report={expectedBuildId:'build',expectedModel:Q_MODEL,networkRestored:true,identity:'match',storage:'persistent',observation:'identity_ready'};
 const ready=patch=>canConfirmLocalFactory({...report,...patch},{pending:false},Q_MODEL,'build',true);
 assert.equal(ready({}),true);
 for(const patch of [{identity:'unavailable'},{identity:'mismatch'},{storage:'volatile'},{storage:'factory_pending'},{networkRestored:false}])assert.equal(ready(patch),false);
});

import {canConfirmStock} from '../src/model.ts';
import {readFileSync} from 'node:fs';
test('Q stock completion always needs reset and persistence even with an SM reserve',()=>{
 const report={observation:'stock_manual',expectedModel:Q_MODEL};
 const ready=(reset,saved,pending=false)=>canConfirmStock(report,{pending},Q_MODEL,true,reset,saved,265);
 assert.equal(ready(true,true),true);
 assert.equal(ready(false,true),false);
 assert.equal(ready(true,false),false);
 assert.equal(ready(true,true,true),false);
});
test('Q preflight is native, bound to the checked route and isolated from SM erase',()=>{
 const read=name=>readFileSync(new URL('../src-tauri/src/'+name+'.rs',import.meta.url),'utf8');
 const main=read('main'), fw=read('firmware');
 const command=main.slice(main.indexOf('async fn stock_prepare_q'),main.indexOf('async fn q_action'));
 assert.match(command,/!confirmed.*!supports_q.*!request.valid/);
 assert.match(command,/with_boot_route/);
 const check=fw.slice(fw.indexOf('pub fn prepare_q'),fw.indexOf('fn receipt_matches'));
 assert.match(check,/probe_q_restore[\s\S]*route\(\)\?!=first[\s\S]*entry.receipt=Some/);
 assert.match(command,/if temporary[\s\S]*#\[cfg\(windows\)\][\s\S]*network::with_failsafe[\s\S]*session.verify\(\)\?[\s\S]*session.restore\(\)/);
 assert.match(check,/route\(\)\?!=first[\s\S]*restore_pc\(\)\?[\s\S]*entry.pending_q=Some[\s\S]*entry.receipt=Some/);
 assert.doesNotMatch(check+command,/q_request|oem_recovery::prepare|prepare_stock_auto|transfer_stock/);
 assert.match(main,/cfg!\(any\(target_os="macos", target_os="windows"\)\) && code == installer_engine::devices::Q/);
});

import {qInstallTask,oemAlreadyInstalled,localInstallDevices} from '../src/model.ts';
import {addDiagnostic} from '../src/diagnostics.ts';
test('a Beta-only registry keeps AX3000Q visible but never opens the Stable install',()=>{
 const beta={...q,qStable:false};
 assert.equal(qInstallTask([beta],false),null);
 assert.equal(qInstallTask([beta],true),'local');
 assert.equal(qInstallTask([q],false),'stable');
 assert.equal(qInstallTask([q],true),'stable');
 assert.equal(qInstallTask([{...beta,transferSupported:false}],true),null);
 assert.equal(qInstallTask([],true),null);
 const app=readFileSync(new URL('../src/main.tsx',import.meta.url),'utf8');
 assert.ok(app.includes("d.code===Q_MODEL&&!stock?'정식 펌웨어 준비 중'"));
 assert.ok(app.includes('qLocalInstall=localTargets.some('));
});
test('existing OEM firmware is reported before any temporary address and offers only a usable task',()=>{
 assert.equal(oemAlreadyInstalled('[Q_OEM] 안내'),true);
 for(const e of ['[win_network_boot_arp] x','x [Q_OEM] y','',null,{message:'[Q_OEM] '}])assert.equal(oemAlreadyInstalled(e),false);
 assert.equal(addDiagnostic([],'q_oem_present',1).length,1);
 const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
 const main=read('src-tauri/src/main.rs'),command=main.slice(main.indexOf('async fn stock_prepare_q'),main.indexOf('async fn q_resume'));
 const seen=command.indexOf('network::q_oem_present(&request)?');
 assert.ok(seen>0&&seen<command.indexOf('if temporary')&&seen<command.indexOf('with_failsafe'));
 assert.match(command,/Err\("\[Q_OEM\] /);
 const network=read('src-tauri/src/network.rs'),check=network.slice(network.indexOf('pub fn q_oem_present'),network.indexOf('pub fn check_stock_browser_target'));
 assert.match(check,/OPERATION\.try_lock/);
 assert.match(check,/probe_oem_q\(first\.0\) && stock_route\(req\)\.is_ok_and\(\|again\|again==Some\(first\)\)/);
 assert.doesNotMatch(check,/apply|restore|handoff/);
 assert.match(read('src-tauri/src/diagnostics.rs'),/QOemPresent/);
 const app=read('src/main.tsx'),change=app.slice(app.indexOf('async function installFromOem'),app.indexOf('async function scan'));
 assert.match(change,/!qOemPresent\|\|!qInstallTarget\|\|!canSwitchMode\(actionState\)/);
 assert.match(change,/await clearFirmware\(\);[\s\S]*setState\(initial\(\)\);if\(code\)/);
});
test('Windows production opens only registered AX3000Q test builds',()=>{
 const beta={...q,qStable:false,qBuilds:['20261223T105411Z-252b729f6060']},all=[...demoDevices,beta];
 assert.deepEqual(localInstallDevices(all,false,'windows'),[beta]);
 for(const platform of ['macos','linux','browser','unknown'])assert.deepEqual(localInstallDevices(all,false,platform),[]);
 for(const patch of [{qBuilds:[]},{qBuilds:undefined},{transferSupported:false},{profile:'iptime_ax3000sm'}])
  assert.deepEqual(localInstallDevices([...demoDevices,{...beta,...patch}],false,'windows'),[]);
 assert.deepEqual(localInstallDevices(all,true,'macos'),[demoDevices[0],beta]);
 // The renderer only reveals the entry. The native picker enforces the registered pair.
 const fw=readFileSync(new URL('../src-tauri/src/firmware.rs',import.meta.url),'utf8');
 const pick=fw.slice(fw.indexOf('pub fn pick_local_manifest'),fw.indexOf('pub fn prepare_stock_recovery'));
 assert.match(pick,/q_release\(&m\.build_id\), Some\(\("beta",_\)\)[\s\S]*!installer_engine::boot::q_pair\(&info,&companion\.info\(\)\)[\s\S]*\*cache=Some/);
});
