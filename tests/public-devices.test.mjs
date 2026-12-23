import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {publicDevices,demoDevices,demoAdapters,initial,chooseDevice,canNext,next} from '../src/model.ts';

test('only validated AX3000SM is selectable from either native or simulation catalog',()=>{
 const nativeCatalog=demoDevices.map(d=>({...d,transferSupported:true}));
 for(const [catalog,demo] of [[nativeCatalog,false],[demoDevices,true]]){
  const offered=publicDevices(catalog);
  assert.deepEqual(offered.map(d=>d.code),['iptime-ax3000sm']);
  assert.equal(offered[0],catalog[0]); // Keep existing capability flags.
  for(const code of ['iptime-ax3000se','iptime-a3004t','xiaomi-ax3000t','gl-mt300n-v2']){
   const state=chooseDevice(initial(),code);
   assert.equal(canNext(state,offered,demoAdapters,demo),false);
   assert.equal(next(state,offered,demoAdapters,demo).step,0);
  }
  assert.equal(canNext(chooseDevice(initial(),'iptime-ax3000sm'),offered,demoAdapters,demo),true);
 }
 assert.equal(demoDevices[1].code,'iptime-ax3000se'); // Underlying development catalog is preserved.
 assert.deepEqual(publicDevices([]),[]);
 assert.deepEqual(publicDevices([nativeCatalog[1]]),[]);
});

test('both UI catalog entry points apply the public filter and the pending card remains disabled',()=>{
 const app=readFileSync(new URL('../src/main.tsx',import.meta.url),'utf8');
 assert.ok(app.includes('native?[]:publicDevices(demoDevices)'));
 assert.ok(app.includes("invoke<Device[]>('list_devices').then(catalog=>setCatalog(catalog))"));
 assert.ok(app.includes('demo?publicDevices(catalog):stock?localDevices(catalog):localFactory?localTargets:publicDevices(catalog)'));
 assert.match(app,/const futureDevices=\[\s*\{code:Q_MODEL,model:'ipTIME AX3000Q'\},\s*\{code:'iptime-ax3000se',model:'ipTIME AX3000SE'\}/);
 assert.ok(app.includes("d.code==='iptime-ax3000se'?'지원 준비 중':'추후 지원 예정'"));
 assert.ok(app.includes('const disabled=networkBlocked||busy||!available||'));
 assert.ok(app.includes('!devices.some(d=>d.code===code)||code===state.device'));
});
