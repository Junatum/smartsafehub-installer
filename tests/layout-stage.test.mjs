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

 assert.match(source, /그림은 참고용입니다\. 바닥면 모델명을 확인해 주세요\./);
 assert.match(source, /마지막 응답 수신\. 설치 마무리 대기/);
 assert.match(style, /\.connection i::before, \.connection i::after, \.failsafe-wire::before, \.failsafe-wire::after/);
 assert.match(pilot, /guide-columns pilot-layout/);
 assert.match(pilot, /class="guide-panel"/);
 assert.match(pilot, /class="info failsafe-guide pilot-panel"/);
 assert.match(pilot, /disabled=\{busy\|\|blocked\|\|restoreBlocked\|\|!isolated\|\|!hasPassword\} onClick=\{\(\)=>void start\(true\)\}/);
 assert.match(pilot, /disabled=\{busy\|\|blocked\|\|!isolated\|\|!hasPassword\} onClick=\{\(\)=>void start\(\)\}/);
 assert.match(pilot, /읽기 전용 검사 후 별도 승인 창에서 동의하면 기존 데이터가 영구 삭제됩니다/);
});
