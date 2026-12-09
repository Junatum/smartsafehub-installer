import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,mkdtempSync,mkdirSync,writeFileSync,renameSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync,spawnSync} from 'node:child_process';
import {planPaths,planEvent,gitChangedPaths} from '../.github/ci-plan.mjs';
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
 assert.match(section('quick'),/native: \$\{\{ steps\.plan\.outputs\.native \}\}/);
 assert.match(section('quick'),/run: node \.github\/ci-plan\.mjs/);
 assert.match(section('native'),/if: \$\{\{ needs\.quick\.outputs\.native != '\[\]' \}\}/);
 assert.match(section('native'),/needs: \[quick, windows-network\]/);
 assert.match(section('native'),/include: \$\{\{ fromJSON\(needs\.quick\.outputs\.native\) \}\}/);
 assert.doesNotMatch(section('quick'),/^    if:/m);
 assert.doesNotMatch(section('windows-network'),/^    if:/m);
});

test('only cumulative PR checks are canceled; incremental pushes use unique groups',()=>{
 assert.match(ci,/group: .*github\.ref.*github\.event_name == 'pull_request' && 'pr' \|\| github\.run_id/);
 assert.match(ci,/cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}/);
});

test('Quick CI runs frontend and engine once, retaining Windows network safety',()=>{
 const quick=section('quick'), mock=section('windows-network'), full=section('native');
 assert.match(quick,/run: npm test\s*$/m);
 assert.match(quick,/run: cargo test --locked -p installer-engine\s*$/m);
 assert.match(quick,/if: \$\{\{ github\.ref_type != 'tag' && !\(github\.event_name == 'workflow_dispatch' && inputs\.full\) \}\}\n        run: npm run build/);
 assert.match(mock,/shell: powershell\n        run: \.\\tests\\network-windows\.ps1/);
 assert.doesNotMatch(mock,/npm (?:ci|test|run)|cargo test/);
 assert.doesNotMatch(full,/run: npm test\s*$/m);
 assert.equal((ci.match(/run: npm test\s*$/gm)||[]).length,1);
});

test('native CI builds the frontend once per job and verifies Windows release UAC',()=>{
 const native=section('native');
 const config=JSON.parse(readFileSync(new URL('../src-tauri/tauri.conf.json',import.meta.url),'utf8'));
 assert.equal(config.build.beforeBuildCommand,'npm run build');
 assert.match(native,/if: \$\{\{ !matrix\.release \}\}\n        run: npm run build/);
 assert.match(native,/if: \$\{\{ matrix\.release \}\}\n        shell: bash\n        env:\n          NPM_BUILD_SCRIPT: \$\{\{ matrix\.script \}\}/);
 assert.match(native,/build:windows\|build:macos\|build:linux\) npm run "\$NPM_BUILD_SCRIPT"/);
 assert.match(native,/esac\n      - run: cargo test --locked -p smartsafehub-installer/);
 assert.match(native,/if: runner\.os == 'Windows' && matrix\.release\n        shell: powershell\n        run: \.\\tests\\uac-manifest\.ps1 -Executable target\/x86_64-pc-windows-msvc\/release\/smartsafehub-installer\.exe/);
 assert.match(native,/libwebkit2gtk-4\.1-dev/);
});

test('dependency caches and locked installs are enabled for both build jobs',()=>{
 for(const name of ['quick','native']){
  const job=section(name);
  assert.match(job,/cache: \$\{\{ github\.event_name != 'pull_request' && 'npm' \|\| '' \}\}\n          package-manager-cache: false\n          cache-dependency-path: package-lock\.json/);
  assert.match(job,/uses: Swatinem\/rust-cache@[0-9a-f]{40}[^\n]*\n        with:\n          cache-workspace-crates: 'false'\n          save-if: \$\{\{ github\.event_name != 'pull_request' \}\}/);
  assert.match(job,/rustup toolchain install stable --profile minimal\n          rustup default stable/);
  assert.match(job,/run: npm ci --no-audit --no-fund/);
  assert.doesNotMatch(job,/run: npm install/);
 }
 assert.match(section('native'),/key: \$\{\{ matrix\.os \}\}/);
});

const windows='windows-latest', mac='macos-15', intel='macos-15-intel', linux='ubuntu-24.04';
const all=[windows,mac,intel,linux], daily=[windows,mac,linux];
const os=matrix=>matrix.map(p=>p.os);
const releases=matrix=>matrix.filter(p=>p.release).map(p=>p.os);
const sha='a'.repeat(40);

test('frontend, docs and ordinary test changes do not start native jobs',()=>{
 assert.deepEqual(planPaths(['src/main.tsx','src/style.css','src/assets/icon.png','README.md','SECURITY.md','CONTRIBUTING.md','TRADEMARKS.md','THIRD-PARTY-NOTICES.md','docs/PUBLIC-REPOSITORY.md','docs/NETWORK.md','tests/wizard.test.mjs','tests/network-windows.ps1']),[]);
 assert.deepEqual(planPaths([]),[]);
});

test('platform-specific changes select only affected native jobs',()=>{
 assert.deepEqual(os(planPaths(['src-tauri/src/windows/network.ps1'])),[windows]);
 assert.deepEqual(releases(planPaths(['src-tauri/src/windows/network.ps1'])),[]);
 assert.deepEqual(os(planPaths(['src-tauri/src/unix_network.rs'])),[mac,linux]);
 assert.deepEqual(os(planPaths(['src-tauri/src/unix_network.rs','src-tauri/src/windows/network.ps1'])),daily);
 for(const path of ['src-tauri/windows-app-manifest.xml','tests/uac-manifest.ps1']){
  assert.deepEqual(os(planPaths([path])),[windows]);
  assert.deepEqual(releases(planPaths([path])),[windows]);
 }
});

test('shared native/dependency changes and unknown files never skip native checks',()=>{
 for(const path of ['engine/src/tftp.rs','src-tauri/src/main.rs','src-tauri/src/network.rs','package-lock.json','Cargo.lock','src-tauri/tauri.conf.json','src-tauri/build.rs','new-build-config.toml']){
  assert.deepEqual(os(planPaths([path])),daily,path);
 }
 for(const path of ['src-tauri/build.rs','Cargo.lock','src-tauri/tauri.conf.json','new-build-config.toml'])assert.deepEqual(releases(planPaths([path])),[windows],path);
 assert.deepEqual(releases(planPaths(['engine/src/tftp.rs'])),[]);
});

test('tag, full dispatch, CI policy change and unavailable diff cover all release targets',()=>{
 const expected=planPaths([],true);
 assert.deepEqual(os(expected),all);
 assert.deepEqual(releases(expected),all);
 assert.deepEqual(expected.map(p=>p.script),['build:windows','build:macos','build:macos','build:linux']);
 for(const path of ['.github/workflows/ci.yml','.github/ci-plan.mjs','tests/ci.test.mjs'])assert.deepEqual(planPaths([path]),expected);
 const fail=()=>{throw new Error('unavailable');};
 for(const event of [{name:'push',event:{before:'0'.repeat(40)}},{name:'push',event:{before:sha}},{name:'pull_request',event:{}},{name:'push',event:null},{name:'push',refType:'tag'},{name:'workflow_dispatch',full:true}]){
  assert.deepEqual(planEvent({...event,changedPaths:fail}),expected);
 }
 assert.deepEqual(planEvent({name:'workflow_dispatch',full:false,changedPaths:fail}),[]);
 assert.deepEqual(planEvent({name:'push',event:{before:sha},changedPaths:()=>null}),expected);
});

test('push compares before SHA; PR compares base SHA to checked-out merge result',()=>{
 for(const [name,event] of [['push',{before:sha}],['pull_request',{pull_request:{base:{sha}}}]]){
  assert.deepEqual(os(planEvent({name,event,changedPaths:base=>{assert.equal(base,sha);return ['src-tauri/src/unix_network.rs'];}})),[mac,linux]);
 }
});

test('git change detection includes removed and renamed native paths and names with spaces',()=>{
 const dir=mkdtempSync(join(tmpdir(),'installer-ci-'));
 const git=(...args)=>execFileSync('git',args,{cwd:dir,encoding:'utf8'}).trim();
 try{
  git('init','-q');git('config','user.name','CI');git('config','user.email','ci@example.test');
  mkdirSync(join(dir,'src-tauri/src/windows'),{recursive:true});mkdirSync(join(dir,'docs'));
  writeFileSync(join(dir,'src-tauri/src/windows/network.ps1'),'original');
  writeFileSync(join(dir,'src-tauri/src/unix_network.rs'),'unix');
  git('add','.');git('commit','-qm','base');const base=git('rev-parse','HEAD');
  renameSync(join(dir,'src-tauri/src/windows/network.ps1'),join(dir,'docs/old network.md'));
  rmSync(join(dir,'src-tauri/src/unix_network.rs'));git('add','-A');git('commit','-qm','change');
  const paths=gitChangedPaths(base,dir);
  assert.deepEqual(paths.sort(),['docs/old network.md','src-tauri/src/unix_network.rs','src-tauri/src/windows/network.ps1']);
  assert.deepEqual(os(planPaths(paths)),daily);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('CI planner CLI writes valid GitHub outputs for real Git trees and fail-closed events',()=>{
 const dir=mkdtempSync(join(tmpdir(),'installer-ci-cli-'));
 const git=(...args)=>execFileSync('git',args,{cwd:dir,encoding:'utf8'}).trim();
 const eventFile=join(dir,'event.json'),output=join(dir,'output.txt');
 const script=new URL('../.github/ci-plan.mjs',import.meta.url);
 const run=(name,event,refType='branch',full='false')=>{
  writeFileSync(eventFile,typeof event==='string'?event:JSON.stringify(event));writeFileSync(output,'existing=value\n');
  const result=spawnSync(process.execPath,[fileURLToPath(script)],{cwd:dir,env:{...process.env,GITHUB_EVENT_NAME:name,GITHUB_REF_TYPE:refType,CI_FULL:full,GITHUB_EVENT_PATH:eventFile,GITHUB_OUTPUT:output},encoding:'utf8'});
  assert.ifError(result.error);
  assert.equal(result.status,0,result.stderr);
  assert.equal(result.stderr,'','expected Git fallback must not leak errors to stderr');
  const lines=readFileSync(output,'utf8').trimEnd().split('\n');
  assert.equal(lines.length,2);assert.equal(lines[0],'existing=value');assert.ok(lines[1].startsWith('native='));
  return JSON.parse(lines[1].slice('native='.length));
 };
 try{
  git('init','-q');git('config','user.name','CI');git('config','user.email','ci@example.test');
  mkdirSync(join(dir,'src-tauri/src/windows'),{recursive:true});mkdirSync(join(dir,'src'));
  writeFileSync(join(dir,'src/main.tsx'),'base');git('add','.');git('commit','-qm','base');const base=git('rev-parse','HEAD');
  writeFileSync(join(dir,'src-tauri/src/windows/network.ps1'),'change');git('add','src-tauri');git('commit','-qm','native');const previous=git('rev-parse','HEAD');
  writeFileSync(join(dir,'src/main.tsx'),'frontend');git('add','src');git('commit','-qm','frontend');
  assert.deepEqual(run('push',{before:previous}),[]);
  assert.deepEqual(os(run('pull_request',{pull_request:{base:{sha:base}}})),[windows]);
  const fullMatrix=planPaths([],true);
  for(const event of [{before:'0'.repeat(40)},{before:'f'.repeat(40)},'invalid json'])assert.deepEqual(run('push',event),fullMatrix);
  assert.deepEqual(run('push',{},'tag'),fullMatrix);
  assert.deepEqual(run('workflow_dispatch',{},'branch','true'),fullMatrix);
  assert.deepEqual(run('workflow_dispatch',{},'branch','false'),[]);
 }finally{rmSync(dir,{recursive:true,force:true});}
});


test('public CI uses read-only permissions, pinned actions and non-persistent checkout credentials',()=>{
 assert.match(ci,/^permissions:\n  contents: read\n\n/m);
 assert.equal((ci.match(/^\s*permissions:/gm)||[]).length,1);
 assert.doesNotMatch(ci,/^\s*(?:pull_request_target|workflow_run):|\bsecrets\s*(?:\.|\[)|\bself-hosted\b|^\s*allow-unsafe-pr-checkout:\s*true/m);
 const actions=[...ci.matchAll(/^\s*- uses:\s+(\S+)@([^\s#]+)/gm)];
 const allowed=new Set(['actions/checkout','actions/setup-node','Swatinem/rust-cache']);
 assert.equal(actions.length,7);
 for(const [,name,ref] of actions){assert.ok(allowed.has(name),name);assert.match(ref,/^[0-9a-f]{40}$/);}
 for(const name of ['quick','windows-network','native']){
  assert.match(section(name),/uses: actions\/checkout@[0-9a-f]{40}[^\n]*\n        with:\n          persist-credentials: false/);
 }
 assert.doesNotMatch(ci,/run:.*\$\{\{/);
});
