import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {selectFiles,verifyArchive,verifyPE,digest,release} from '../scripts/prepare-openssh.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const required=['ssh.exe','ssh-keygen.exe','libcrypto.dll','LICENSE.txt','NOTICE.txt'];
test('embedded SSH includes only client executables, libraries and original notices',()=>{
 assert.deepEqual(selectFiles([...required,'libfido2.dll','sshd.exe','ssh-agent.exe','install-sshd.ps1','ssh-sk-helper.exe']),[...required,'libfido2.dll'].sort());
 for(const name of required)assert.throws(()=>selectFiles(required.filter(n=>n!==name)));
 assert.throws(()=>selectFiles([...required,'SSH.EXE']));
 assert.throws(()=>verifyArchive(Buffer.from('tampered')));
 assert.match(digest,/^[a-f0-9]{64}$/);assert.match(release,/Preview$/);
 assert.match(read('docs/WINDOWS-SSH.md'),new RegExp(digest));
});
test('payload rejects non-x64 or malformed PE',()=>{
 const image=Buffer.alloc(128);image.write('MZ');image.writeUInt32LE(64,60);image.writeUInt32LE(0x4550,64);image.writeUInt16LE(0x8664,68);image.writeUInt16LE(0x20b,88);
 assert.doesNotThrow(()=>verifyPE(image));image.writeUInt16LE(0xaa64,68);assert.throws(()=>verifyPE(image));
 assert.throws(()=>verifyPE(Buffer.alloc(16)));image.writeUInt32LE(65535,60);assert.throws(()=>verifyPE(image));
});
test('Windows client is build-target embedded, both recovery paths use fixed workspace',()=>{
 const build=read('src-tauri/build.rs'), client=read('src-tauri/src/ssh_client.rs');
 assert.match(build,/CARGO_CFG_TARGET_OS/);assert.match(build,/prepare-openssh\.mjs/);
 assert.match(client,/include!\(concat!\(env!\("OUT_DIR"\)/);assert.match(client,/SHGetKnownFolderPath/);
 assert.match(client,/O:BAD:P\(A;OICI;FA;;;SY\)\(A;OICI;FA;;;BA\)/);
 for(const token of ['create_new(true)','share_mode(1)','actual!=bytes','self.locks.clear()','cmd.env("PATH",path)','Path::new("/usr/bin")'])assert.ok(client.includes(token),token);
 assert.doesNotMatch(client,/https?:\/\/|System32\/OpenSSH|Command::new\("ssh"\)/);
 for(const file of ['recovery_pilot.rs','oem_recovery.rs']){const code=read('src-tauri/src/'+file);assert.match(code,/dir\.command\("ssh"\)\?/);assert.doesNotMatch(code,/System32\/OpenSSH/);}
 assert.match(read('src-tauri/src/recovery_pilot.rs'),/dir\.command\("ssh-keygen"\)\?/);
 assert.match(read('src/main.tsx'),/invoke<string>\('openssh_notices'\)/);
});
