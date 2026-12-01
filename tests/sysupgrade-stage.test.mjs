import test from 'node:test';
import assert from 'node:assert/strict';
import {canPrepareSysupgrade,canConfirmInstallation,canConfirmLocalFactory,installationProgress} from '../src/model.ts';
const report={expectedModel:'iptime-ax3000sm',expectedBuildId:'build-1',expectedVersion:'1.0.0',observation:'shell_ready',identity:'match',storage:'factory_pending',networkRestored:true};
const net={pending:false};
test('only matching Factory pending evidence allows a second-stage file',()=>{
 assert.equal(canPrepareSysupgrade(report,net),true);
 for(const change of [{storage:'volatile'},{storage:'invalid'},{storage:'unknown'},{storage:'persistent'},{identity:'mismatch'},{identity:'unavailable'},{expectedModel:'iptime-ax3000se'},{networkRestored:false},{observation:'no_http'}])assert.equal(canPrepareSysupgrade({...report,...change},net),false);
 assert.equal(canPrepareSysupgrade(report,{pending:true}),false);
 assert.equal(canPrepareSysupgrade(report,null),false);
});
test('stage two cannot be bypassed, persistent evidence completes both paths',()=>{
 assert.equal(canConfirmInstallation(report,net,report.expectedModel,report.expectedVersion,true),false);
 assert.equal(canConfirmLocalFactory(report,net,report.expectedModel,report.expectedBuildId,true),false);
 assert.equal(installationProgress({acknowledged:1,total:1},{stage:'',remaining:0},'acked',report,net).percent,99);
 const ready={...report,storage:'persistent'};
 assert.equal(canConfirmInstallation(ready,net,'','',false),true);
 assert.equal(canConfirmLocalFactory(ready,net,'','',false),true);
});
