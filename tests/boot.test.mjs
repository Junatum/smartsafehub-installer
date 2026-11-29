import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {canConfirmInstallation} from '../src/model.ts';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const report={expectedVersion:'1.0.0',expectedModel:'iptime-ax3000se',expectedSha256:'a'.repeat(64),peerMac:'02-22-33-44-55-66',networkRestored:true,observation:'shell_ready',detail:''};
const net={pending:false,elevated:true,supported:true};
test('final ACK and web shell cannot alone complete installation',()=>{
 assert.equal(canConfirmInstallation(report,net,'iptime-ax3000se','1.0.0',true),true);
 assert.equal(canConfirmInstallation(report,net,'iptime-ax3000se','1.0.0',false),false);
 assert.equal(canConfirmInstallation(report,net,'iptime-ax3000sm','1.0.0',true),false);
 assert.equal(canConfirmInstallation(report,net,'iptime-ax3000se','1.0.1',true),false);
 assert.equal(canConfirmInstallation(report,{...net,pending:true},'iptime-ax3000se','1.0.0',true),false);
 assert.equal(canConfirmInstallation(report,null,'iptime-ax3000se','1.0.0',true),false);
 assert.equal(canConfirmInstallation(null,net,'iptime-ax3000se','1.0.0',true),false);
});
test('post-ACK processing stays inside network operation and restores before probing',()=>{
 const m=read('src-tauri/src/main.rs'), b=read('src-tauri/src/boot.rs'), n=read('src-tauri/src/network.rs');
 assert.ok(m.indexOf('network::with_recovery')<m.indexOf('boot::complete(session'));
 assert.ok(m.indexOf('if let Err(e) = transfer_result')<m.indexOf('boot::complete(session'));
 assert.ok(m.indexOf('boot::settle("failure_settling"')<m.indexOf('return Err(format!("TFTP'));
 assert.ok(n.indexOf('check_session(req)?',n.indexOf('pub fn with_recovery'))<n.indexOf('failure_restore_message(error, || session.restore())'));
 assert.ok(b.indexOf('boot::SETTLE')<b.indexOf('session.restore()'));
 assert.ok(b.indexOf('session.restore()')<b.indexOf('session.boot_source(mac)'));
 assert.match(b,/consecutive>=2/);assert.match(b,/s==source/);assert.match(n,/OPERATION\.try_lock\(\)/);
});
test('postboot HTTP observation uses fixed bounded local URL; no redirect or proxy',()=>{
 const b=read('engine/src/boot.rs');
 assert.match(b,/192\.168\.1\.1\/cgi-bin\/luci\//);assert.match(b,/no_proxy\(\)\.redirect\(Policy::none\(\)\)/);
 assert.match(b,/local_address/);assert.match(b,/MAX_HTML as u64 \+ 1/);assert.match(b,/smartsafehub-entry-root/);
 assert.match(b,/luci-static\/smartsafehub\/app\.js/);assert.doesNotMatch(b,/danger_accept_invalid_certs/);
 const n=read('src-tauri/src/network.rs');assert.match(n,/eq_ignore_ascii_case\(expected_mac\)/);
 const p=read('src-tauri/src/windows/network.ps1');const part=p.slice(p.indexOf('function Boot-Candidate'),p.indexOf('try {\n    [IO.Directory]'));
 assert.match(part,/Find-NetRoute/);assert.match(part,/Check-Overlap/);assert.match(part,/192\.168\.1\.0\/24/);
 assert.doesNotMatch(part,/Set-Address|Add-TestAddress|New-NetIPAddress|Write-Journal/);
});
test('default build includes transfer without a separate feature or workflow',()=>{
 for(const file of ['src-tauri/Cargo.toml','src-tauri/src/main.rs','engine/src/recovery.rs','src/main.tsx','src/model.ts','.github/workflows/ci.yml','package.json']){
  assert.doesNotMatch(read(file),/lab-transfer|labTransfer|lab_transfer|IPTIME-LAB/,file);
 }
 assert.match(read('src-tauri/src/main.rs'),/recovery::transfer\(&request.model,&image,\|acknowledged\|/);
});
test('웹 확인은 고정된 두 경로만 사용하고 재확인은 펌웨어와 네트워크 설정을 변경하지 않는다',()=>{
 const engine=read('engine/src/boot.rs'), boot=read('src-tauri/src/boot.rs'), main=read('src-tauri/src/main.rs');
 assert.match(engine,/probe_url\(&client, SHELL_URL\)/);assert.match(engine,/probe_url\(&client, URL\)/);
 assert.match(engine,/Policy::none\(\)/);
 const retry=boot.slice(boot.indexOf('pub fn recheck()'),boot.indexOf('pub fn open()'));
 assert.equal((retry.match(/network::check_boot_target\(/g)||[]).length,2);
 assert.match(retry,/report.observation="shell_ready"/);
 assert.doesNotMatch(retry,/session\.restore|network::apply|recovery::transfer|firmware::/);
 assert.match(main,/async fn boot_recheck\(\)/);
 assert.match(boot,/remember\(request,mac,&report\);\s*report/);
});
test('자동 웹 확인 실패 후 재확인 안내와 최종 WAN 연결 안내가 표시된다',()=>{
 const ui=read('src/main.tsx');
 assert.match(ui,/invoke<BootReport>\('boot_recheck'\)/);
 assert.match(ui,/net\?\.pending!==false\|\|transferState!=='acked'/);
 assert.match(ui,/웹사이트 다시 확인/);
 const finish=ui.slice(ui.indexOf('{state.step===5&&'),ui.indexOf('</main>'));
 assert.match(finish,/WAN\(인터넷\) 포트/);assert.match(finish,/LAN 포트에 그대로/);
 assert.match(finish,/WAN 연결 및 인터넷 작동 여부는 직접 확인/);
});
