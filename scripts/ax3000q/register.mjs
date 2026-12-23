// Run only with an operator-reviewed, trusted build directory before compiling.
import {strict as assert} from 'node:assert';
import {createHash} from 'node:crypto';
import {lstatSync, readFileSync, renameSync, writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const registry=new URL('../../engine/src/q-releases.txt',import.meta.url);
const lab=new URL('../../engine/src/q6.pin',import.meta.url);
const verified=readFileSync(new URL('../../engine/src/q-verified.txt',import.meta.url),'utf8').trim().split(/\r?\n/);
const digest=/^[a-f0-9]{64}$/;
const idPattern=/^\d{8}T\d{6}Z-[0-9a-f]{12}$/;
const reserved=['20261222T135926Z-252b729f6060','20261222T084748Z-252b729f6060','20261223T025138Z-252b729f6060'];

export function approvedRows(text,legacy='disabled'){
  const ids=new Set([legacy.trim().split(/\s+/)[0],...reserved]);
  const rows=[];
  for(const line of text.split(/\r?\n/)){
    if(!line||line.startsWith('#'))continue;
    const [channel,id,f,u,...extra]=line.split(' ');
    const builtin=verified.find(row=>row.split(' ')[1]===id);
    if(builtin)assert.equal(line,builtin,'Conflicting built-in release');
    assert(['stable','beta'].includes(channel)&&idPattern.test(id)&&!ids.has(id),'Unexpected channel or duplicate build');
    assert(digest.test(f)&&digest.test(u)&&f!==u&&!extra.length,'Invalid digest pair');
    ids.add(id);
    rows.push({channel,id,f,u});
  }
  return rows;
}
export function hasStable(){
  return approvedRows(readFileSync(registry,'utf8'),readFileSync(lab,'utf8')).some(r=>r.channel==='stable');
}
export function verifyCandidate(directory){
  function read(name,max){
    const path=join(directory,name);
    const st=lstatSync(path);
    assert(st.isFile()&&st.size>0&&st.size<=max,name);
    return readFileSync(path);
  }
  const m=JSON.parse(read('firmware-manifest.json',1048576));
  const e=m.recovery_rom, id=m.build_id;
  assert.equal(m.device_code,'iptime-ax3000q');
  assert.equal(m.profile,'iptime_ax3000q');
  assert.equal(m.target,'mediatek/filogic');
  assert.equal(m.package_arch,'aarch64_cortex-a53');
  assert.equal(m.region,'KR');
  assert.deepEqual(m.regulatory,{schema:1,region:'KR',country:'KR'});
  assert.equal(m.artifact_type,'firmware');
  assert.equal(m.build_status,'success');
  assert.equal(m.release_status,'review_requested');
  assert(['production/stable','develop/beta'].includes(m.branch+'/'+m.channel));
  assert.match(id,idPattern);
  assert.match(m.openwrt_git_sha,/^[a-f0-9]{40}$/);
  assert.equal(m.openwrt_git_short_sha,m.openwrt_git_sha.slice(0,12));
  assert.equal(id.slice(17),m.openwrt_git_short_sha);
  assert.equal(e.storage_contract,'ax3000q_v1');
  for(const key of ['device_code','channel','build_id','openwrt_git_sha'])assert.equal(e[key],m[key]);
  assert.equal(e.images.length,2);
  for(const key of ['root_sha256','kernel_sha256']){
    assert.match(e.images[0][key],digest);
    assert.equal(e.images[0][key],e.images[1][key]);
  }
  const pair=['factory','sysupgrade'].map((kind,index)=>{
    const matches=m.files.filter(f=>f.file_type===kind);
    assert.equal(matches.length,1);
    const f=matches[0],image=e.images[index];
    assert.equal(f.filename,'openwrt-mediatek-filogic-iptime_ax3000q-squashfs-'+kind+'.bin');
    assert.equal(image.type,kind);
    assert.equal(image.filename,f.filename);
    assert.equal(image.sha256,f.sha256);
    const data=read(f.filename,32*1024*1024-1024);
    assert.equal(data.length,f.size_bytes);
    assert.equal(createHash('sha256').update(data).digest('hex'),f.sha256);
    return f.sha256;
  });
  const line=[m.channel,id,...pair].join(' ');
  approvedRows(line);
  return line;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const checkOnly=process.argv[2]==='--check';
  assert.equal(process.argv.length,checkOnly?4:3,'node scripts/ax3000q/register.mjs [--check] <trusted-build-directory>');
  const row=verifyCandidate(process.argv.at(-1));
  const old=readFileSync(registry,'utf8');
  const text=verified.includes(row)||old.split(/\r?\n/).includes(row)?old:old.trimEnd()+'\n'+row+'\n';
  approvedRows(text,readFileSync(lab,'utf8'));
  if(checkOnly)assert(text===old,'Build is not in the embedded catalog');
  if(!checkOnly&&text!==old){
    const tmp=new URL('q-releases.txt.'+process.pid,registry);
    writeFileSync(tmp,text,{flag:'wx'});
    renameSync(tmp,registry);
  }
  console.log('Verified AX3000Q',row.split(' ').slice(0,2).join(' '));
}
