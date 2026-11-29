import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {demoDevices} from '../src/model.ts';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('native app exposes bounded network commands and local assets',()=>{
 const main=read('src-tauri/src/main.rs');
 assert.match(main,/generate_handler!\[list_devices, list_adapters, platform_info, network_status, network_apply, network_restore, firmware_prepare, firmware_clear, recovery_probe, recovery_transfer, boot_open, boot_recheck\]/);
 const config=JSON.parse(read('src-tauri/tauri.conf.json'));
 assert.equal(config.bundle.active,false);assert.equal(config.build.frontendDist,'../dist');assert.ok(config.app.security.csp.includes("script-src 'self'"));
 assert.deepEqual(JSON.parse(read('src-tauri/capabilities/main.json')).permissions,['core:default']);
});
test('UI catalog matches Rust and neither recovery profile is physically verified',()=>{
 const rust=read('engine/src/devices.rs');
 for(const d of demoDevices){assert.ok(rust.includes(`code: "${d.code}"`));assert.ok(rust.includes(`profile: "${d.profile}"`));assert.equal(d.recoveryVerified,false);}
 assert.equal((rust.match(/recovery_verified: false/g)||[]).length,2);
});
test('Windows discovery is read-only',()=>{
 const p=read('src-tauri/src/platform.rs');assert.match(p,/Get-NetAdapter -Physical/);assert.doesNotMatch(p,/New-NetIPAddress|Remove-NetIPAddress|Set-NetIPInterface|Set-DnsClientServerAddress/);
});
test('package versions are consistent',()=>{
 const v=JSON.parse(read('package.json')).version;assert.equal(JSON.parse(read('src-tauri/tauri.conf.json')).version,v);
 const lock=JSON.parse(read('package-lock.json'));assert.equal(lock.version,v);assert.equal(lock.packages[''].version,v);
 for(const f of ['engine/Cargo.toml','src-tauri/Cargo.toml'])assert.ok(read(f).includes(`version = "${v}"`));
 for(const name of ['installer-engine','smartsafehub-installer'])assert.ok(read('Cargo.lock').includes(`name = "${name}"\nversion = "${v}"`));
});
