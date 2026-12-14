import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,canNext,next,chooseDevice,chooseAdapter,demoDevices,demoAdapters} from '../src/model.ts';
const advance=(s,demo=true)=>next(s,demoDevices,demoAdapters,demo,true,true);
test('selection, consent, connected adapter and recovery are required',()=>{
 let s=initial(); assert.equal(advance(s).step,0);
 s=chooseDevice(s,'iptime-a3004t'); assert.equal(advance(s).step,0);
 s=advance(chooseDevice(s,'iptime-ax3000sm')); assert.equal(s.step,1); assert.equal(advance(s).step,1);
 s=advance({...s,consent:true}); assert.equal(s.step,2); assert.equal(advance(s).step,2);
 s=chooseAdapter(s,1); assert.equal(advance(s).step,2);
 s=advance({...s,connected:true}); assert.equal(s.step,3); assert.equal(advance(s).step,3);
 s=advance({...s,recovery:true}); assert.equal(s.step,4); assert.equal(advance(s).step,5);
});
test('ordinary next action never advances to native transfer',()=>{
 const s={...initial(),step:3,device:'iptime-ax3000se',consent:true,adapter:1,connected:true,recovery:true};
 assert.equal(canNext(s,demoDevices,demoAdapters,false),false);assert.equal(advance(s,false).step,3);
 assert.equal(canNext({...s,step:4},demoDevices,demoAdapters,false),false);
});
test('disconnected, missing and changed adapter invalidate confirmation',()=>{
 const s={...initial(),step:2,adapter:1,connected:true,recovery:true};
 assert.equal(canNext(s,demoDevices,[],true),false);
 assert.equal(canNext(s,demoDevices,[{...demoAdapters[0],status:'Disconnected'}],true),false);
 assert.equal(chooseAdapter(s,2).connected,false); assert.equal(chooseAdapter(s,2).recovery,false);
});
test('model changes clear stale acknowledgements',()=>{
 const s={...initial(),device:'iptime-ax3000sm',consent:true,adapter:1,connected:true,recovery:true};
 assert.deepEqual(chooseDevice(s,'iptime-ax3000se'),{...initial(),device:'iptime-ax3000se'});
});

// Artwork alone must never expand the installation catalog.
test('upcoming illustrated models cannot advance to firmware preparation',()=>{
 for(const code of ['iptime-a3004t','xiaomi-ax3000t','gl-mt300n-v2']){
  assert.equal(canNext(chooseDevice(initial(),code),demoDevices,demoAdapters,true),false);
  assert.equal(canNext(chooseDevice(initial(),code),demoDevices,demoAdapters,false),false);
 }
});
