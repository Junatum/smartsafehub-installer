import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('first-party package metadata declares GPL-3.0-or-later without enabling npm publication',()=>{
 const license='GPL-3.0-or-later';
 const pkg=JSON.parse(read('package.json'));
 assert.equal(pkg.license,license);
 assert.equal(pkg.private,true);
 assert.equal(JSON.parse(read('package-lock.json')).packages[''].license,license);
 for(const file of ['engine/Cargo.toml','src-tauri/Cargo.toml'])assert.match(read(file),/^license = "GPL-3\.0-or-later"$/m);
 const text=read('LICENSE');
 assert.match(text,/GNU GENERAL PUBLIC LICENSE\s+Version 3, 29 June 2007/);
 assert.match(text,/END OF TERMS AND CONDITIONS/);
 assert.match(text,/How to Apply These Terms to Your New Programs/);
 assert.doesNotMatch(text,/SmartSafeHub Installer — Proprietary Software/);
});

test('developer preview documents distinguish licensing, official release and third-party assets',()=>{
 const readme=read('README.md');
 assert.match(readme,/Developer Preview/);
 assert.match(readme,/GPL-3\.0-or-later/);
 assert.deepEqual(readme.match(/^Copyright.*$/gm),['Copyright (c) 2026 SmartSafeHub Installer contributors.']);
 assert.match(read('TRADEMARKS.md'),/does not add restrictions to GPL copyright permissions/);
 for(const file of ['SECURITY.md','CONTRIBUTING.md','TRADEMARKS.md','THIRD-PARTY-NOTICES.md']){
  assert.ok(readme.includes(`](${file})`),file);
  assert.ok(read(file).trim().length>0,file);
 }
 assert.match(read('SECURITY.md'),/private vulnerability reporting/);
 assert.match(read('CONTRIBUTING.md'),/GPL-3\.0-or-later/);
 const notices=read('THIRD-PARTY-NOTICES.md');
 for(const path of ['src/assets/iptime-ax3000q.webp','src/assets/iptime-ax3000sm.webp','src/assets/iptime-ax3000se.webp','src/assets/iptime-a3004t.webp','src/assets/xiaomi-ax3000t.webp','src/assets/gl-mt300n-v2.webp'])assert.ok(notices.includes(path));
 assert.match(notices,/not a completed dependency or asset license audit/);
 assert.match(read('docs/PUBLIC-REPOSITORY.md'),/new public repository/);
});

test('local router illustrations are distinct transparent WebPs with correct model mapping',()=>{
 const app=read('src/main.tsx');
 const assets=[];
 for(const [model,alias] of [['iptime-ax3000q','qPhoto'],['iptime-ax3000sm','sm'],['iptime-ax3000se','se'],['iptime-a3004t','a3004t'],['xiaomi-ax3000t','ax3000t'],['gl-mt300n-v2','mt300nv2']]){
  const path=`src/assets/${model}.webp`;
  const asset=new URL('../'+path,import.meta.url);
  assert.ok(existsSync(asset),path);
  const webp=readFileSync(asset);
  assert.equal(webp.toString('ascii',0,4),'RIFF');
  assert.equal(webp.readUInt32LE(4)+8,webp.length);
  assert.equal(webp.toString('ascii',8,12),'WEBP');
  assert.equal(webp.toString('ascii',12,16),'VP8X');
  assert.equal(webp.readUInt32LE(16),10);
  assert.ok(webp[20]&0x10,'WebP alpha flag');
  assert.equal(webp.readUIntLE(24,3)+1,1254);
  assert.equal(webp.readUIntLE(27,3)+1,1254);
  assets.push(webp);
  for(const old of [`${model}.png`,`${model}-illustration.png`]){
   assert.ok(!existsSync(new URL('../src/assets/'+old,import.meta.url)),old);
   assert.ok(!app.includes(old),old);
  }
  assert.ok(app.includes(`import ${alias} from './assets/${model}.webp'`));
  assert.ok(app.includes(`'${model}':${alias}`));
 }
 for(let i=0;i<assets.length;i++)for(let j=i+1;j<assets.length;j++)assert.notDeepEqual(assets[i],assets[j]);
 assert.match(app,/<img src=\{images\[d\.code\]\} alt=\{d\.model\}\/>/);
 assert.match(app,/그림은 참고용이며 모델명을 확인해주세요/);
 assert.match(app,/<strong>\{d\.model\}<\/strong>/);
 assert.doesNotMatch(app,/제품 사진: ipTIME/);
});

test('artwork provenance is recorded without claiming derivative rights clearance',()=>{
 const notices=read('THIRD-PARTY-NOTICES.md');
 assert.match(notices,/supplied by the maintainer on 2026-12-12/);
 assert.match(notices,/illustrations based on self-taken photographs/);
 assert.match(notices,/personally photographed the hardware/);
 assert.match(notices,/AI generation and restyling do not establish independent copyright clearance/);
 assert.match(read('docs/PUBLIC-REPOSITORY.md'),/confirm exact provenance and redistribution rights before publication/);
});

test('public publication uses a clean initial snapshot rather than private repository history',()=>{
 const checklist=read('docs/PUBLIC-REPOSITORY.md');
 assert.match(checklist,/new empty repository with Public visibility/);
 assert.match(checklist,/fresh initial commit/);
 assert.match(checklist,/Do not copy the private repository’s `\.git` directory/);
 assert.match(checklist,/Keep the original repository private/);
 assert.match(checklist,/gitleaks dir --redact=100/);
 assert.ok(!existsSync(new URL('../docs/HISTORY-AUDIT.md',import.meta.url)));
});

test('upcoming artwork cards are disabled and never expand native support',()=>{
 const app=read('src/main.tsx');
 assert.ok(app.includes('futureDevices.filter(candidate=>!devices.some(existing=>existing.code===candidate.code))'));
 assert.ok(app.includes('const deviceAvailable=(code:string)=>devices.some(d=>d.code===code)'));
 assert.ok(app.includes('const disabled=networkBlocked||busy||!available||'));
 assert.ok(app.includes('onClick={()=>available&&void selectDevice(d.code)}'));
 assert.ok(app.includes('!devices.some(d=>d.code===code)||code===state.device'));
 const catalog=read('engine/src/devices.rs').split('pub fn find')[0];
 for(const code of ['iptime-a3004t','xiaomi-ax3000t','gl-mt300n-v2'])assert.ok(!catalog.includes(code),code);
});
