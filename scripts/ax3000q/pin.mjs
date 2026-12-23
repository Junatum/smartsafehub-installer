// Operator supplies a trusted, directly copied build directory. No network or device access.
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,lstatSync} from 'node:fs';
import {join} from 'node:path';
import {strict as assert} from 'node:assert';
if(process.argv.length!==3)throw Error('Usage: node scripts/ax3000q/pin.mjs <trusted-extracted-Q6-directory>');
function read(name,max=33558528){
 const path=join(process.argv[2],name);
 const stat=lstatSync(path);
 assert(stat.isFile()&&stat.size>0&&stat.size<=max,name);
 return readFileSync(path);
}
const manifest=JSON.parse(read('firmware-manifest.json',1048576));
const id=manifest.build_id;
assert.match(id,/^[0-9]{8}T[0-9]{6}Z-252b729f6060$/);
assert(!['20261222T135926Z-252b729f6060','20261222T084748Z-252b729f6060'].includes(id));
assert.equal(manifest.device_code,'iptime-ax3000q');
assert.equal(manifest.profile,'iptime_ax3000q');
assert.equal(manifest.release_status,'local_test_only');
assert.equal(manifest.build_status,'success');
assert.equal(manifest.channel,'beta');
assert.equal(manifest.region,'KR');
const hashes=['factory','sysupgrade'].map(kind=>{
 const files=manifest.files.filter(f=>f.file_type===kind);
 assert.equal(files.length,1);
 const file=files[0];
 assert.equal(file.filename,'openwrt-mediatek-filogic-iptime_ax3000q-squashfs-'+kind+'.bin');
 const data=read(file.filename);
 assert.equal(data.length,file.size_bytes);
 const sha=createHash('sha256').update(data).digest('hex');
 assert.equal(sha,file.sha256);
 return sha;
});
assert.notEqual(hashes[0],hashes[1]);
const expected=[id,...hashes].join(' ')+'\n';
assert.equal(read('q6.pin',256).toString(),expected);
writeFileSync(new URL('../../engine/src/q6.pin',import.meta.url),expected);
console.log('AX3000Q · Q6 · '+id+' · PASS');
