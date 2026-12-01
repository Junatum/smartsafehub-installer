import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pilotStageLabel} from '../src/recovery-pilot.ts';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('pilot progress messages are strictly bounded',()=>{
 assert.equal(pilotStageLabel('security_check'),'공유기 보안 연결 확인 중…');
 assert.equal(pilotStageLabel('ready'),'자동 복구 환경 확인 완료 · 취소 요청 중…');
 for(const stage of ['__proto__','constructor','unknown'])assert.equal(pilotStageLabel(stage),'자동 복구 시험 중…');
});
test('pilot command is journaled, cannot issue an OEM receipt, and leaves manual route intact',()=>{
 const main=read('src-tauri/src/main.rs'),ui=read('src/main.tsx'),pilot=read('src-tauri/src/recovery_pilot.rs');
 const command=main.slice(main.indexOf('async fn recovery_pilot_test'),main.indexOf('async fn stock_prepare_auto'));
 assert.match(command,/!isolated.*request.model!=oem_recovery::MODEL/);
 assert.match(command,/network::with_failsafe/);assert.match(command,/session.restore\(\)/);
 assert.doesNotMatch(command,/prepare_recovery|take_stock|transfer_stock|firmware::/);
 assert.match(pilot,/RECOVERY_PILOT_READY schema=1 model=iptime,ax3000sm session=\{id\} root=ro-squashfs overlay=unmounted/);
 assert.match(pilot,/RECOVERY_PILOT_ARMED session=\{id\}/);
 assert.match(pilot,/RECOVERY_PILOT_CANCELLED/);
 assert.doesNotMatch(pilot,/ubirmvol|mount_root|firstboot|sh -s|recovery_entry|accept-new/);
 const run=ui.slice(ui.indexOf('async function runRecoveryPilot'),ui.indexOf('async function runAutoRestore'));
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

test('automatic LAN1 key discovery is native, credential-free and before password authentication',()=>{
 const engine=read('engine/src/boot.rs'),native=read('src-tauri/src/recovery_pilot.rs'),main=read('src-tauri/src/main.rs'),ui=read('src/RecoveryPilot.tsx'),app=read('src/main.tsx');
 const fetch=engine.slice(engine.indexOf('pub fn recovery_key('),engine.indexOf('#[cfg(test)]'));
 assert.match(fetch,/source != Ipv4Addr::new\(192,168,1,100\)/);
 for(const token of ['no_proxy()','redirect(Policy::none())','local_address','X-SmartSafeHub-Recovery','MAX_RECOVERY_KEY+1'])assert.ok(fetch.includes(token),token);
 assert.doesNotMatch(fetch,/password|Authorization|Cookie|\.post\(/i);
 const mode=native.slice(native.indexOf('fn run_mode('),native.indexOf('#[cfg(test)]'));
 const key=mode.indexOf('installer_engine::boot::recovery_key(session.source)');
 assert.ok(mode.indexOf('session.verify()?')<key);
 assert.ok(key<mode.indexOf('session.verify()?',key));
 assert.ok(key<mode.indexOf('known_hosts'));
 assert.ok(mode.indexOf('known_hosts')<mode.indexOf('Some(password)'));
 assert.match(mode,/reply.exact\(&support\)/);
 const commands=main.slice(main.indexOf('async fn recovery_pilot_test'),main.indexOf('async fn failsafe_window_hint'));
 assert.doesNotMatch(commands,/host_key/);assert.doesNotMatch(ui,/hostKey|Base64|공개키|UART/);assert.doesNotMatch(app,/hostKey/);
 assert.match(ui,/LAN1에 PC를 케이블로 직접 연결/);assert.match(ui,/스위치나 허브를 사용하지 마세요/);
});
