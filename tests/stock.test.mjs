import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initial,canSelectStock,stockFileAllowed,STOCK_MAX_BYTES,canConfirmStock,canConfirmInstallation,installationProgress} from '../src/model.ts';
import {addDiagnostic} from '../src/diagnostics.ts';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const code='iptime-ax3000sm';
const action={native:true,demo:false,busy:false,firmwareBusy:false,networkBlocked:false};
test('local file selection requires actual mode, consent, selected model and preparation step',()=>{
 const s={...initial(),step:1,device:code,consent:true};
 assert.equal(canSelectStock(s,action,false),true);
 for(const patch of [{native:false},{demo:true},{busy:true},{firmwareBusy:true},{networkBlocked:true}])assert.equal(canSelectStock(s,{...action,...patch},false),false);
 for(const patch of [{step:0},{step:2},{consent:false},{device:''}])assert.equal(canSelectStock({...s,...patch},action,false),false);
 assert.equal(canSelectStock(s,action,true),false);
});
test('OEM file size guard matches TFTP transport limit',()=>{
 for(const n of [1,STOCK_MAX_BYTES])assert.equal(stockFileAllowed(n),true);
 for(const n of [0,-1,STOCK_MAX_BYTES+1,1.5,NaN,Infinity])assert.equal(stockFileAllowed(n),false);
 assert.match(read('engine/src/tftp.rs'),/MAX_IMAGE: usize = 32 \* 1024 \* 1024 - 1024/);
});
test('OEM finish requires manual boot confirmation and restored networking; cannot finish as SmartSafeHub',()=>{
 const r={observation:'stock_manual',expectedModel:code,expectedVersion:'',identity:'unavailable',networkRestored:true};
 const net={pending:false};
 assert.equal(canConfirmStock(r,net,code,true),true);
 assert.equal(canConfirmStock(r,net,code,false),false);
 assert.equal(canConfirmStock(r,{pending:true},code,true),false);
 assert.equal(canConfirmStock(r,null,code,true),false);
 assert.equal(canConfirmStock(r,net,'iptime-ax3000se',true),false);
 assert.equal(canConfirmStock({...r,observation:'shell_ready'},net,code,true),false);
 assert.equal(canConfirmInstallation(r,net,code,'',true),false);
 assert.equal(installationProgress({acknowledged:1,total:1},{stage:'restoring',remaining:0},'acked',r,net).percent,99);
});
test('OEM workflow uses raw local bytes and separate cache/transfer, no Hub lookup or automatic identity check',()=>{
 const ui=read('src/main.tsx'), main=read('src-tauri/src/main.rs'), fw=read('src-tauri/src/firmware.rs'), boot=read('src-tauri/src/boot.rs');
 assert.match(ui,/file\.arrayBuffer\(\)/);assert.match(ui,/if\(stock\)return;\s*autoPrepareFirmware/);
 assert.match(ui,/잘못된 펌웨어를 전송하면 공유기가 부팅 불능 상태가 되거나 영구적으로 고장날 수 있습니다/);
 assert.match(main,/InvokeBody::Raw\(bytes\)/);assert.match(main,/recovery::transfer_stock\(&request.model,stock,progress,&mut stats\)/);
 assert.match(fw,/Mutex<Option<StockCache>>/);assert.match(fw,/image: installer_engine::stock::LocalStock/);
 const complete=boot.slice(boot.indexOf('pub fn complete_stock'),boot.indexOf('fn retained_identity'));
 assert.match(complete,/settle\("settling"/);assert.match(complete,/session\.restore\(\)/);assert.doesNotMatch(complete,/boot::probe|remember\(/);
});
test('OEM diagnostics contain categorical confirmation milestones',()=>{
 const events=addDiagnostic(addDiagnostic([],'stock_manual_required',10),'stock_manual_confirmed',20);
 assert.deepEqual(events.map(e=>e.code),['stock_manual_required','stock_manual_confirmed']);
 assert.match(read('src-tauri/src/diagnostics.rs'),/StockManualRequired,StockManualConfirmed/);
});
