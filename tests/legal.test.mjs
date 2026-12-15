import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initial,chooseDevice,canPrepareFirmware,autoPrepareFirmware,canSelectStock,canSelectLocalManifest,canSelectLocalFactory,canNext,demoDevices} from '../src/model.ts';
import {INDEPENDENCE_NOTICE,RISK_COMMON,INSTALL_RISKS,RESTORE_RISKS,LIABILITY_NOTICE,DOWNLOAD_NOTICE,PRIVACY_SECTIONS,INSTALL_PRIVACY_NOTICE,INSTALLER_LOCAL_NOTICE} from '../src/legal.ts';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const a={native:true,demo:false,busy:false,firmwareBusy:false,networkBlocked:false};
const code='iptime-ax3000sm';
const s={...initial(),step:1,device:code};
const m={buildId:'20261212T000000Z-1234567',sha256:'a'.repeat(64),sysupgradeSha256:'b'.repeat(64)};
test('all real firmware preparation paths require current acknowledgement and the preparation step',()=>{
 const paths=[canPrepareFirmware,canSelectStock,canSelectLocalManifest,(s,a,p)=>canSelectLocalFactory(s,a,p,m)];
 for(const guard of paths){
  assert.equal(guard(s,a,false),false);
  assert.equal(guard({...s,consent:true},a,false),true);
  for(const step of [0,2,3,4,5])assert.equal(guard({...s,step,consent:true},a,false),false);
  for(const flags of [{demo:true},{native:false},{busy:true},{firmwareBusy:true},{networkBlocked:true}])assert.equal(guard({...s,consent:true},{...a,...flags},false),false);
  assert.equal(guard({...s,consent:true},a,true),false);
 }
 assert.equal(canNext(s,demoDevices,[],false,true),false);
 assert.equal(chooseDevice({...s,consent:true},'iptime-ax3000se').consent,false);
 let calls=0;const attempt={current:''};
 autoPrepareFirmware(s,a,false,false,attempt,()=>calls++);assert.equal(calls,0);
 autoPrepareFirmware({...s,consent:true},a,false,false,attempt,()=>calls++);assert.equal(calls,1);
 autoPrepareFirmware({...s,consent:true},a,false,false,attempt,()=>calls++);assert.equal(calls,1);
 autoPrepareFirmware(s,a,false,false,attempt,()=>calls++);assert.equal(attempt.current,'');
});
test('legal disclosures are presented before the acknowledgement in each preparation path',()=>{
 const ui=read('src/main.tsx');
 for(const [start,risks] of [['{state.step===1&&stock&&','RESTORE_RISKS'],['{state.step===1&&!stock&&','INSTALL_RISKS']]){
  const section=ui.slice(ui.indexOf(start),ui.indexOf('</label>',ui.indexOf(start)));
  assert.ok(section.includes(`...RISK_COMMON,...${risks}`));
  assert.ok(section.indexOf('LIABILITY_NOTICE')<section.indexOf('checked={state.consent}'));
  assert.ok(section.includes('INDEPENDENCE_NOTICE'));
 }
 assert.match(ui,/DOWNLOAD_NOTICE\}<\/p>\}\s*<label class="check">/);
 assert.match(ui,/consent:s.step<=2\?false:s.consent/);
 assert.match(ui,/setStock\(restore\);setLocalFactory\(local\);setState\(initial\(\)\)/);
 assert.match(ui,/setDemo\(v=>!v\);setStock\(false\);setLocalFactory\(false\);setState\(initial\(\)\)/);
 const native=read('src-tauri/src/main.rs');const cmd=native.slice(native.indexOf('async fn firmware_prepare('),native.indexOf('// Developer Factory picker'));
 assert.match(cmd,/confirmed: bool/);assert.ok(cmd.indexOf('if !confirmed')<cmd.indexOf('spawn_blocking'));
 assert.match(ui,/firmware_prepare',\{code:state.device,confirmed:state.consent\}/);
});
test('legal wording distinguishes risk acknowledgement, manufacturer independence and local privacy',()=>{
 assert.match(INDEPENDENCE_NOTICE,/제휴하거나 인증받은 제품이 아닙니다/);
 assert.match(RISK_COMMON.join(' '),/하드웨어 버전.*호환성/);
 assert.match(INSTALL_RISKS.join(' '),/보증 및 공식 지원/);
 assert.match(INSTALL_RISKS.join(' '),/전파 관련 규정/);
 assert.match(RESTORE_RISKS.join(' '),/진위와 호환성을 보증하지 않습니다/);
 assert.match(LIABILITY_NOTICE,/고의·중과실.*책임을 배제하지 않습니다/);
 assert.match(DOWNLOAD_NOTICE,/접속 IP/);
 assert.match(PRIVACY_SECTIONS.map(s=>s.text).join(' '),/자동 제출하지 않으며/);
 assert.match(PRIVACY_SECTIONS.map(s=>s.text).join(' '),/별도로 확인/);
});
test('local information dialog contains actual GPL text import and existing notices, without expanded capabilities',()=>{
 const view=read('src/LegalInfo.tsx');
 assert.match(view,/LICENSE\?raw/);assert.match(view,/THIRD-PARTY-NOTICES\.md\?raw/);
 assert.match(view,/showModal\(\)/);assert.match(view,/\.close\(\)/);
 assert.match(view,/내장 OpenSSH 라이선스 및 저작권/);
 assert.match(view,/공개 소스 제공 주소와 전체 제3자 라이선스 검토가 확정되지 않았습니다/);
 assert.doesNotMatch(view,/fetch\(|window\.open|dangerouslySetInnerHTML|<iframe/);
 assert.deepEqual(JSON.parse(read('src-tauri/capabilities/main.json')).permissions,['core:default']);
 assert.match(read('docs/LEGAL-RELEASE.md'),/Release blockers \(not satisfied by this change\)/);
 assert.doesNotMatch(read('src/main.tsx')+read('src/model.ts'),/공식 펌웨어/);
});

test('privacy disclosures are visible before preparation and do not grant statistics consent',()=>{
 const ui=read('src/main.tsx');
 for(const [start,notice] of [['{state.step===1&&stock&&','INSTALLER_LOCAL_NOTICE'],['{state.step===1&&!stock&&','INSTALL_PRIVACY_NOTICE']]){
  const section=ui.slice(ui.indexOf(start),ui.indexOf('</label>',ui.indexOf(start)));
  assert.ok(section.indexOf(notice)>=0 && section.indexOf(notice)<section.indexOf('checked={state.consent}'));
 }
 assert.match(INSTALL_PRIVACY_NOTICE,/설치 확인은 보호 통계 수집·전송 동의가 아닙니다/);
 assert.match(INSTALL_PRIVACY_NOTICE,/기본 DNS 보호/);
 assert.match(INSTALLER_LOCAL_NOTICE,/https:\/\/www\.smartsafehub\.com\/privacy/);
 assert.match(DOWNLOAD_NOTICE,/지역/);
});
