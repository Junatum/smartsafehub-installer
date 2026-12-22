import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readdirSync, readFileSync} from 'node:fs';
import {resolve, dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(resolve(root, path), 'utf8');
const markdown = dir => readdirSync(resolve(root, dir), {withFileTypes: true}).flatMap(entry => {
 const path = join(dir, entry.name);
 return entry.isDirectory() ? markdown(path) : path.endsWith('.md') ? [path] : [];
});
const docs = [...readdirSync(root).filter(name => name.endsWith('.md')), ...markdown('docs')];
const version = JSON.parse(read('package.json')).version;

test('project Markdown documentation is English and local link targets exist', () => {
 for (const path of docs) {
  const text = read(path);
  const english = path==='CHANGELOG.md' ? text.replace(/^### (추가|개선|수정|테스트|호환성)$/gm,'') : text;
  assert.doesNotMatch(english, /\p{Script=Hangul}/u, path);
  // Ignore fenced code examples and external links; local documentation uses inline Markdown links.
  const prose = text.replace(/^```[^\n]*\n[\s\S]*?^```\s*$/gm, '');
  for (const [, target] of prose.matchAll(/\[[^\]\n]+\]\(([^)\s]+)\)/g)) {
   if (/^(?:[a-z][a-z\d+.-]*:|#|\/\/)/i.test(target)) continue;
   const relative = target.split('#')[0];
   if (relative) assert.ok(existsSync(resolve(root, dirname(path), relative)), `${path}: ${target}`);
  }
 }
});

test('changelog starts at the current version and ends at the initial public release', () => {
 const releases = [...read('CHANGELOG.md').matchAll(/^## (\d+\.\d+\.\d+)$/gm)].map(match => match[1]);
 assert.equal(releases[0], version);
 assert.equal(new Set(releases).size, releases.length);
 assert.equal(releases.at(-1), '1.0.0');
 const compare = (a, b) => {
  const left = a.split('.').map(Number), right = b.split('.').map(Number);
  return left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
 };
 for (let i = 1; i < releases.length; i++) assert.ok(compare(releases[i-1], releases[i]) > 0);
 assert.match(read('CHANGELOG.md'), /## 1\.0\.0\n\n### Added\n- Initial public source release/);
 if (version === '1.0.0') assert.deepEqual(releases, ['1.0.0']);
});

test('first-party package, native, UI and diagnostics versions agree', () => {
 const lock = JSON.parse(read('package-lock.json'));
 assert.equal(lock.version, version);
 assert.equal(lock.packages[''].version, version);
 assert.equal(JSON.parse(read('src-tauri/tauri.conf.json')).version, version);
 for (const path of ['engine/Cargo.toml', 'src-tauri/Cargo.toml']) {
  assert.equal(read(path).match(/^version = "([^"]+)"$/m)?.[1], version, path);
 }
 const crates = read('Cargo.lock').split('[[package]]');
 for (const name of ['installer-engine', 'smartsafehub-installer']) {
  const entry = crates.find(block => block.includes(`\nname = "${name}"\n`));
  assert.equal(entry?.match(/^version = "([^"]+)"$/m)?.[1], version, name);
 }
 assert.ok(read('src/main.tsx').includes(`INSTALLER · ${version}`));
 assert.ok(read('src/main.tsx').includes(`version:'${version}',platform:'browser'`));
 assert.ok(read('engine/src/firmware.rs').includes('concat!("SmartSafeHub-Installer/", env!("CARGO_PKG_VERSION"))'));
 assert.ok(read('src-tauri/src/diagnostics.rs').includes('env!("CARGO_PKG_VERSION")'));
 assert.ok(read('tests/layout-qa.py').includes(`INSTALLER · ${version}`));
 assert.ok(read('README.md').includes(`Version ${version}`));
});
