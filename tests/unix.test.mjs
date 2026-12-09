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
test('Unix mutations are fixed scoped aliases and journaled AX3000SM macOS DHCP changes only',()=>{
 const a=u.slice(u.indexOf('fn alias('),u.indexOf('fn directory('));
 assert.match(a,/\[LOCAL,FAILSAFE_LOCAL\]\.contains\(&local\)/);
 assert.match(a,/&address,"netmask","255\.255\.255\.0","alias"/);assert.match(a,/&address,"-alias"/);
 assert.match(a,/"address",if add\{"add"\}else\{"del"\},&format!\("\{address\}\/24"\),"dev",name/);
 assert.doesNotMatch(u,/networksetup.*-set(?:dns|v6|additionalroutes)|nmcli.*modify|ip.*address.*flush|sudo -S/);
 assert.match(u,/do shell script cmd with administrator privileges/);assert.match(u,/quoted form of/);assert.match(u,/--disable-internal-agent/);
 assert.match(u,/linux_physical/);assert.match(u,/phy80211/);assert.match(u,/!base\.join\("master"\)/);
});
test('journal saved before mutation, orphaned authorization blocks recovery and wrong aliases are retained',()=>{
 const a=u.slice(u.indexOf('"apply"|"failsafe_apply"=>{'),u.indexOf('"probe"|"probe_wait"|"failsafe_probe"'));
 assert.ok(a.indexOf('save(&j)')<a.indexOf('alias(&n.name,true,local)'));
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
 const b=u.slice(u.indexOf('"boot"|"stock_boot"|"boot_pending"|"stock_pending"=>{'),u.indexOf('_=>return Err',u.indexOf('"boot"|"stock_boot"|"boot_pending"|"stock_pending"=>{')));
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


test('macOS bootloader discovery repairs only a missing journaled alias before ARP and never during final transfer',()=>{
 const n=read('src-tauri/src/network.rs');
 const p=n.slice(n.indexOf('pub fn probe(req:'),n.indexOf('fn probe_attempts'));
 assert.ok(p.indexOf('check_session(req)?')<p.indexOf('backend("probe_prepare",Some(req))?'));
 assert.ok(p.indexOf('backend("probe_prepare",Some(req))?')<p.indexOf('probe_recovery(req,false)'));
 const final=n.slice(n.indexOf('pub fn with_recovery'),n.indexOf('pub struct RecoverySession'));
 assert.doesNotMatch(final,/probe_prepare/);
 const repair=u.slice(u.indexOf('fn prepare_mac_recovery_probe'),u.indexOf('pub fn backend'));
 assert.ok(repair.indexOf('selected(&all,r)?')<repair.indexOf('recovery_alias_missing(n,&all,j,r)?'));
 assert.ok(repair.indexOf('check_alias_not_dhcp(n,LOCAL)?')<repair.indexOf('if missing {alias(&n.name,true,LOCAL)?;}'));
 assert.ok(repair.indexOf('if missing {alias(&n.name,true,LOCAL)?;}')<repair.indexOf('for attempt in 0..10'));
 assert.equal((repair.match(/alias\(&n.name,true,LOCAL\)/g)||[]).length,1);
 assert.match(u,/fn mac_recovery_alias_repair_only_when_missing_and_owned_by_session/);
});
test('macOS scoped bootloader route and all TFTP paths require the same interface before any packet',()=>{
 const n=read('src-tauri/src/network.rs'),main=read('src-tauri/src/main.rs'),tftp=read('engine/src/tftp.rs'),r=read('engine/src/recovery.rs');
 assert.match(u,/source==LOCAL&&target==REMOTE \{return mac_direct_route\(n,target,true\);\}/);
 assert.match(u,/source==FAILSAFE_LOCAL&&target==BOOT \{return mac_direct_route\(n,target,false\);\}/);
 assert.match(n,/let index:libc::c_uint=self.request.index/);
 assert.match(n,/libc::IP_BOUND_IF/);
 assert.ok(n.indexOf("verify_mac_transfer_interface(self.request)")<n.indexOf("libc::setsockopt"));
 assert.equal((main.match(/&mut stats,&mut setup\)/g)||[]).length,3);
 assert.match(main,/let mut setup=\|socket:&std::net::UdpSocket\|\{\s*session\.configure_transfer_socket\(socket\)\?;/);
 assert.equal((r.match(/tftp::upload_with_socket_setup\(/g)||[]).length,3);
 assert.ok(tftp.indexOf('if let Err(e)=setup(&socket)')<tftp.indexOf('let mut wrq = vec![0,2]'));
 assert.match(tftp,/fn socket_setup_failure_sends_no_datagrams/);
});
