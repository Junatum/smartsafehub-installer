import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {addDiagnostic, decodeTransferFailure, diagnosticCodes} from '../src/diagnostics.ts';
import {installationProgress} from '../src/model.ts';

test('only a recognized native pre-transfer rejection can confirm no transfer',()=>{
 for(const code of ['recovery_revalidate_failed','transfer_prepare_failed','authorization_cancelled','authorization_failed','authorization_unknown','network_command_failed','arp_refresh_failed']){
  assert.deepEqual(decodeTransferFailure({message:'safe error',code,transferNotStarted:true}),{message:'safe error',code,transferNotStarted:true});
  assert.deepEqual(addDiagnostic([],code,10),[{code,elapsedMs:10}]);
 }
 for(const value of [null,'IPC failed',new Error('IPC failed'),{message:'bad',code:'transfer_io_failed',transferNotStarted:true},{message:'bad',code:'unknown',transferNotStarted:true},{message:'bad',code:'authorization_failed',transferNotStarted:'true'}]){
  assert.equal(decodeTransferFailure(value).transferNotStarted,false);
  assert.equal(decodeTransferFailure(value).code,'transfer_outcome_unknown');
 }
 assert.equal(decodeTransferFailure({message:'timeout',code:'transfer_io_failed',transferNotStarted:false}).code,'transfer_io_failed');
});
test('zero acknowledgements do not imply no transfer; show verified restoration separately',()=>{
 const bytes={acknowledged:0,total:100}, stage={stage:'failure_restoring',remaining:0}, net={pending:false,elevated:true,supported:true};
 assert.match(installationProgress(bytes,stage,'failed',null,net,true).label,/시작 전 중단.*복원 완료/);
 assert.match(installationProgress(bytes,stage,'failed',null,null,true).label,/설정 확인 필요/);
 assert.match(installationProgress(bytes,stage,'failed',null,net,false).label,/설치 중단/);
 assert.match(installationProgress(bytes,{stage:'revalidating',remaining:0},'sending',null,net).label,/다시 확인/);
});
test('native preflight stays before transfer and raw command details are not exported',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const native=read('src-tauri/src/main.rs'), ui=read('src/main.tsx'), unix=read('src-tauri/src/unix_network.rs');
 assert.ok(native.indexOf('phase=TransferPhase::Transferring;')<native.indexOf('installer_engine::recovery::transfer('));
 assert.ok(native.indexOf('network::with_recovery')<native.indexOf('phase=TransferPhase::Transferring;'));
 assert.match(ui,/if\(failure.transferNotStarted\)record\('transfer_not_started'\)/);
 assert.match(ui,/transferNotStarted&&'펌웨어를 보내지 않았습니다\. '\}\{plainError\(transferError\)\}/);
 // One ordered list says what to do; only a transfer that never started invites a restart first.
 const steps=ui.slice(ui.indexOf('이 순서대로 해 주세요'),ui.indexOf("{transferState==='acked'&&!stock&&!(bootReport"));
 assert.ok(steps.indexOf('전원을 끄거나 RESET을 누르지 마세요')<steps.indexOf('위의 ‘PC 설정 되돌리기’를 누르세요'));
 assert.match(steps,/!transferNotStarted&&<li><strong>공유기의 전원을 끄거나/);
 assert.match(steps,/전원을 켜 둔 채, 아래의 ‘진단 정보 다운로드’/);
 assert.doesNotMatch(steps,/invoke\(|onClick/);
 assert.match(unix,/printf 'SSHUB_EXIT_%s'/);
 assert.ok(!diagnosticCodes.includes('rawError'));
 for(const code of ['recovery_revalidate_start','transfer_io_start','transfer_not_started','transfer_outcome_unknown']) assert.ok(diagnosticCodes.includes(code));
});


test('Windows recovery pins the outbound interface before WRQ separately from the scoped firewall worker',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const n=read('src-tauri/src/network.rs'),engine=read('engine/src/tftp.rs'),ui=read('src/main.tsx');
 assert.match(n,/crate::platform::recovery_link\(self.request.index,&self.request.guid,&self.request.mac\)!="up"/);
 assert.match(n,/self.request.index.to_be\(\)/);
 assert.match(n,/setsockopt\(socket.as_raw_socket\(\) as usize,IPPROTO_IP,IP_UNICAST_IF/);
 assert.ok(engine.indexOf('setup(&socket)')<engine.indexOf('let peer = exchange'));
 assert.match(ui,/platform==='windows'&&transferState==='failed'&&tftpSummary\?\.outcome==='ack_timeout'&&tftpSummary.failedBlock===0/);
 assert.doesNotMatch(n,/New-NetFirewallRule|Set-NetFirewallProfile/);
});
