import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {needsAutomaticAddress,plainError,JARGON} from '../src/plain.ts';
import {diagnosticCodes} from '../src/diagnostics.ts';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const app=read('src/main.tsx');
test('the button appears only for wired settings that it can change',()=>{
 for(const e of ['[Q_DHCP] x','[win_network_baseline] x','[win_network_baseline_dhcp_mode] x','[win_network_baseline_saved_address] x','[win_network_baseline_static_route] x','IPv4 설정 또는 DHCP Client ID를 안전하게 복원할 수 없습니다.']){
  assert.equal(needsAutomaticAddress(e),true,e);assert.match(plainError(e),/‘자동으로 바꾸기’/);assert.doesNotMatch(plainError(e),JARGON);
 }
 for(const e of ['','[win_network_baseline_interface_count] x','[win_network_boot_address] x','[win_network_pending] x','[win_network_config_changed] x','[win_network_dhcp] x','[Q_UNKNOWN] x',
  '기존 DHCP 주소 또는 추가 IPv4 주소를 안전하게 보존할 수 없습니다.','삭제 결과 수신 후 네트워크 확인: [win_network_baseline] x',null,{message:'[Q_DHCP]'}])
  assert.equal(needsAutomaticAddress(e),false,String(e));
 assert.match(app,/const addressIssue=native&&!demo&&state\.step===3&&\(platform==='windows'\|\|platform==='macos'\)&&net\?\.pending===false&&!active/);
});
test('the PC setting changes only after a click and a native confirmation',()=>{
 assert.equal((app.match(/'network_use_dhcp'/g)||[]).length,1);assert.equal((app.match(/changeToAutomaticAddress\(\)/g)||[]).length,2);
 const body=app.slice(app.indexOf('async function changeToAutomaticAddress('),app.indexOf('const [bootReport,setBootReport]'));
 assert.match(body,/if\(!result\)record\('address_auto_cancelled'\)/);
 assert.doesNotMatch(body,/recovery_transfer|stock_prepare_|q_action|runQ|runAutoRestore|prepareStockRecovery/);
 const main=read('src-tauri/src/main.rs'),command=main.slice(main.indexOf('async fn network_use_dhcp'),main.indexOf('async fn firmware_prepare'));
 assert.ok(command.indexOf('blocking_show')<command.indexOf('network::use_dhcp'));assert.match(command,/return Ok\(None\)/);
 assert.match(command,/되돌리지 않습니다/);
 for(const code of ['win_network_dhcp','address_auto_start','address_auto_done','address_auto_cancelled','address_auto_failed'])assert.ok(diagnosticCodes.includes(code));
});
test('a failed change explains the manual setting',()=>{
 for(const e of ['[win_network_dhcp] 유선 연결의 자동 설정 변경을 확인하지 못했습니다.','유선 연결의 자동 설정 변경을 확인하지 못했습니다.'])assert.match(plainError(e),/자동으로 받도록\(DHCP\) 직접 바꾼 뒤/);
});
test('Windows removes only manual addresses and the manual default gateway of the selected adapter',()=>{
 const ps=read('src-tauri/src/windows/network.ps1'),clear=ps.slice(ps.indexOf('function Clear-Manual'),ps.indexOf('function Use-Dhcp'));
 assert.equal((clear.match(/InterfaceIndex -eq \$i/g)||[]).length,2);
 assert.match(clear,/-eq 'Manual'/);assert.match(clear,/destination -eq '0\.0\.0\.0\/0'/);assert.match(clear,/!\$r\.leasedDefault/);
 // The script is one command-line argument; Windows allows 32,767 characters in total.
 const script=(read('src-tauri/src/windows/adapters.ps1')+'\n'+ps).split('\n').filter(l=>!l.trimStart().startsWith('#')).join('\n');
 assert.ok(script.length+(script.match(/"/g)||[]).length<32000,String(script.length));
});
test('the first network check is shown as progress, and only a failure offers a button',()=>{
 assert.match(app,/const checkingNetwork=net===null&&readingNetwork&&!netError;/);
 // Progress is tied to a running check, so an unknown state always keeps the button.
 assert.match(app,/setReadingNetwork\(true\);try\{.*finally\{setReadingNetwork\(false\);\}/);
 assert.match(app,/checkingNetwork&&<div class="working network-checking" role="status">.*확인하고 있습니다…/);
 assert.match(app,/!checkingNetwork&&\(net===null\|\|[\s\S]*?net===null&&<div.*확인하지 못했습니다.*다시 확인/);
 assert.doesNotMatch(app,/>상태 확인</);
});
