// Create a candidate for Hub's publish_installer.py; never write latest.json.
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {lstat, readFile, writeFile} from 'node:fs/promises';
import {basename, join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';

const version=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8')).version;
const platforms=Object.freeze({
  'windows-x64': {os:'windows',arch:'x86_64',filename:'smartsafehub-installer-windows-x64.exe',requirements:'Windows 10/11 (x64), WebView2'},
  'macos-arm64': {os:'macos',arch:'aarch64',filename:'smartsafehub-installer-macos-arm64.dmg',requirements:'macOS (Apple Silicon)'},
  'macos-x64': {os:'macos',arch:'x86_64',filename:'smartsafehub-installer-macos-x64.dmg',requirements:'macOS (Intel)'},
});

export async function createManifest({directory,sourceCommit,sourceRepository='Junatum/smartsafehub-installer',approved,approvedQ,confirm,releaseNotes=''}) {
  if (confirm!==true) throw new Error('Explicit release gate confirmation required');
  if (!/^[0-9a-f]{40}$/.test(sourceCommit??'') || /^0+$/.test(sourceCommit)) throw new Error('Exact public source commit required');
  if (typeof sourceRepository!=='string'||!/^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(sourceRepository)) throw new Error('Invalid public GitHub repository');
  if (!Array.isArray(approved) || !approved.length || new Set(approved).size!==approved.length || approved.some(p=>!Object.hasOwn(platforms,p))) throw new Error('Select unique, physically approved platforms');
  if (typeof releaseNotes!=='string'||releaseNotes.length>16000) throw new Error('Invalid release notes');
  if (typeof directory!=='string'||!directory) throw new Error('Release directory required');
  // Old release jobs may still pass --approve-q. Never silently widen a partial approval.
  if (approvedQ !== undefined && (!Array.isArray(approvedQ) ||
      approvedQ.length !== approved.length || !approved.every(p=>approvedQ.includes(p)))) {
    throw new Error('AX3000Q approval must match all approved platforms. Use one --approve per platform for all models.');
  }
  const root=resolve(directory);
  if (basename(root)!==version || !(await lstat(root)).isDirectory()) throw new Error(`Use a real release directory named ${version}`);
  const artifacts=[];
  for (const platform of approved) {
    const spec=platforms[platform], file=join(root,spec.filename);
    const before=await lstat(file);
    if (!before.isFile() || !Number.isSafeInteger(before.size) || before.size<=0) throw new Error(`Invalid release file: ${spec.filename}`);
    const hash=createHash('sha256');let size=0;
    for await (const chunk of createReadStream(file)) { hash.update(chunk);size+=chunk.length; }
    const after=await lstat(file);
    if (!after.isFile() || size!==before.size || before.size!==after.size || before.mtimeMs!==after.mtimeMs || before.ino!==after.ino || before.dev!==after.dev) throw new Error(`File changed during hashing: ${spec.filename}`);
    artifacts.push({...spec,size,sha256:hash.digest('hex'),supported_devices:['iptime-ax3000sm','iptime-ax3000q','iptime-ax3000se']});
  }
  const manifest={schema:1,version,channel:'stable',published_at:new Date().toISOString(),enabled:true,
    source_url:`https://github.com/${sourceRepository}/tree/${sourceCommit}`,release_notes:releaseNotes,artifacts};
  const candidate=join(root,'manifest.json');
  await writeFile(candidate,JSON.stringify(manifest,null,2)+'\n',{flag:'wx',mode:0o644});
  return candidate;
}
if (process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  if (process.versions.node.split('.')[0]!=='24') throw new Error('Node.js 24 is required');
  const {values}=parseArgs({options:{'release-dir':{type:'string'},'source-commit':{type:'string'},'source-repository':{type:'string'},approve:{type:'string',multiple:true},'approve-q':{type:'string',multiple:true},'confirm-release-gates':{type:'boolean'},'release-notes':{type:'string'}}});
  console.log(await createManifest({directory:values['release-dir'],sourceCommit:values['source-commit'],sourceRepository:values['source-repository'],approved:values.approve,approvedQ:values['approve-q'],confirm:values['confirm-release-gates'],releaseNotes:values['release-notes']}));
}
