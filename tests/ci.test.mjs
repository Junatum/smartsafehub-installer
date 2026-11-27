import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
const root=new URL('../.github/workflows/',import.meta.url);
const read=name=>readFileSync(new URL(name,root),'utf8');

test('CI workflows do not upload or stage build artifacts',()=>{
 for(const name of readdirSync(root).filter(name=>/\.ya?ml$/.test(name))){
  const workflow=read(name);
  assert.doesNotMatch(workflow,/actions\/upload-artifact|\bartifact:\s|\bpath:\s*out\/|\bSHA256\.txt\b|\b(?:Copy-Item|cp)\s+target\/release/gi,name);
 }
});

test('single CI builds all platforms and verifies Windows UAC',()=>{
 const ci=read('ci.yml');
 assert.deepEqual(readdirSync(root).filter(name=>/\.ya?ml$/.test(name)),['ci.yml']);
 for(const runner of ['windows-latest','macos-15','macos-15-intel','ubuntu-24.04'])assert.ok(ci.includes(runner));
 for(const check of ['npm test','cargo test -p installer-engine','cargo test -p smartsafehub-installer','tests\\network-windows.ps1','tests\\uac-manifest.ps1','npm run build'])assert.ok(ci.includes(check),check);
 assert.match(ci,/run: npm run build:windows\s*\n/);
 assert.match(ci,/run: npm run \$\{\{ matrix\.script \}\}\s*\n/);
});
