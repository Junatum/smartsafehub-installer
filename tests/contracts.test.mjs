import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {isQ,demoDevices} from '../src/model.ts';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('native app exposes bounded network commands and local assets',()=>{
 const main=read('src-tauri/src/main.rs');
 assert.match(main,/generate_handler!\[list_devices, list_adapters, platform_info, network_status, network_apply, network_restore, network_use_dhcp, firmware_prepare, stock_prepare, stock_verify_failsafe, failsafe_window_hint, stock_prepare_recovery, firmware_clear, recovery_probe, recovery_transfer, boot_open, stock_boot_open, boot_recheck, sysupgrade_export, diagnostics_save, local_factory_prepare, local_manifest_prepare, recovery_pilot_test, stock_prepare_auto, openssh_notices, recovery_link, stock_prepare_q, q_action, close_installer, beta_test_enabled\]/);
 const config=JSON.parse(read('src-tauri/tauri.conf.json'));
 assert.equal(config.bundle.active,false);assert.equal(config.build.frontendDist,'../dist');assert.ok(config.app.security.csp.includes("script-src 'self'"));
 assert.deepEqual(JSON.parse(read('src-tauri/capabilities/main.json')).permissions,['core:default']);
});
test('UI catalog matches Rust and no recovery profile is physically verified',()=>{
 const rust=read('engine/src/devices.rs');
 for(const d of demoDevices){assert.ok(rust.includes(isQ(d.code)?`: &str = "${d.code}"`:`code: "${d.code}"`));assert.ok(rust.includes(`profile: "${d.profile}"`));assert.equal(d.recoveryVerified,false);}
 assert.equal((rust.match(/recovery_verified: false/g)||[]).length,3);
 assert.match(rust,/Q_DEVICES: \[Device; 2\][\s\S]*code: Q,.*profile: "iptime_ax3000q"[\s\S]*code: SE,.*profile: "iptime_ax3000se"/);
});
test('Windows discovery is read-only',()=>{
 const p=read('src-tauri/src/platform.rs');const a=read('src-tauri/src/windows/adapters.ps1');assert.match(p,/include_str!\("windows\/adapters.ps1"\)/);assert.match(a,/Get-NetAdapter -ErrorAction Stop/);assert.doesNotMatch(p+a,/New-NetIPAddress|Remove-NetIPAddress|Set-NetIPInterface|Set-DnsClientServerAddress/);
});
test('package versions are consistent',()=>{
 const v=JSON.parse(read('package.json')).version;assert.ok(read('src/main.tsx').includes(`INSTALLER · ${v}`));assert.equal(JSON.parse(read('src-tauri/tauri.conf.json')).version,v);assert.ok(read('src/main.tsx').includes(`version:'${v}',platform:'browser'`));
 const lock=JSON.parse(read('package-lock.json'));assert.equal(lock.version,v);assert.equal(lock.packages[''].version,v);
 for(const f of ['engine/Cargo.toml','src-tauri/Cargo.toml'])assert.ok(read(f).includes(`version = "${v}"`));
 for(const name of ['installer-engine','smartsafehub-installer'])assert.ok(read('Cargo.lock').includes(`name = "${name}"\nversion = "${v}"`));
});

test('설치 동의와 실제 설치/시뮬레이션 구분을 유지한다',()=>{
 const ui=read('src/main.tsx');
 assert.match(ui,/기존 설정이 초기화될 수 있음을 확인했고, 필요한 설정은 백업했습니다/);
 assert.match(ui,/펌웨어 설치 위험을 이해하고 동의합니다/);
 assert.match(ui,/공유기의 전원을 끄거나 RESET을 누르지 마세요/);
 assert.match(ui,/설치 중 공유기 설정이 초기화되거나 인터넷 연결이 일시적으로 끊길 수 있습니다/);
 assert.match(ui,/실제 공유기와 PC 설정을 변경하지 않습니다/);
 assert.ok(ui.includes(`{demo?'시뮬레이션':'실제 설치'}`));
 assert.ok(ui.includes(`{demo?'실제 설치로 전환':'시뮬레이션으로 전환'}`));
 assert.match(ui,/onClick=\{switchMode\}/);
 assert.match(ui,/useState\(!native\)/);
 assert.match(ui,/checked=\{flashConfirmed\}/);
 assert.match(read('src/RecoveryGuide.tsx'),/checked=\{ready\}/);
});

test('Beta is a native launch option and both local pickers enforce it',()=>{
 const native=read('src-tauri/src/main.rs');
 assert.ok(native.includes('beta_requested(std::env::args_os().skip(1))'));
 for(const name of ['local_factory_prepare','local_manifest_prepare']){
  const body=native.split('async fn '+name+'(')[1].split('#[tauri::command]')[0];
  assert.ok(body.includes('if !cfg!(debug_assertions) && !beta_test_enabled()'));
 }
});
