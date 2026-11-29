import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
const root=new URL('../.github/workflows/',import.meta.url);
const read=name=>readFileSync(new URL(name,root),'utf8');
const ci=read('ci.yml');
const section=(name)=>{
 const match=ci.match(new RegExp(`^  ${name}:\\n([\\s\\S]*?)(?=^  [\\w-]+:|$(?![\\s\\S]))`,'m'));
 assert.ok(match,`missing ${name} job`);
 return match[1];
};

test('CI workflows do not upload or stage build artifacts',()=>{
 for(const name of readdirSync(root).filter(name=>/\.ya?ml$/.test(name))){
  const workflow=read(name);
  assert.doesNotMatch(workflow,/actions\/upload-artifact|\bartifact:\s|\bpath:\s*out\/|\bSHA256\.txt\b|\b(?:Copy-Item|cp)\s+target\/release/gi,name);
 }
});

test('Quick CI is the default for integration pushes and PRs; Full CI is opt-in or tag-triggered',()=>{
 assert.deepEqual(readdirSync(root).filter(name=>/\.ya?ml$/.test(name)),['ci.yml']);
 assert.match(ci,/push:\n    branches: \[develop, main, production\]\n    tags: \['\*'\]\n  pull_request:/);
 assert.match(ci,/workflow_dispatch:\n    inputs:\n      full:[\s\S]*?type: boolean\n        default: true/);
 assert.match(section('full'),/if: \$\{\{ github\.ref_type == 'tag' \|\| \(github\.event_name == 'workflow_dispatch' && inputs\.full\) \}\}/);
 assert.match(section('full'),/needs: \[quick, windows-network\]/);
 assert.doesNotMatch(section('quick'),/^    if:/m);
 assert.doesNotMatch(section('windows-network'),/^    if:/m);
});

test('only stale automatic branch or PR checks are canceled',()=>{
 assert.match(ci,/group: .*github\.ref.*github\.event_name == 'workflow_dispatch' \|\| github\.ref_type == 'tag'.*github\.run_id.*'quick'/);
 assert.match(ci,/cancel-in-progress: \$\{\{ github\.event_name != 'workflow_dispatch' && github\.ref_type != 'tag' \}\}/);
});

test('Quick CI runs frontend and engine once, retaining Windows network safety',()=>{
 const quick=section('quick'), mock=section('windows-network'), full=section('full');
 assert.match(quick,/run: npm test\s*$/m);
 assert.match(quick,/run: cargo test --locked -p installer-engine\s*$/m);
 assert.match(quick,/if: \$\{\{ github\.ref_type != 'tag' && !\(github\.event_name == 'workflow_dispatch' && inputs\.full\) \}\}\n        run: npm run build/);
 assert.match(mock,/shell: powershell\n        run: \.\\tests\\network-windows\.ps1/);
 assert.doesNotMatch(mock,/npm (?:ci|test|run)|cargo test/);
 assert.doesNotMatch(full,/run: npm test\s*$/m);
 assert.equal((ci.match(/run: npm test\s*$/gm)||[]).length,1);
});

test('Full CI builds all supported platforms once using the existing frontend hook and verifies Windows UAC',()=>{
 const full=section('full');
 for(const [os,script] of [['windows-latest','build:windows'],['macos-15','build:macos'],['macos-15-intel','build:macos'],['ubuntu-24.04','build:linux']]){
  assert.ok(full.includes(`- os: ${os}\n            script: ${script}`),os);
 }
 const config=JSON.parse(readFileSync(new URL('../src-tauri/tauri.conf.json',import.meta.url),'utf8'));
 assert.equal(config.build.beforeBuildCommand,'npm run build');
 assert.match(full,/run: npm run \$\{\{ matrix\.script \}\}\n      - run: cargo test --locked -p smartsafehub-installer/);
 assert.doesNotMatch(full,/run: npm run build\s*$/m);
 assert.match(full,/if: runner\.os == 'Windows'\n        shell: powershell\n        run: \.\\tests\\uac-manifest\.ps1 -Executable target\/release\/smartsafehub-installer\.exe/);
});

test('dependency caches and locked installs are enabled for both build jobs',()=>{
 for(const name of ['quick','full']){
  const job=section(name);
  assert.match(job,/cache: npm\n          cache-dependency-path: package-lock\.json/);
  assert.match(job,/uses: Swatinem\/rust-cache@v2\n        with:\n          cache-workspace-crates: 'false'/);
  assert.match(job,/run: npm ci --no-audit --no-fund/);
  assert.doesNotMatch(job,/run: npm install/);
 }
 assert.match(section('full'),/key: \$\{\{ matrix\.os \}\}/);
});
