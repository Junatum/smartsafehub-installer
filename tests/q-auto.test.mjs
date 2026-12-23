import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,existsSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {qUpgradeReady,canPrepareSysupgrade,qExpanded,Q_MODEL} from '../src/model.ts';
import {diagnosticCodes} from '../src/diagnostics.ts';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const unix={skip:process.platform==='win32'};
const id='ab'.repeat(16);
const build='20261223T123456Z-252b729f6060';
const data='test binary data';
const hash=createHash('sha256').update(data).digest('hex');
function sandbox(t,compact=false,vol=compact?0:2){
 const cwd=mkdtempSync(join(tmpdir(),'q6-'));
 t.after(()=>rmSync(cwd,{recursive:true,force:true}));
 function put(name,value){const f=join(cwd,name);mkdirSync(dirname(f),{recursive:true});writeFileSync(f,value+'\n');}
 put('tmp/sysinfo/board_name','iptime,ax3000q');
 put('sys/class/net/lan1/carrier','1');
 put('rom/lib/preinit/35_q_once','');
 for(const [k,v] of Object.entries({name:'rootfs_data',corrupted:0,upd_marker:0,reserved_ebs:compact?265:767}))
  put('sys/class/ubi/ubi0_'+vol+'/'+k,v);
 put('sys/class/ubi/ubi0/avail_eraseblocks',compact?502:0);
 put('proc/mounts','/dev/ubi0_'+vol+' /overlay ubifs rw,noatime 0 0');
 mkdirSync(join(cwd,'overlay'));
 const stub=`
 id(){ echo 0; }
 jsonfilter(){ echo ${build}; }
 sync(){ :; }
 mount(){ [ "$FAIL_MOUNT" = 0 ]; }
 umount(){ [ "$FAIL_UMOUNT" = 0 ]; }
 boot_hook_add(){ :; }
 sleep(){ :; }
 mockreboot(){ :; }
 mockupgrade(){ [ "$FAIL_CHECK" = 0 ]; }
 sha256sum(){ echo ${hash}; }
 `;
 function run(name,args=[],extra='',env={},source=read('scripts/ax3000q/'+name)){
  const shell=source.replaceAll('/sbin/reboot','mockreboot')
   .replaceAll('/sbin/sysupgrade','mockupgrade').replaceAll(/\/(tmp|sys|proc|overlay|rom)\//g,'./$1/');
  assert.doesNotMatch(shell,/\/sbin\/|(^|\s)(reboot|sysupgrade)\s/m);
  return spawnSync('sh',['-c',stub+shell+'\n'+extra,'mock',...args],{cwd,encoding:'utf8',input:data,timeout:3500,
   env:{PATH:process.env.PATH,SSH_CONNECTION:'192.168.1.100 3000 192.168.1.1 22',FAIL_MOUNT:'0',FAIL_UMOUNT:'0',FAIL_CHECK:'0',...env}});
 }
 return {put,run,file:n=>existsSync(join(cwd,n))};
}
test('Q6 one arm only and no arm on wrong source or firmware',unix,t=>{
 const s=sandbox(t),arm=(b=build,n=id,env={})=>s.run('q-control',['arm',b,n],'',env);
 for(const r of [arm('bad'),arm(build,'1'),arm(build,id,{SSH_CONNECTION:'192.168.1.99 0 0 0'})])assert.notEqual(r.status,0);
 assert.ok(!s.file('overlay/.ssh-q-once'));
 assert.equal(arm().stdout,'Q_ARMED '+id+'\n');
 assert.ok(s.file('overlay/.ssh-q-once'));
 assert.notEqual(arm().status,0);
});
test('Q6 hook consumes token before setting FAILSAFE and does not replay',unix,t=>{
 const s=sandbox(t);s.put('tmp/q-preinit/.ssh-q-once',id);
 const boot=()=>s.run('35_q_once',[],'q_once_boot; echo "$FAILSAFE"');
 // Existing mount point in this fixture represents the mounted UBI volume.
 const script=read('scripts/ax3000q/35_q_once');
 assert.ok(script.indexOf('rm "$file"')<script.indexOf('export FAILSAFE=true'));
 assert.equal(boot().stdout,'\n');
 const m=sandbox(t);
 const once='mkdir(){ command mkdir "$1"; echo '+id+' > "$1/.ssh-q-once"; }; q_once_boot; echo "$FAILSAFE"';
 assert.equal(m.run('35_q_once',[],once).stdout,'true\n');
 assert.ok(m.file('tmp/q-session')&&!m.file('tmp/q-preinit/.ssh-q-once'));
 assert.equal(m.run('35_q_once',[],'q_once_boot; echo "$FAILSAFE"').stdout,'\n');
 for(const env of [{FAIL_MOUNT:'1'},{FAIL_UMOUNT:'1'}]){
  const failed=sandbox(t);
  assert.equal(failed.run('35_q_once',[],once,env).stdout,'\n');
  assert.ok(!failed.file('tmp/failsafe'));
 }
});
test('Q6 upgrade requires compact data, size, digest, test and one-shot lock',unix,t=>{
 const args=['upgrade',build,hash,String(data.length)];
 for(const [s,a,env] of [[sandbox(t),args,{}],[sandbox(t,true),[...args.slice(0,3),'999'],{}],
   [sandbox(t,true),['upgrade',build,'0'.repeat(64),args[3]],{}],[sandbox(t,true),args,{FAIL_CHECK:'1'}]]){
   const r=s.run('q-control',a,'',env);assert.notEqual(r.status,0);assert.equal(r.stdout,'');
 }
 const s=sandbox(t,true);
 assert.equal(s.run('q-control',args).stdout,'Q_SCHEDULED '+hash+'\n');
 assert.notEqual(s.run('q-control',args).status,0);
});
test('Q6 compact eligibility is distinct from expanded completion',()=>{
 const report={expectedModel:Q_MODEL,networkRestored:true,identity:'match',storage:'persistent',observation:'identity_ready',overlayMetadata:'matches',
 allocation:{overlay_lebs:265,available_lebs:502,overlay_total_kib:28440}};
 const net={pending:false};
 assert.ok(canPrepareSysupgrade(report,net));assert.ok(!qExpanded(report));
 assert.ok(!canPrepareSysupgrade({...report,overlayMetadata:'stale'},net));
 assert.ok(!canPrepareSysupgrade(report,{pending:true}));
 const after={...report,allocation:{overlay_lebs:767,available_lebs:0,overlay_total_kib:85900}};
 assert.ok(qExpanded(after));assert.ok(!canPrepareSysupgrade(after,net));
 for(const delta of [{identity:'mismatch'},{networkRestored:false},{allocation:{...after.allocation,available_lebs:1}}])assert.ok(!qExpanded({...after,...delta}));
});
test('Q automation never invokes erase or TFTP and logs only fixed categories',()=>{
 const app=read('src/main.tsx'),run=app.slice(app.indexOf('async function runQ'),app.indexOf('async function checkQStock'));
 assert.doesNotMatch(run,/stock_prepare_recovery|recovery_transfer|record\(password/);
 assert.ok(!run.includes('setFailsafeConfirmed(true)'));
 for(const c of ['q_before_767_free_0','q_after_265_free_502','q_auto_ready','q_dhcp_required','q_upgrade_verified'])assert.ok(diagnosticCodes.includes(c));
});
test('Q6 stage two survives Factory consumption but requires a valid pair and compact identity',()=>{
 const r={expectedModel:Q_MODEL,expectedBuildId:build,actualBuildId:build,identity:'match',
  observation:'identity_ready',networkRestored:true,storage:'persistent',overlayMetadata:'matches',
  allocation:{overlay_lebs:265,available_lebs:502,overlay_total_kib:28440}};
 const net={pending:false};
 assert.ok(qUpgradeReady(r,net,build,1150,1000));
 for(const expiry of [0,1149,NaN,Infinity])assert.ok(!qUpgradeReady(r,net,build,expiry,1000));
 for(const pin of [null,undefined,'other'])assert.ok(!qUpgradeReady(r,net,pin,1150,1000));
 for(const change of [{actualBuildId:null},{expectedModel:'iptime-ax3000sm'},{identity:'mismatch'},
  {allocation:{overlay_lebs:767,available_lebs:0,overlay_total_kib:85900}}])
  assert.ok(!qUpgradeReady({...r,...change},net,build,1150,1000));
 assert.ok(!qUpgradeReady(r,{pending:true},build,1150,1000));
 const ui=read('src/main.tsx');
 assert.match(ui,/setQExpires\(!stock&&r.model===Q_MODEL/);
 assert.doesNotMatch(ui,/QAction upgrade disabled=\{[^}]*firmwareReady/);
 assert.doesNotMatch(ui.split('async function runQ(')[1].split('if(upgrade?')[0],/firmwareReady/);
});
test('Q6 resume checks the pinned local image pair and never transfers firmware',()=>{
 const ui=read('src/main.tsx').split('async function resumeQ()')[1].split('async function runQ')[0];
 assert.match(ui,/'q_resume'/);
 assert.doesNotMatch(ui,/recovery_transfer|network_apply|q_action/);
 const native=read('src-tauri/src/firmware.rs').split('pub fn resume_q(')[1].split('pub fn q_upgrade')[0];
 assert.match(native,/InstallImage::Local/);
 assert.match(native,/q_pin_for\(&info.build_id\)/);
 assert.match(native,/companion.bytes_for/);
 const check=read('src-tauri/src/boot.rs').split('pub fn resume_q(')[1].split('pub fn complete')[0];
 assert.match(check,/QRestore::Compact/);
 assert.match(check,/compact_q\(&report\)/);
 assert.match(check,/pinned_route\(\)!=Ok\(first\)/);
 assert.doesNotMatch(check+native,/q_request|tftp|with_failsafe|StockReceipt/);
});

test('Q6 compact overlay follows the active mount across Factory reinstalls',unix,t=>{
 const args=['upgrade',build,hash,String(data.length)];
 for(const vol of [0,2,3]){
  const s=sandbox(t,true,vol);
  assert.equal(s.run('q-control',args).stdout,'Q_SCHEDULED '+hash+'\n');
  assert.notEqual(s.run('q-control',args).status,0);
 }
 for(const [path,value] of [['name','kernel'],['reserved_ebs','767'],['upd_marker','1'],['corrupted','1'],
   ['mounts','/dev/ubi0_2 /overlay ubifs ro 0 0'],['mounts','/dev/ubi0_3 /overlay ubifs rw 0 0'],
   ['mounts','/dev/ubi0_2 /overlay ubifs rw 0 0\n/dev/ubi0_0 /overlay ubifs rw 0 0']]){
  const s=sandbox(t,true,2);
  s.put(path==='mounts'?'proc/mounts':'sys/class/ubi/ubi0_2/'+path,value);
  assert.notEqual(s.run('q-control',args).status,0);
  assert.ok(!s.file('tmp/q-control.lock'));
 }
 assert.notEqual(sandbox(t,true,2).run('q-control',['arm',build,id]).status,0);
});
test('original Q6 controller hash guard and binary stdin are independent',unix,t=>{
 const native=read('src-tauri/src/recovery_pilot.rs');
 const guard=native.split('const GUARD:&str=r#"')[1].split('"#;')[0];
 const expected=guard.match(/[a-f0-9]{64}/)[0];
 const args=['upgrade',build,hash,String(data.length)];
 const controller=read('scripts/ax3000q/q-control');
 for(const digest of ['0'.repeat(64),expected]){
  const s=sandbox(t,true,2);
  const source='sha256sum(){ case "$1" in */q-control) echo '+digest+';; *) echo '+hash+';; esac; }\n'+
    guard+'\nset -- '+args.join(' ')+'\n'+controller;
  const result=s.run('q-control',[],'',{},source);
  assert.equal(result.stdout,digest===expected?'Q_SCHEDULED '+hash+'\n':'');
  assert.equal(s.file('tmp/q-control.lock'),digest===expected);
 }
});
