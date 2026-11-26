import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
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
test('HTTPS manifest validated before image retrieval and verified cache is memory-only',()=>{
 const e=read('engine/src/firmware.rs'), n=read('src-tauri/src/firmware.rs');
 const p=e.slice(e.indexOf('fn prepare_with('),e.indexOf('pub fn prepare('));
 assert.ok(p.indexOf('verify_manifest(&raw')<p.indexOf('fetch(Fetch::Download(download_url(&m)?)'));
 assert.ok(p.indexOf('Sha256::digest(&bytes)')<p.indexOf('Ok(VerifiedFirmware'));
 assert.ok(p.lastIndexOf('check_time(&m, clock()?')<p.indexOf('Ok(VerifiedFirmware'));
 assert.match(e,/serde_json::from_slice\(raw\)/);assert.match(e,/\.redirect\(Policy::none\(\)\)/);assert.match(e,/\.https_only\(true\)/);assert.match(e,/\.no_proxy\(\)/);
 assert.match(e,/reader\.take\(limit as u64 \+ 1\)/);assert.match(e,/crate::tftp::MAX_IMAGE/);
 assert.match(n,/\*cache = None;[\s\S]*firmware::prepare\(code\)/);assert.doesNotMatch(n,/std::fs|write_all|File::/);
 assert.doesNotMatch(e,/ed25519_dalek|load_trust|NoTrust|InvalidTrust/);
 assert.doesNotMatch(read('engine/Cargo.toml'),/^ed25519-dalek\s*=|^base64\s*=/m);
});
test('download IPC accepts a model only and UI never handles raw bytes or token URLs',()=>{
 const main=read('src-tauri/src/main.rs'), ui=read('src/main.tsx');
 assert.match(main,/async fn firmware_prepare\(code: String\)/);
 assert.doesNotMatch(main,/\b(?:upload|flash|transfer)_firmware\b/);
 assert.match(ui,/invoke<FirmwareInfo>\('firmware_prepare',\{code:state.device\}\)/);
 assert.match(ui,/await invoke\('firmware_clear'\)/);
 assert.match(ui,/!native\|\|demo\|\|busy\|\|firmwareBusy\|\|networkBlocked/);
 assert.doesNotMatch(ui,/firmwareConfigured|firmware_configured|운영 검증 키/);
 assert.doesNotMatch(main,/firmware_configured/);
 assert.doesNotMatch(ui,/downloadUrl|download_url|fetch\(/);
});
test('shared Hub response has exact fields and SHA-256 rejects changed image bytes',()=>{
 const f=JSON.parse(read('engine/tests/fixtures/installer-sha256.json'));
 const {manifest}=f, image=Buffer.from(f.image,'utf8');
 assert.deepEqual(Object.keys(manifest).sort(),['schema','device_code','profile','channel','image_kind','build_id','version','filename','size_bytes','sha256','issued_at','expires_at','download_url'].sort());
 assert.equal(manifest.device_code,'iptime-ax3000se');assert.equal(manifest.size_bytes,image.length);
 assert.equal(createHash('sha256').update(image).digest('hex'),manifest.sha256);
 const tampered=Buffer.from(image);tampered[0]^=1;
 assert.notEqual(createHash('sha256').update(tampered).digest('hex'),manifest.sha256);
 assert.equal(manifest.expires_at-manifest.issued_at,900);
 const url=new URL(manifest.download_url);
 assert.equal(url.origin,'https://www.smartsafehub.com');
 assert.equal(url.pathname,`/firmware/download/${manifest.device_code}/stable/${manifest.build_id}/${manifest.filename}/`);
 assert.equal(url.searchParams.get('token'),'.abc:123:def');
});

test('initial install reuses the firmware resolve POST endpoint without changing download GET',()=>{
 const e=read('engine/src/firmware.rs');
 assert.match(e,/client\.post\(format!\("\{ORIGIN\}\/api\/v1\/firmware\/resolve"\)\)/);
 assert.match(e,/"schema":1,"device_code":code,"channel":"stable","purpose":"install"/);
 assert.match(e,/Fetch::Download\(url\) => client\.get\(url\)/);
 assert.doesNotMatch(e,/\/api\/v1\/installer\/manifest/);
});
