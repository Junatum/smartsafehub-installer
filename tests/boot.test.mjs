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
 assert.ok(m.indexOf('}).map_err(|e| format!("TFTP')<m.indexOf('boot::complete(session'));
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
test('lab workflow explicitly gated and not the normal build',()=>{
 const lab=read('.github/workflows/lab.yml'),ci=read('.github/workflows/ci.yml');
 assert.match(lab,/workflow_dispatch:/);assert.match(lab,/inputs\.confirmation == 'IPTIME-LAB'/);
 assert.match(lab,/--features lab-transfer/);assert.match(lab,/name: ipTIME AX3000SM\/SE lab build \(NOT FOR DISTRIBUTION\)/);
 assert.doesNotMatch(lab,/\n  push:|\n  pull_request:/);assert.doesNotMatch(ci,/build:windows.*lab-transfer/);
});
