import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {canTransfer,initial,demoDevices} from '../src/model.ts';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const device={...demoDevices[1],transferSupported:true};
const s={...initial(),step:3,device:device.code,consent:true,connected:true,adapter:1};
const net={supported:true,elevated:true,pending:true};
const mac='02-22-33-44-55-66';
test('transfer requires an active network session, fresh firmware, peer and explicit consent',()=>{
 assert.equal(canTransfer(s,device,net,mac,true,true,true),true);
 assert.equal(canTransfer(s,{...device,transferSupported:false},net,mac,true,true,true),false);
 for(const n of [null,{...net,pending:false},{...net,elevated:false},{...net,supported:false}])assert.equal(canTransfer(s,device,n,mac,true,true,true),false);
 for(const flags of [[false,true,true],[true,false,true],[true,true,false]])assert.equal(canTransfer(s,device,net,mac,...flags),false);
 for(const p of ['', 'bad'])assert.equal(canTransfer(s,device,net,p,true,true,true),false);
 assert.equal(canTransfer({...s,device:demoDevices[0].code},device,net,mac,true,true,true),false);
});
test('profile fixes source, target and wire filename; SM protocol remains unverified',()=>{
 const e=read('engine/src/recovery.rs');
 assert.match(e,/"iptime-ax3000se" => true/);assert.match(e,/"iptime-ax3000sm" => false/);
 assert.match(e,/pub fn transfer_allowed\(code: &str\) -> bool \{\s*profile\(code\)\.is_some\(\)/);
 assert.match(e,/Ipv4Addr::new\(192,168,0,100\)/);assert.match(e,/Ipv4Addr::new\(192,168,0,1\)/);
 assert.match(e,/filename:"ipTIME_FIRM_WARE"/);assert.match(e,/firmware\.bytes_for\(code\)/);
 assert.match(e,/tftp::upload\(SocketAddr::from\(\(p.local,0\)\)/);
 assert.match(read('src-tauri/src/main.rs'),/installer_engine::recovery::transfer_allowed\(code\)/);
});
test('AX3000SM 전송에도 모델, 펌웨어, 연결 및 명시적 동의가 필요하다',()=>{
 const sm={...demoDevices[0],transferSupported:true};
 const state={...s,device:sm.code};
 assert.equal(canTransfer(state,sm,net,mac,true,true,true),true);
 assert.equal(canTransfer(state,{...sm,transferSupported:false},net,mac,true,true,true),false);
 assert.equal(canTransfer(state,sm,net,mac,false,true,true),false);
 assert.equal(canTransfer(state,sm,net,mac,true,false,true),false);
 assert.equal(canTransfer(state,sm,net,mac,true,true,false),false);
 assert.equal(canTransfer(state,sm,{...net,pending:false},mac,true,true,true),false);
 assert.equal(canTransfer(state,device,net,mac,true,true,true),false);
 assert.equal(canTransfer(state,sm,net,'',true,true,true),false);
 assert.match(read('src/main.tsx'),/공유기 모델과 CPU LED, LAN 직결 및 설정 백업을 확인했으며 펌웨어 설치 위험을 이해하고 동의합니다/);
});
test('discovery is ARP candidate only; validates journal, adapter, source and route before lookup',()=>{
 const p=read('src-tauri/src/windows/network.ps1');const probe=p.slice(p.indexOf('function Probe {'),p.indexOf('try {\n    [IO.Directory]'));
 assert.ok(probe.indexOf('Read-Journal')<probe.indexOf('Get-PeerMac $i'));
 assert.ok(probe.indexOf('Check-Overlap $i')<probe.indexOf('Get-PeerMac $i'));
 assert.match(probe,/\$j\.model -ne \$env:SSHUB_MODEL/);assert.match(probe,/\$_.state -eq 'Preferred'/);
 assert.match(probe,/Get-NetNeighbor -InterfaceIndex \$i/);assert.match(probe,/\$_.State -eq 'Reachable'/);
 assert.match(p,/\$j.ip -notin @\('192.168.1.2','192.168.0.100'\)/);
 assert.match(p,/State -eq 'Permanent'\)\.Count -ne 0/);
 assert.doesNotMatch(probe,/Set-Address|Write-Journal|tftp|upload/i);
});
test('transfer rechecks peer under network lock and consumes image; final ACK is not installed',()=>{
 const n=read('src-tauri/src/network.rs'), m=read('src-tauri/src/main.rs'), f=read('src-tauri/src/firmware.rs'), ui=read('src/main.tsx');
 const block=n.slice(n.indexOf('pub fn with_recovery'),n.indexOf('pub struct RecoverySession'));
 assert.ok(block.indexOf('OPERATION.lock()')<block.indexOf('backend("probe",Some(req))'));
 assert.ok(block.indexOf('eq_ignore_ascii_case(expected_mac)')<block.indexOf('work(&session)'));
 assert.match(block,/check_session\(req\)\?/);assert.match(n,/OPERATION\.try_lock\(\)/);
 assert.match(m,/if !confirmed \|\| !transfer_enabled/);assert.match(m,/network::with_recovery/);
 assert.match(f,/cache.take\(\)/);assert.match(m,/recovery-progress/);
 assert.match(ui,/플래시 및 재부팅 성공은 아직 확인되지 않았습니다/);
 assert.match(ui,/자동 재전송하지 않습니다/);
});

test('기본 빌드는 두 지원 모델의 전송을 허용하고 미지원 환경과 시뮬레이션은 실제 전송하지 않는다',()=>{
 for(const d of demoDevices){
  const selected={...s,device:d.code};
  assert.equal(canTransfer(selected,{...d,transferSupported:true},net,mac,true,true,true),true);
  assert.equal(canTransfer(selected,d,net,mac,true,true,true),false);
  assert.equal(canTransfer(selected,{...d,transferSupported:false},net,mac,true,true,true),false);
  assert.equal(canTransfer({...selected,consent:false},{...d,transferSupported:true},net,mac,true,true,true),false);
  assert.equal(canTransfer({...selected,connected:false},{...d,transferSupported:true},net,mac,true,true,true),false);
 }
 assert.match(read('src/main.tsx'),/if\(!r\|\|busy\|\|demo\|\|!canTransfer/);
});
