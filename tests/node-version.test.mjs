import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');

test('Node.js 24만 로컬 의존성 설치에 허용한다',()=>{
 assert.equal(read('.nvmrc').trim(),'24');
 assert.equal(JSON.parse(read('package.json')).engines.node,'>=24 <25');
 assert.match(read('.npmrc'),/^engine-strict=true$/m);
 assert.equal(JSON.parse(read('package.json')).scripts.test,'node --test tests/*.test.mjs');
});

test('일반 및 실험실 CI의 모든 Node 설정은 공통 버전 파일을 사용한다',()=>{
 const root=new URL('../.github/workflows/',import.meta.url);
 for(const name of readdirSync(root).filter(name=>/\.ya?ml$/.test(name))){
  const workflow=read('.github/workflows/'+name);
  const setups=[...workflow.matchAll(/- uses: actions\/setup-node@[^\n]+\n([\s\S]*?)(?=\n\s*- |$)/g)];
  if(['ci.yml','lab.yml'].includes(name))assert.equal(setups.length,2,name);
  for(const [,config] of setups)assert.match(config,/node-version-file: \.nvmrc\s*$/m,name);
  assert.doesNotMatch(workflow,/^\s*node-version:/m,name);
 }
});

test('개발 및 실물 검증 문서에 Node.js 24 사용을 안내한다',()=>{
 for(const file of ['README.md','DEVELOPMENT.md','AGENTS.md','docs/PLATFORMS.md','docs/RECOVERY.md','docs/HARDWARE-TEST.md']){
  const doc=read(file);
  assert.match(doc,/Node\.js 24(?:\.x)?/,file);
  assert.doesNotMatch(doc,/\bNode(?:\.js)?\s+22\b/i,file);
 }
});
