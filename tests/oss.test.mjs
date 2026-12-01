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
 for(const path of ['src/assets/iptime-ax3000sm-illustration.png','src/assets/iptime-ax3000se-illustration.png'])assert.ok(notices.includes(path));
 assert.match(notices,/not a completed dependency or asset license audit/);
 assert.match(read('docs/PUBLIC-REPOSITORY.md'),/new public repository/);
});

test('local router illustrations are distinct transparent PNGs with correct model mapping',()=>{
 const app=read('src/main.tsx');
 const assets=[];
 for(const [model,alias] of [['ax3000sm','sm'],['ax3000se','se']]){
  const path=`src/assets/iptime-${model}-illustration.png`;
  const asset=new URL('../'+path,import.meta.url);
  assert.ok(existsSync(asset),path);
  const png=readFileSync(asset);
  assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.equal(png.toString('ascii',12,16),'IHDR');
  assert.equal(png.readUInt32BE(16),512);
  assert.equal(png.readUInt32BE(20),512);
  assert.equal(png[25],6,'RGBA PNG');
  assets.push(png);
  assert.ok(!existsSync(new URL(`../src/assets/iptime-${model}.png`,import.meta.url)));
  assert.ok(app.includes(`import ${alias} from './assets/iptime-${model}-illustration.png'`));
  assert.ok(app.includes(`'iptime-${model}':${alias}`));
 }
 assert.notDeepEqual(assets[0],assets[1]);
 assert.match(app,/<img src=\{images\[d\.code\]\} alt=\{d\.model\}\/>/);
 assert.match(app,/제품 일러스트는 참고용입니다. 공유기 하단의 모델명을 확인해 주세요/);
 assert.match(app,/<strong>\{d\.model\}<\/strong>/);
 assert.doesNotMatch(app,/제품 사진: ipTIME/);
});

test('artwork provenance is recorded without claiming derivative rights clearance',()=>{
 const notices=read('THIRD-PARTY-NOTICES.md');
 assert.match(notices,/OpenAI image generation/);
 assert.match(notices,/former product photographs as visual references/);
 assert.match(notices,/not included in the public source snapshot/);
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
