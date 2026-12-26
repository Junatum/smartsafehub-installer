import test from 'node:test';
import assert from 'node:assert/strict';
import {Q_MODEL, publicDevices, demoDevices, canSelectLocalManifest,
 canSelectLocalFactory, canConfirmLocalFactory} from '../src/model.ts';
const q={code:Q_MODEL,profile:'iptime_ax3000q',transferSupported:true};
test('Q is selectable on supported platforms with exact profile',()=>{
 assert.deepEqual(publicDevices(demoDevices).map(d=>d.code),['iptime-ax3000sm',Q_MODEL]);
 assert.deepEqual(publicDevices([demoDevices[0],demoDevices[1],q]),[demoDevices[0],q]);
 assert.deepEqual(publicDevices([{...q,transferSupported:undefined},{...q,transferSupported:false},{...q,profile:'iptime_ax3000sm'}]),[]);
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
test('Q stock completion skips the reset only after the data volume was recreated and always needs persistence',()=>{
 const report={observation:'stock_manual',expectedModel:Q_MODEL};
 const ready=(reset,saved,reserve,pending=false)=>canConfirmStock(report,{pending},Q_MODEL,true,reset,saved,reserve);
 for(const reset of [false,true]){
  assert.equal(ready(reset,true,265),true);
  assert.equal(ready(reset,false,265),false);
  assert.equal(ready(reset,true,265,true),false);
  // Compact storage is restored without deletion, so earlier settings can remain.
  for(const reserve of [undefined,0,264,502])assert.equal(ready(reset,true,reserve),reset);
 }
 const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
 assert.match(read('src-tauri/src/firmware.rs'),/Prepared\{available_pebs:502,released_pebs:0,oem_reserved_pebs:0,boot_mac\}/);
 assert.match(read('src/main.tsx'),/const skipStockReset=stockPrepared\?\.oemReservedPebs===265;/);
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

import {oemAlreadyInstalled} from '../src/model.ts';
import {addDiagnostic} from '../src/diagnostics.ts';
test('existing OEM firmware is reported before any temporary address and offers the Stable install',()=>{
 assert.equal(oemAlreadyInstalled('[Q_OEM] 안내'),true);
 for(const e of ['[win_network_boot_arp] x','x [Q_OEM] y','',null,{message:'[Q_OEM] '}])assert.equal(oemAlreadyInstalled(e),false);
 assert.equal(addDiagnostic([],'q_oem_present',1).length,1);
 const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
 const main=read('src-tauri/src/main.rs'),command=main.slice(main.indexOf('async fn stock_prepare_q'),main.indexOf('async fn q_action'));
 const seen=command.indexOf('network::q_oem_present(&request)?');
 assert.ok(seen>0&&seen<command.indexOf('if temporary')&&seen<command.indexOf('with_failsafe'));
 assert.match(command,/Err\("\[Q_OEM\] /);
 const network=read('src-tauri/src/network.rs'),check=network.slice(network.indexOf('pub fn q_oem_present'),network.indexOf('pub fn check_stock_browser_target'));
 assert.match(check,/OPERATION\.try_lock/);
 assert.match(check,/probe_oem_q\(first\.0\) && stock_route\(req\)\.is_ok_and\(\|again\|again==Some\(first\)\)/);
 assert.doesNotMatch(check,/apply|restore|handoff/);
 assert.match(read('src-tauri/src/diagnostics.rs'),/QOemPresent/);
 const app=read('src/main.tsx'),change=app.slice(app.indexOf('async function installFromOem'),app.indexOf('async function scan'));
 assert.match(change,/!qOemPresent\|\|!canSwitchMode\(actionState\)/);
 assert.match(change,/changeTask\(false,false,Q_MODEL\)/);
 assert.match(change,/await clearFirmware\(\);[\s\S]*setState\(initial\(\)\);if\(code\)/);
});
