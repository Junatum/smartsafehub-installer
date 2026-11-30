import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source = readFileSync(new URL('../src/main.tsx', import.meta.url), 'utf8');

test('both native and simulated progress use separate stage marker, label and status elements', () => {
 for (const name of ['install-stage-marker', 'install-stage-label', 'install-stage-status']) {
  assert.equal(source.split(`class="${name}"`).length - 1, 2, name);
 }
 for (const progress of ['simulatedProgress', 'installProgress']) {
  assert.ok(source.includes(`<span class="install-stage-marker" aria-hidden="true">{${progress}.completed>i?'✓':i+1}</span><span class="install-stage-label">{label}</span>`));
  assert.ok(source.includes(`<small class="install-stage-status">{${progress}.completed>i?'완료'`));
 }
});
