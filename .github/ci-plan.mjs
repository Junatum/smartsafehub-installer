import {execFileSync} from 'node:child_process';
import {appendFileSync, readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const platforms = [
  {os: 'windows-latest', script: 'build:windows'},
  {os: 'macos-15', script: 'build:macos'},
  {os: 'macos-15-intel', script: 'build:macos'},
  {os: 'ubuntu-24.04', script: 'build:linux'},
];
const [windows, mac, intel, linux] = platforms.map(p => p.os);
const daily = [windows, mac, linux];
const sharedWindowsRelease = new Set([
  'src-tauri/build.rs', 'src-tauri/windows-app-manifest.xml', 'tests/uac-manifest.ps1',
  'src-tauri/tauri.conf.json', 'src-tauri/Cargo.toml', 'Cargo.toml', 'Cargo.lock',
]);

// Only known frontend/test/doc paths are cheap. Unknown paths fail safe.
export function planPaths(paths, full = false) {
  const selected = new Set();
  let windowsRelease = false;
  const add = (...os) => os.forEach(item => selected.add(item));
  if (full || paths === null) return platforms.map(p => ({...p, release: true}));
  for (const path of paths) {
    if (path.startsWith('.github/') || path === 'tests/ci.test.mjs') {
      // Validate the release path itself when CI policy changes.
      add(windows, mac, intel, linux); windowsRelease = true;
    } else if (path.startsWith('src-tauri/src/windows/')) {
      add(windows);
    } else if (path === 'src-tauri/windows-app-manifest.xml' || path === 'tests/uac-manifest.ps1') {
      add(windows); windowsRelease = true;
    } else if (path === 'src-tauri/src/unix_network.rs') {
      add(mac, linux);
    } else if (path.startsWith('src-tauri/') || path.startsWith('engine/') ||
      ['Cargo.toml', 'Cargo.lock', 'package.json', 'package-lock.json', '.npmrc', '.nvmrc'].includes(path)) {
      add(...daily);
      if (sharedWindowsRelease.has(path)) windowsRelease = true;
    } else if (path.startsWith('src/') || ['index.html', 'tsconfig.json', 'vite.config.ts', '.gitignore', 'LICENSE', 'README.md', 'DEVELOPMENT.md', 'AGENTS.md', 'CHANGELOG.md', 'SECURITY.md', 'CONTRIBUTING.md', 'TRADEMARKS.md', 'THIRD-PARTY-NOTICES.md', 'tests/layout-qa.py', 'tests/network-windows.ps1'].includes(path) ||
      /^docs\/.*\.md$/.test(path) || /^tests\/[^/]+\.test\.mjs$/.test(path)) {
      // Quick CI (including the Windows network mock) is sufficient.
    } else {
      add(...daily); windowsRelease = true;
    }
  }
  // CI-policy changes select all platforms and exercise all release builds.
  return platforms.filter(p => selected.has(p.os)).map(p => ({...p,
    release: selected.has(intel) || (p.os === windows && windowsRelease),
  }));
}

const isSha = value => typeof value === 'string' && /^[0-9a-f]{40}$/i.test(value) && !/^0+$/.test(value);
export function planEvent({name, refType, full, event, changedPaths}) {
  if (refType === 'tag' || (name === 'workflow_dispatch' && full)) return planPaths([], true);
  if (name === 'workflow_dispatch') return [];
  const base = name === 'pull_request' ? event?.pull_request?.base?.sha : name === 'push' ? event?.before : null;
  if (!isSha(base)) return planPaths(null);
  try {
    const paths = changedPaths(base);
    if (!Array.isArray(paths) || paths.some(p => typeof p !== 'string' || !p)) return planPaths(null);
    return planPaths(paths);
  } catch {
    return planPaths(null);
  }
}

// Compare the actual checked-out tree (PR merge result or pushed commit).
// Disabling rename detection includes both the old and new paths.
export function gitChangedPaths(base, cwd = process.cwd()) {
  return execFileSync('git', ['diff', '--name-only', '--no-renames', '-z', base, 'HEAD', '--'], {
    // Capture expected Git errors (e.g. a missing base after a force push).
    // Non-zero exits still throw and planEvent selects the full CI matrix.
    cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024,
  }).split('\0').filter(Boolean);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let event;
  try { event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')); } catch { event = null; }
  const matrix = planEvent({name: process.env.GITHUB_EVENT_NAME, refType: process.env.GITHUB_REF_TYPE,
    full: process.env.CI_FULL === 'true', event, changedPaths: gitChangedPaths});
  const json = JSON.stringify(matrix);
  console.log(`Native CI matrix: ${json}`);
  appendFileSync(process.env.GITHUB_OUTPUT, `native=${json}\n`);
}
