import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {canConfirmStock,installationProgress} from '../src/model.ts';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('AX3000SM DHCP setup is journaled before any mutation and original mode is checked before journal removal',()=>{
 const u=read('src-tauri/src/unix_network.rs');
 const apply=u.slice(u.indexOf('"apply"|"failsafe_apply"=>'),u.indexOf('"probe"|"probe_wait"|"failsafe_probe"'));
 assert.ok(apply.indexOf('save(&j)?')>=0 && apply.indexOf('save(&j)?')<apply.indexOf('switch_dhcp(&j,false)?'));
 assert.match(apply,/r.model==crate::oem_recovery::MODEL/);assert.match(apply,/"dhcp" if plain_dhcp/);assert.match(apply,/n.addresses.len\(\)>1/);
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
