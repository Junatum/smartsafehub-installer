import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {canConfirmStock,installationProgress} from '../src/model.ts';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('Local Factory DHCP setup is journaled before any mutation and original mode is checked before journal removal',()=>{
 const u=read('src-tauri/src/unix_network.rs');
 const apply=u.slice(u.indexOf('"apply"|"failsafe_apply"=>'),u.indexOf('"probe"|"probe_wait"|"failsafe_probe"'));
 assert.ok(apply.indexOf('save(&j)?')>=0 && apply.indexOf('save(&j)?')<apply.indexOf('switch_dhcp(&j,false)?'));
 assert.match(apply,/installer_engine::devices::local_model\(&r.model\)/);assert.match(apply,/"dhcp" if plain_dhcp/);assert.match(apply,/n.addresses.len\(\)>1/);
 const restore=u.slice(u.indexOf('fn restore_inner'),u.indexOf('fn mac_failsafe_route_result'));
 assert.ok(restore.indexOf('switch_dhcp(&j,true)?')<restore.indexOf('fs::remove_file(journal_path()?'));
 const setup=u.slice(u.indexOf('fn switch_dhcp'),u.indexOf('pub(crate) fn address_mode'));
 assert.match(setup,/!temporary_manual/);assert.match(setup,/!plain_dhcp\(&validate_mac_service/);
});
test('post-ACK alias ownership is durable and OEM handoff disables transfer',()=>{
 const u=read('src-tauri/src/unix_network.rs'),n=read('src-tauri/src/network.rs'),b=read('src-tauri/src/boot.rs');
 const prep=u.slice(u.indexOf('"boot_prepare"=>'),u.indexOf('"stock_handoff"=>'));
 assert.ok(prep.indexOf('update_journal(&j)?')<prep.indexOf('alias(&n.name,true,FAILSAFE_LOCAL)?'));
 const hand=n.slice(n.indexOf('pub fn handoff_stock'),n.indexOf('pub fn stock_page'));
 assert.ok(hand.indexOf('backend("stock_handoff"')<hand.indexOf('*ACTIVE.lock()'));
 assert.match(u,/j.stock_access!=\(op=="stock_pending"\)/);
 assert.match(b,/session.handoff_stock\(\)/);
 assert.match(u,/j.stock_access\|\|j.failsafe!=failsafe/);
});
test('OEM reset and persistence confirmation remain mandatory and pending network prevents completion',()=>{
 const r={observation:'stock_manual',expectedModel:'iptime-ax3000sm',networkRestored:false};
 for(const pending of [false,true])for(const observed of [false,true])for(const reset of [false,true])for(const saved of [false,true]){
   assert.equal(canConfirmStock(r,{pending},r.expectedModel,observed,reset,saved),!pending&&observed&&reset&&saved);
 }
 assert.equal(installationProgress({acknowledged:1,total:1},{stage:'settling',remaining:0},'acked',r,{pending:true}).percent,99);
 const ui=read('src/main.tsx');assert.match(ui,/검증 완료 · 기존 PC 설정 복원/);assert.match(ui,/설정을 저장하고 재부팅한 뒤 변경 사항이 유지/);
});

test('OEM volume receipt may replace reset confirmation, never persistence or network restoration',()=>{
 const r={observation:'stock_manual',expectedModel:'iptime-ax3000sm'};
 for(const pending of [false,true])for(const observed of [false,true])for(const reset of [false,true])for(const saved of [false,true])for(const reserve of [0,264,265,266]){
   assert.equal(canConfirmStock(r,{pending},r.expectedModel,observed,reset,saved,reserve),!pending&&observed&&(reset||reserve===265)&&saved);
 }
 const p=read('src-tauri/src/recovery_pilot.rs'),ui=read('src/main.tsx');
 assert.match(p,/RECOVERY_RESTORE_SUPPORTED schema=2/);
 assert.equal((p.match(/parse_oem_prepared\(/g)||[]).length,2);
 assert.match(ui,/stock_oem_volume_prepared/);
 assert.match(ui,/RESET을 누르지 말고 먼저/);
});


test('Windows AX3000SM uses a separate journal for boot access and holds OEM access until confirmation',()=>{
 const n=read('src-tauri/src/network.rs'),p=read('src-tauri/src/windows/network.ps1');
 const prep=n.slice(n.indexOf('pub fn prepare_boot_access'),n.indexOf('pub fn boot_route(&self)'));
 assert.match(prep,/cfg\(target_os="windows"\)/);
 assert.ok(prep.indexOf('self.restore()?')<prep.indexOf('backend("failsafe_apply"'));
 assert.ok(prep.indexOf('if boot_route(self.request).is_ok()')<prep.indexOf('backend("failsafe_apply"'));
 const boot=n.slice(n.indexOf('pub fn boot_route(&self)'),n.indexOf('pub fn handoff_stock'));
 assert.match(boot,/backend\("failsafe_verify",Some\(self.request\)\)/);
 assert.match(boot,/if !s.pending\s*\{return Err\("boot_route_pending"\);\}/);
 const hand=n.slice(n.indexOf('pub fn handoff_stock'),n.indexOf('pub fn stock_page'));
 assert.match(hand,/cfg\(any\(target_os="macos",target_os="windows"\)\)/);
 assert.ok(hand.indexOf('backend("stock_handoff"')<hand.indexOf('*ACTIVE.lock()'));
 const stock=n.slice(n.indexOf('fn stock_route'),n.indexOf('fn stock_page(req'));
 assert.match(stock,/pending && ACTIVE.lock\(\)/);
 assert.match(stock,/if pending\{"stock_pending"\}else\{"stock_boot"\}/);
 const pending=p.slice(p.indexOf('function Pending-Adapter'),p.indexOf('function Probe'));
 assert.match(pending,/\$j.ip -ne \$expectedIp/);assert.match(pending,/\$j.guid -ne \$env:SSHUB_GUID/);
 assert.match(pending,/Check-Overlap \$i/);assert.match(pending,/Static-Unchanged/);
 assert.doesNotMatch(pending,/Set-Address|Add-TestAddress|Remove-TestAddress|Write-Journal|Get-PeerMac/);
 const hold=p.slice(p.indexOf("'stock_handoff' {"),p.indexOf("'failsafe_apply' {"));
 assert.match(hold,/Pending-Adapter \| Out-Null/);assert.match(hold,/\$peerMac = Probe/);
 assert.doesNotMatch(hold,/Set-Address|Restore|Apply|Write-Journal/);
});
