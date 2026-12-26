import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {idleGuide,startGuide,manualGuide,tickGuide,observeLink,selectedLink,WAIT_MS,HOLD_MS,BUFFER_MS} from '../src/recovery-guide.ts';
import {addDiagnostic} from '../src/diagnostics.ts';
import {demoAdapters} from '../src/model.ts';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const selected=demoAdapters[0];

test('선택한 유선 어댑터만 확인하고 어댑터 분리 및 조회 실패를 전원 차단으로 오인하지 않는다',()=>{
 assert.equal(selectedLink(selected,[selected]),'up');
 for(const status of ['Down','Disconnected'])assert.equal(selectedLink(selected,[{...selected,status}]),'down');
 for(const status of ['Disabled','Unknown','Not Present'])assert.equal(selectedLink(selected,[{...selected,status}]),'unknown');
 for(const other of [[],[{...selected,index:2,status:'Down'}],[{...selected,guid:'changed',status:'Down'}],[{...selected,mac:'02-22-33-44-55-66',status:'Down'}]])assert.equal(selectedLink(selected,other),'unknown');
});
test('연결 해제 후 재연결이 안정적으로 관측되어야 카운트다운을 시작한다',()=>{
 let s=startGuide(0);
 s=observeLink(s,'up',500);assert.equal(s.phase,'wait-off');
 s=observeLink(s,'down',1000);s=observeLink(s,'down',1999);assert.equal(s.phase,'wait-off');
 s=observeLink(s,'down',2000);assert.equal(s.phase,'wait-on');
 s=observeLink(s,'up',2500);s=observeLink(s,'up',2999);assert.equal(s.phase,'wait-on');
 s=observeLink(s,'up',3000);assert.equal(s.phase,'buffer');assert.equal(s.since,3000);assert.equal(s.remaining,10);
 assert.equal(tickGuide(s,4999).phase,'buffer');
 const counting=tickGuide(s,5000);assert.equal(counting.phase,'countdown');assert.equal(counting.since,5000);assert.equal(counting.remaining,10);
 assert.equal(tickGuide(counting,14999).phase,'countdown');assert.equal(tickGuide(counting,15000).phase,'done');
});
test('링크 흔들림과 조회 오류는 연속 관측 시간을 초기화한다',()=>{
 let s=startGuide(0);s=observeLink(s,'down',10);s=observeLink(s,'unknown',1000);s=observeLink(s,'down',1010);s=observeLink(s,'down',2009);assert.equal(s.phase,'wait-off');
 s=observeLink(s,'down',2010);s=observeLink(s,'up',2300);s=observeLink(s,'down',2600);s=observeLink(s,'up',2700);s=observeLink(s,'up',3199);assert.equal(s.phase,'wait-on');s=observeLink(s,'up',3200);assert.equal(s.phase,'buffer');
});
test('10초가 완전히 경과하기 전 완료되지 않고 지연된 타이머도 단조 시각으로 계산한다',()=>{
 const buffer=manualGuide(100);
 assert.equal(BUFFER_MS,2000);assert.equal(HOLD_MS,10000);
 assert.equal(tickGuide(buffer,100),buffer);
 assert.equal(tickGuide(buffer,100+BUFFER_MS-1),buffer);
 const start=100+BUFFER_MS,s=tickGuide(buffer,start);
 assert.equal(s.phase,'countdown');assert.equal(s.remaining,10);
 assert.equal(tickGuide(s,start+999).remaining,10);
 assert.equal(tickGuide(s,start+1000).remaining,9);
 assert.equal(tickGuide(s,start+HOLD_MS-1).phase,'countdown');
 assert.equal(tickGuide(s,start+HOLD_MS-1).remaining,1);
 const done=tickGuide(s,start+HOLD_MS);assert.equal(done.phase,'done');assert.equal(done.remaining,0);assert.equal(tickGuide(done,30000),done);
 assert.equal(tickGuide(s,30000).phase,'done');
});
test('두 감지 단계는 각각 시간 초과되고 수동 시작이나 재시작으로 복구할 수 있다',()=>{
 let s=startGuide(100);assert.equal(tickGuide(s,100+WAIT_MS-1).phase,'wait-off');assert.equal(tickGuide(s,100+WAIT_MS).phase,'timeout');
 s=observeLink(s,'down',1000);s=observeLink(s,'down',2000);assert.equal(s.phase,'wait-on');assert.equal(tickGuide(s,2000+WAIT_MS).phase,'timeout');
 assert.equal(observeLink(s,'up',2000+WAIT_MS).phase,'timeout');
 assert.equal(manualGuide(80000).phase,'buffer');assert.equal(startGuide(80000).phase,'wait-off');assert.equal(tickGuide(idleGuide(),999999).phase,'idle');
});
test('완료 알림과 LED 확인을 분리하고 검색 및 전송은 사용자 확인 이후에만 허용한다',()=>{
 const ui=read('src/RecoveryGuide.tsx'),app=read('src/main.tsx');
 assert.match(ui,/if\(guide.phase!=='done'\|\|played.current\)return/);
 assert.match(ui,/played.current=true/);assert.match(ui,/ctx.resume\(\)/);
 assert.match(ui,/guide.phase==='done'&&<label/);
 assert.match(ui,/if\(!disposed&&id===generation.current&&watching\(current.current\)\)/);
 assert.match(ui,/return \(\)=>\{disposed=true;/);
 assert.match(app,/function confirmGuide\(ready:boolean\)\{if\(ready\)record\('reset_led_confirmed'\);probeStarted.current=false;setProbeState\('idle'\);setGuideReady\(ready\);setPeer\(''\);setFlashConfirmed\(false\);setStockDirectBoot\(false\);\}/);
 assert.doesNotMatch(ui,/recovery_transfer|recovery_probe|network_apply|network_restore/);
});
test('복구 안내는 임시 IP 적용 후 busy 해제 시 자동 시작하고 다시 시작 버튼은 즉시 새 감지를 시작한다',()=>{
 const ui=read('src/RecoveryGuide.tsx'),app=read('src/main.tsx');
 assert.match(ui,/useEffect\(\(\)=>\{\s*if\(!busy&&current\.current\.phase==='idle'\)begin\(false,false\);\s*\},\[busy\]\)/);
 assert.doesNotMatch(ui,/자동 감지 시작<\/button>/);
 assert.match(ui,/onClick=\{\(\)=>begin\(false\)\}>안내 다시 시작/);
 assert.match(ui,/onReady\(false\);played\.current=false;generation\.current\+\+;setLink\('unknown'\);/);
 assert.match(app,/active&&net\?\.pending&&selectedAdapter&&<RecoveryGuide/);
 assert.match(app,/demo\?<RecoveryGuide/);
 const expired=tickGuide(startGuide(100),100+WAIT_MS);
 assert.equal(expired.phase,'timeout');
 const restarted=startGuide(100+WAIT_MS+1);
 assert.equal(restarted.phase,'wait-off');assert.equal(restarted.stableSince,null);assert.equal(restarted.remaining,10);
});
test('알림음은 기존 사용자 클릭에서 준비하며 자동 감지 자체는 오디오 권한에 의존하지 않는다',()=>{
 const ui=read('src/RecoveryGuide.tsx'),app=read('src/main.tsx');
 assert.match(app,/if\(action==='apply'\)primeRecoveryAudio\(\);\s*record/);
 assert.match(app,/if\(state.step===2&&\(demo\|\|autoApply\)\)primeRecoveryAudio\(\)/);
 assert.match(app,/ctx\.resume\(\)\.catch\(\(\)=>\{\}\)/);
 assert.equal((app.match(/<RecoveryGuide audio=\{recoveryAudio\}/g)||[]).length,2);
 assert.match(ui,/if\(gesture\)unlockSound\(\);\s*update\(manual\?manualGuide\(performance\.now\(\)\):startGuide\(performance\.now\(\)\)\)/);
 assert.match(ui,/if\(!ctx\|\|ctx.state!=='running'\)\{setSoundFailed\(true\);return;\}/);
});


test('준비 단계의 타이머가 지연되어도 실제 10초 카운트다운을 단축하지 않는다',()=>{
 const buffer=manualGuide(100);
 const delayed=tickGuide(buffer,20000);
 assert.equal(delayed.phase,'countdown');assert.equal(delayed.remaining,10);assert.equal(delayed.since,20000);
 assert.equal(tickGuide(delayed,29999).phase,'countdown');
 assert.equal(tickGuide(delayed,30000).phase,'done');
});
test('준비 또는 카운트다운 도중 재시작하면 이전 시간과 완료 상태를 재사용하지 않는다',()=>{
 for(const g of [manualGuide(100),tickGuide(manualGuide(100),2100)]){
  const restarted=startGuide(g.since+1000);
  assert.equal(restarted.phase,'wait-off');assert.equal(restarted.remaining,10);assert.equal(restarted.stableSince,null);
  assert.equal(tickGuide(restarted,g.since+12000).phase,'wait-off');
 }
});
test('준비 중에는 버튼 유지 안내를 표시하고 LED 확인과 완료 알림을 허용하지 않는다',()=>{
 const ui=read('src/RecoveryGuide.tsx');
 assert.match(ui,/isRunning=isWatching\|\|guide.phase==='buffer'\|\|guide.phase==='countdown'/);
 assert.match(ui,/guide.phase==='buffer'&&<div[^>]*role="status"[^>]*>.*아직 버튼을 놓지 마세요/);
 assert.match(ui,/guide.phase!=='buffer'&&guide.phase!=='countdown'&&guide.phase!=='done'&&<button/);
 assert.match(ui,/guide.phase==='done'&&<label/);
 assert.match(ui,/if\(guide.phase!=='done'\|\|played.current\)return/);
 assert.deepEqual(addDiagnostic([],'reset_buffer',100),[{code:'reset_buffer',elapsedMs:100}]);
 assert.match(read('src-tauri/src/diagnostics.rs'),/ResetWaitOn,ResetBuffer,ResetCountdown/);
});

test('자동 및 수동 카운트다운은 2초 준비 시간과 10초 유지 시간을 지킨다',()=>{
 const g=manualGuide(0);
 assert.equal(tickGuide(g,1999).phase,'buffer');
 const counting=tickGuide(g,2000);
 assert.equal(counting.remaining,10);
 assert.equal(tickGuide(counting,11999).phase,'countdown');
 assert.equal(tickGuide(counting,12000).phase,'done');
 const ui=read('src/RecoveryGuide.tsx');
 assert.equal((ui.match(/2초 후 10초 카운트다운/g)||[]).length,2);
 assert.doesNotMatch(ui,/1초 후 10초 카운트다운/);
});


test('Windows recovery guide polls the exact NIC through a native read-only API',()=>{
 const ui=read('src/RecoveryGuide.tsx'),app=read('src/main.tsx'),native=read('src-tauri/src/platform.rs'),main=read('src-tauri/src/main.rs');
 assert.match(ui,/windows\?await invoke<Link>\('recovery_link',\{index:adapter.index,guid:adapter.guid,mac:adapter.mac\}\):selectedLink/);
 assert.match(app,/windows=\{platform==='windows'\}/);
 assert.match(main,/spawn_blocking\(move \|\| platform::recovery_link\(index,&guid,&mac\)\)/);
 assert.match(native,/GetIfEntry2\(&mut row\)/);
 assert.match(native,/!actual_guid.eq_ignore_ascii_case\(guid\)/);
 assert.match(native,/!actual_mac.eq_ignore_ascii_case\(mac\)/);
 assert.match(native,/\(1,2\|7,2\)=>"down"/);
 assert.match(native,/row.PhysicalAddressLength!=6/);
 assert.match(ui,/const POLL_MS=500/);
 assert.equal(BUFFER_MS,2000);assert.equal(HOLD_MS,10000);
});

test('the required LED confirmation comes before restarting the guide',()=>{
 const ui=read('src/RecoveryGuide.tsx');
 assert.ok(ui.indexOf("{guide.phase==='done'&&<label")<ui.indexOf('<div class="guide-actions">'));
});
