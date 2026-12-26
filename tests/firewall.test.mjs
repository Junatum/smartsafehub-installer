import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {diagnosticCodes} from '../src/diagnostics.ts';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('Windows TFTP rule scoped to native socket and confirmed transfer, never an IPC command',()=>{
 const main=read('src-tauri/src/main.rs'), native=read('src-tauri/src/firewall.rs'), ps=read('src-tauri/src/windows/firewall.ps1');
 assert.match(main,/session\.configure_transfer_socket\(socket\)\?;[\s\S]*firewall::Permit::open\(&request,socket\)/);
 assert.match(main,/let transfer_result=\{\s*let mut setup=[\s\S]*match \(&image,&stock\) \{[^]*?\n\s*\}\n\s*\};\s*#\[cfg\(windows\)\]\s*if let Some\(permit\)=permit \{\s*let code=if permit\.finish\(\)/);
 assert.doesNotMatch(main,/\bdrop\(setup\)/);
 assert.doesNotMatch(main.match(/generate_handler!\[[^\]]*\]/)[0],/firewall/);
 assert.match(native,/socket\.local_addr\(\)/);assert.match(native,/std::env::current_exe\(\)/);
 assert.match(ps,/-Protocol UDP -LocalPort \$port -LocalAddress '192\.168\.0\.100' -RemoteAddress '192\.168\.0\.1'/);
 assert.match(ps,/-InterfaceAlias \$alias -Profile Any -EdgeTraversalPolicy Block/);
 assert.doesNotMatch(ps,/Set-NetFirewallProfile|Disable-NetFirewall|Invoke-Expression/);
});
test('worker serializes stale-rule cleanup, closes on EOF, and never deletes other rules',()=>{
 const ps=read('src-tauri/src/windows/firewall.ps1'),native=read('src-tauri/src/firewall.rs'),net=read('src-tauri/src/network.rs');
 assert.match(ps,/Global\\SmartSafeHub-Installer-TFTP-v1/);assert.match(ps,/AbandonedMutexException/);
 assert.match(ps,/\$r\.Group -ceq \$group -and \$r\.Description -ceq \$marker/);assert.match(ps,/Remove-NetFirewallRule -InputObject \$r/);
 assert.match(ps,/\[Console\]::In\.Read\(\)/);assert.match(ps,/finally\s*\{[\s\S]*Clear-TftpRules/);
 assert.match(native,/recv_timeout\(LIMIT\)/);assert.match(native,/drop\(self\.child\.stdin\.take\(\)\)/);
 assert.match(net,/if op=="apply" \{crate::firewall::ensure_clean\(\)\?;\}/);assert.match(net,/s\.pending\|=crate::firewall::pending\(\)/);
 assert.match(net,/backend\("restore",None\);[\s\S]*firewall::ensure_clean\(\)/);
 assert.match(read('.github/workflows/ci.yml'),/tests\\firewall-windows\.ps1/);
});
test('firewall diagnostics are categorical and consent is visible',()=>{
 const rust=read('src-tauri/src/diagnostics.rs'),ui=read('src/main.tsx');
 for(const c of ['win_firewall_ready','win_firewall_clean','win_firewall_prepare_failed','win_firewall_cleanup_failed','transfer_socket_ready']){
  assert.ok(diagnosticCodes.includes(c));assert.ok(rust.includes(c.split('_').map(x=>x[0].toUpperCase()+x.slice(1)).join('')));assert.ok(ui.includes(c));
 }
 assert.match(ui,/설치하는 동안 이 프로그램의 통신만 Windows 방화벽에서 잠시 허용하고 끝나면 되돌리는 데도 동의합니다/);
});

test('Windows firewall reads complete adapter identity through the native accessor',()=>{
 const native=read('src-tauri/src/firewall.rs'),net=read('src-tauri/src/network.rs');
 assert.match(net,/pub\(crate\) fn firewall_identity\(&self\)->\(u32,&str,&str\)\{\(self\.index,&self\.guid,&self\.mac\)\}/);
 assert.match(native,/let \(index,guid,mac\)=r\.firewall_identity\(\);/);
 assert.match(native,/cmd\.env\("SSHUB_FW_INDEX",index\.to_string\(\)\)\.env\("SSHUB_FW_GUID",guid\)\.env\("SSHUB_FW_MAC",mac\)/);
 assert.doesNotMatch(native,/\br\.(?:index|guid|mac)\b/);
});
