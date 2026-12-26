import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source = readFileSync(new URL('../src/main.tsx', import.meta.url), 'utf8');
const style = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');

test('both native and simulated progress use separate stage marker, label and status elements', () => {
 for (const name of ['install-stage-marker', 'install-stage-label', 'install-stage-status']) {
  assert.equal(source.split(`class="${name}"`).length - 1, 2, name);
 }
 for (const progress of ['simulatedProgress', 'installProgress']) {
  assert.ok(source.includes(`<span class="install-stage-marker" aria-hidden="true">{${progress}.completed>i?'✓':i+1}</span><span class="install-stage-label">{label}</span>`));
  assert.ok(source.includes(`<small class="install-stage-status">{${progress}.completed>i?'완료'`));
 }
});

test('guide-first connection and recovery keep the existing safety controls', () => {
 const pilot = readFileSync(new URL('../src/RecoveryPilot.tsx', import.meta.url), 'utf8');
 const connection = source.slice(source.indexOf('{state.step===2&&'), source.indexOf('{state.step===3&&'));
 assert.match(connection, /guide-columns connection-layout/);
 assert.match(connection, /class="guide-panel"/);
 assert.match(connection, /class="info action-panel"/);
 assert.match(connection, /\{lanPortLabel\}/);
 assert.match(connection, /checked=\{state.connected\} disabled=\{state.adapter===null\|\|busy\|\|networkBlocked\}/);

 assert.match(source, /그림은 참고용이며 모델명을 확인해주세요/);
 assert.match(source, /공유기가 펌웨어를 설치하고 다시 켜지는 중입니다/);
 assert.match(style, /\.connection i::before, \.connection i::after \{/);
 assert.match(pilot, /guide-columns pilot-layout/);
 assert.match(pilot, /class="guide-panel"/);
 assert.match(pilot, /class="info failsafe-guide pilot-panel"/);
 assert.match(pilot, /disabled=\{busy\|\|blocked\|\|restoreBlocked\|\|!isolated\|\|!hasPassword\} onClick=\{\(\)=>void start\(true\)\}/);
 assert.match(pilot, /disabled=\{busy\|\|blocked\|\|!isolated\|\|!hasPassword\} onClick=\{\(\)=>void start\(\)\}/);
 assert.match(pilot, /별도 승인 창에서 동의하면 기존 데이터가 영구 삭제됩니다/);
});

test('consumer wording stays simple without removing safety warnings or technical details', () => {
 const pilot = readFileSync(new URL('../src/RecoveryPilot.tsx', import.meta.url), 'utf8');
 const preparation = source.slice(source.indexOf('aria-label="설치용 펌웨어 준비"'), source.indexOf('{state.step===2&&'));
 assert.match(preparation, /최신 정식 펌웨어/);
 assert.match(preparation, /파일 검사 완료/);
 assert.doesNotMatch(preparation, /Stable|SHA-256|Sysupgrade/);
 assert.match(source, /잘못된 펌웨어를 설치하면 공유기가 영구적으로 고장날 수 있습니다/);
 assert.match(source, /기기 고장 및 데이터 삭제 위험에 동의합니다/);
 assert.match(pilot, /별도 승인 창에서 동의하면 기존 데이터가 영구 삭제됩니다/);
 assert.match(source, /공유기에 실제로 얼마나 기록됐는지는 알 수 없습니다/);
 assert.match(source, /설치와 재시작이 끝났는지는 아직 확인되지 않았습니다/);
 assert.match(source, /추가 설치 파일 저장/);
 // Technical details belong in the diagnostic file, not on screen.
 assert.doesNotMatch(source, /문의할 때 필요한 정보|주소\(MAC\): \{peer\}|실제 빌드:/);
 assert.match(source, /expanding&&<span class="working">/);
 assert.match(source, /재설치하지 말고 잠시 후 다시 확인하세요/);
});
