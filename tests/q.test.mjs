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
 assert.match(command,/!confirmed.*!q_lab.*!request.valid/);
 assert.match(command,/with_boot_route/);
 const check=fw.slice(fw.indexOf('pub fn prepare_q'),fw.indexOf('fn receipt_matches'));
 assert.match(check,/probe_q_restore[\s\S]*route\(\)!=Ok\(first\)[\s\S]*entry.receipt=Some/);
 assert.doesNotMatch(check+command,/with_failsafe|oem_recovery::prepare|prepare_stock_auto|transfer_stock/);
 assert.match(main,/cfg!\(any\(target_os="macos", target_os="windows"\)\) && code == installer_engine::devices::Q/);
});
