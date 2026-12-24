import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pilotStageLabel} from '../src/recovery-pilot.ts';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('pilot progress messages are strictly bounded',()=>{
 assert.equal(pilotStageLabel('security_check'),'공유기 보안 연결 확인 중…');
 assert.equal(pilotStageLabel('ready'),'복구 모드 확인 완료 · 정상 부팅으로 복귀 요청 중…');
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
 assert.match(ui,/복구 방법 선택/);assert.match(ui,/자동 진입/);assert.match(ui,/수동 WPS 진입/);
 assert.ok(ui.indexOf('자동 진입')<ui.indexOf('수동 WPS 진입'));
});
test('pilot uses pinned SSH, isolated source and password channel instead of argv or environment password',()=>{
 const native=read('src-tauri/src/recovery_pilot.rs'),ui=read('src/RecoveryPilot.tsx');
 for(const option of ['StrictHostKeyChecking=yes','HostKeyAlgorithms=ssh-ed25519','GlobalKnownHostsFile=none','IdentityAgent=none','ClearAllForwardings=yes','192.168.1.100','NumberOfPasswordPrompts=1','SSH_ASKPASS_REQUIRE'])assert.ok(native.includes(option),option);
 assert.match(native,/TcpListener::bind\(\(std::net::Ipv4Addr::LOCALHOST,0\)\)/);
 assert.match(native,/token.as_slice\(\)==self.token.as_bytes\(\)/);
 assert.match(native,/socket.write_all\(&self.password.0\)/);
 assert.doesNotMatch(native,/\.env\([^\n]*password|\.args?\([^\n]*password\.0|fs::write\([^\n]*password/);
 assert.match(native,/getrandom::fill/);assert.match(read('src-tauri/src/ssh_client.rs'),/remove_dir_all/);
 assert.match(ui,/password.current.value=''/);assert.doesNotMatch(ui,/localStorage|sessionStorage|console\.log/);
});

test('automatic LAN1 key discovery is native, credential-free and before password authentication',()=>{
 const engine=read('engine/src/boot.rs'),native=read('src-tauri/src/recovery_pilot.rs'),main=read('src-tauri/src/main.rs'),ui=read('src/RecoveryPilot.tsx'),app=read('src/main.tsx');
 const fetch=engine.slice(engine.indexOf('pub fn recovery_key('),engine.indexOf('#[cfg(test)]',engine.indexOf('pub fn recovery_key(')));
 assert.match(fetch,/source != Ipv4Addr::new\(192,168,1,100\)/);
 assert.ok(fetch.includes("key_http(&client, RECOVERY_KEY_URL, model)"));
 assert.ok(fetch.includes("model_recovery_key(source, crate::devices::Q)"));
 assert.doesNotMatch(fetch,/q-link/);
 for(const token of ['no_proxy()','redirect(Policy::none())','local_address','query(&[("schema", "1")])','MAX_RECOVERY_KEY+1'])assert.ok(fetch.includes(token),token);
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
 assert.match(ui,/LAN1에 PC를 케이블로 직접 연결/);assert.match(ui,/스위치나 허브를 사용하지 마세요/);assert.match(app,/공유기 LAN1/);
});

test('automatic key failure categories are bounded and do not authorize a recovery receipt',async()=>{
 const {recoveryKeyFailure,canResetRecoveryKeyFailure,diagnosticCodes}=await import('../src/diagnostics.ts');
 const native=read('src-tauri/src/recovery_pilot.rs'),engine=read('engine/src/boot.rs'),diag=read('src-tauri/src/diagnostics.rs');
 for(const name of ['SOURCE','TRANSPORT','MISSING','FORBIDDEN','REDIRECT','HTTP','INVALID']){
  const code=`pilot_key_${name.toLowerCase()}`;
  assert.equal(recoveryKeyFailure(`[RECOVERY_KEY_${name}] fixed message`),code);
  assert.ok(diagnosticCodes.includes(code));assert.ok(engine.includes(`RECOVERY_KEY_${name}`));
  assert.ok(diag.includes(`PilotKey${name[0]}${name.slice(1).toLowerCase()}`));
 }
 for(const error of [null,{},'RECOVERY_KEY_MISSING','[RECOVERY_KEY_UNKNOWN]','prepare failed [RECOVERY_KEY_MISSING]'])assert.equal(recoveryKeyFailure(error),null);
 assert.equal(canResetRecoveryKeyFailure('[RECOVERY_KEY_MISSING] fixed message 기존 PC 네트워크 설정을 자동 복원했습니다.'),true);
 assert.equal(canResetRecoveryKeyFailure('[RECOVERY_KEY_MISSING] 자동 복원 실패: journal'),false);
 assert.equal(canResetRecoveryKeyFailure('prepare failed 기존 PC 네트워크 설정을 자동 복원했습니다.'),false);
 assert.match(native,/recovery_key\(session.source\).map_err/);
 assert.match(engine,/404 \| 410 => Err\(RecoveryKeyError::Missing\)/);
 assert.match(engine,/401 \| 403 => Err\(RecoveryKeyError::Forbidden\)/);
 assert.match(engine,/300\.\.=399 => Err\(RecoveryKeyError::Redirect\)/);
});

test('new OEM recovery cannot display or reuse stale bootloader discovery and pre-auth failure requires explicit choice',()=>{
 const app=read('src/main.tsx');
 const reset=app.slice(app.indexOf('function resetRecoveryDiscovery'),app.indexOf('async function clearFirmware'));
 for(const token of ['setGuideReady(false)','setActive(false)','probeStarted.current=false',"setPeer('')",'setFlashConfirmed(false)','setStockDirectBoot(false)',"setProbeState('idle')"])assert.ok(reset.includes(token),token);
 const clear=app.slice(app.indexOf('async function clearFirmware'),app.indexOf('async function selectDevice'));
 assert.match(clear,/resetRecoveryDiscovery\(\)/);
 const restore=app.slice(app.indexOf('async function runAutoRestore'),app.indexOf('async function verifyStockFailsafe'));
 assert.match(restore,/resetRecoveryDiscovery\(\)/);
 assert.match(app,/\(!stock\|\|stockPrepared\)&&\(guideReady\|\|probeState==='failed'\)/);
 assert.match(app,/!r\|\|\(stock&&!stockPrepared\)\|\|!native\|\|!shouldAutoProbe/);
 const retry=app.slice(app.indexOf('function resetKeyFailure'),app.indexOf('function back'));
 assert.match(retry,/busy\|\|networkBlocked\|\|!stock\|\|stockPrepared\|\|!canResetRecoveryKeyFailure/);
 assert.doesNotMatch(retry,/invoke\(|setStockPrepared|setFailsafeVerified\(true\)/);
 assert.match(app,/onClick=\{\(\)=>resetKeyFailure\(true\)\}/);
});

test('복원 공간 검사 오류는 제한된 진단 코드만 기록하며 자동 재시도를 허용하지 않는다',async()=>{
 const {recoveryInspectFailure,canResetRecoveryKeyFailure,diagnosticCodes}=await import('../src/diagnostics.ts');
 for(const kind of ['CONNECT','AUTH','COMMAND','REMOTE']){
  const message=`[RECOVERY_INSPECT_${kind}] private detail`;
  const code=`pilot_inspect_${kind.toLowerCase()}`;
  assert.equal(recoveryInspectFailure(message),code);
  assert.ok(diagnosticCodes.includes(code));
  assert.equal(canResetRecoveryKeyFailure(message+' 기존 PC 네트워크 설정을 자동 복원했습니다.'),false);
  assert.ok(read('src-tauri/src/diagnostics.rs').includes(`PilotInspect${kind[0]}${kind.slice(1).toLowerCase()}`));
 }
 assert.equal(recoveryInspectFailure('[RECOVERY_INSPECT_SECRET]'),null);
 assert.equal(recoveryInspectFailure('prefix [RECOVERY_INSPECT_AUTH]'),null);
});
