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
 for(const path of ['src/assets/iptime-ax3000sm.png','src/assets/iptime-ax3000se.png'])assert.ok(notices.includes(path));
 assert.match(notices,/not a completed dependency or asset license audit/);
 assert.match(read('docs/PUBLIC-REPOSITORY.md'),/before changing visibility/);
});

test('retained product photographs have local assets, model mapping and manufacturer attribution',()=>{
 const app=read('src/main.tsx');
 for(const [model,alias] of [['ax3000sm','sm'],['ax3000se','se']]){
  const path=`src/assets/iptime-${model}.png`;
  const asset=new URL('../'+path,import.meta.url);
  assert.ok(existsSync(asset),path);
  assert.equal(readFileSync(asset).subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.ok(app.includes(`import ${alias} from './assets/iptime-${model}.png'`));
  assert.ok(app.includes(`'iptime-${model}':${alias}`));
 }
 assert.match(app,/<img src=\{images\[d\.code\]\} alt=\{d\.model\}\/>/);
 assert.match(app,/공유기 하단의 모델명을 확인해 주세요/);
 assert.match(app,/<strong>\{d\.model\}<\/strong>/);
 assert.match(app,/제품 사진: ipTIME.*iptime\.co\.kr/);
});

test('manufacturer attribution is not treated as a GPL grant or publication clearance',()=>{
 const notices=read('THIRD-PARTY-NOTICES.md');
 assert.match(notices,/https:\/\/www\.iptime\.co\.kr\/seller\/16090/);
 assert.match(notices,/excluded from the project’s GPL-3\.0-or-later license grant/);
 assert.match(notices,/redistribution permission pending/);
 assert.match(read('docs/PUBLIC-REPOSITORY.md'),/confirm exact provenance and redistribution rights before public visibility/);
});
