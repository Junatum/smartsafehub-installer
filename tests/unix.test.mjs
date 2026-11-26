import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const u=read('src-tauri/src/unix_network.rs');
test('macOS and Linux are native targets, with unprivileged GUI and explicit lab gate',()=>{
 const m=read('src-tauri/src/main.rs'),n=read('src-tauri/src/network.rs');
 assert.match(m,/cfg!\(any\(target_os = "windows", target_os = "macos", target_os = "linux"\)\) && installer_engine::recovery::transfer_allowed/);
 assert.match(m,/libc::geteuid\(\) \} == 0/); assert.match(m,/RunEvent::ExitRequested/);assert.match(m,/api\.prevent_exit\(\)/);
 assert.match(n,/crate::unix_network::backend/);assert.match(n,/crate::unix_network::instance_lock/);
 assert.match(read('src-tauri/src/platform.rs'),/crate::unix_network::list_adapters/);
 assert.match(read('src-tauri/src/boot.rs'),/\/usr\/bin\/open/);assert.match(read('src-tauri/src/boot.rs'),/\/usr\/bin\/xdg-open/);
});
test('Unix mutations are fixed scoped aliases, not DHCP, DNS or permanent changes',()=>{
 const a=u.slice(u.indexOf('fn alias('),u.indexOf('fn directory('));
 assert.match(a,/"192\.168\.0\.100","netmask","255\.255\.255\.0","alias"/);assert.match(a,/"192\.168\.0\.100","-alias"/);
 assert.match(a,/"address",if add\{"add"\}else\{"del"\},"192\.168\.0\.100\/24","dev",name/);
 assert.doesNotMatch(u,/networksetup.*-set|nmcli.*modify|ip.*address.*flush|sudo -S/);
 assert.match(u,/do shell script cmd with administrator privileges/);assert.match(u,/quoted form of/);assert.match(u,/--disable-internal-agent/);
 assert.match(u,/linux_physical/);assert.match(u,/phy80211/);assert.match(u,/!base\.join\("master"\)/);
});
test('journal saved before mutation, orphaned authorization blocks recovery and wrong aliases are retained',()=>{
 const a=u.slice(u.indexOf('"apply"=>{'),u.indexOf('"probe"=>{'));
 assert.ok(a.indexOf('save(&Journal')<a.indexOf('alias(&n.name,true)'));
 assert.match(a,/if restore\(\)\.is_err\(\)/);
 const r=u.slice(u.indexOf('fn restore()'),u.indexOf('fn route_ok'));
 assert.ok(r.indexOf('check_auth_marker()?')<r.indexOf('alias(&n.name,false)'));
 assert.ok(r.indexOf('removal_safe')<r.indexOf('alias(&n.name,false)'));
 assert.ok(r.lastIndexOf('local_alias(n)?')<r.indexOf('fs::remove_file(journal_path()?)'));
 assert.match(u,/f\.sync_all\(\)/);assert.match(u,/libc::flock/);assert.match(u,/authorization-in-flight/);
});
test('recovery uses scoped dynamic ARP and explicit source route; boot remains read-only',()=>{
 const p=u.slice(u.indexOf('fn peer('),u.indexOf('pub fn backend'));
 assert.match(p,/route_ok\(n,source,target\)/);assert.match(p,/"-d",&t,"ifscope",&n.name/);assert.match(p,/"neigh","del",&t,"dev",&n.name/);
 assert.match(p,/fresh&&prior.is_some/);assert.match(u,/"-j","route","get",&target,"from",&source/);
 const b=u.slice(u.indexOf('"boot"=>{'),u.indexOf('_=>return Err',u.indexOf('"boot"=>{')));
 assert.match(b,/peer\(n,source,BOOT,false\)/);assert.doesNotMatch(b,/alias\(|privileged\(/);
});
test('CI compiles all three OS families and lab binaries are opt-in only',()=>{
 const ci=read('.github/workflows/ci.yml'),lab=read('.github/workflows/lab.yml');
 for(const text of [ci,lab]){assert.match(text,/macos-15/);assert.match(text,/macos-15-intel/);assert.match(text,/ubuntu-24\.04/);assert.match(text,/libwebkit2gtk-4\.1-dev/);}
 assert.match(lab,/unix-lab:\s*if: inputs\.confirmation == 'AX3000SE-LAB'/);
 assert.match(lab,/npm run \$\{\{ matrix\.script \}\} -- --features lab-transfer/);
 assert.doesNotMatch(ci,/npm run \$\{\{ matrix\.script \}\} -- --features lab-transfer/);
});
