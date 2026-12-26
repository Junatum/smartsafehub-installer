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
 assert.equal([...auth.matchAll(/Broker::new\(name,service\)\?/g)].length,1);
 assert.equal([...auth.matchAll(/Command::new\("\/usr\/bin\/osascript"\)/g)].length,1);
 assert.match(auth,/let _guard=SessionGuard;\s*work\(\)/);
 assert.match(auth,/impl Drop for SessionGuard/);
});

test('macOS 권한 도우미는 시작할 때 정한 장치와 고정된 네트워크 명령만 실행한다',()=>{
 const helper=auth.split('const HELPER: &str = r#"')[1].split('"#;')[0];
 const script=auth.split('const SCRIPT: &str = r#"')[1].split('"#;')[0];
 assert.equal([...auth.matchAll(/with administrator privileges/g)].filter(m=>m.index<auth.indexOf('#[cfg(test)]')).length,1);
 assert.match(script,/do shell script cmd with administrator privileges/);
 assert.match(script,/quoted form of \(contents of a\)/);
 assert.doesNotMatch(helper+script,/sudo|password|eval|\/bin\/sh/);
 // Every command is a fixed absolute path; anything else ends the helper.
 const commands=[...helper.matchAll(/^ +([a-z-]+)\) set -- (\S+) /gm)].map(m=>[m[1],m[2]]);
 assert.equal(commands.length,11);
 for(const [,path] of commands)assert.ok(['/sbin/ifconfig','/usr/sbin/networksetup','/usr/sbin/arp'].includes(path),path);
 assert.match(helper,/\*\) exit 0 ;;/);
 assert.equal([...helper.matchAll(/"\$@"/g)].length,1);
 for(const ip of helper.match(/\d+\.\d+\.\d+\.\d+/g))assert.ok(['192.168.1.1','192.168.1.100','192.168.1.101','192.168.0.1','192.168.0.100','192.168.0.101','255.255.255.0','0.0.0.0'].includes(ip),ip);
 // Limits: owner process, private request directory and one hour.
 assert.match(helper,/while \[ "\$ticks" -lt 12000 \] && \[ -d "\$work" \] && \/bin\/kill -0 "\$owner"/);
 assert.match(auth,/WORKER_AGE: Duration = Duration::from_secs\(3300\)/);
 // Root reads no links and writes only inside its own new directory.
 assert.match(helper,/\[ -f "\$req" \] && \[ ! -L "\$req" \]/);
 assert.match(helper,/\/bin\/mkdir -m 755 "\$out" \|\| exit 0/);
 assert.ok(helper.indexOf('/bin/mkdir')<helper.indexOf('/bin/rm -rf "$out"'));
 for(const m of helper.matchAll(/> ("[^"]+")/g))assert.match(m[1],/^"\$out\//);
 assert.match(auth,/const REPLY_ROOT: &str = "\/private\/var\/run";/);
 assert.match(auth,/mode\(0o700\)/);
 assert.match(auth,/mode\(0o600\)/);
 assert.match(auth,/\.take\(65\)/);
 assert.match(auth,/if !valid_reply\(&value\) \{return Err/);
});

test('macOS 권한은 작업 단계 사이에 이어 쓰고 작업이 끝나거나 앱을 닫으면 버린다',()=>{
 const worker=auth.slice(auth.indexOf('fn call_worker'),auth.indexOf('#[derive(Default)]'));
 assert.match(worker,/w\.name==name && w\.service==service && w\.reusable\(\)\?/);
 assert.equal([...auth.matchAll(/\.call\(action\)/g)].length,1);
 assert.match(worker,/starts_with\("SSHUB_EXIT_"\)\) \{drop\(slot\.take\(\)\);\}/);
 const restore=unix.slice(unix.indexOf('fn restore()'),unix.indexOf('fn restore_mac()'));
 assert.match(restore,/let stage=crate::mac_pilot_auth::active\(\);[\s\S]*?end_recovery\(\);if !stage \{crate::mac_pilot_auth::finish\(\);\}/);
 const close=network.slice(network.indexOf('pub fn close()'),network.indexOf('pub fn end_task()'));
 assert.match(close,/if result\.is_ok\(\) \{crate::mac_pilot_auth::finish\(\);\}/);
 const end=network.slice(network.indexOf('pub fn end_task()'),network.indexOf('pub fn end_task()')+300);
 assert.match(end,/OPERATION\.try_lock\(\)[\s\S]*?recovery_active\(\)==Ok\(false\)[\s\S]*?finish\(\)/);
 assert.match(main,/fn firmware_clear\(\) -> Result<\(\), String> \{ network::end_task\(\);/);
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
 assert.match(auth,/recovery_action\(exe,args,&scope.name,&scope.service\)\.ok_or\(ERROR\)/);
 assert.match(auth,/if self.in_flight \{return Err/);
 assert.match(auth,/call_worker\(&scope.name,&scope.service,action\)/);
 assert.match(unix,/if crate::mac_pilot_auth::recovery_active\(\)\? \{[\s\S]*?if j.failsafe \{return Err[\s\S]*?with_auth_marker\(\|\|crate::mac_pilot_auth::run_recovery\(exe,args,&j.name\)\)/);
 assert.match(unix,/let result=restore_mac\(\);[\s\S]*?mac_pilot_auth::end_recovery\(\);if !stage[^\n]*\s*result/);
 assert.match(auth,/value if value=="SSHUB_AUTH_UNKNOWN"=>Err/);
});

test('journaled rollback after relaunch gets one bound scope; unknown commands never replay',()=>{
 const restore=unix.slice(unix.indexOf('fn restore_mac()'),unix.indexOf('fn restore_inner()'));
 assert.ok(restore.indexOf('check_auth_marker()?')<restore.indexOf('bind_service'));
 assert.ok(restore.indexOf('n.name!=j.name')<restore.indexOf('bind_service'));
 assert.match(restore,/if j\.failsafe[\s\S]*?scoped\(\|\|\{[\s\S]*?bind_service\(&j.name,service\)\?;[\s\S]*?restore_inner\(\)/);
 assert.match(restore,/begin_recovery_service\(&j.name,service\)\?;/);
 const scoped=auth.slice(auth.indexOf('pub fn run(exe:'),auth.indexOf('// Ordinary bootloader'));
 assert.ok(scoped.indexOf('if scope.added {return Err')<scoped.indexOf('call_worker('));
 assert.match(scoped,/failsafe_action\(exe,args,&name,&scope\.service\)\.ok_or\(ERROR\)/);
 assert.match(unix,/bind_service\(&n.name,j.dhcp.as_ref\(\).map_or/);
});
