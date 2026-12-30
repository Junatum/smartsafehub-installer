import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp, mkdir, readFile, rm, writeFile, symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createManifest} from '../scripts/create-release-manifest.mjs';

const read = async (path) => readFile(new URL('../'+path,import.meta.url),'utf8');
const pkg=JSON.parse(await read('package.json'));
const version=pkg.version;
const filename='smartsafehub-installer-windows-x64.exe';
const sourceCommit='a'.repeat(40);
async function staging(t){
 const root=await mkdtemp(join(tmpdir(),'installer-release-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const directory=join(root,version);await mkdir(directory);
 const options={directory,sourceCommit,approved:['windows-x64'],confirm:true};
 return {root,directory,options};
}

test('release version metadata and macOS packaging overlay agree',async()=>{
 const tauri=JSON.parse(await read('src-tauri/tauri.conf.json'));
 const lock=JSON.parse(await read('package-lock.json'));
 assert.equal(tauri.version,version);assert.equal(lock.version,version);assert.equal(lock.packages[''].version,version);
 for(const path of ['engine/Cargo.toml','src-tauri/Cargo.toml'])assert.ok((await read(path)).includes(`version = "${version}"`));
 const cargoLock=await read('Cargo.lock');
 for(const name of ['installer-engine','smartsafehub-installer'])assert.ok(cargoLock.includes(`name = "${name}"\nversion = "${version}"`));
 assert.ok((await read('src/main.tsx')).includes(`INSTALLER · ${version}`));
 assert.ok((await read('CHANGELOG.md')).includes(`## ${version}`));
 assert.equal(tauri.bundle.active,false);
 const overlay=JSON.parse(await read('src-tauri/tauri.release-macos.conf.json'));
 assert.deepEqual(Object.keys(overlay),['bundle']);assert.equal(overlay.bundle.active,true);assert.deepEqual(overlay.bundle.targets,['dmg']);
 const icon=await readFile(new URL('../src-tauri/icons/icon.icns',import.meta.url));
 assert.equal(icon.toString('ascii',0,4),'icns');assert.equal(icon.readUInt32BE(4),icon.length);
});

test('candidate includes only approved platforms and both supported routers with exact file hashes',async t=>{
 const {root,directory,options}=await staging(t);
 const data=Buffer.from('fixture Windows bytes');
 const mac=Buffer.from('fixture macOS bytes');
 await writeFile(join(directory,filename),data);
 await writeFile(join(directory,'smartsafehub-installer-macos-arm64.dmg'),mac);
 const path=await createManifest(options);
 const m=JSON.parse(await readFile(path,'utf8'));
 assert.equal(m.channel,'stable');assert.equal(m.schema,1);assert.equal(m.version,version);assert.equal(m.enabled,true);
 assert.equal(m.source_url,`https://github.com/Junatum/smartsafehub-installer/tree/${sourceCommit}`);
 assert.deepEqual(m.artifacts,[{os:'windows',arch:'x86_64',filename,requirements:'Windows 10/11 (x64), WebView2',size:data.length,sha256:createHash('sha256').update(data).digest('hex'),supported_devices:['iptime-ax3000sm','iptime-ax3000q','iptime-ax3000se']}]);
 await assert.rejects(readFile(join(root,'latest.json')),{code:'ENOENT'});
 await assert.rejects(createManifest(options),{code:'EEXIST'});
});

test('multiple approved platforms and public source repository override',async t=>{
 const {directory,options}=await staging(t);
 await writeFile(join(directory,filename),'win');
 await writeFile(join(directory,'smartsafehub-installer-macos-arm64.dmg'),'mac');
 const m=JSON.parse(await readFile(await createManifest({...options,approved:['windows-x64','macos-arm64'],sourceRepository:'Owner/public-installer'}),'utf8'));
 assert.equal(m.source_url,`https://github.com/Owner/public-installer/tree/${sourceCommit}`);
 assert.deepEqual(m.artifacts.map(x=>[x.os,x.arch,x.supported_devices]),[['windows','x86_64',['iptime-ax3000sm','iptime-ax3000q','iptime-ax3000se']],['macos','aarch64',['iptime-ax3000sm','iptime-ax3000q','iptime-ax3000se']]]);
});

test('legacy Q flags must cover the same platforms as the joint approval',async t=>{
 const {directory,options}=await staging(t);
 await writeFile(join(directory,filename),'win');
 await writeFile(join(directory,'smartsafehub-installer-macos-x64.dmg'),'mac');
 const approved=['windows-x64','macos-x64'];
 for(const approvedQ of [[],['windows-x64'],['macos-arm64'],['windows-x64','windows-x64'],'windows-x64'])
  await assert.rejects(createManifest({...options,approved,approvedQ}),/match all approved/);
 const m=JSON.parse(await readFile(await createManifest({...options,approved,approvedQ:approved.slice().reverse()}),'utf8'));
 assert.deepEqual(m.artifacts.map(x=>x.supported_devices),[['iptime-ax3000sm','iptime-ax3000q','iptime-ax3000se'],['iptime-ax3000sm','iptime-ax3000q','iptime-ax3000se']]);
});

test('reject missing approval, invalid commit, repository, platform and missing/empty file',async t=>{
 const {directory,options}=await staging(t);
 for(const change of [{confirm:false},{sourceCommit:'main'},{sourceRepository:'../bad'},{approved:[]},{approved:['windows-x64','windows-x64']},{approved:['unknown']}])await assert.rejects(createManifest({...options,...change}));
 await assert.rejects(createManifest(options),{code:'ENOENT'});
 await writeFile(join(directory,filename),'');await assert.rejects(createManifest(options),/Invalid release file/);
 await assert.rejects(readFile(join(directory,'manifest.json')),{code:'ENOENT'});
});

test('reject symbolic links as release files',async t=>{
 const {root,directory,options}=await staging(t);
 const external=join(root,'external');await writeFile(external,'fixture');
 try{await symlink(external,join(directory,filename));}catch(err){if(process.platform==='win32'&&['EPERM','EACCES'].includes(err.code)){t.skip('Windows symlink permission unavailable');return;}throw err;}
 await assert.rejects(createManifest(options),/Invalid release file/);
});
