import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('OEM browser navigation uses a separate native context and fixed address, never writes firmware',()=>{
 const b=read('src-tauri/src/boot.rs'),n=read('src-tauri/src/network.rs'),u=read('src-tauri/src/unix_network.rs'),ui=read('src/main.tsx');
 const open=b.slice(b.indexOf('pub fn open_stock()'),b.indexOf('#[cfg(test)]'));
 assert.match(open,/STOCK_REQUEST.lock/);assert.match(open,/check_stock_browser_target/);assert.match(open,/http:\/\/192\.168\.0\.1\//);assert.doesNotMatch(open,/network::apply|firmware::|remember\(/);
 const guard=n.slice(n.indexOf('fn stock_route('),n.indexOf('pub fn close()'));
 assert.match(guard,/OPERATION.try_lock/);assert.match(guard,/s.pending!=pending/);assert.match(guard,/backend\(if pending\{"stock_pending"\}else\{"stock_boot"\},Some\(req\)\)/);assert.match(guard,/stock_route\(req\)\?==Some\(first\)/);
 assert.match(u,/!matches!\(op,"stock_boot"\|"stock_pending"\)\|\|a.prefix==24/);assert.match(ui,/bootReport\?\.observation!=='stock_manual'/);assert.match(ui,/canConfirmStock/);
});
test('macOS rechecks adapter, alias and DHCP ownership and leaves alias missing fatal',()=>{
 const u=read('src-tauri/src/unix_network.rs'),n=read('src-tauri/src/network.rs');
 const check=u.slice(u.indexOf('fn current_route'),u.indexOf('fn peer('));
 assert.match(check,/nics\(\)\?/);assert.match(check,/a.index==n.index && a.mac==n.mac/);assert.match(check,/check_alias_not_dhcp/);assert.match(check,/!local_alias_for/);assert.match(check,/FAILSAFE_LINK_DOWN/);assert.doesNotMatch(check,/privileged\(|alias\(.*true/);
 assert.match(n,/FAILSAFE_ROUTE_MISSING\|FAILSAFE_ROUTE_GATEWAY\|FAILSAFE_LINK_DOWN/);
 const restore=u.slice(u.indexOf('fn restore()'),u.indexOf('fn mac_failsafe_route_result'));
 assert.ok(restore.indexOf('check_alias_not_dhcp')<restore.indexOf('alias(&n.name,false,local)'));
});
test('cancel is verified once, while destructive failures do not suggest expiry or retry',()=>{
 const p=read('src-tauri/src/recovery_pilot.rs'),f=read('src-tauri/src/firmware.rs');
 const mode=p.slice(p.indexOf('fn run_mode'),p.indexOf('#[cfg(test)]'));
 assert.match(mode,/취소 직전 네트워크 확인/);assert.equal((mode.match(/cancel \{id\}/g)||[]).length,1);assert.match(mode,/cancel_reply_may_have_arrived/);assert.match(mode,/reply.exact\(&support\)/);
 assert.match(mode,/if destructive\(\)\{return e;\}/);assert.match(f,/삭제가 시작되었을 수 있습니다/);
});
test('completion spacing is scoped to OEM and recovery uses automatic-first choice',()=>{
 const u=read('src/main.tsx'),c=read('src/style.css'),p=read('src/RecoveryPilot.tsx');
 assert.match(u,/\[pilotMode,setPilotMode\]=useState\(true\)/);assert.match(u,/복구 방법 선택/);assert.match(u,/자동 진입/);assert.match(u,/수동 WPS 진입/);assert.ok(u.indexOf('자동 진입')<u.indexOf('수동 WPS 진입'));assert.match(p,/개발자용 비파괴 진입 시험/);
 assert.match(u,/class="finish finish-stock"/);assert.match(c,/\.finish\.finish-stock\s*>\s*h1\s*\{\s*margin:\s*0 0 16px/);assert.match(c,/\.finish\.finish-stock\s*>\s*p\s*\{[^}]*line-height:\s*1.65/);
});
