import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {shouldAutoProbe, installationProgress} from '../src/model.ts';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const pending={pending:true,elevated:true,supported:true}, restored={...pending,pending:false};
const bytes={acknowledged:100,total:100};
const report={expectedVersion:'1.0.0',expectedModel:'iptime-ax3000sm',expectedSha256:'a'.repeat(64),peerMac:'02-22-33-44-55-66',networkRestored:true,observation:'shell_ready',detail:'',identity:'match',storage:'persistent'};
const stage=(name,remaining=0)=>({stage:name,remaining});
const progress=(b,s='sending',r=null,n=pending,d=bytes)=>installationProgress(d,b,s,r,n);

test('복구 연결 검색은 LED 확인 및 활성 임시 IP 세션에서 한 번만 시작한다',()=>{
 assert.equal(shouldAutoProbe(3,false,true,pending,true,false,'idle'),true);
 for(const args of [[2,false,true,pending,true,false,'idle'],[3,true,true,pending,true,false,'idle'],[3,false,false,pending,true,false,'idle'],[3,false,true,restored,true,false,'idle'],[3,false,true,null,true,false,'idle'],[3,false,true,pending,false,false,'idle'],[3,false,true,pending,true,true,'idle'],...['searching','found','failed'].map(p=>[3,false,true,pending,true,false,p])])assert.equal(shouldAutoProbe(...args),false);
 const ui=read('src/main.tsx');assert.equal(shouldAutoProbe(3,false,true,pending,true,false,'idle',true),false);assert.doesNotMatch(ui,/복구 연결 자동 검색<\/button>/);assert.match(ui,/onClick=\{\(\)=>void transfer\(\)\}/);
});
test('전송 완료 후에도 대기와 복원, 웹 확인에 따라 전체 진행률이 증가한다',()=>{
 assert.equal(progress(stage(''),'sending',null,pending,{acknowledged:50,total:100}).percent,30);
 assert.equal(progress(stage('')).percent,60);
 assert.equal(progress(stage('settling',120)).percent,60);
 assert.equal(progress(stage('settling',60)).percent,70);
 assert.equal(progress(stage('restoring')).percent,80);
 assert.equal(progress(stage('checking',120)).percent,90);
 assert.equal(progress(stage('checking',60)).percent,95);
 assert.equal(progress(stage('checking',0)).percent,99);
 assert.equal(progress(stage('checking'),'acked',report,restored).percent,100);
 assert.equal(progress(stage('checking'),'acked',{...report,observation:'no_http'},restored).percent,99);
 assert.equal(progress(stage('restoring'),'acked',{...report,networkRestored:false,observation:'restore_failed'},pending).percent,80);
});
test('전송 오류나 복원 실패를 설치 완료로 표시하지 않는다',()=>{
 for(const phase of ['failure_settling','failure_restoring'])assert.ok(progress(stage(phase)).percent<60);
 assert.match(progress(stage('failure_restoring'),'failed',null,restored).label,/복원 완료/);
 assert.match(progress(stage('failure_restoring'),'failed',null,pending).label,/복원 확인 필요/);
 assert.equal(progress(stage('checking'),'acked',report,null).percent,80);
});
test('연결 검색 실패는 임시 IP를 유지하고 전송 실패는 기존 안전 복원 경로를 유지한다',()=>{
 const ui=read('src/main.tsx'), native=read('src-tauri/src/main.rs'), net=read('src-tauri/src/network.rs');
 const probe=ui.slice(ui.indexOf('async function findRecovery'),ui.indexOf('async function transfer'));
 assert.doesNotMatch(probe,/invoke[^\n]*'network_restore'/);
 assert.match(probe,/invoke<NetworkStatus>\('network_status'\)/);
 assert.match(probe,/record\('probe_no_response'\)/);assert.match(probe,/setProbeState\('failed'\)/);
 assert.match(ui,/onClick=\{retryRecovery\}>복구 연결 다시 확인/);
 assert.match(ui,/작업 중단 · PC 설정 복원/);
 assert.ok(native.indexOf('boot::settle("failure_settling"')<native.indexOf('stage:"failure_restoring"'));
 assert.match(net,/on_failure_restore, \|\| session.restore\(\)\)/);
 assert.match(ui,/bootProgress.stage==='checking'\)\{setNet\(n=>n\?\{\.\.\.n,pending:false\}/);
});
