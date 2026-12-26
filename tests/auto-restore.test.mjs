import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('automatic restore requires native confirmation after session-bound inspection and never cancels after prepare',()=>{
 const p=read('src-tauri/src/recovery_pilot.rs'),main=read('src-tauri/src/main.rs');
 const mode=p.slice(p.indexOf('pub fn run_restore'),p.indexOf('fn run_mode'));
 assert.ok(mode.indexOf('inspect_with_retry(dir,session,id,minimum,&progress)')<mode.indexOf('approve(&inspected)'));
 assert.ok(p.includes('ssh(dir,&format!("inspect {id} {minimum}"),None)'));
 assert.ok(p.includes('if restore.is_none(){ready(&dir,session,&id)?;}'));
 assert.ok(mode.indexOf('approve(&inspected)')<mode.indexOf('mark_attempted()?'));
 assert.ok(mode.indexOf('mark_attempted()?')<mode.indexOf('prepare {id} {minimum}'));
 assert.equal((mode.match(/prepare \{id\} \{minimum\}/g)||[]).length,1);
 assert.match(mode,/prepared\.boot_mac!=inspected\.boot_mac/);
 assert.match(p,/if let Some\(prepared\)=on_ready[^\n]+return Ok\(Some\(prepared\)\)/);
 assert.match(p,/restore-support/);assert.match(p,/arm-restore/);
 assert.match(main,/MessageDialogButtons::OkCancelCustom/);assert.match(main,/blocking_show\(\)/);
});
test('automatic preparation reuses native locked cache and one-use receipt; renderer cannot mint it',()=>{
 const f=read('src-tauri/src/firmware.rs'),ui=read('src/main.tsx');
 const a=f.slice(f.indexOf('pub fn prepare_stock_auto'),f.indexOf('fn receipt_matches'));
 assert.match(a,/CACHE.try_lock/);assert.match(a,/STOCK.try_lock/);
 assert.match(a,/entry.image.bytes_for/);assert.match(a,/entry.attempted=attempted.get\(\)/);
 assert.ok(a.indexOf('session.restore()')<a.indexOf('entry.receipt=Some(StockReceipt'));
 assert.match(ui,/invoke<[^\n]+>\('stock_prepare_auto'/);assert.match(ui,/if\(!r\|\|\(stock&&!stockPrepared\)\|\|!canStartTransfer\(state,device,net,peer,flashConfirmed/);assert.match(ui,/stockDirectBoot:stock&&flashConfirmed/);
});

test('approved restore retains both network checks and exactly one destructive request',()=>{
 const p=read('src-tauri/src/recovery_pilot.rs'),n=read('src-tauri/src/network.rs');
 const mode=p.slice(p.indexOf('pub fn run_restore'),p.indexOf('fn run_mode'));
 const checks=[...mode.matchAll(/session\.verify\(\)\.map_err/g)].map(m=>m.index);
 assert.equal(checks.length,3);
 assert.ok(mode.indexOf('approve(&inspected)')<checks[0]);
 assert.ok(checks[0]<mode.indexOf('status {id}'));
 assert.ok(mode.indexOf('status {id}')<checks[1]);
 assert.ok(checks[1]<mode.indexOf('mark_attempted()?'));
 assert.ok(mode.indexOf('prepare {id} {minimum}')<checks[2]);
 const verify=n.slice(n.indexOf('pub fn verify(&self)'),n.indexOf('pub fn pilot_peer'));
 assert.match(verify,/verify_failsafe_attempts/);
 assert.match(verify,/backend\("failsafe_verify",Some\(self.request\)\)/);
 assert.doesNotMatch(verify,/failsafe_apply|failsafe_probe|prepare|arm-restore/);
});

test('macOS Failsafe verification polls only classified direct route gaps without network mutations',()=>{
 const n=read('src-tauri/src/network.rs'),u=read('src-tauri/src/unix_network.rs');
 const retry=n.slice(n.indexOf('fn verify_failsafe_attempts'),n.indexOf('fn failsafe_target'));
 assert.match(retry,/Err\(e\) if transient_failsafe_route\(&e\) && attempt\+1<attempts/);
 assert.match(retry,/Err\(e\)=>return Err\(e\)/);
 const route=u.slice(u.indexOf('fn mac_failsafe_route_result'),u.indexOf('struct MacNeighbor'));
 assert.match(route,/source==FAILSAFE_LOCAL&&target==BOOT \{return mac_direct_route\(n,target,false\);\}/);
 assert.match(route,/interface!=name/);
 assert.match(route,/"REJECT"\|"BLACKHOLE"/);
 assert.match(route,/flags.contains\(&"GATEWAY"\)/);
 assert.match(route,/command\("\/sbin\/route",&\["-n","get",/);
 assert.match(route,/if scoped \{command\("\/sbin\/route",&\["-n","get","-ifscope",&n.name,&target\]\)\?\} else \{command\("\/sbin\/route",&\["-n","get",&target\]\)\?\}/);
 assert.doesNotMatch(route,/privileged\(|alias\(|"add"|"delete"/);
 const peer=u.slice(u.indexOf('fn peer('),u.indexOf('pub fn backend'));
 assert.ok(peer.indexOf('current_route(n,source,target)?')<peer.indexOf('let ping_result=ping(n,source,target)'));
 assert.ok(peer.lastIndexOf('current_route(n,source,target)?')>peer.indexOf('let ping_result=ping(n,source,target)'));
});

import {pilotRemaining} from '../src/recovery-pilot.ts';
test('approval countdown expires without extending the original window',()=>{assert.equal(pilotRemaining(1000,1000,240),240);assert.equal(pilotRemaining(1000,240001,240),1);assert.equal(pilotRemaining(1000,241000,240),0);assert.equal(pilotRemaining(1000,999999,240),0);});
