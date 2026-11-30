import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('automatic restore requires native confirmation after session-bound inspection and never cancels after prepare',()=>{
 const p=read('src-tauri/src/recovery_pilot.rs'),main=read('src-tauri/src/main.rs');
 const mode=p.slice(p.indexOf('pub fn run_restore'),p.indexOf('fn run_mode'));
 assert.ok(mode.indexOf('inspect {id} {minimum}')<mode.indexOf('approve(&inspected)'));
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
 assert.match(ui,/invoke<[^\n]+>\('stock_prepare_auto'/);assert.match(ui,/stock&&\(!stockPrepared\|\|!stockDirectBoot\)/);
});
