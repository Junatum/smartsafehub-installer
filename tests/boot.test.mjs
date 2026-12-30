import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {canConfirmInstallation} from '../src/model.ts';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const report={expectedVersion:'1.0.0',expectedModel:'iptime-a3004t',expectedSha256:'a'.repeat(64),peerMac:'02-22-33-44-55-66',networkRestored:true,observation:'shell_ready',detail:''};
const net={pending:false,elevated:true,supported:true};
test('final ACK and web shell cannot alone complete installation',()=>{
 assert.equal(canConfirmInstallation(report,net,'iptime-a3004t','1.0.0',true),true);
 assert.equal(canConfirmInstallation(report,net,'iptime-a3004t','1.0.0',false),false);
 assert.equal(canConfirmInstallation(report,net,'iptime-ax3000sm','1.0.0',true),false);
 assert.equal(canConfirmInstallation(report,net,'iptime-a3004t','1.0.1',true),false);
 assert.equal(canConfirmInstallation(report,{...net,pending:true},'iptime-a3004t','1.0.0',true),false);
 assert.equal(canConfirmInstallation(report,null,'iptime-a3004t','1.0.0',true),false);
 assert.equal(canConfirmInstallation(null,net,'iptime-a3004t','1.0.0',true),false);
 // Supported models need the exact build and storage evidence, not only a manual confirmation.
 for(const model of ['iptime-ax3000sm','iptime-ax3000q','iptime-ax3000se'])assert.equal(canConfirmInstallation({...report,expectedModel:model},net,model,'1.0.0',true),false);
});
test('post-ACK processing stays inside network operation and verifies before restoring on AX3000SM macOS',()=>{
 const m=read('src-tauri/src/main.rs'), b=read('src-tauri/src/boot.rs'), n=read('src-tauri/src/network.rs');
 assert.ok(m.indexOf('network::with_recovery')<m.indexOf('boot::complete(session'));
 assert.ok(m.indexOf('if let Err(e) = transfer_result')<m.indexOf('boot::complete(session'));
 assert.ok(m.indexOf('boot::settle("failure_settling"')<m.indexOf('return Err(format!("TFTP'));
 assert.ok(n.indexOf('check_session(req)?',n.indexOf('pub fn with_recovery'))<n.indexOf('finish_recovery(||',n.indexOf('pub fn with_recovery')));
 assert.ok(b.indexOf('boot::SETTLE')<b.indexOf('session.restore()'));
 assert.ok(b.indexOf('session.prepare_boot_access()')<b.indexOf('session.boot_route()'));
 assert.ok(b.indexOf('session.boot_route()')<b.indexOf('progress("restoring_verified"'));
 assert.match(b,/if !temporary \{[\s\S]*?session\.restore\(\)/);
 assert.match(b,/last.source==current.source/);assert.match(b,/if source\(\)\?!=first/);assert.match(n,/OPERATION\.try_lock\(\)/);
});
test('postboot HTTP observation uses fixed bounded local URL; no redirect or proxy',()=>{
 const b=read('engine/src/boot.rs');
 assert.match(b,/192\.168\.1\.1\/cgi-bin\/luci\//);assert.match(b,/no_proxy\(\)\.redirect\(Policy::none\(\)\)/);
 assert.match(b,/local_address/);assert.match(b,/MAX_HTML as u64 \+ 1/);assert.match(b,/smartsafehub-entry-root/);
 assert.match(b,/luci-static\/smartsafehub\/app\.js/);assert.doesNotMatch(b,/danger_accept_invalid_certs/);
 const n=read('src-tauri/src/network.rs');assert.match(n,/recovery_peer_matches\(&s, expected_mac\)/);
 const p=read('src-tauri/src/windows/network.ps1');const part=p.slice(p.indexOf('function Boot-Candidate'),p.indexOf('try {\n    [IO.Directory]'));
 assert.match(part,/Find-NetRoute/);assert.match(part,/Check-Overlap/);assert.match(part,/\$subnet\.0\/24/);assert.match(part,/if \(\$stock\) \{ '192\.168\.0' \} else \{ '192\.168\.1' \}/);
 assert.doesNotMatch(part,/Set-Address|Add-TestAddress|New-NetIPAddress|Write-Journal/);
});
test('default build includes transfer without a separate feature or workflow',()=>{
 for(const file of ['src-tauri/Cargo.toml','src-tauri/src/main.rs','engine/src/recovery.rs','src/main.tsx','src/model.ts','.github/workflows/ci.yml','package.json']){
  assert.doesNotMatch(read(file),/lab-transfer|labTransfer|lab_transfer|IPTIME-LAB/,file);
 }
 assert.match(read('src-tauri/src/main.rs'),/recovery::transfer\(&request.model,image,progress,&mut stats,&mut setup\)/);
});
test('웹 확인은 고정된 두 경로만 사용하고 재확인은 펌웨어와 네트워크 설정을 변경하지 않는다',()=>{
 const engine=read('engine/src/boot.rs'), boot=read('src-tauri/src/boot.rs'), main=read('src-tauri/src/main.rs');
 assert.match(engine,/probe_url\(&client, SHELL_URL\)/);assert.match(engine,/probe_url\(&client, URL\)/);
 assert.match(engine,/Policy::none\(\)/);
 const retry=boot.slice(boot.indexOf('fn recheck_context('),boot.indexOf('pub fn stage_two_report('));
 assert.match(retry,/network::with_boot_source/);assert.match(retry,/for attempt in 0\.\.2/);assert.match(retry,/observe\(/);
 assert.doesNotMatch(retry,/session\.restore|network::apply|recovery::transfer|firmware::/);
 assert.match(main,/async fn boot_recheck\(\)/);
 assert.match(boot,/remember\(request,mac,&report,local_factory\);\s*report/);
});
test('자동 웹 확인 실패 후 재확인 안내와 최종 WAN 연결 안내가 표시된다',()=>{
 const ui=read('src/main.tsx');
 assert.match(ui,/invoke<BootReport>\('boot_recheck'\)/);
 assert.match(ui,/net\?\.pending!==false\|\|transferState!=='acked'/);
 assert.match(ui,/onClick=\{\(\)=>void recheckWebsite\(\)\}>다시 확인/);
 const finish=ui.slice(ui.indexOf('{state.step===5&&'),ui.indexOf('</main>'));
 assert.match(finish,/WAN\(인터넷\) 포트/);assert.match(finish,/LAN 포트에 그대로/);
 assert.match(finish,/인터넷 연결을 직접 확인/);
});

test('router website shortcut is available after ACK and restoration on both real result screens',async()=>{
 const {canOpenRouterWebsite,initial}=await import('../src/model.ts');
 const action={native:true,demo:false,busy:false,firmwareBusy:false,networkBlocked:false};
 for(const step of [4,5]){
  const s={...initial(),step,device:report.expectedModel};
  for(const observation of ['shell_ready','no_route','no_http','redirect','other_page','restore_failed']){
   const r={...report,observation};
   assert.equal(canOpenRouterWebsite(s,r,net,action,'acked'),true);
   for(const patch of [{native:false},{demo:true},{busy:true},{firmwareBusy:true},{networkBlocked:true}])assert.equal(canOpenRouterWebsite(s,r,net,{...action,...patch},'acked'),false);
   for(const transfer of ['idle','sending','failed'])assert.equal(canOpenRouterWebsite(s,r,net,action,transfer),false);
   assert.equal(canOpenRouterWebsite(s,r,{...net,pending:true},action,'acked'),false);
   assert.equal(canOpenRouterWebsite(s,r,null,action,'acked'),false);
   assert.equal(canOpenRouterWebsite(s,null,net,action,'acked'),false);
   assert.equal(canOpenRouterWebsite({...s,device:'other'},r,net,action,'acked'),false);
  }
 }
 for(const step of [0,1,2,3])assert.equal(canOpenRouterWebsite({...initial(),step,device:report.expectedModel},report,net,action,'acked'),false);
 const ui=read('src/main.tsx');
 assert.equal((ui.match(/disabled=\{!websiteOpenReady\} onClick=\{\(\)=>void openRouterWebsite\(\)\}/g)||[]).length,2);
 assert.match(ui,/async function openRouterWebsite\(\)\{\s*if\(stock\|\|!canOpenRouterWebsite/);
 assert.match(ui,/await invoke\('boot_open'\)/);
 const finish=ui.slice(ui.indexOf('{state.step===5&&'),ui.indexOf('</main>'));
 assert.match(finish,/finish-actions/);assert.match(finish,/기본 브라우저에서 열립니다/);
});

test('manual browser navigation preserves strict automatic verification and fixed native URL',()=>{
 const boot=read('src-tauri/src/boot.rs'), n=read('src-tauri/src/network.rs'), main=read('src-tauri/src/main.rs');
 const open=boot.slice(boot.indexOf('pub fn open()'),boot.indexOf('#[cfg(test)]'));
 assert.match(open,/matches!\(context.report.observation,"shell_ready"\|"identity_ready"\)[\s\S]*network::check_boot_target\(&context.request,&context.report.peer_mac\)\?[\s\S]*network::check_manual_browser_target\(&context.request\)\?/);
 assert.match(open,/if !safe/);assert.equal((open.match(/\.arg\(boot::URL\)/g)||[]).length,2);
 assert.doesNotMatch(open,/remember\(|report\.identity\s*=|network::apply|recovery::transfer|firmware::/);
 assert.match(main,/async fn boot_open\(\)/);
 const guard=n.slice(n.indexOf('pub fn check_manual_browser_target'),n.indexOf('fn stock_route('));
 assert.match(guard,/OPERATION.try_lock\(\)/);assert.match(guard,/CLOSING.load/);assert.match(guard,/backend\("boot",Some\(req\)\)/);assert.match(guard,/!s.pending && s.supported && s.elevated && s.peer_mac.is_some\(\)/);
 assert.match(guard,/s.boot_source/);assert.doesNotMatch(guard,/network::apply|recovery::transfer|installer_engine::boot::probe/);
});


test('initial online setup guidance is limited to real SmartSafeHub installation completion',()=>{
 const ui=read('src/main.tsx');
 const start=ui.indexOf('{state.step===5&&!stock&&');
 assert.ok(start>=0);
 const finish=ui.slice(start,ui.indexOf('</main>',start));
 const real=finish.slice(finish.indexOf('<h1>설치 확인 완료'));
 for(const text of ['WAN 연결 후 인터넷과 시간 설정','몇 분간 기다리세요','업데이트와','SafeShield 보호 상태','인터넷이 연결되어도','차단 목록 설치가 실패','재설치하지 말고','오류가 계속되면 공유기 웹사이트의 진단 기능']){
  assert.ok(real.includes(text),text);
  assert.equal(ui.split(text).length,2,text);
 }
 assert.ok(finish.indexOf('미리보기를 완료했습니다')<finish.indexOf('<h1>설치 확인 완료'));
 assert.doesNotMatch(real,/invoke\(|setTimeout\(|setInterval\(/);
 const mock=read('tests/layout-qa.py');
 const guide=real.slice(real.indexOf('<div class="info finish-next"><strong>인터넷 연결 및 초기 설정'),real.indexOf('<div class="website-actions finish-actions">')).replace(/}$/,'');
 assert.match(real,/localFactory\?<div class="info finish-next"><strong>시험 펌웨어 검증/);
 assert.ok(mock.includes(guide),'layout fixture mirrors actual guidance');
});
