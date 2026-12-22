import test from 'node:test';
import assert from 'node:assert/strict';
import {Q_MODEL, localDevices, publicDevices, demoDevices, canSelectLocalManifest,
 canSelectLocalFactory, canConfirmLocalFactory} from '../src/model.ts';
const q={code:Q_MODEL,profile:'iptime_ax3000q',transferSupported:true};
test('Q is only selectable in a capable local session',()=>{
 const all=[...demoDevices,q];
 assert.deepEqual(publicDevices(all),[demoDevices[0]]);
 assert.deepEqual(localDevices(all),[demoDevices[0],q]);
 assert.deepEqual(localDevices([{...q,transferSupported:false},{...q,profile:'iptime_ax3000sm'}]),[]);
});
test('Q requires a native manifest and consent',()=>{
 const s={step:1,device:Q_MODEL,consent:true};
 const a={native:true,demo:false,busy:false,firmwareBusy:false,networkBlocked:false};
 assert.equal(canSelectLocalManifest(s,a,false),true);
 assert.equal(canSelectLocalManifest({...s,consent:false},a,false),false);
 assert.equal(canSelectLocalManifest(s,{...a,demo:true},false),false);
 assert.equal(canSelectLocalFactory(s,a,false,{buildId:'20261222T010000Z-1234567',sha256:'a'.repeat(64),sysupgradeSha256:'b'.repeat(64)}),false);
});
test('Q cannot complete via manual confirmation or a volatile overlay',()=>{
 const report={expectedBuildId:'build',expectedModel:Q_MODEL,networkRestored:true,identity:'match',storage:'persistent',observation:'identity_ready'};
 const ready=patch=>canConfirmLocalFactory({...report,...patch},{pending:false},Q_MODEL,'build',true);
 assert.equal(ready({}),true);
 for(const patch of [{identity:'unavailable'},{identity:'mismatch'},{storage:'volatile'},{storage:'factory_pending'},{networkRestored:false}])assert.equal(ready(patch),false);
});
