import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const u=read('src-tauri/src/unix_network.rs');
test('macOS and Linux are native targets, with unprivileged GUI and supported-model transfer',()=>{
 const m=read('src-tauri/src/main.rs'),n=read('src-tauri/src/network.rs');
 assert.match(m,/cfg!\(any\(target_os = "windows", target_os = "macos", target_os = "linux"\)\) && installer_engine::recovery::transfer_allowed/);
 assert.match(m,/libc::geteuid\(\) \} == 0/); assert.match(m,/RunEvent::ExitRequested/);assert.match(m,/api\.prevent_exit\(\)/);
 assert.match(n,/crate::unix_network::backend/);assert.match(n,/crate::unix_network::instance_lock/);
 assert.match(read('src-tauri/src/platform.rs'),/crate::unix_network::list_adapters/);
 assert.match(read('src-tauri/src/boot.rs'),/\/usr\/bin\/open/);assert.match(read('src-tauri/src/boot.rs'),/\/usr\/bin\/xdg-open/);
});
test('Unix mutations are fixed scoped aliases, not DHCP, DNS or permanent changes',()=>{
 const a=u.slice(u.indexOf('fn alias('),u.indexOf('fn directory('));
 assert.match(a,/\[LOCAL,FAILSAFE_LOCAL\]\.contains\(&local\)/);
 assert.match(a,/&address,"netmask","255\.255\.255\.0","alias"/);assert.match(a,/&address,"-alias"/);
 assert.match(a,/"address",if add\{"add"\}else\{"del"\},&format!\("\{address\}\/24"\),"dev",name/);
 assert.doesNotMatch(u,/networksetup.*-set|nmcli.*modify|ip.*address.*flush|sudo -S/);
 assert.match(u,/do shell script cmd with administrator privileges/);assert.match(u,/quoted form of/);assert.match(u,/--disable-internal-agent/);
 assert.match(u,/linux_physical/);assert.match(u,/phy80211/);assert.match(u,/!base\.join\("master"\)/);
});
test('journal saved before mutation, orphaned authorization blocks recovery and wrong aliases are retained',()=>{
 const a=u.slice(u.indexOf('"apply"|"failsafe_apply"=>{'),u.indexOf('"probe"|"probe_wait"|"failsafe_probe"'));
 assert.ok(a.indexOf('save(&Journal')<a.indexOf('alias(&n.name,true,local)'));
 assert.match(a,/if restore\(\)\.is_err\(\)/);
 const r=u.slice(u.indexOf('fn restore()'),u.indexOf('fn route_ok'));
 assert.ok(r.indexOf('check_auth_marker()?')<r.indexOf('alias(&n.name,false,local)'));
 assert.ok(r.indexOf('removal_safe')<r.indexOf('alias(&n.name,false,local)'));
 assert.ok(r.lastIndexOf('local_alias_for(n,local)?')<r.indexOf('fs::remove_file(journal_path()?)'));
 assert.match(u,/f\.sync_all\(\)/);assert.match(u,/libc::flock/);assert.match(u,/authorization-in-flight/);
});
test('recovery uses scoped dynamic ARP and explicit source route; boot remains read-only',()=>{
 const p=u.slice(u.indexOf('fn peer('),u.indexOf('pub fn backend'));
 assert.match(p,/current_route\(n,source,target\)/);assert.match(p,/clear_mac_neighbor\(&n.name,&target.to_string\(\),mac_snapshot/);assert.match(p,/"neigh","del",&t,"dev",&n.name/);
 const clear=u.slice(u.indexOf('fn clear_mac_neighbor('),u.indexOf('fn neighbor('));
 assert.match(clear,/vec!\["-d",target\]/);assert.match(clear,/if entry.scoped \{args.extend_from_slice\(&\["ifscope",name\]\)/);assert.match(clear,/if e\.as_str\(\)!=COMMAND_FAILED/);assert.match(clear,/mac_entry\(&snapshot\(\)\?,name,target\)\?\.is_some_and\(\|entry\|entry.mac.is_some\(\)\)/);
 assert.match(p,/fresh&&neighbor\(n,target\)\?\.is_some/);assert.match(u,/"-j","route","get",&target,"from",&source/);
 const b=u.slice(u.indexOf('"boot"|"stock_boot"=>{'),u.indexOf('_=>return Err',u.indexOf('"boot"|"stock_boot"=>{')));
 assert.match(b,/peer\(n,source,target,false,false\)/);assert.doesNotMatch(b,/alias\(|privileged\(/);
});
test('운영체제 전용 도구는 해당 플랫폼에서만 컴파일하고 파서의 교차 플랫폼 테스트는 유지한다',()=>{
 const groups=[
  ['#[cfg(target_os = "linux")]', ['const IP_PATHS:', 'const PING_PATHS:', 'fn tool(', 'fn linux_physical(']],
  ['#[cfg(target_os = "macos")]', ['const IFCONFIG:', 'const ARP:', 'fn if_index(']],
  ['#[cfg(any(target_os = "linux", test))]', ['fn linux_ifconfig(']],
  ['#[cfg(any(target_os = "macos", test))]', ['fn mac_name(', 'fn mask_prefix(', 'fn mac_ports(', 'fn mac_ifconfig(', 'fn mac_neighbor(']],
 ];
 for(const [cfg,items] of groups)for(const item of items)assert.ok(u.includes(`${cfg}\n${item}`),item);
 assert.match(u,/\#\[test\] fn linux_physical_only\(/);
 assert.match(u,/\#\[test\] fn mac_adapters_and_addresses\(/);
 assert.match(u,/\#\[test\] fn scoped_dynamic_neighbor\(/);
});
