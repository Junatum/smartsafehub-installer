import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('every router password uses one field that starts hidden and hides again when locked',()=>{
 const field=read('src/PasswordField.tsx');
 assert.match(field,/useState\(false\)/);assert.match(field,/const type=\(shown\?'text':'password'\)/);
 assert.match(field,/if\(disabled\)setShown\(false\)/);
 assert.match(field,/<button type="button"[^>]*aria-label=\{action\}/);
 // The value never enters component state.
 assert.doesNotMatch(field,/useState\(''\)|localStorage|console\./);
 for(const f of ['src/QAction.tsx','src/RecoveryPilot.tsx'])assert.match(read(f),/<PasswordField inputRef=/);
 for(const f of readdirSync(new URL('../src/',import.meta.url)).filter(f=>f.endsWith('.tsx')&&f!=='PasswordField.tsx'))assert.doesNotMatch(read('src/'+f),/type="password"/,f);
 assert.match(read('src/style.css'),/input::-ms-reveal \{ display: none; \}/);
});
