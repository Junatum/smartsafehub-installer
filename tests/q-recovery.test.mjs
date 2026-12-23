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
function fixture(t,compact=false){
 const root=mkdtempSync(join(tmpdir(),'q-restore-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
 const put=(p,v,mode=0o600)=>{const f=join(root,p);mkdirSync(dirname(f),{recursive:true});writeFileSync(f,String(v)+'\n',{mode});};
 const base='sys/class/ubi/ubi0';
 const add=(p,fields)=>{for(const [key,val] of Object.entries(fields))put(p+'/'+key,val);};
 add(base,{mtd_num:4,eraseblock_size:126976,total_eraseblocks:880,volumes_count:3,ro_mode:0,avail_eraseblocks:compact?502:0});
 add('sys/class/mtd/mtd4',{name:'ubi',size:115343360,erasesize:131072});
 add('sys/class/mtd/mtd1',{name:'u-boot-env',size:524288,erasesize:131072});
 for(const [id,name,n] of compact?[[0,'rootfs_data',265],[1,'kernel',36],[2,'rootfs',52]]:[[0,'kernel',36],[1,'rootfs',52],[2,'rootfs_data',767]])
   add(base+'_'+id,{name,reserved_ebs:n,type:'dynamic',corrupted:0,upd_marker:0});
 const mounts='1 0 254:1 / / ro - squashfs /dev/root ro\n2 1 0:1 / /tmp rw - tmpfs tmpfs rw';
 put('proc/self/mountinfo',mounts);put('proc/1/mountinfo',mounts);
 put('tmp/sysinfo/board_name','iptime,ax3000q');put('proc/device-tree/compatible','iptime,ax3000q');
 put('tmp/failsafe','');put('dev/ubi0','');put('dev/mtd1','');
 const stub=(name,cmd)=>put('usr/sbin/'+name,'#!/bin/sh\n'+cmd,0o700);
 stub('fw_printenv','echo product_id=ax3000q; echo ethaddr=02:aa:bb:cc:dd:ee');
 stub('ubirmvol','echo "$@" >> writes; echo 767 > sys/class/ubi/ubi0/avail_eraseblocks');
 stub('ubimkvol','echo "$@" >> writes; echo 265 > sys/class/ubi/ubi0_2/reserved_ebs; echo 502 > sys/class/ubi/ubi0/avail_eraseblocks');
 // Remap all absolute paths before invoking the shell. No real UBI utilities.
 const script=(check+'\n'+prepare).replaceAll('/usr/sbin/','./usr/sbin/').replaceAll('[ -c ','[ -f ')
  .replaceAll('/dev/','./dev/').replaceAll('/tmp/','./tmp/').replaceAll('/sys/','./sys/').replaceAll('/proc/','./proc/');
 assert.doesNotMatch(script,/(^|\s)\/(usr\/sbin|dev|proc|sys|tmp)\//m);
 const mock=`
 id(){ echo 0; }
 jsonfilter(){ case "$4" in
  @.device_code) echo iptime-ax3000q;; @.channel) echo "$TEST_CHANNEL";; @.region) echo KR;;
  @.build_id) echo "$BUILD_ID";; *) return 1;; esac; }
 sha256sum(){ echo a24581ef3f1371682dc4a5001f0be308642067f30271ded69d8181efefd9c934; }
 `;
 const run=(cmd,build='20261222T135926Z-252b729f6060',channel='beta')=>spawnSync('sh',['-c',script+'\n'+mock+'\n'+cmd],{cwd:root,encoding:'utf8',env:{...process.env,BUILD_ID:build,TEST_CHANNEL:channel}});
 return {run,put,base,mounts,writes:()=>existsSync(join(root,'writes'))?readFileSync(join(root,'writes'),'utf8'):''};
}
test('Q photo uses the supplied WebP on the device card',()=>{
 const img=readFileSync(new URL('../src/assets/iptime-ax3000q.webp',import.meta.url));
 assert.equal(createHash('sha256').update(img).digest('hex'),'c9ab8952a6ea2e272d6e0fbcec9cde4cb3fb3ba4f9b28d473e2ad90a5ee48108');
 assert.match(read('src/main.tsx'),/'iptime-ax3000q':qPhoto/);
});
test('Q inspection is read only on compact and expanded hardware',unix,t=>{
 assert.doesNotMatch(check,/^\s*\/usr\/sbin\/ubi(mkvol|rmvol) /m);
 for(const compact of [true,false]){
  const f=fixture(t,compact);
  const r=f.run('q_check '+(compact?'compact':'expanded')+' && echo "$boot"');
  assert.equal(r.status,0,r.stderr);assert.equal(r.stdout.trim(),mac);assert.equal(f.writes(),'');
  if(compact)assert.notEqual(f.run('q_prepare '+mac).status,0);
  assert.equal(f.writes(),'');
 }
});
test('Q refuses a different MAC, ROM, mounted PID 1, bad blocks or wrong volume before writing',unix,t=>{
 const f=fixture(t);
 const cmd='q_prepare '+mac;
 assert.notEqual(f.run(cmd,'20261222T084748Z-252b729f6060').status,0);
 assert.notEqual(f.run(cmd+'1').status,0);
 for(const [path,bad,ok] of [
  ['proc/1/mountinfo',f.mounts+'\n3 1 0:2 / /overlay rw - ubifs /dev/ubi0_2 rw',f.mounts],
  ['tmp/sysinfo/board_name','iptime,ax3000sm','iptime,ax3000q'],
  [f.base+'_2/reserved_ebs',766,767],[f.base+'_1/corrupted',1,0],
  [f.base+'_2/upd_marker',1,0],[f.base+'/ro_mode',1,0],[f.base+'_0/name','kernel2','kernel']
 ]){f.put(path,bad);assert.notEqual(f.run(cmd).status,0,path);f.put(path,ok);}
 assert.equal(f.writes(),'');
});
test('Q reserves exactly 265 LEBs once and verifies before issuing a receipt',unix,t=>{
 const f=fixture(t),r=f.run('q_prepare '+mac);
 assert.equal(r.status,0,r.stderr);
 assert.equal(r.stdout.trim(),'PREPARED available_pebs=502 released_pebs=767 oem_reserved_pebs=265 boot_mac='+mac);
 assert.equal(f.writes(),'./dev/ubi0 -N rootfs_data\n./dev/ubi0 -n 2 -N rootfs_data -s 33648640 -t dynamic\n');
});
test('Q uncertain write cannot be retried in the same boot',unix,t=>{
 const f=fixture(t);
 f.put('usr/sbin/ubirmvol','#!/bin/sh\necho attempted >> writes; exit 1');
 for(let i=0;i<2;i++){const r=f.run('q_prepare '+mac);assert.notEqual(r.status,0);assert.equal(r.stdout,'');}
 assert.equal(f.writes(),'attempted\n');
});
test('Q native consent, pinned recheck and one-shot guard precede apply',()=>{
 const fw=read('src-tauri/src/firmware.rs');
 assert.match(fw,/verified\.recheck\(s\)\?;[\s\S]*if !consent\(\)[\s\S]*verified\.recheck\(s\)\?;[\s\S]*entry\.attempted=true;[\s\S]*verified\.apply\(s,size\)\?[\s\S]*s\.restore\(\)\?;[\s\S]*entry\.receipt=Some/);
 assert.match(read('src-tauri/src/oem_recovery.rs'),/QStep::Apply\(_\)\|QStep::Recheck.*StrictHostKeyChecking=yes/);
});
test('Q6 storage checks reject an unpaired build and accept the exact paired ROM',unix,t=>{
 const q6='20261223T000000Z-252b729f6060',f=fixture(t);
 assert.notEqual(f.run('q_check expanded',q6).status,0);
 assert.equal(f.run('registered_build='+q6+'; q_check expanded',q6).status,0);
 assert.equal(f.writes(),'');
});
test('Q stable failsafe binds channel and registered ROM before writing',unix,t=>{
 const f=fixture(t,false), id='20261224T010203Z-abcdef123456';
 const cmd='registered_build='+id+'; q_channel=stable; q_check expanded';
 assert.equal(f.run(cmd,id,'stable').status,0);
 assert.notEqual(f.run(cmd,id,'beta').status,0);
 assert.notEqual(f.run(cmd,id.replace('24T','25T'),'stable').status,0);
 assert.equal(f.writes(),'');
});
