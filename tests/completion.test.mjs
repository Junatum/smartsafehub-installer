import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initial,canCloseCompleted} from '../src/model.ts';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const action={native:true,demo:false,busy:false,firmwareBusy:false,networkBlocked:false};
const finished={...initial(),step:5};

test('only a completed idle real workflow can request quit',()=>{
 assert.equal(canCloseCompleted(finished,action),true);
 for(const step of [0,1,2,3,4])assert.equal(canCloseCompleted({...finished,step},action),false);
 for(const patch of [{native:false},{demo:true},{busy:true},{firmwareBusy:true},{networkBlocked:true}]){
  assert.equal(canCloseCompleted(finished,{...action,...patch}),false);
 }
});

test('completion footer quits real install and restore but restarts simulation',()=>{
 const ui=read('src/main.tsx');
 const footer=ui.slice(ui.indexOf('<footer>'),ui.indexOf('</footer>'));
 assert.match(footer,/state\.step===5\?\(demo\?<button[^>]*>[\s\S]*?처음으로<\/button>:<button class="primary" disabled=\{!canCloseCompleted\(state,actionState\)\} onClick=\{\(\)=>void closeCompleted\(\)\}>종료<\/button>\)/);
 assert.match(footer,/!demo&&\(state\.step===4\|\|state\.step===5\)/);
 assert.match(footer,/진단 정보 다운로드/);
 assert.match(footer,/!demo&&state\.step===4\?[\s\S]*?처음으로<\/button>/);
 const handler=ui.slice(ui.indexOf('async function closeCompleted()'),ui.indexOf('function resetKeyFailure'));
 assert.match(handler,/if\(!canCloseCompleted\(state,actionState\)\)return;/);
 assert.match(handler,/await invoke\('close_installer'\)/);
 assert.match(handler,/catch\{setNetError\(/);
 assert.doesNotMatch(handler,/resetDiagnostics|setState\(initial\(\)\)|window\.close/);
});

test('quit uses normal guarded native window closure without new broad permissions',()=>{
 const main=read('src-tauri/src/main.rs');
 const command=main.slice(main.indexOf('async fn close_installer'),main.indexOf('fn main()'));
 assert.match(command,/window\.label\(\) != "main"/);
 assert.match(command,/window\.close\(\)/);
 assert.doesNotMatch(command,/\.destroy\(|\.exit\(|std::process::exit/);
 assert.match(main,/WindowEvent::CloseRequested[\s\S]*?network::close\(\)[\s\S]*?api\.prevent_close\(\)/);
 assert.match(main,/RunEvent::ExitRequested[\s\S]*?network::close\(\)[\s\S]*?api\.prevent_exit\(\)/);
 const network=read('src-tauri/src/network.rs');
 const cleanup=network.slice(network.indexOf('pub fn close()'),network.indexOf('// Holding this handle'));
 assert.match(cleanup,/OPERATION\.try_lock\(\)/);
 assert.match(cleanup,/backend\("restore",None\)/);
 assert.match(cleanup,/firewall::ensure_clean\(\)/);
 assert.deepEqual(JSON.parse(read('src-tauri/capabilities/main.json')).permissions,['core:default']);
});

test('leaving an unfinished result asks first and only the confirmation discards it',()=>{
 const ui=read('src/main.tsx');
 assert.match(ui,/leaveUnfinished=transferState==='acked'&&\(installProgress\.percent<100\|\|optimizationNeedsRecheck\|\|bootReport\?\.identity!=='match'\)/);
 assert.match(ui,/if\(leaveUnfinished\)leaveDialog\.current\?\.showModal\(\);else goHome\(\);/);
 assert.match(ui,/function goHome\(\)\{\s*if\(busy\|\|networkBlocked\)return;/);
 assert.match(ui,/homeNext=\(transferState==='failed'&&transferNotStarted\)\|\|\(expansionRequired&&!qScheduled&&!qReady\)/);
 assert.doesNotMatch(ui,/'저장공간 확장 필요'/);
});
