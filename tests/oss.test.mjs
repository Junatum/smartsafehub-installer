import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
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
