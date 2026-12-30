import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initial,canSelectLocalFactory,canConfirmLocalFactory,canSelectLocalManifest} from '../src/model.ts';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const code='iptime-ax3000sm';
const action={native:true,demo:false,busy:false,firmwareBusy:false,networkBlocked:false};
const s={...initial(),step:1,device:code,consent:true};
const metadata={buildId:'20261130T010000Z-252b729f6060',sha256:'a'.repeat(64),sysupgradeSha256:'b'.repeat(64)};
test('local Factory selection is explicit and limited to the AX3000SM native test workflow',()=>{
 assert.equal(canSelectLocalFactory(s,action,false,metadata),true);
 for(const patch of [{device:'iptime-ax3000se'},{step:0},{consent:false}])assert.equal(canSelectLocalFactory({...s,...patch},action,false,metadata),false);
 for(const patch of [{native:false},{demo:true},{busy:true},{firmwareBusy:true},{networkBlocked:true}])assert.equal(canSelectLocalFactory(s,{...action,...patch},false,metadata),false);
 assert.equal(canSelectLocalFactory(s,action,true,metadata),false);
 for(const patch of [{buildId:'20261205T010914'},{buildId:'../bad'},{buildId:'.'},{buildId:'..'},{buildId:''},{sha256:'nope'},{sysupgradeSha256:''},{sysupgradeSha256:'a'.repeat(64)}])assert.equal(canSelectLocalFactory(s,action,false,{...metadata,...patch}),false);
});
test('local Factory manual completion requires the exact ROM build ID and never overrides a mismatch',()=>{
 const report={observation:'shell_ready',identity:'unavailable',expectedModel:code,expectedVersion:'',expectedBuildId:metadata.buildId,networkRestored:true};
 const net={pending:false};
 assert.equal(canConfirmLocalFactory(report,net,code,metadata.buildId,true),false);
 for(const id of ['', 'old-build'])assert.equal(canConfirmLocalFactory(report,net,code,id,true),false);
 assert.equal(canConfirmLocalFactory({...report,identity:'mismatch'},net,code,metadata.buildId,true),false);
 assert.equal(canConfirmLocalFactory({...report,identity:'match',storage:'persistent'},net,'','',false),true);
 assert.equal(canConfirmLocalFactory({...report,identity:'match',storage:'persistent'},{pending:true},'','',false),false);
});
test('local Factory picker does not invoke the Hub or OEM flow, and native source checks precede transfer',()=>{
 const ui=read('src/main.tsx'),main=read('src-tauri/src/main.rs'),fw=read('src-tauri/src/firmware.rs');
 assert.match(ui,/if\(localFactory\)return;\s*if\(stock\)return;\s*autoPrepareFirmware/);
 assert.match(ui,/invoke<FirmwareInfo\|null>\('local_factory_prepare'/);
 assert.match(ui,/localFactory:localFactory/);
 const command=main.slice(main.indexOf('async fn local_factory_prepare'),main.indexOf('async fn stock_prepare'));
 assert.match(command,/add_filter\("Factory firmware", &\["bin"\]\)\.blocking_pick_file\(\)/);
 assert.doesNotMatch(command,/path:|bytes:|download_url|firmware::prepare\(/);
 assert.match(fw,/InstallImage::Hub\(image\), false/);
 assert.match(fw,/InstallImage::Local\(image\), true/);
 assert.match(fw,/\*cache=None;\*stock=None;clear_companion\(\)\?;\s*if !firmware::local_factory_metadata/);
 assert.match(main,/restore_stock==Some\(true\) && local_factory==Some\(true\)/);
 assert.match(main,/recovery::transfer_local_factory\(&request.model,image,progress,&mut stats,&mut setup\)/);
 assert.ok(main.indexOf('network::with_recovery')<main.indexOf('firmware::take_for_transfer'));
 assert.match(ui,/WAN을 분리한 상태로 LAN1 직결 및 UART/);
});

test('manifest selection requires an explicit native AX3000SM test session',()=>{
 assert.equal(canSelectLocalManifest(s,action,false),true);
 assert.equal(canSelectLocalManifest({...s,device:'iptime-ax3000se'},action,false),true);
 for(const patch of [{device:'iptime-a3004t'},{step:0},{consent:false}])assert.equal(canSelectLocalManifest({...s,...patch},action,false),false);
 for(const patch of [{native:false},{demo:true},{busy:true},{firmwareBusy:true},{networkBlocked:true}])assert.equal(canSelectLocalManifest(s,{...action,...patch},false),false);
 assert.equal(canSelectLocalManifest(s,action,true),false);
});
