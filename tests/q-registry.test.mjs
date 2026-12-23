import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,verify} from 'node:crypto';
import {mkdtempSync,writeFileSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {approvedRows,verifyCandidate} from '../scripts/ax3000q/register.mjs';
import {createManifest} from '../scripts/create-release-manifest.mjs';
for(const [channel,branch] of [['beta','develop'],['stable','production']]){
 test('Q verifies both trusted '+channel+' images and binds evidence',t=>{
  const dir=mkdtempSync(join(tmpdir(),'q-reg-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const meta={device_code:'iptime-ax3000q',build_id:'20261224T010203Z-abcdef123456',channel,openwrt_git_sha:'abcdef123456'+'a'.repeat(28)};
  const files=['factory','sysupgrade'].map(file_type=>{
   const filename='openwrt-mediatek-filogic-iptime_ax3000q-squashfs-'+file_type+'.bin';
   writeFileSync(join(dir,filename),file_type);
   return {filename,file_type,size_bytes:file_type.length,sha256:createHash('sha256').update(file_type).digest('hex')};
  });
  const images=files.map(f=>({...f,type:f.file_type,root_sha256:'a'.repeat(64),kernel_sha256:'b'.repeat(64)}));
  const manifest={...meta,branch,files,profile:'iptime_ax3000q',target:'mediatek/filogic',package_arch:'aarch64_cortex-a53',region:'KR',
   regulatory:{schema:1,region:'KR',country:'KR'},artifact_type:'firmware',build_status:'success',release_status:'review_requested',
   openwrt_git_short_sha:'abcdef123456',recovery_rom:{...meta,images,storage_contract:'ax3000q_v1'}};
  const save=()=>writeFileSync(join(dir,'firmware-manifest.json'),JSON.stringify(manifest));
  save();
  const row=verifyCandidate(dir);
  assert.equal(approvedRows(row)[0].channel,channel);
  assert.throws(()=>approvedRows(row+'\n'+row));
  assert.throws(()=>approvedRows(row.replace('123456','12345;')));
  images[1].root_sha256='c'.repeat(64);save();
  assert.throws(()=>verifyCandidate(dir));
  images[1].root_sha256=images[0].root_sha256;save();
  writeFileSync(join(dir,files[0].filename),'changed');
  assert.throws(()=>verifyCandidate(dir));
 });
}
test('Q release requires matching platform approval',async()=>{
 await assert.rejects(createManifest({directory:'.',sourceCommit:'a'.repeat(40),confirm:true,
 approved:['macos-arm64'],approvedQ:['windows-x64']}),/matching platform/);
});

import {signedCatalog, publicHex} from '../scripts/ax3000q/catalog.mjs';
test('signed catalogs require a matching operator key and unique approved builds',()=>{
 const {privateKey,publicKey}=generateKeyPairSync('ed25519');
 const row=['beta','20261225T010101Z-aaaaaaaaaaaa','a'.repeat(64),'b'.repeat(64)].join(' ');
 const key=publicHex(publicKey);
 const data=signedCatalog(privateKey,key,[row]);
 assert.equal(data.subarray(64).toString(),'SmartSafeHub/ax3000q_v1/catalog/1\n'+row+'\n');
 assert.ok(verify(null,data.subarray(64),publicKey,data.subarray(0,64)));
 assert.throws(()=>signedCatalog(privateKey,'disabled',[row]));
 assert.throws(()=>signedCatalog(privateKey,key,[row,row]));
 assert.throws(()=>signedCatalog(privateKey,key,[row.replace('20261225T010101Z-aaaaaaaaaaaa','20261223T105411Z-252b729f6060')]));
});

test('the verified macOS pair is present on a clean Windows checkout',()=>{
 const rows=approvedRows(readFileSync(new URL('../engine/src/q-verified.txt',import.meta.url),'utf8'));
 const pin=rows.find(r=>r.id==='20261223T105411Z-252b729f6060');
 assert.equal(pin.channel,'beta');
 assert.equal(pin.f,'37ff43c184841edb850ea0bd79424c1139bfa1764a27b859a91f8679e53dfc78');
 assert.equal(pin.u,'45db7b10b43171bc71b9ddb72f25c5b27e1cdc258eb7213e8f2733e04e5ffabf');
});
