import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {canPrepareSysupgrade,storageOptimizationAvailable,canConfirmInstallation,canConfirmLocalFactory,installationProgress} from '../src/model.ts';
const report={expectedModel:'iptime-ax3000sm',expectedBuildId:'build-1',expectedVersion:'1.0.0',observation:'shell_ready',identity:'match',storage:'factory_pending',networkRestored:true};
const net={pending:false};
test('only matching Factory pending evidence allows a second-stage file',()=>{
 assert.equal(canPrepareSysupgrade(report,net),true);
 for(const change of [{storage:'volatile'},{storage:'invalid'},{storage:'unknown'},{storage:'persistent'},{identity:'mismatch'},{identity:'unavailable'},{expectedModel:'iptime-ax3000se'},{networkRestored:false},{observation:'no_http'}])assert.equal(canPrepareSysupgrade({...report,...change},net),false);
 assert.equal(canPrepareSysupgrade(report,{pending:true}),false);
 assert.equal(canPrepareSysupgrade(report,null),false);
});
test('stage two cannot be bypassed, persistent evidence completes both paths',()=>{
 assert.equal(canConfirmInstallation(report,net,report.expectedModel,report.expectedVersion,true),false);
 assert.equal(canConfirmLocalFactory(report,net,report.expectedModel,report.expectedBuildId,true),false);
 assert.equal(installationProgress({acknowledged:1,total:1},{stage:'',remaining:0},'acked',report,net).percent,99);
 const ready={...report,storage:'persistent'};
 assert.equal(canConfirmInstallation(ready,net,'','',false),true);
 assert.equal(canConfirmLocalFactory(ready,net,'','',false),true);
});

test('exact API evidence without login HTML permits only verified storage transitions',()=>{
 const api={...report,observation:'identity_ready'};
 assert.equal(canPrepareSysupgrade(api,net),true);
 assert.equal(canConfirmLocalFactory(api,net,'','',false),false);
 const persistent={...api,storage:'persistent'};
 assert.equal(canConfirmLocalFactory(persistent,net,'','',false),true);
 assert.equal(installationProgress({acknowledged:1,total:1},{stage:'',remaining:0},'acked',persistent,net).percent,100);
 for(const change of [{identity:'unavailable'},{identity:'mismatch'},{networkRestored:false},{storage:'unknown'},{observation:'no_route'}]){
  assert.equal(canConfirmLocalFactory({...persistent,...change},net,report.expectedModel,report.expectedBuildId,true),false);
  assert.equal(canPrepareSysupgrade({...api,...change},net),false);
 }
});


test('native stage-two report has one definition and accepts exact API identity without HTML',()=>{
 const source=readFileSync(new URL('../src-tauri/src/boot.rs',import.meta.url),'utf8');
 const definitions=[...source.matchAll(/\bfn stage_two_report\s*\(/g)];
 assert.equal(definitions.length,1);
 const report=source.slice(definitions[0].index,source.indexOf('pub fn open()',definitions[0].index));
 assert.match(report,/matches!\(report.observation,"shell_ready"\|"identity_ready"\)/);
 assert.match(report,/report.identity!="match"/);
 assert.match(report,/report.storage!="factory_pending"/);
});


test('optional storage optimization requires measured capacity and verified identity',()=>{
 const ready={...report,storage:'persistent',overlayMetadata:'matches',allocation:{overlay_lebs:265,available_lebs:439,overlay_total_kib:28467}};
 assert.equal(storageOptimizationAvailable(ready),true);
 assert.equal(canPrepareSysupgrade(ready,net),true);
 assert.equal(canConfirmInstallation(ready,net,'','',false),true);
 assert.equal(canPrepareSysupgrade(ready,{pending:true}),false);
 for(const change of [{allocation:null},{overlayMetadata:'stale'},{identity:'mismatch'},{expectedModel:'iptime-ax3000se'},{storage:'invalid'},{observation:'no_route'}])assert.equal(canPrepareSysupgrade({...ready,...change},net),false);
 for(const change of [{available_lebs:0},{available_lebs:63},{available_lebs:616},{overlay_lebs:0},{overlay_total_kib:999999},{available_lebs:64.5}])assert.equal(canPrepareSysupgrade({...ready,allocation:{...ready.allocation,...change}},net),false);
 assert.equal(canPrepareSysupgrade({...ready,allocation:{overlay_lebs:704,available_lebs:0,overlay_total_kib:78643}},net),false);
 const ui=readFileSync(new URL('../src/main.tsx',import.meta.url),'utf8');
 assert.match(ui,/optimizationAvailable&&!optimizationApproved/);
 assert.match(ui,/optimizationApproved:optimizationAvailable&&optimizationApproved/);
 assert.match(ui,/optimizationBefore!==null/);
 const native=readFileSync(new URL('../src-tauri/src/boot.rs',import.meta.url),'utf8');
 assert.match(native,/optimization_approved && report.storage=="persistent"/);
 const exportCode=readFileSync(new URL('../src-tauri/src/firmware.rs',import.meta.url),'utf8');
 assert.match(exportCode,/current.allocation!=report.allocation/);
});


test('firstboot storage completion uses actual capacity and keeps the consent and fallback',()=>{
 const ready={...report,storage:'persistent',overlayMetadata:'matches',allocation:{overlay_lebs:704,available_lebs:0,overlay_total_kib:78643}};
 assert.equal(canConfirmLocalFactory(ready,net,'','',false),true);
 assert.equal(storageOptimizationAvailable(ready),false);
 assert.equal(canPrepareSysupgrade(ready,net),false);
 assert.equal(installationProgress({acknowledged:1,total:1},{stage:'',remaining:0},'acked',ready,net).percent,100);
 const ui=readFileSync(new URL('../src/main.tsx',import.meta.url),'utf8');
 assert.match(ui,/저장공간 자동 초기화 및 기존 데이터 삭제 가능성에도 동의합니다/);
 assert.match(ui,/전체 저장공간: \{\(bootReport\.allocation\.overlay_total_kib\/1024\)\.toFixed\(1\)\}/);
 assert.match(ui,/현재 상태로 설치를 완료할 수 있습니다/);
 assert.match(ui,/optimizationAvailable&&!optimizationApproved/);
});
