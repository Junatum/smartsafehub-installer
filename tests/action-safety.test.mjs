import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,demoDevices,demoAdapters,canSwitchMode,canPrepareFirmware,autoPrepareFirmware,canStartNetworkApply,canStartTransfer,shouldAutoProbe} from '../src/model.ts';

const action={native:true,demo:false,busy:false,firmwareBusy:false,networkBlocked:false};
const restored={pending:false,supported:true,elevated:true};
const pending={...restored,pending:true};
const device={...demoDevices[0],transferSupported:true};
const preparation={...initial(),step:1,device:device.code,consent:true};
const recovery={...preparation,step:3,connected:true,adapter:demoAdapters[0].index};
const peer='02-22-33-44-55-66';
const blocked=[{native:false},{busy:true},{firmwareBusy:true},{networkBlocked:true}];

test('mode changes require an idle native application and no pending network restoration',()=>{
 for(const demo of [false,true]){
  assert.equal(canSwitchMode({...action,demo}),true);
  for(const patch of blocked)assert.equal(canSwitchMode({...action,demo,...patch}),false);
 }
});

test('automatic firmware preparation runs once per consent visit, including after failure',()=>{
 const attempt={current:''};let calls=0;
 const prepare=()=>{calls++;assert.equal(attempt.current,preparation.device);};
 const run=(s=preparation,a=action,ready=false,preparing=false)=>autoPrepareFirmware(s,a,ready,preparing,attempt,prepare);
 for(const patch of [...blocked,{demo:true}])run(preparation,{...action,...patch});
 run(preparation,action,true);run(preparation,action,false,true);
 assert.equal(calls,0);assert.equal(attempt.current,'');
 run();run();run(preparation,{...action,busy:true});run();
 assert.equal(calls,1);
 run({...preparation,consent:false});assert.equal(attempt.current,'');
 run();assert.equal(calls,2);
 run({...preparation,step:2});assert.equal(attempt.current,'');
 run();assert.equal(calls,3);
 // Explicit retry is still permitted, even after the automatic attempt was consumed.
 assert.equal(canPrepareFirmware(preparation,action,false),true);
 assert.equal(canPrepareFirmware({...preparation,device:''},action,false),false);
 assert.equal(canPrepareFirmware({...preparation,consent:false},action,false),false);
});

test('temporary network mutation requires fresh firmware and a valid native action',()=>{
 const run=(a=action,ready=true,net=restored,s=recovery,adapters=demoAdapters)=>canStartNetworkApply(s,demoDevices,adapters,net,a,ready);
 assert.equal(run(),true);
 for(const patch of [{native:false},{demo:true},{busy:true},{firmwareBusy:true}])assert.equal(run({...action,...patch}),false);
 assert.equal(run(action,false),false);
 for(const net of [null,pending,{...restored,elevated:false},{...restored,supported:false}])assert.equal(run(action,true,net),false);
 for(const patch of [{guid:''},{mac:''},{status:'Down'}])assert.equal(run(action,true,restored,recovery,[{...demoAdapters[0],...patch}]),false);
});

test('actual transfer requires LED confirmation, request, explicit consent and fresh firmware',()=>{
 for(const d of demoDevices){
  const supported={...d,transferSupported:true};const s={...recovery,device:d.code};
  const run=(a=action,led=true,request=true,confirmed=true,ready=true,active=true,net=pending)=>canStartTransfer(s,supported,net,peer,confirmed,ready,active,a,led,request);
  assert.equal(run(),true);
  // Pending restoration is normal during an active recovery session, not a global mode-change permission.
  assert.equal(run({...action,networkBlocked:true}),true);
  for(const patch of [{native:false},{demo:true},{busy:true},{firmwareBusy:true}])assert.equal(run({...action,...patch}),false);
  assert.equal(run(action,false),false);assert.equal(run(action,true,false),false);
  assert.equal(run(action,true,true,false),false);assert.equal(run(action,true,true,true,false),false);
  assert.equal(run(action,true,true,true,true,false),false);assert.equal(run(action,true,true,true,true,true,restored),false);
 }
});

test('a recovery search cannot restart from stale idle UI state once its attempt was claimed',()=>{
 assert.equal(shouldAutoProbe(3,false,true,pending,true,false,'idle',false),true);
 assert.equal(shouldAutoProbe(3,false,true,pending,true,false,'idle',true),false);
 assert.equal(shouldAutoProbe(3,false,true,pending,false,false,'idle',false),false);
});

test('the PC change starts once after the cable consent, only for the Stable installation',()=>{
 const ui=readFileSync(new URL('../src/main.tsx',import.meta.url),'utf8');
 assert.match(ui,/const autoApply=!stock&&!localFactory;/);
 const effect=ui.slice(ui.indexOf('const applyStarted=useRef(false);'),ui.indexOf('async function prepareStockRecovery'));
 assert.match(effect,/if\(state\.step!==3\)\{applyStarted\.current=false;return;\}/);
 assert.match(effect,/if\(applyStarted\.current\|\|!native\|\|demo\|\|!autoApply\)return;\s*applyStarted\.current=true;void networkAction\('apply'\);/);
 assert.equal(effect.match(/networkAction\(/g).length,1);
 // The same native gate, including the checked consent, still decides whether it may run.
 assert.match(ui,/if\(action==='apply'&&\(\(stock&&!stockPrepared\)\|\|!selected\|\|!canStartNetworkApply\(/);
 assert.equal(canStartNetworkApply({...recovery,connected:false},demoDevices,demoAdapters,restored,action,true),false);
 assert.match(ui,/autoApply\?' ‘다음’을 누르면 바로 시작합니다\.':''/);
});
