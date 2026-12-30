import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,existsSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const unix={skip:process.platform==='win32'};
const check=read('src-tauri/src/recovery/q-check.sh');
const prepare=read('src-tauri/src/recovery/q-prepare.sh');
const mac='02-AA-BB-CC-DD-EE';
const id='20261224T010203Z-abcdef123456';
// Data volume ID after expansion: 2 from Sysupgrade, 3 or 0 from first-boot expansion.
const expandedIds=[2,3,0];
const oldRom='a24581ef3f1371682dc4a5001f0be308642067f30271ded69d8181efefd9c934'; // Until LuCI 1.1.1-r2
const newRom='0c89adcaa6fcb5a8e1b278283b9a2b93e9b10bac935533ef9d4a54741498377b'; // Adds AX3000SE
// Both models run the same script. Only the names, product code and accepted ROM differ.
const models=[{model:'ax3000q',product:'ax3000q',rom:oldRom},{model:'ax3000se',product:'ax3kse',rom:newRom}];
const each=(name,options,run)=>{for(const m of models)test(`${m.model}: ${name}`,options,t=>run(t,m));};
function fixture(t,{model,product,rom},compact=false,data=2){
 // The Installer sends the build it read over LAN1 before this script.
 const root=mkdtempSync(join(tmpdir(),'q-restore-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
 const put=(p,v,mode=0o600)=>{const f=join(root,p);mkdirSync(dirname(f),{recursive:true});writeFileSync(f,String(v)+'\n',{mode});};
 const base='sys/class/ubi/ubi0';
 const add=(p,fields)=>{for(const [key,val] of Object.entries(fields))put(p+'/'+key,val);};
 add(base,{mtd_num:4,eraseblock_size:126976,total_eraseblocks:880,volumes_count:3,ro_mode:0,avail_eraseblocks:compact?502:0});
 add('sys/class/mtd/mtd4',{name:'ubi',size:115343360,erasesize:131072});
 add('sys/class/mtd/mtd1',{name:'u-boot-env',size:524288,erasesize:131072});
 for(const [id,name,n] of compact?[[0,'rootfs_data',265],[1,'kernel',36],[2,'rootfs',52]]:data===2?[[0,'kernel',36],[1,'rootfs',52],[2,'rootfs_data',767]]:[[1,'kernel',36],[2,'rootfs',52],[data,'rootfs_data',767]])
   add(base+'_'+id,{name,reserved_ebs:n,type:'dynamic',corrupted:0,upd_marker:0});
 const mounts='1 0 254:1 / / ro - squashfs /dev/root ro\n2 1 0:1 / /tmp rw - tmpfs tmpfs rw';
 put('proc/self/mountinfo',mounts);put('proc/1/mountinfo',mounts);
 put('tmp/sysinfo/board_name','iptime,'+model);put('proc/device-tree/compatible','iptime,'+model);
 put('tmp/failsafe','');put('dev/ubi0','');put('dev/mtd1','');
 const stub=(name,cmd)=>put('usr/sbin/'+name,'#!/bin/sh\n'+cmd,0o700);
 stub('fw_printenv','echo product_id='+product+'; echo ethaddr=02:aa:bb:cc:dd:ee');
 stub('ubirmvol','echo "$@" >> writes; echo 767 > sys/class/ubi/ubi0/avail_eraseblocks');
 stub('ubimkvol','echo "$@" >> writes; echo 265 > sys/class/ubi/ubi0_'+data+'/reserved_ebs; echo 502 > sys/class/ubi/ubi0/avail_eraseblocks');
 // Remap all absolute paths before invoking the shell. No real UBI utilities.
 const script=(check+'\n'+prepare).replaceAll('/usr/sbin/','./usr/sbin/').replaceAll('[ -c ','[ -f ')
  .replaceAll('/dev/','./dev/').replaceAll('/tmp/','./tmp/').replaceAll('/sys/','./sys/').replaceAll('/proc/','./proc/');
 assert.doesNotMatch(script,/(^|\s)\/(usr\/sbin|dev|proc|sys|tmp)\//m);
 const mock=`
 id(){ echo 0; }
 jsonfilter(){ case "$4" in
  @.device_code) echo iptime-${model};; @.channel) echo "$TEST_CHANNEL";; @.region) echo KR;;
  @.build_id) echo "$BUILD_ID";; *) return 1;; esac; }
 sha256sum(){ echo "\${ROM_HASH:-${rom}}"; }
 `;
 const run=(cmd,build=id,channel='stable',expected=id,sent=model)=>spawnSync('sh',['-c','expected_build='+expected+'\nq_model='+sent+'\n'+script+'\n'+mock+'\n'+cmd],{cwd:root,encoding:'utf8',env:{...process.env,BUILD_ID:build,TEST_CHANNEL:channel}});
 return {run,put,base,mounts,writes:()=>existsSync(join(root,'writes'))?readFileSync(join(root,'writes'),'utf8'):''};
}
test('Q photo uses the supplied WebP on the device card',()=>{
 const img=readFileSync(new URL('../src/assets/iptime-ax3000q.webp',import.meta.url));
 assert.equal(createHash('sha256').update(img).digest('hex'),'c9ab8952a6ea2e272d6e0fbcec9cde4cb3fb3ba4f9b28d473e2ad90a5ee48108');
 assert.match(read('src/main.tsx'),/'iptime-ax3000q':qPhoto/);
});
each('inspection is read only and accepts only the expanded layout',unix,(t,m)=>{
 assert.doesNotMatch(check,/^\s*\/usr\/sbin\/ubi(mkvol|rmvol) /m);
 for(const compact of [true,false]){
  const f=fixture(t,m,compact);
  const r=f.run('q_check && echo "$boot"');
  assert.equal(r.status===0,!compact,r.stderr);assert.equal(r.stdout.trim(),compact?'':mac);
  if(compact)assert.notEqual(f.run('q_prepare '+mac).status,0);
  assert.equal(f.writes(),'');
 }
});
each('restores storage expanded on the first boot under the same volume ID',unix,(t,m)=>{
 for(const data of expandedIds){
  const f=fixture(t,m,false,data);
  assert.equal(f.run('q_check && echo "$boot"').stdout.trim(),mac);
  f.put('proc/1/mountinfo',f.mounts+`\n3 1 0:2 / /mnt rw - other /dev/ubi0_${data} rw`);
  assert.notEqual(f.run('q_prepare '+mac).status,0);assert.equal(f.writes(),'');
  f.put('proc/1/mountinfo',f.mounts);
  const r=f.run('q_prepare '+mac);
  assert.match(r.stdout,/^PREPARED available_pebs=502 released_pebs=767 /,r.stderr);
  assert.equal(f.writes(),`./dev/ubi0 -N rootfs_data\n./dev/ubi0 -n ${data} -N rootfs_data -s 33648640 -t dynamic\n`);
 }
 // IDs from two different layouts are refused.
 const f=fixture(t,m,false,3);f.put(f.base+'_1/name','rootfs');f.put(f.base+'_2/name','kernel');
 assert.notEqual(f.run('q_check').status,0);
});
each('refuses a different MAC, ROM, mounted PID 1, bad blocks or wrong volume before writing',unix,(t,m)=>{
 const f=fixture(t,m);
 const cmd='q_prepare '+mac;
 assert.notEqual(f.run(cmd,'20261225T010203Z-abcdef123456').status,0);
 assert.notEqual(f.run(cmd+'1').status,0);
 for(const [path,bad,ok] of [
  ['proc/1/mountinfo',f.mounts+'\n3 1 0:2 / /overlay rw - ubifs /dev/ubi0_2 rw',f.mounts],
  ['tmp/sysinfo/board_name','iptime,ax3000sm','iptime,'+m.model],
  [f.base+'_2/reserved_ebs',766,767],[f.base+'_1/corrupted',1,0],
  [f.base+'_2/upd_marker',1,0],[f.base+'/ro_mode',1,0],[f.base+'_0/name','kernel2','kernel']
 ]){f.put(path,bad);assert.notEqual(f.run(cmd).status,0,path);f.put(path,ok);}
 assert.equal(f.writes(),'');
});
each('reserves exactly 265 LEBs once and verifies before issuing a receipt',unix,(t,m)=>{
 const f=fixture(t,m),r=f.run('q_prepare '+mac);
 assert.equal(r.status,0,r.stderr);
 assert.equal(r.stdout.trim(),'PREPARED available_pebs=502 released_pebs=767 oem_reserved_pebs=265 boot_mac='+mac);
 assert.equal(f.writes(),'./dev/ubi0 -N rootfs_data\n./dev/ubi0 -n 2 -N rootfs_data -s 33648640 -t dynamic\n');
});
each('uncertain write cannot be retried in the same boot',unix,(t,m)=>{
 const f=fixture(t,m);
 f.put('usr/sbin/ubirmvol','#!/bin/sh\necho attempted >> writes; exit 1');
 for(let i=0;i<2;i++){const r=f.run('q_prepare '+mac);assert.notEqual(r.status,0);assert.equal(r.stdout,'');}
 assert.equal(f.writes(),'attempted\n');
});
test('Q native consent, pinned recheck and one-shot guard precede apply',()=>{
 const fw=read('src-tauri/src/firmware.rs');
 assert.match(fw,/verified\.recheck\(s\)\?;[\s\S]*if !consent\(\)[\s\S]*verified\.recheck\(s\)\?;[\s\S]*entry\.attempted=true;[\s\S]*verified\.apply\(s,size\)\?[\s\S]*s\.restore\(\)\?;[\s\S]*entry\.receipt=Some/);
 assert.match(read('src-tauri/src/oem_recovery.rs'),/QStep::Apply\(_\)\|QStep::Recheck.*StrictHostKeyChecking=yes/);
});
each('Failsafe requires the build seen over LAN1 and the known ROM contract',unix,(t,m)=>{
 const f=fixture(t,m);
 for(const channel of ['stable','beta'])assert.equal(f.run('q_check',id,channel).status,0);
 assert.notEqual(f.run('q_check',id.replace('24T','25T')).status,0);
 assert.notEqual(f.run('q_check',id,'stable','').status,0);
 assert.notEqual(f.run('ROM_HASH='+'0'.repeat(64)+'; q_check').status,0);
 // AX3000Q accepts the ROM before and after AX3000SE support, AX3000SE only the new one.
 assert.equal(f.run(`ROM_HASH=${newRom}; q_check`).status,0);
 assert.equal(f.run(`ROM_HASH=${oldRom}; q_check`).status===0,m.model==='ax3000q');
 const other=models.find(x=>x!==m);
 for(const sent of ['',other.model,'ax3000sm'])assert.notEqual(f.run(`ROM_HASH=${newRom}; q_check`,id,'stable',id,sent).status,0,sent);
 f.put('usr/sbin/fw_printenv','#!/bin/sh\necho product_id='+other.product+'; echo ethaddr=02:aa:bb:cc:dd:ee',0o700);
 assert.notEqual(f.run('q_check').status,0);
 assert.equal(f.writes(),'');
 const native=read('src-tauri/src/oem_recovery.rs').split('fn run_fixed(')[1];
 assert.ok(native.indexOf('valid_build(build)')<native.indexOf('expected_build={build}'));
});
