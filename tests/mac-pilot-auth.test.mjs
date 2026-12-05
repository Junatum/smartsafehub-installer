import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const auth=read('src-tauri/src/mac_pilot_auth.rs');
const unix=read('src-tauri/src/unix_network.rs');
const network=read('src-tauri/src/network.rs');
const main=read('src-tauri/src/main.rs');

test('macOS 수동 및 자동 복구는 동일한 제한된 AppleScript 인증 세션을 사용한다',()=>{
 const pilot=main.slice(main.indexOf('async fn recovery_pilot_test'),main.indexOf('async fn failsafe_window_hint'));
 assert.match(pilot,/network::with_failsafe\(&request/);
 const manual=main.slice(main.indexOf('async fn stock_verify_failsafe'),main.indexOf('async fn recovery_pilot_test'));
 assert.match(manual,/network::with_failsafe\(&request/);
 assert.doesNotMatch(manual,/with_failsafe_pilot/);
 const prepare=main.slice(main.indexOf('async fn stock_prepare_recovery'),main.indexOf('fn firmware_clear'));
 assert.match(prepare,/network::with_failsafe\(&request/);
 const wrapper=network.slice(network.indexOf('pub fn with_failsafe'),network.indexOf('fn with_failsafe_inner'));
 assert.match(wrapper,/crate::mac_pilot_auth::scoped\(\|\|with_failsafe_inner\(req,work\)\)/);
 assert.match(wrapper,/#\[cfg\(not\(target_os="macos"\)\)\]\s*\{ with_failsafe_inner\(req,work\) \}/);
 assert.match(auth,/if scope\.broker\.is_none\(\)[\s\S]*?scope\.broker=Some\(Broker::new\(name\)\?\)/);
 assert.equal([...auth.matchAll(/Command::new\("\/usr\/bin\/osascript"\)/g)].length,1);
 assert.match(auth,/let _guard=SessionGuard;\s*work\(\)/);
 assert.match(auth,/impl Drop for SessionGuard/);
});

test('macOS 인증 세션은 선택한 장치의 정해진 네트워크 명령만 실행한다',()=>{
 const script=auth.split('const SCRIPT: &str = r#"')[1].split('"#;')[0];
 assert.equal([...script.matchAll(/with administrator privileges/g)].length,1);
 assert.match(script,/repeat 1200 times/);
 assert.match(script,/set nic to quoted form of/);
 assert.match(script,/set cmd to "\/sbin\/ifconfig " & nic & " inet 192\.168\.1\.100 netmask 255\.255\.255\.0 alias"/);
 assert.match(script,/set cmd to "\/sbin\/ifconfig " & nic & " inet 192\.168\.1\.100 -alias"/);
 assert.match(script,/set cmd to "\/usr\/sbin\/arp -d 192\.168\.1\.1 ifscope " & nic/);
 assert.match(script,/else\s+return\s+end if/);
 assert.doesNotMatch(script,/set cmd to verb|do shell script verb|sudo|password|192\.168\.0\./);
 assert.match(auth,/action\(exe,args,&broker\.name\)\.or_else\(\|\|service_action\(exe,args,&scope.service,false\)\)\.ok_or\(ERROR\)/);
 assert.match(auth,/action==Action::Add && scope\.added/);
 assert.match(auth,/mode\(0o700\)/);
 assert.match(auth,/mode\(0o600\)/);
 assert.match(auth,/\.take\(65\)/);
 assert.match(auth,/if !valid_reply\(&value\) \{return Err/);
});

test('macOS 권한 요청이 불명확하면 복구 기록을 유지하고 임의 재실행하지 않는다',()=>{
 const marker=unix.slice(unix.indexOf('fn with_auth_marker'),unix.indexOf('// Stable, redacted messages'));
 assert.ok(marker.indexOf('f.sync_all()')<marker.indexOf('let result=work()?'));
 assert.ok(marker.indexOf('let result=work()?')<marker.indexOf('fs::remove_file(p)'));
 assert.match(unix,/with_auth_marker\(\|\|\{let result=crate::mac_pilot_auth::run\(exe,args\)\?;if result=="SSHUB_AUTH_UNKNOWN"/);
 assert.match(auth,/if self\.in_flight \{return Err/);
 assert.match(auth,/self\.in_flight=true;[\s\S]*?fs::rename\(&tmp,&request\)/);
 assert.match(auth,/if !valid_reply\(&value\) \{return Err[\s\S]*?self\.in_flight=false;/);
 assert.match(auth,/Instant::now\(\)>=deadline \{return Err/);
 assert.match(auth,/if !self\.in_flight \{let _=child\.kill\(\);let _=child\.wait\(\);\}/);
 assert.match(auth,/else \{let _=std::thread::spawn\(move \|\| \{let _=child\.wait\(\);\}\);\}/);
 assert.match(unix,/check_auth_marker\(\)\?;\s*let Some\(j\)=journal/);
 assert.match(network,/finish_recovery\(\|\| \{\s*let \(source,peer_mac\)=failsafe_target/);
});


test('일반 macOS 설치는 journal과 동일한 어댑터에서 인증 세션을 여러 단계에 재사용한다',()=>{
 const apply=unix.slice(unix.indexOf('"apply"|"failsafe_apply"=>{'),unix.indexOf('"probe"|"probe_wait"|"failsafe_probe"'));
 assert.ok(apply.indexOf('save(&j)')<apply.indexOf('begin_recovery(&n.name)'));
 assert.ok(apply.indexOf('begin_recovery(&n.name)')<apply.indexOf('alias(&n.name,true,local)'));
 assert.match(apply,/if !failsafe \{if let Some\(service\)=&j.dhcp\{crate::mac_pilot_auth::begin_recovery_service/);
 assert.match(auth,/static RECOVERY: Mutex<Option<RecoveryScope>> = Mutex::new\(None\)/);
 assert.match(auth,/scope.name!=journal_name/);
 assert.match(auth,/action_for\(exe,args,&scope.name,true\)\.or_else\(\|\|boot_action\(exe,args,&scope.name\)\)\.or_else\(\|\|service_action\(exe,args,&scope.service,true\)\)\.ok_or\(ERROR\)/);
 assert.match(auth,/if self.in_flight \{return Err/);
 assert.match(auth,/if !broker.recovery_reusable\(\)\? \{drop\(scope.broker.take\(\)\);\}/);
 assert.match(auth,/scope.broker.is_none\(\)\{scope.broker=Some\(Broker::start_service\(&scope.name,&recovery_script\(\),&scope.service\)\?\);\}/);
 assert.match(unix,/if crate::mac_pilot_auth::recovery_active\(\)\? \{[\s\S]*?if j.failsafe \{return Err[\s\S]*?with_auth_marker\(\|\|crate::mac_pilot_auth::run_recovery\(exe,args,&j.name\)\)/);
 assert.match(unix,/let result=restore_mac\(\);[\s\S]*?mac_pilot_auth::end_recovery\(\);\s*result/);
 assert.match(auth,/Ok\(value\) if value=="SSHUB_AUTH_UNKNOWN"=>\{drop\(scope.broker.take\(\)\);Err/);
 assert.match(auth,/ownerPid/);
});

test('journaled rollback after relaunch gets one bound scope; unknown commands never replay',()=>{
 const restore=unix.slice(unix.indexOf('fn restore_mac()'),unix.indexOf('fn restore_inner()'));
 assert.ok(restore.indexOf('check_auth_marker()?')<restore.indexOf('bind_service'));
 assert.ok(restore.indexOf('n.name!=j.name')<restore.indexOf('bind_service'));
 assert.match(restore,/if j\.failsafe[\s\S]*?scoped\(\|\|\{[\s\S]*?bind_service\(&j.name,service\)\?;[\s\S]*?restore_inner\(\)/);
 assert.match(restore,/begin_recovery_service\(&j.name,service\)\?;/);
 const scoped=auth.slice(auth.indexOf('pub fn run(exe:'),auth.indexOf('// Ordinary bootloader'));
 assert.ok(scoped.indexOf('scope.added')<scoped.indexOf('broker.recovery_reusable()?'));
 assert.match(scoped,/if !broker\.recovery_reusable\(\)\? \{/);
 assert.match(scoped,/if action==Action::Add \{scope.added=true;\}/);
 assert.equal([...scoped.matchAll(/\.call\(action\)/g)].length,1);
 assert.match(unix,/bind_service\(&n.name,j.dhcp.as_ref\(\).map_or/);
});
