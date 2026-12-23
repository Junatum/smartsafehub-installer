import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {publicDevices,demoDevices,demoAdapters,initial,chooseDevice,canNext,next} from '../src/model.ts';

test('AX3000SM and AX3000Q are selectable from both the native and simulation catalogs',()=>{
 const nativeCatalog=demoDevices.map(d=>({...d,transferSupported:true}));
 for(const [catalog,demo] of [[nativeCatalog,false],[demoDevices,true]]){
  const offered=publicDevices(catalog);
  assert.deepEqual(offered.map(d=>d.code),['iptime-ax3000sm','iptime-ax3000q']);
  assert.equal(offered[0],catalog[0]); // Keep existing capability flags.
  for(const code of ['iptime-ax3000se','iptime-a3004t','xiaomi-ax3000t','gl-mt300n-v2']){
   const state=chooseDevice(initial(),code);
   assert.equal(canNext(state,offered,demoAdapters,demo),false);
   assert.equal(next(state,offered,demoAdapters,demo).step,0);
  }
  for(const code of ['iptime-ax3000sm','iptime-ax3000q'])assert.equal(canNext(chooseDevice(initial(),code),offered,demoAdapters,demo),true);
 }
 assert.equal(demoDevices[1].code,'iptime-ax3000se'); // Underlying development catalog is preserved.
 assert.deepEqual(publicDevices([]),[]);
 assert.deepEqual(publicDevices([nativeCatalog[1]]),[]);
});

test('both UI catalog entry points apply the public filter and the pending card remains disabled',()=>{
 const app=readFileSync(new URL('../src/main.tsx',import.meta.url),'utf8');
 assert.ok(app.includes('native?[]:publicDevices(demoDevices)'));
 assert.ok(app.includes("invoke<Device[]>('list_devices').then(catalog=>setCatalog(catalog))"));
 assert.ok(app.includes('const devices=publicDevices(catalog);'));
 assert.match(app,/const futureDevices=\[\s*\{code:Q_MODEL,model:'ipTIME AX3000Q'\},\s*\{code:'iptime-ax3000se',model:'ipTIME AX3000SE'\}/);
 assert.ok(app.includes("d.code==='iptime-ax3000se'?'지원 준비 중':'추후 지원 예정'"));
 assert.ok(app.includes('const disabled=networkBlocked||busy||!available||'));
 assert.ok(app.includes('!devices.some(d=>d.code===code)||code===state.device'));
});
