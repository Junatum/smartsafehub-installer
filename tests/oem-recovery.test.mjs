import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,existsSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const path=p=>fileURLToPath(new URL('../'+p,import.meta.url));
const read=p=>readFileSync(path(p),'utf8');
const script=path('src-tauri/src/recovery/prepare.sh');
function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'oem-test-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
 const put=(p,v)=>{const f=join(root,p);mkdirSync(dirname(f),{recursive:true});writeFileSync(f,String(v)+'\n');};
 const base='sys/class/ubi/ubi0';
 for(const [k,v] of Object.entries({mtd_num:5,eraseblock_size:126976,ro_mode:0,avail_eraseblocks:10,volumes_count:5}))put(`${base}/${k}`,v);
 for(const [k,v] of Object.entries({name:'ubi',size:115343360,erasesize:131072}))put(`sys/class/mtd/mtd5/${k}`,v);
 const vol=(id,name,n)=>{for(const [k,v] of Object.entries({name,reserved_ebs:n,type:'dynamic',corrupted:0,upd_marker:0,usable_eb_size:126976}))put(`${base}_${id}/${k}`,v);};
 vol(0,'kernel',31);vol(1,'rootfs',50);vol(2,'rootfs_data',647);vol(3,'kernel2',31);vol(4,'rootfs2',32);
 const mount='1 0 254:1 / / ro,relatime - squashfs /dev/ubiblock0_1 ro';
 put('proc/self/mountinfo',mount);put('proc/1/mountinfo',mount);
 const run=(minimum=180,mutation='',setup='')=>spawnSync('sh',['-c',`. "$1"
 sync(){ :; }
 recovery_remove_overlay(){
   touch "$fixture/remove_called"
   ${mutation || `rm -rf "$fixture/sys/class/ubi/ubi0_2"; printf '657\\n' > "$fixture/sys/class/ubi/ubi0/avail_eraseblocks"; printf '4\\n' > "$fixture/sys/class/ubi/ubi0/volumes_count"`}
 }
 fixture="$2"
 ${setup}
 recovery_prepare "$fixture/sys" "$fixture/proc" "$3"`, 'test',script,root,String(minimum)],{encoding:'utf8'});
 return {put,vol,root,mount,run,called:()=>existsSync(join(root,'remove_called'))};
}
const unix={skip:process.platform==='win32'?'POSIX shell fixture':false};
test('OEM recovery frees only overlay and verifies all retained metadata',unix,t=>{const f=fixture(t),r=f.run();assert.equal(r.status,0,r.stderr);assert.match(r.stdout,/^PREPARED available_pebs=657 released_pebs=647\s*$/);assert.equal(f.called(),true);assert.equal(existsSync(join(f.root,'sys/class/ubi/ubi0_1')),true);});
for(const [name,change,minimum] of [
 ['mounted overlay',f=>f.put('proc/1/mountinfo',f.mount+'\n2 1 0:1 / /overlay rw - ubifs ubi0:rootfs_data rw'),180],
 ['writable root',f=>f.put('proc/self/mountinfo',f.mount.replaceAll('ro','rw')),180],
 ['unknown volume',f=>{f.vol(7,'unexpected',1);f.put('sys/class/ubi/ubi0/volumes_count',6);},180],
 ['missing rootfs',f=>{rmSync(join(f.root,'sys/class/ubi/ubi0_1'),{recursive:true});f.put('sys/class/ubi/ubi0/volumes_count',4);},180],
 ['corruption',f=>f.put('sys/class/ubi/ubi0_1/corrupted',1),180],
 ['read-only UBI',f=>f.put('sys/class/ubi/ubi0/ro_mode',1),180],
 ['insufficient space',()=>{},700],
])test(`OEM recovery blocks ${name} before deletion`,unix,t=>{const f=fixture(t);change(f);const r=f.run(minimum);assert.notEqual(r.status,0);assert.equal(f.called(),false);assert.doesNotMatch(r.stdout,/PREPARED/);});
test('OEM recovery never reports success after remove failure',unix,t=>{const f=fixture(t),r=f.run(180,'return 1');assert.notEqual(r.status,0);assert.equal(f.called(),true);assert.doesNotMatch(r.stdout,/PREPARED/);});
test('OEM recovery rejects insufficient space or changed retained volumes after deletion',unix,t=>{for(const mutation of ["printf '11\\n' > \"$fixture/sys/class/ubi/ubi0/avail_eraseblocks\"", "printf '32\\n' > \"$fixture/sys/class/ubi/ubi0_0/reserved_ebs\"; printf '657\\n' > \"$fixture/sys/class/ubi/ubi0/avail_eraseblocks\""]){const f=fixture(t);const r=f.run(180,`rm -rf "$fixture/sys/class/ubi/ubi0_2"; printf '4\\n' > "$fixture/sys/class/ubi/ubi0/volumes_count"; ${mutation}`);assert.notEqual(r.status,0);assert.equal(f.called(),true);assert.doesNotMatch(r.stdout,/PREPARED/);}});
test('OEM TFTP requires a native preparation receipt, boot MAC and direct transition consent',()=>{
 const fw=read('src-tauri/src/firmware.rs'),main=read('src-tauri/src/main.rs'),ui=read('src/main.tsx'),shell=read('src-tauri/src/recovery/prepare.sh');
 assert.match(fw,/receipt_matches\(entry\.receipt\.as_ref\(\),req,peer\)/);assert.match(fw,/r\.peer_mac\.eq_ignore_ascii_case\(peer\)/);assert.match(fw,/if !direct_boot/);
 assert.ok(main.indexOf('firmware::take_stock(')<main.indexOf('recovery::transfer_stock('));assert.match(main,/stock_direct_boot==Some\(true\)/);
 assert.match(ui,/stock&&!stockPrepared/);assert.match(ui,/if\(!r\|\|\(stock&&!stockPrepared\)\|\|!canStartTransfer\(state,device,net,peer,flashConfirmed/);assert.match(ui,/stockDirectBoot:stock&&flashConfirmed/);
 // One final consent covers the direct transition, the matching file and the risk.
 assert.match(ui,/checked=\{flashConfirmed\}[\s\S]{0,700}?그냥 켜지 않고 같은 공유기를 RESET으로 바로 준비했고'\}, 공유기 하단 모델과 선택한 제조사 펌웨어 파일이 일치합니다[\s\S]{0,120}?복원 위험을 이해하고 동의합니다/);
 assert.match(shell,/\[ -f \/tmp\/failsafe \]/);assert.match(shell,/recovery_boot_mac/);assert.doesNotMatch(shell,/\bfw_setenv\b|\bubiformat\b|\bmtd erase\b/);
});

test('shared engine supports forced-command noglob and rejects changed inspection snapshot or expired authorization',unix,t=>{
 const f=fixture(t);const success=f.run(180,'','set -f');assert.equal(success.status,0,success.stderr);
 const g=fixture(t);assert.notEqual(g.run(180,'','recovery_expected_snapshot=wrong').status,0);assert.equal(g.called(),false);
 const h=fixture(t);assert.notEqual(h.run(180,'','recovery_auto=1; recovery_verify_state(){ return 1; }').status,0);assert.equal(h.called(),false);
});
