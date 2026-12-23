// Build-time only. No target executable is ever run on the build host.
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync, writeFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, renameSync, lstatSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
export const release = '10.4.0.0p1-Preview';
export const digest = 'b67ff8becd203502190ec42ac7787c24c2cd3325ed7700485fe7a1c83d2a7957';
const url = `https://github.com/PowerShell/Win32-OpenSSH/releases/download/${release}/OpenSSH-Win64.zip`;
const limit = 16 * 1024 * 1024;
export function verifyArchive(bytes) {
  if (bytes.length > limit || createHash('sha256').update(bytes).digest('hex') !== digest) throw new Error('Win32-OpenSSH archive SHA-256 mismatch');
}
export function selectFiles(names) {
  const lower = names.map(n => n.toLowerCase());
  if (new Set(lower).size !== lower.length) throw new Error('Duplicate OpenSSH filenames');
  const required = ['ssh.exe','ssh-keygen.exe','libcrypto.dll','license.txt','notice.txt'];
  if (!required.every(n => lower.includes(n))) throw new Error('Incomplete OpenSSH client or notices');
  // All release DLLs are retained for dependency closure; no server, agent, helper EXE or scripts.
  return names.filter(n => required.includes(n.toLowerCase()) || /^[a-z0-9_-]+\.dll$/i.test(n)).sort();
}
export function verifyPE(bytes) {
  if (bytes.length < 64 || bytes.toString('ascii',0,2) !== 'MZ') throw new Error('Invalid PE');
  const offset=bytes.readUInt32LE(60);
  if (offset > bytes.length-26 || bytes.readUInt32LE(offset)!==0x4550 || bytes.readUInt16LE(offset+4)!==0x8664 || bytes.readUInt16LE(offset+24)!==0x20b) throw new Error('Expected x64 PE32+');
}
async function download() {
  const response = await fetch(url, {signal:AbortSignal.timeout(120000)});
  if (!response.ok || !response.body || new URL(response.url).protocol !== 'https:') throw new Error('OpenSSH release download failed');
  const chunks=[]; let size=0;
  for await (const chunk of response.body) {
    size+=chunk.length; if(size>limit) throw new Error('OpenSSH download too large'); chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
async function prepare(out) {
  mkdirSync(out,{recursive:true});
  const cache=join(out, 'OpenSSH-Win64.zip');
  let bytes;
  try {bytes=readFileSync(cache);} catch(e) {if(e.code!=='ENOENT') throw e;}
  if (!bytes) {bytes=await download();verifyArchive(bytes);writeFileSync(cache,bytes,{flag:'wx'});}
  verifyArchive(bytes); // Also verify the cache before every extraction.
  const scratch=mkdtempSync(join(out,'ssh-stage-'));
  try {
    // Only the digest-pinned upstream archive reaches tar. No user-supplied paths or ZIPs.
    const tar=process.platform==='win32'?join(process.env.SystemRoot,'System32','tar.exe'):'/usr/bin/tar';
    const verified=join(scratch,'verified.zip');writeFileSync(verified,bytes,{flag:'wx'});
    if(process.platform==='linux') execFileSync('/usr/bin/unzip',['-q',verified,'-d',scratch],{stdio:'inherit',timeout:30000});
    else execFileSync(tar,['-xf',verified,'-C',scratch],{stdio:'inherit',timeout:30000});
    const root=join(scratch,'OpenSSH-Win64');
    if (!lstatSync(root).isDirectory() || lstatSync(root).isSymbolicLink()) throw new Error('Invalid OpenSSH archive layout');
    const files=selectFiles(readdirSync(root));
    const payload=join(scratch,'payload');mkdirSync(payload);
    for(const name of files){
      const path=join(root,name), stat=lstatSync(path);
      if(!stat.isFile() || stat.isSymbolicLink() || stat.size===0 || stat.size>limit) throw new Error('Invalid OpenSSH payload file');
      const data=readFileSync(path);if(/\.(exe|dll)$/i.test(name))verifyPE(data);
      writeFileSync(join(payload,name.toLowerCase()),data,{flag:'wx'});
    }
    const dest=join(out,'openssh');rmSync(dest,{recursive:true,force:true});renameSync(payload,dest);
    const entries=files.map(n=>n.toLowerCase()).map(n=>`    ("${n}", include_bytes!(concat!(env!("OUT_DIR"), "/openssh/${n}"))),`).join('\n');
    writeFileSync(join(out,'openssh-files.rs'),`// Generated from the SHA-256 pinned ${release} archive.\nconst FILES: &[(&str, &[u8])] = &[\n${entries}\n];\n`);
    console.log(`Embedded client ${release}: ${files.join(', ')}`);
  } finally {rmSync(scratch,{recursive:true,force:true});}
}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  if(process.versions.node.split('.')[0]!=='24') throw new Error('Node.js 24 is required');
  if(process.argv.length!==3) throw new Error('Expected Cargo OUT_DIR');
  await prepare(resolve(process.argv[2]));
}
