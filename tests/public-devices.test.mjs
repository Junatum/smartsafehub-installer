import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {publicDevices,demoDevices,demoAdapters,initial,chooseDevice,canNext,next} from '../src/model.ts';

test('AX3000Q, AX3000SM and AX3000SE are selectable from both the native and simulation catalogs',()=>{
 const nativeCatalog=demoDevices.map(d=>({...d,transferSupported:true}));
 for(const [catalog,demo] of [[nativeCatalog,false],[demoDevices,true]]){
  const offered=publicDevices(catalog);
  assert.deepEqual(offered.map(d=>d.code),['iptime-ax3000q','iptime-ax3000sm','iptime-ax3000se']);
  assert.equal(offered[1],catalog[0]); // Keep existing capability flags.
  for(const code of ['iptime-a3004t','xiaomi-ax3000t','gl-mt300n-v2']){
   const state=chooseDevice(initial(),code);
   assert.equal(canNext(state,offered,demoAdapters,demo),false);
   assert.equal(next(state,offered,demoAdapters,demo).step,0);
  }
  for(const code of ['iptime-ax3000sm','iptime-ax3000q','iptime-ax3000se'])assert.equal(canNext(chooseDevice(initial(),code),offered,demoAdapters,demo),true);
 }
 assert.deepEqual(publicDevices([]),[]);
 // Linux does not support AX3000Q and AX3000SE.
 assert.deepEqual(publicDevices(demoDevices.map(d=>({...d,transferSupported:false}))).map(d=>d.code),['iptime-ax3000sm']);
});

test('both UI catalog entry points apply the public filter and unsupported cards remain disabled',()=>{
 const app=readFileSync(new URL('../src/main.tsx',import.meta.url),'utf8');
 assert.ok(app.includes('native?[]:publicDevices(demoDevices)'));
 assert.ok(app.includes("invoke<Device[]>('list_devices').then(catalog=>setCatalog(catalog))"));
 assert.ok(app.includes('const devices=publicDevices(catalog);'));
 assert.match(app,/const futureDevices=\[\s*\{code:Q_MODEL,model:'ipTIME AX3000Q'\},\s*\{code:SE_MODEL,model:'ipTIME AX3000SE'\}/);
 assert.ok(app.includes("isQ(d.code)?'이 운영체제에서 지원 안 함':'추후 지원 예정'"));
 assert.ok(app.includes('const disabled=networkBlocked||busy||!available||'));
 assert.ok(app.includes('!devices.some(d=>d.code===code)||code===state.device'));
});
