import test from 'node:test';
import assert from 'node:assert/strict';
import {Q_MODEL, SE_MODEL, isQ, publicDevices, demoDevices, canSelectLocalManifest,
 canSelectLocalFactory, canConfirmLocalFactory} from '../src/model.ts';
const q={code:Q_MODEL,profile:'iptime_ax3000q',transferSupported:true};
test('Q is selectable on supported platforms with exact profile',()=>{
 assert.deepEqual(publicDevices(demoDevices).map(d=>d.code),[Q_MODEL,SE_MODEL,'iptime-ax3000sm']);
 const se={code:SE_MODEL,profile:'iptime_ax3000se',transferSupported:true};
 assert.deepEqual(publicDevices([demoDevices[0],se,q]),[q,se,demoDevices[0]]);
 assert.deepEqual(publicDevices([{...se,profile:q.profile},{...q,profile:se.profile},{...se,transferSupported:false}]),[]);
 for(const code of [Q_MODEL,SE_MODEL])assert.equal(isQ(code),true);
 for(const code of ['iptime-ax3000sm','iptime-a3004t','',undefined])assert.equal(isQ(code),false);
 assert.deepEqual(publicDevices([{...q,transferSupported:undefined},{...q,transferSupported:false},{...q,profile:'iptime_ax3000sm'}]),[]);
});
test('screens never depend on one model of the pair',()=>{
 const app=readFileSync(new URL('../src/main.tsx',import.meta.url),'utf8');
 assert.doesNotMatch(app,/[!=]==Q_MODEL/);
});
for(const model of [Q_MODEL,SE_MODEL])test(`${model} requires a native manifest and consent`,()=>{
 const s={step:1,device:model,consent:true};
 const a={native:true,demo:false,busy:false,firmwareBusy:false,networkBlocked:false};
 assert.equal(canSelectLocalManifest(s,a,false),true);
 assert.equal(canSelectLocalManifest({...s,consent:false},a,false),false);
 assert.equal(canSelectLocalManifest(s,{...a,demo:true},false),false);
 assert.equal(canSelectLocalFactory(s,a,false,{buildId:'20261222T010000Z-1234567',sha256:'a'.repeat(64),sysupgradeSha256:'b'.repeat(64)}),false);
});
for(const model of [Q_MODEL,SE_MODEL])test(`${model} cannot complete via manual confirmation or a volatile overlay`,()=>{
 const report={expectedBuildId:'build',expectedModel:model,networkRestored:true,identity:'match',storage:'persistent',observation:'identity_ready'};
 const ready=patch=>canConfirmLocalFactory({...report,...patch},{pending:false},model,'build',true);
 assert.equal(ready({}),true);
 for(const patch of [{identity:'unavailable'},{identity:'mismatch'},{storage:'volatile'},{storage:'factory_pending'},{networkRestored:false}])assert.equal(ready(patch),false);
});

import {canConfirmStock} from '../src/model.ts';
import {readFileSync} from 'node:fs';
for(const model of [Q_MODEL,SE_MODEL])test(`${model} stock completion skips the reset only after the data volume was recreated`,()=>{
 const report={observation:'stock_manual',expectedModel:model};
 const ready=(reset,reserve,pending=false)=>canConfirmStock(report,{pending},model,true,reset,reserve);
 for(const reset of [false,true]){
  assert.equal(ready(reset,265),true);
  assert.equal(ready(reset,265,true),false);
  // Compact storage is restored without deletion, so earlier settings can remain.
  for(const reserve of [undefined,0,264,502])assert.equal(ready(reset,reserve),reset);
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
 assert.match(main,/cfg!\(any\(target_os="macos", target_os="windows"\)\) && installer_engine::devices::is_q\(code\)/);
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
 assert.match(check,/probe_oem_q\(first\.0,&req\.model\) && stock_route\(req\)\.is_ok_and\(\|again\|again==Some\(first\)\)/);
 assert.doesNotMatch(check,/apply|restore|handoff/);
 assert.match(read('src-tauri/src/diagnostics.rs'),/QOemPresent/);
 const app=read('src/main.tsx'),change=app.slice(app.indexOf('async function installFromOem'),app.indexOf('async function scan'));
 assert.match(change,/!qOemPresent\|\|!canSwitchMode\(actionState\)/);
 assert.match(change,/changeTask\(false,false,state\.device\)/);
 assert.match(change,/await clearFirmware\(\);[\s\S]*setState\(initial\(\)\);if\(code\)/);
});
test('Q restart needs no second dialog while deletion and expansion keep a native consent',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const main=read('src-tauri/src/main.rs'),ui=read('src/main.tsx'),action=read('src/QAction.tsx');
 const command=main.slice(main.indexOf('async fn q_action'),main.indexOf('fn supports_q'));
 assert.equal([...command.matchAll(/blocking_show/g)].length,1);
 assert.match(command,/!isolated\|\|!request\.valid\(\)/);
 assert.ok(command.indexOf('if upgrade && !window.dialog()')<command.indexOf('network::with_failsafe'));
 assert.match(command,/if upgrade \{network::end_task\(\);\}/);
 const erase=main.slice(main.indexOf('async fn stock_prepare_recovery'),main.indexOf('fn firmware_clear'));
 assert.match(erase,/reclaim_q\(&request,s,\|\|window\.dialog\(\)[\s\S]*?데이터 영구 삭제[\s\S]*?blocking_show\(\)/);
 const reclaim=read('src-tauri/src/firmware.rs').split('pub fn reclaim_q')[1];
 assert.ok(reclaim.indexOf('if !consent()')<reclaim.indexOf('verified.apply(s,size)'));
 // The cable consent on the previous step replaces the repeated checkbox.
 assert.match(action,/\{upgrade&&<label class="check">/);
 assert.match(ui,/!state\.connected\|\|!state\.consent\)return;/);
 assert.match(ui,/isolated:state\.connected,upgrade,password/);
 assert.match(ui,/Wi-Fi와 VPN을 끄고 다른 케이블을 모두 뺀 뒤, PC와 공유기 LAN1만 직접 연결했습니다/);
});
test('deletion wording explains the loss and the power risk without telling the user to stop',()=>{
 const ui=readFileSync(new URL('../src/main.tsx',import.meta.url),'utf8');
 assert.match(ui,/기존 설정과 앱은 모두 삭제되며 되돌릴 수 없습니다\./);
 assert.match(ui,/중간에 전원이나 케이블이 빠지면 공유기가 켜지지 않을 수 있으니, 끝날 때까지 그대로 두세요\./);
 assert.doesNotMatch(ui,/여기서 멈추세요/);
 const main=readFileSync(new URL('../src-tauri/src/main.rs',import.meta.url),'utf8');
 assert.match(main,/기존 설정과 앱을 모두 삭제합니다\. 삭제한 뒤에는 되돌릴 수 없으니[^"]*켜지지 않을 수 있습니다/);
});
