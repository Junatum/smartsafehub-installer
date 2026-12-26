import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const shell=fileURLToPath(new URL('../src-tauri/src/recovery/prepare.sh',import.meta.url));
test('guide distinguishes LAN1 and WPS from U-Boot RESET, offers a non-blocking manual path',()=>{
 const guide=read('src/FailsafeGuide.tsx');
 for(const text of ['LAN1','WPS를 짧게 한 번','RESET은 다음 단계에서','이미 빠르게 깜빡여요','준비됐는지 확인 (삭제 없음)','준비가 끝났다는 뜻은 아닙니다'])assert.ok(guide.includes(text),text);
 assert.match(guide,/disabled=\{!isolated\|\|busy\|\|blocked\} onClick=\{\(\)=>\{generation.current\+\+;setHint\('manual'\);verify\(isolated\)/);
 assert.doesNotMatch(guide,/stock_prepare_recovery|recovery_transfer|network_apply/);
});
test('read-only IPC restores temporary networking and cannot create a destructive receipt',()=>{
 const main=read('src-tauri/src/main.rs');const body=main.slice(main.indexOf('async fn stock_verify_failsafe'),main.indexOf('async fn failsafe_window_hint'));
 assert.match(body,/!isolated/);assert.match(body,/network::with_failsafe/);assert.match(body,/verify_failsafe\(session.source\)\?;\s*session.verify\(\)\?;\s*session.restore\(\)/);
 assert.doesNotMatch(body,/prepare_stock_recovery|take_stock|transfer_stock/);
 const ssh=read('src-tauri/src/oem_recovery.rs');assert.match(ssh,/run_ssh\(source,None\)/);assert.match(ssh,/stdout == b"FAILSAFE_READY\\n"/);
 const ui=read('src/main.tsx');assert.match(ui,/stockPrepError\|\|!failsafeVerified\|\|\(!qStock&&!failsafeConfirmed\)/);assert.match(ui,/confirmed:qStock\|\|failsafeConfirmed/);assert.match(ui,/await invoke\('stock_verify_failsafe'[\s\S]*setFailsafeVerified\(true\)/);assert.match(ui,/catch\(e\)\{setStockPrepError\(String\(e\)\);resetFailsafe\(\)/);
});
test('UDP hint is bounded, receive-only, and never a verification receipt',()=>{
 const hint=read('src-tauri/src/failsafe_hint.rs');assert.match(hint,/4919/);assert.match(hint,/from_secs\(45\)/);assert.match(hint,/Please press button now to enter failsafe/);assert.match(hint,/192,168,1,1/);assert.doesNotMatch(hint,/send_to|prepare_stock|recovery_transfer/);
});
test('read-only shell entry cannot call the destructive entry even on failed state checks',{skip:process.platform==='win32'},()=>{
 const run=ok=>spawnSync('sh',['-c',`. "$1"
 verify_status="$2"; recovery_verify_state(){ return "$verify_status"; }
 recovery_remove_overlay(){ echo DELETE; exit 99; }
 recovery_prepare(){ echo PREPARE; exit 99; }
 recovery_boot_mac(){ echo MAC; exit 99; }
 recovery_verify_entry`, 'test',shell,ok?'0':'1'],{encoding:'utf8'});
 const yes=run(true);assert.equal(yes.status,0,yes.stderr);assert.equal(yes.stdout,'FAILSAFE_READY\n');const no=run(false);assert.notEqual(no.status,0);assert.equal(no.stdout,'');
});
