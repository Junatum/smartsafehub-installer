import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseTftpSummary,bootDiagnosticCodes,diagnosticCodes} from '../src/diagnostics.ts';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const sample={imageSize:513,acknowledgedBytes:512,lastAckBlock:1,failedBlock:2,retransmissions:7,ackTimeouts:8,sendTimeouts:0,duplicateAcks:2,ignoredPackets:1,interruptedIo:0,elapsedMs:16000,outcome:'ack_timeout',peerErrorCode:null,ioErrorKind:'timed_out'};
test('bounded TFTP failure summary preserves precise counters and strips unexpected private fields',()=>{
 assert.deepEqual(parseTftpSummary({...sample,filename:'secret',address:'192.168.0.1',rawError:'secret'}),sample);
 for(const change of [{acknowledgedBytes:513},{failedBlock:3},{lastAckBlock:65535},{imageSize:0},{retransmissions:-1},{outcome:'raw error'},{ioErrorKind:'secret'},{peerErrorCode:2},{elapsedMs:Infinity}])assert.equal(parseTftpSummary({...sample,...change}),null);
 assert.equal(parseTftpSummary(null),null);
});
test('full byte count without empty final ACK is not completion; valid final ACK is distinguishable',()=>{
 assert.deepEqual(parseTftpSummary({...sample,imageSize:512}),{...sample,imageSize:512});
 assert.equal(parseTftpSummary({...sample,imageSize:512,outcome:'completed'}),null);
 const done={...sample,imageSize:512,lastAckBlock:2,failedBlock:null,outcome:'completed',ioErrorKind:null};assert.deepEqual(parseTftpSummary(done),done);
});
test('exact final native counters reach UI and opt-in export before safety wait, with error fallback',()=>{
 const native=read('src-tauri/src/main.rs'),ui=read('src/main.tsx'),report=read('src-tauri/src/diagnostics.rs'),engine=read('engine/src/tftp.rs');
 assert.ok(native.indexOf('app.emit("tftp-summary"')<native.indexOf('boot::settle("failure_settling"'));
 assert.match(native,/failure.tftp=tftp_summary/);assert.match(ui,/acceptTftp\(e.tftp\)/);assert.match(ui,/tftp:tftpSummaryRef.current/);assert.match(ui,/resetTftp\(\);record\('transfer_start'\)/);
 assert.match(report,/tftp:Option<installer_engine::tftp::TransferStats>/);assert.match(report,/t.valid\(\)/);assert.match(engine,/attempts: 8/);assert.match(engine,/min\(overall\)/);
});

test('boot diagnostics export only bounded native categories and explain stage two',()=>{
 const r={expectedModel:'iptime-ax3000sm',identity:'match',storage:'persistent',observation:'identity_ready',routeCheck:'boot_route_ok',identityCheck:'boot_http_schema5',shellCheck:'boot_shell_other'};
 assert.deepEqual(bootDiagnosticCodes(r),['boot_route_ok','boot_http_schema5','boot_shell_other','stage_two_not_required']);
 assert.deepEqual(bootDiagnosticCodes({...r,routeCheck:'192.168.1.100',identityCheck:'private body',shellCheck:'raw error',identity:'unavailable'}),['stage_two_unverified']);
 assert.equal(bootDiagnosticCodes({...r,storage:'factory_pending'}).at(-1),'stage_two_required');
 const native=read('src-tauri/src/diagnostics.rs');
 for(const code of diagnosticCodes.filter(c=>/^(boot_(route|http|shell|local_peer)_|stage_two_|overlay_metadata_)/.test(c))){
  const variant=code.split('_').map(part=>part[0].toUpperCase()+part.slice(1)).join('');assert.ok(native.includes(variant),code);
 }
});
