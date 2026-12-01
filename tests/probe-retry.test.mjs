import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {canRetryRecoveryProbe,shouldAutoProbe} from '../src/model.ts';
import {decodeProbeFailure,decodeTransferFailure,addDiagnostic} from '../src/diagnostics.ts';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const pending={pending:true,supported:true,elevated:true};
test('failed discovery requires explicit retry with a valid pending session, firmware and LED',()=>{
 const args=[3,false,true,pending,true,false,'failed',true];
 assert.equal(canRetryRecoveryProbe(...args),true);
 for(const [i,v] of [[0,4],[1,true],[2,false],[3,null],[3,{...pending,pending:false}],[3,{...pending,elevated:false}],[3,{...pending,supported:false}],[4,false],[5,true],[6,'found'],[6,'searching'],[7,false]]){
  const copy=[...args];copy[i]=v;assert.equal(canRetryRecoveryProbe(...copy),false);
 }
 assert.equal(shouldAutoProbe(3,false,true,pending,true,false,'failed',true),false);
 assert.equal(shouldAutoProbe(3,false,true,pending,true,false,'idle',false),true);
});
test('discovery diagnostics distinguish no response from native authorization and ARP failures',()=>{
 for(const code of ['probe_failed','authorization_cancelled','authorization_failed','authorization_unknown','network_command_failed','arp_refresh_failed','probe_arp_lookup_failed','probe_ping_failed','probe_local_network_denied']){
  assert.deepEqual(decodeProbeFailure({message:'safe error',code}),{message:'safe error',code});
  assert.equal(addDiagnostic([],code,1)[0].code,code);
 }
 assert.equal(decodeProbeFailure({code:'raw_error',message:'private'}).code,'probe_failed');
 assert.equal(addDiagnostic([],'probe_no_response',10)[0].code,'probe_no_response');
 assert.match(read('src-tauri/src/diagnostics.rs'),/ProbeNoResponse/);
});
test('macOS discovery clears only once per attempt and final transfer still requires fresh verification',()=>{
 const n=read('src-tauri/src/network.rs'),u=read('src-tauri/src/unix_network.rs');
 assert.match(n,/cfg!\(target_os="macos"\) && attempt > 0 \{ "probe_wait" \} else \{ "probe" \}/);
 assert.match(n,/let s = probe_recovery\(req,true\)\?/);
 assert.match(n,/recovery_peer_matches\(&s, expected_mac\)/);
 assert.match(u,/if entry.mac.is_none\(\)\{return Ok\(\(\)\);\}/);
 assert.match(u,/matches!\(op,"probe"\|"failsafe_probe"\)/);
 assert.match(u,/let strict_route=fresh\|\|require_route\|\|target==REMOTE/);
 assert.match(u,/peer\(n,local,remote,matches!\(op,"probe"\|"failsafe_probe"\),op=="failsafe_verify"\)/);
 assert.match(u,/if !local_alias_for\(n,local\)\?/);
});
test('failed discovery does not discard the active session or trigger a second privileged operation',()=>{
 const app=read('src/main.tsx');const probe=app.slice(app.indexOf('async function findRecovery'),app.indexOf('async function transfer'));
 assert.doesNotMatch(probe,/network_restore|network_apply|setGuideSession/);
 assert.match(probe,/if\(!result.peerMac\)\{record\('probe_no_response'\);setProbeState\('failed'\)/);
 assert.match(probe,/if\(!status.pending\|\|!status.supported\|\|!status.elevated\)\{setActive\(false\);setGuideReady\(false\);\}/);
 assert.match(probe,/probeStarted.current=false;setPeer\(''\);setFlashConfirmed\(false\);setStockDirectBoot\(false\)/);
 assert.match(app,/action==='restore'&&result.pending\)throw/);
});

test('macOS recovery binds both source and interface, polls longer, and does not hide unsafe ARP lookups',()=>{
 const n=read('src-tauri/src/network.rs'),u=read('src-tauri/src/unix_network.rs');
 assert.match(n,/let attempts=if cfg!\(target_os="macos"\) \{10\} else if final_check \{1\} else \{5\}/);
 assert.match(n,/probe_attempts\(attempts,/);
 assert.match(u,/"-b",&n.name,"-c","2","-W","1000","-t","3","-S",&s,&t/);
 assert.match(u,/mac_entry\(text,name,target\).map_err\(\|_\|err\(ARP_LOOKUP_FAILED\)\)\?/);
 assert.match(u,/let ping_result=ping\(n,source,target\);/);assert.match(u,/ping_result\?;/);
});
test('native probe failures are exported and remain pre-transfer failures during revalidation',()=>{
 const rust=read('src-tauri/src/diagnostics.rs');
 for(const [code,variant] of [['probe_arp_lookup_failed','ProbeArpLookupFailed'],['probe_ping_failed','ProbePingFailed'],['probe_local_network_denied','ProbeLocalNetworkDenied']]){
  assert.ok(rust.includes(variant));
  assert.equal(decodeProbeFailure({code,message:'safe'}).code,code);
  assert.deepEqual(decodeTransferFailure({code,message:'safe',transferNotStarted:true}),{code,message:'safe',transferNotStarted:true});
 }
});
