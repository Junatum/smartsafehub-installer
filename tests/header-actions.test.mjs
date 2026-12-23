import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const ui = readFileSync(new URL('../src/main.tsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');

test('header and step navigation share a single bottom divider', () => {
  for (const [, selectors, declarations] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (selectors.includes('.shell > header')) {
      assert.doesNotMatch(declarations, /\bborder(?:-bottom)?\s*:\s*(?!0\b|none\b)[^;]+/);
    }
  }
  assert.match(css, /\bnav\s*\{[^}]*border-bottom:\s*1px solid var\(--border\)/);
  assert.match(css, /\.step\s*\{[^}]*border-bottom:\s*3px solid var\(--border\)/);
});

test('local Factory entry appears only when the build has an allowed local target', () => {
  assert.match(ui, /const localTargets=native&&!demo\?localInstallDevices\(catalog,LOCAL_FACTORY_DEV,platform\):\[\];/);
  assert.match(ui, /\{localTargets\.length>0&&<button[^>]*aria-pressed=\{localFactory\}[^\n]*?onClick=\{\(\)=>void selectTask\(false,true\)\}>시험 펌웨어 직접 설치<\/button>\}/);
  assert.match(ui, /async function selectTask\(restore:boolean,local=false\)\{\s*if\(\(local&&!localTargets\.length\)\|\|/);
  assert.match(ui, /const LOCAL_FACTORY_DEV = import\.meta\.env\.DEV;/);
  assert.match(ui, /setLocalFactory\(local\)/);
  assert.match(ui, /onClick=\{\(\)=>void selectTask\(false\)\}>SmartSafeHub 설치<\/button>/);
  assert.match(ui, /onClick=\{\(\)=>void selectTask\(true\)\}>제조사 펌웨어 복원<\/button>/);
});
