import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initial,canNext,next,autoAdapter,connectedAdapters,demoAdapters,demoDevices,simulationProgress,canConfirmInstallation,installationProgress} from '../src/model.ts';
import {addDiagnostic,addNote,installedSummary,diagnosticCodes} from '../src/diagnostics.ts';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('설치 준비는 검증된 펌웨어와 동의가 있어야 진행한다',()=>{
 const s={...initial(),step:1,device:demoDevices[0].code,consent:true};
 for(const demo of [true,false]){
  assert.equal(canNext(s,demoDevices,[],demo,false),false);
  assert.equal(next(s,demoDevices,[],demo,false).step,1);
  assert.equal(canNext(s,demoDevices,[],demo,true),true);
  assert.equal(canNext({...s,consent:false},demoDevices,[],demo,true),false);
 }

});
test('연결된 유선 장치가 하나일 때만 자동 선택하고 사용자 직결 동의는 별도 유지한다',()=>{
 const a=demoAdapters[0],b={...a,index:2};
 assert.equal(autoAdapter([a,{...b,status:'Down'}]),a.index);
 assert.equal(autoAdapter([a,b]),null);assert.equal(autoAdapter([{...a,mac:''}]),null);assert.equal(autoAdapter([]),null);
 assert.deepEqual(connectedAdapters([a,{...b,status:'Disabled'}]),[a]);
 const s={...initial(),step:2,adapter:a.index};assert.equal(canNext(s,demoDevices,[a],false,true),false);
 const app=read('src/main.tsx');assert.match(app,/chooseAdapter\(s,autoAdapter\(list\)\)/);assert.match(app,/PC의 네트워크 설정이 잠시 바뀌고 인터넷이 끊기는 것에 동의합니다/);
 assert.doesNotMatch(app,/checked=\{netConfirmed\}/);assert.match(app,/checked=\{flashConfirmed\}/);
});
test('자동 설치 결과는 정확히 일치하고 복원된 경우만 인정하며 불일치는 수동 입력으로 우회하지 않는다',()=>{
 const net={pending:false,elevated:true,supported:true};const report={expectedVersion:'1.0.0',expectedModel:'iptime-ax3000sm',expectedSha256:'a'.repeat(64),peerMac:'02-22-33-44-55-66',networkRestored:true,observation:'shell_ready',detail:'',identity:'match',storage:'persistent'};
 assert.equal(canConfirmInstallation(report,net,'','',false),true);
 assert.equal(canConfirmInstallation({...report,observation:'no_http'},net,'','',false),false);
 assert.equal(canConfirmInstallation({...report,networkRestored:false},net,'','',false),false);
 assert.equal(canConfirmInstallation(report,{...net,pending:true},'','',false),false);
 assert.equal(canConfirmInstallation({...report,identity:'mismatch'},net,report.expectedModel,report.expectedVersion,true),false);
 assert.equal(canConfirmInstallation({...report,identity:'unavailable'},net,report.expectedModel,report.expectedVersion,true),false);
 assert.ok(installationProgress({acknowledged:100,total:100},{stage:'checking',remaining:0},'acked',{...report,identity:'mismatch'},net).percent<100);
 const network=read('src-tauri/src/network.rs');
 assert.match(network,/checked_boot_source\(&boot_status\(req\)\?,expected_mac\)/);assert.match(read('src-tauri/src/boot.rs'),/if source\(\)\?!=first/);
});
test('진단 정보는 고정 이벤트와 제한된 상대 시간만 저장한다',()=>{
 let events=[];events=addDiagnostic(events,'firmware_start',1.5);events=addDiagnostic(events,'firmware_start',2);
 assert.deepEqual(events,[{code:'firmware_start',elapsedMs:1}]);assert.equal(addDiagnostic(events,'secret',3),events);assert.equal(addDiagnostic(events,'firmware_ready',NaN),events);
 for(let i=0;i<300;i++)events=addDiagnostic(events,i%2?'probe_start':'probe_found',i);assert.equal(events.length,256);
 const native=read('src-tauri/src/diagnostics.rs'),app=read('src/main.tsx');assert.match(native,/create_new\(true\)/);assert.match(native,/download_dir\(\)/);assert.doesNotMatch(native,/app_data_dir\(\)/);
 assert.match(app,/events:diagnostics.current/);assert.doesNotMatch(app.slice(app.indexOf('async function saveDiagnostics'),app.indexOf('const [simDownload')),/netError|firmwareError|peerMac|sha256/);
 assert.equal(new Set(diagnosticCodes).size,diagnosticCodes.length);
});
test('시뮬레이션은 가상 진행 완료 전 다음으로 이동하지 않고 복구 가이드가 실제 조회를 호출하지 않는다',()=>{
 const s={...initial(),step:4};for(const ms of [0,1000,6000,8000,9000,9999])assert.ok(simulationProgress(ms).percent<100);
 assert.equal(simulationProgress(10000).percent,100);assert.equal(simulationProgress(10000).completed,4);
 assert.equal(canNext(s,demoDevices,[],true,true,false),false);assert.equal(canNext(s,demoDevices,[],true,true,true),true);assert.equal(canNext(s,demoDevices,[],false,true,true),false);
 const guide=read('src/RecoveryGuide.tsx');assert.match(guide,/if\(!isWatching\|\|demo\)return/);assert.match(guide,/simulatedLink/);assert.match(guide,/RecoveryIllustration/);
 assert.match(read('src/main.tsx'),/가상 펌웨어 준비 진행률/);
});

test('설치 확인은 제품 버전 대신 검증된 매니페스트 빌드 ID를 ROM API와 대조한다',()=>{
 const engine=read('engine/src/boot.rs'),firmware=read('engine/src/firmware.rs'),boot=read('src-tauri/src/boot.rs'),network=read('src-tauri/src/network.rs');
 assert.match(engine,/192\.168\.1\.1\/cgi-bin\/smartsafehub-install-status/);assert.match(engine,/info.schema != 2/);
 assert.match(firmware,/build_id: m.build_id.clone\(\)/);assert.match(boot,/expected_build_id:info.build_id.clone\(\)/);
 assert.match(boot,/observe\(&request.model,&info.build_id,/);assert.match(boot,/&report.expected_build_id/);assert.match(boot,/identity\(first,model,build\)/);assert.match(network,/with_boot_source/);
});

test('diagnostic export uses the native Downloads directory and shows only the filename',()=>{
 const native=read('src-tauri/src/diagnostics.rs'),app=read('src/main.tsx');
 assert.match(native,/app\.path\(\)\.download_dir\(\)/);
 assert.match(native,/let path=dir\.join\(&filename\)/);
 assert.match(native,/Ok\(filename\)/);
 assert.doesNotMatch(native,/to_string_lossy|app_data_dir\(\)/);
 assert.match(app,/다운로드 폴더에 저장했습니다: \$\{filename\}/);
 assert.match(app,/a\.download=`smartsafehub-diagnostics-\$\{Date\.now\(\)\}\.json`/);
 assert.match(app,/진단 정보 다운로드<\/button>/);
 assert.match(app,/다운로드 폴더의 접근 권한을 확인/);
});

test('AX3000SM storage evidence cannot be bypassed by manual confirmation',()=>{
 const net={pending:false};const report={expectedModel:'iptime-ax3000sm',expectedVersion:'1',identity:'match',networkRestored:true,observation:'shell_ready'};
 for(const storage of [undefined,'unknown','initializing','volatile','invalid','factory_pending']){
  const bad={...report,storage};assert.equal(canConfirmInstallation(bad,net,report.expectedModel,'1',true),false);
  assert.ok(installationProgress({acknowledged:1,total:1},{stage:'checking',remaining:0},'acked',bad,net).percent<100);
 }
 assert.equal(canConfirmInstallation({...report,storage:'persistent'},net,'','',false),true);
});

test('장비 식별 실패는 저장공간 오류와 분리하고 MAC 수동 우회를 제공하지 않는다',()=>{
 const net={pending:false,elevated:true,supported:true};
 const report={expectedModel:'iptime-ax3000sm',identity:'unavailable',storage:'unknown',networkRestored:true,observation:'no_http',routeCheck:'boot_route_peer_mismatch'};
 assert.equal(installationProgress({acknowledged:100,total:100},{stage:'checking',remaining:0},'acked',report,net).label,'공유기 모델 및 펌웨어 확인 필요');
 assert.equal(canConfirmInstallation(report,net,'iptime-ax3000sm','',true),false);
 assert.doesNotMatch(read('src-tauri/src/main.rs'),/boot_recheck_local_peer/);
 assert.match(read('src/main.tsx'),/overlayMetadata==='stale'/);
});

test('support details go to the diagnostic file with an email address, without MAC addresses',()=>{
 let notes=addNote([],'  첫\n오류 ',1.7);assert.deepEqual(notes,[{elapsedMs:1,text:'첫 오류'}]);
 assert.equal(addNote(notes,'첫 오류',5),notes);assert.equal(addNote(notes,{message:'x'},5),notes);assert.equal(addNote(notes,'',5),notes);
 assert.equal([...addNote([],'가'.repeat(900),1)[0].text].length,400);
 for(let i=0;i<40;i++)notes=addNote(notes,'e'+i,i);assert.equal(notes.length,20);
 const summary=installedSummary({expectedVersion:'1.1.0',expectedBuildId:'b1',actualBuildId:'<b>x y</b>',expectedSha256:'ab',storage:'persistent',peerMac:'aa:bb:cc:dd:ee:01',recoveryMac:'aa:bb:cc:dd:ee:02'});
 assert.deepEqual(summary,{expectedVersion:'1.1.0',expectedBuildId:'b1',actualBuildId:null,expectedSha256:'ab',storage:'persistent',sameMac:false});
 const app=read('src/main.tsx'),problem=read('src/Problem.tsx'),plain=read('src/plain.ts');
 assert.match(plain,/진단 정보 다운로드’로 저장한 파일을 \$\{SUPPORT_EMAIL\}/);assert.match(problem,/supportGuide/);
 assert.match(app,/native&&!demo&&notes\.current\.length/);assert.match(app,/state\.step>0\|\|netError\|\|firmwareError/);
 assert.doesNotMatch(app,/notes=.*password/);
});
