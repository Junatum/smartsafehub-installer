import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pilotHostKeyValid,pilotStageLabel} from '../src/recovery-pilot.ts';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const pin='AAAAC3NzaC1lZDI1NTE5AAAAI'+'A'.repeat(43);
test('pilot host key and progress messages are strictly bounded',()=>{
 assert.equal(pilotHostKeyValid(pin),true);
 for(const wrong of ['',pin+'\n',pin+'A','ssh-ed25519 '+pin,pin.slice(1),pin.slice(0,-1)+';'])assert.equal(pilotHostKeyValid(wrong),false);
 // The native validation independently rejects all whitespace.
 assert.equal(pilotStageLabel('ready'),'자동 복구 환경 확인 완료 · 취소 요청 중…');
 for(const stage of ['__proto__','constructor','unknown'])assert.equal(pilotStageLabel(stage),'자동 복구 시험 중…');
});
test('pilot command is journaled, cannot issue an OEM receipt, and leaves manual route intact',()=>{
 const main=read('src-tauri/src/main.rs'),ui=read('src/main.tsx'),pilot=read('src-tauri/src/recovery_pilot.rs');
 const command=main.slice(main.indexOf('async fn recovery_pilot_test'),main.indexOf('async fn failsafe_window_hint'));
 assert.match(command,/!isolated.*request.model!=oem_recovery::MODEL/);
 assert.match(command,/network::with_failsafe/);assert.match(command,/session.restore\(\)/);
 assert.doesNotMatch(command,/prepare_recovery|take_stock|transfer_stock|firmware::/);
 assert.match(pilot,/RECOVERY_PILOT_READY schema=1 model=iptime,ax3000sm session=\{id\} root=ro-squashfs overlay=unmounted/);
 assert.match(pilot,/RECOVERY_PILOT_ARMED session=\{id\}/);
 assert.match(pilot,/RECOVERY_PILOT_CANCELLED/);
 assert.doesNotMatch(pilot,/ubirmvol|mount_root|firstboot|sh -s|recovery_entry|accept-new/);
 const run=ui.slice(ui.indexOf('async function runRecoveryPilot'),ui.indexOf('async function verifyStockFailsafe'));
 assert.match(run,/!pilotMode/);assert.match(run,/resetFailsafe\(\)/);
 assert.doesNotMatch(run,/setFailsafeVerified\(true\)|setStockPrepared|stock_prepare_recovery/);
 assert.match(ui,/!pilotMode&&failsafeVerified&&!stockPrepError/);
 assert.match(ui,/기존 수동 WPS 진입/);
});
test('pilot uses pinned SSH, isolated source and password channel instead of argv or environment password',()=>{
 const native=read('src-tauri/src/recovery_pilot.rs'),ui=read('src/RecoveryPilot.tsx');
 for(const option of ['StrictHostKeyChecking=yes','HostKeyAlgorithms=ssh-ed25519','GlobalKnownHostsFile=none','IdentityAgent=none','ClearAllForwardings=yes','192.168.1.100','NumberOfPasswordPrompts=1','SSH_ASKPASS_REQUIRE'])assert.ok(native.includes(option),option);
 assert.match(native,/TcpListener::bind\(\(std::net::Ipv4Addr::LOCALHOST,0\)\)/);
 assert.match(native,/token.as_slice\(\)==self.token.as_bytes\(\)/);
 assert.match(native,/socket.write_all\(&self.password.0\)/);
 assert.doesNotMatch(native,/\.env\([^\n]*password|\.args?\([^\n]*password\.0|fs::write\([^\n]*password/);
 assert.match(native,/getrandom::fill/);assert.match(native,/remove_dir_all/);
 assert.match(ui,/password.current.value=''/);assert.doesNotMatch(ui,/localStorage|sessionStorage|console\.log/);
});
