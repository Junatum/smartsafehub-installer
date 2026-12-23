import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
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
