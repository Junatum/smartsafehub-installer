import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {isFirmwareReady} from '../src/model.ts';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const info={deviceCode:'iptime-ax3000sm',version:'1.0.0',filename:'test.bin',sizeBytes:100,expiresAt:1000,sha256:'a'.repeat(64)};
test('firmware preparation display rejects stale or wrong model metadata',()=>{
 assert.equal(isFirmwareReady(info,info.deviceCode,999),true);
 assert.equal(isFirmwareReady(info,info.deviceCode,1000),false);
 assert.equal(isFirmwareReady(info,'iptime-ax3000se',999),false);
 assert.equal(isFirmwareReady(null,info.deviceCode,999),false);
 for(const patch of [{sizeBytes:0},{sha256:'bad'},{expiresAt:NaN}])assert.equal(isFirmwareReady({...info,...patch},info.deviceCode,999),false);
});
test('HTTPS transport restrictions and verified cache is memory-only',()=>{
 const e=read('engine/src/firmware.rs'), n=read('src-tauri/src/firmware.rs');
 assert.match(e,/\.redirect\(Policy::none\(\)\)/);assert.match(e,/\.https_only\(true\)/);assert.match(e,/\.no_proxy\(\)/);
 assert.match(n,/\*cache = None;[\s\S]*firmware::prepare\(code\)/);assert.doesNotMatch(n.slice(n.indexOf('pub fn prepare(code'),n.indexOf('// Separate user-selected image type')),/std::fs|write_all|File::/);
 const exportStart=n.indexOf('pub fn export_companion'),exportEnd=n.indexOf('pub fn clear()',exportStart);
 assert.match(n.slice(exportStart,exportEnd),/create_new\(true\)/);
 assert.doesNotMatch(n.slice(0,exportStart)+n.slice(exportEnd,n.indexOf('#[cfg(test)]')), /write_all|File::create|std::fs::write/);
 assert.doesNotMatch(e,/ed25519_dalek|load_trust|NoTrust|InvalidTrust/);
 assert.doesNotMatch(read('engine/Cargo.toml'),/^ed25519-dalek\s*=|^base64\s*=/m);
});
test('download IPC accepts a model and explicit risk acknowledgement only and UI never handles raw bytes or token URLs',()=>{
 const main=read('src-tauri/src/main.rs'), ui=read('src/main.tsx');
 assert.match(main,/async fn firmware_prepare\(code: String, confirmed: bool\)/);
 assert.doesNotMatch(main,/\b(?:upload|flash|transfer)_firmware\b/);
 assert.match(ui,/invoke<FirmwareInfo>\('firmware_prepare',\{code:state.device,confirmed:state.consent\}\)/);
 assert.match(ui,/await invoke\('firmware_clear'\)/);
 assert.doesNotMatch(ui,/firmwareConfigured|firmware_configured|운영 검증 키/);
 assert.doesNotMatch(main,/firmware_configured/);
 assert.doesNotMatch(ui,/downloadUrl|download_url|fetch\(/);
});

test('regional release requires KR on both online and local manifest paths',()=>{
 const e=read('engine/src/firmware.rs'), n=read('src-tauri/src/firmware.rs');
 assert.match(e,/m\.region != INSTALL_REGION/);
 assert.match(e,/"region":INSTALL_REGION/);
 assert.match(n,/m\.region!=firmware::INSTALL_REGION/);
 assert.match(n,/m\.regulatory!=serde_json::json!/);
});


test('single supported region is not displayed in the installer',()=>{
 const ui=read('src/main.tsx');
 assert.doesNotMatch(ui,/사용 국가:|대한민국 \(KR\)/);
 assert.doesNotMatch(read('src-tauri/src/firmware.rs'),/"locked":true/);
});
