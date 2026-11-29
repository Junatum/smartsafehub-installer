import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {demoDevices} from '../src/model.ts';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('native app exposes bounded network commands and local assets',()=>{
 const main=read('src-tauri/src/main.rs');
 assert.match(main,/generate_handler!\[list_devices, list_adapters, platform_info, network_status, network_apply, network_restore, firmware_prepare, firmware_clear, recovery_probe, recovery_transfer, boot_open, boot_recheck, diagnostics_save\]/);
 const config=JSON.parse(read('src-tauri/tauri.conf.json'));
 assert.equal(config.bundle.active,false);assert.equal(config.build.frontendDist,'../dist');assert.ok(config.app.security.csp.includes("script-src 'self'"));
 assert.deepEqual(JSON.parse(read('src-tauri/capabilities/main.json')).permissions,['core:default']);
});
test('UI catalog matches Rust and neither recovery profile is physically verified',()=>{
 const rust=read('engine/src/devices.rs');
 for(const d of demoDevices){assert.ok(rust.includes(`code: "${d.code}"`));assert.ok(rust.includes(`profile: "${d.profile}"`));assert.equal(d.recoveryVerified,false);}
 assert.equal((rust.match(/recovery_verified: false/g)||[]).length,2);
});
test('Windows discovery is read-only',()=>{
 const p=read('src-tauri/src/platform.rs');assert.match(p,/Get-NetAdapter -Physical/);assert.doesNotMatch(p,/New-NetIPAddress|Remove-NetIPAddress|Set-NetIPInterface|Set-DnsClientServerAddress/);
});
test('package versions are consistent',()=>{
 const v=JSON.parse(read('package.json')).version;assert.equal(JSON.parse(read('src-tauri/tauri.conf.json')).version,v);
 const lock=JSON.parse(read('package-lock.json'));assert.equal(lock.version,v);assert.equal(lock.packages[''].version,v);
 for(const f of ['engine/Cargo.toml','src-tauri/Cargo.toml'])assert.ok(read(f).includes(`version = "${v}"`));
 for(const name of ['installer-engine','smartsafehub-installer'])assert.ok(read('Cargo.lock').includes(`name = "${name}"\nversion = "${v}"`));
});

test('설치 화면의 개발 안내를 정리하되 안전 확인과 자동 검색을 유지한다',()=>{
 const ui=read('src/main.tsx');
 assert.doesNotMatch(ui,/개발판입니다|실물 검증 예정|실물 검증은 아직 필요합니다|개발 버전|이 개발판에서는/);
 assert.match(ui,/초기 설치 시 기존 공유기 설정이 초기화될 수 있음을 확인했습니다/);
 assert.match(ui,/펌웨어 설치 위험을 이해하고 동의합니다/);
 assert.match(ui,/공유기 연결을 자동으로 확인하고 있습니다/);
 assert.match(ui,/공유기의 전원을 끄거나 RESET을 누르지 마세요/);
 assert.ok(ui.includes(`INSTALLER · ${JSON.parse(read('package.json')).version}`));
});
test('기본 창은 넉넉하고 작은 화면의 창 조절과 양방향 연결 도식을 지원한다',()=>{
 const w=JSON.parse(read('src-tauri/tauri.conf.json')).app.windows[0];
 assert.equal(w.width,1160);assert.equal(w.height,720);assert.equal(w.resizable,true);
 assert.equal(w.minWidth,650);assert.equal(w.minHeight,600);
 assert.match(read('src/main.tsx'),/<span>PC<\/span><i aria-hidden="true"><\/i><span>공유기 LAN<\/span>/);
 const css=read('src/style.css');
 assert.match(css,/\.connection i::before\{[^}]*rotate\(-135deg\)/);
 assert.match(css,/\.connection i::after\{[^}]*rotate\(45deg\)/);
});


test('작은 창에서도 설치 단계와 하단 버튼은 고정되고 복구 안내와 본문만 스크롤한다',()=>{
 const ui=read('src/main.tsx'),css=read('src/style.css');
 const nav=ui.indexOf('<nav aria-label="설치 단계">');
 const scroll=ui.indexOf('<div class="wizard-content" key={state.step} tabIndex={0}');
 const status=ui.indexOf('<section class="network-status"');
 const main=ui.indexOf('<main>');
 const footer=ui.indexOf('<footer>');
 assert.ok(nav>=0&&nav<scroll&&scroll<status&&status<main&&main<footer);
 assert.match(ui,/<\/main>\s*<\/div>\s*<div class="notice" role="status">[^\n]+<\/div>\s*<footer>/);
 assert.match(css,/\.shell\{[^}]*height:100vh;height:100dvh;min-height:0;overflow:hidden/);
 assert.match(css,/\.shell>header,\.shell>\.notice,\.shell>nav,\.shell>footer\{flex:none/);
 assert.match(css,/\.wizard-content\{[^}]*flex:1 1 0;min-height:0;[^}]*overflow-y:auto/);
 assert.match(css,/main\{flex:1 0 auto;[^}]*min-height:0/);
 assert.match(css,/@media\(max-height:800px\)/);
});


test('기본 창에서 정상 단계는 컴팩트하게 배치하고 안전 확인과 상세 정보는 유지한다',()=>{
 const ui=read('src/main.tsx'),css=read('src/style.css'),guide=read('src/RecoveryGuide.tsx');
 assert.match(ui,/class="compact-columns prep-columns"/);
 assert.match(ui,/class="adapter-grid"/);
 assert.match(ui,/!\(active&&net\?\.pending\)&&<div class="info"/);
 assert.match(ui,/bootReport\?'compact-columns result-columns'/);
 assert.match(ui,/class="confirmation-fields"/);
 assert.match(ui,/<summary>설치 세부 정보<\/summary>/);
 assert.match(ui,/checked=\{flashConfirmed\}/);
 assert.match(guide,/checked=\{ready\}/);
 assert.match(css,/\.compact-columns\{[^}]*grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
 assert.match(css,/@media\(max-width:820px\)/);
 assert.match(css,/\.wizard-content\{[^}]*overflow-y:auto/);
});


test('실제 설치 및 시뮬레이션 안내는 하단 버튼 위에 고정하고 문구를 유지한다',()=>{
 const ui=read('src/main.tsx'),css=read('src/style.css');
 const notice='<div class="notice" role="status">';
 assert.equal(ui.split(notice).length,2);
 assert.ok(ui.indexOf('</main>')<ui.indexOf(notice));
 assert.ok(ui.indexOf(notice)<ui.indexOf('<footer>'));
 assert.match(ui,/시뮬레이션 모드':'실제 설치/);
 assert.match(ui,/설치 중 공유기 설정이 초기화되거나 인터넷 연결이 일시적으로 끊길 수 있습니다/);
 assert.match(ui,/실제 공유기와 PC 설정을 변경하지 않습니다/);
 assert.match(css,/\.shell>header,\.shell>\.notice,\.shell>nav,\.shell>footer\{flex:none/);
});


test('현재 모드와 전환 대상은 문구와 아이콘 및 색상으로 구분하고 안전한 전환 조건을 유지한다',()=>{
 const ui=read('src/main.tsx'),css=read('src/style.css');
 assert.ok(ui.includes(`data-mode={demo?'simulation':'install'}`));
 assert.match(ui,/<div class="mode-indicator" role="status">[^\n]+현재 모드/);
 assert.ok(ui.includes(`{demo?'시뮬레이션':'실제 설치'}`));
 assert.ok(ui.includes(`{demo?'실제 설치로 전환':'시뮬레이션으로 전환'}`));
 assert.match(ui,/class="subtle mode-switch" onClick=\{switchMode\} disabled=\{!native\|\|busy\|\|firmwareBusy\|\|networkBlocked\}/);
 assert.match(ui,/async function switchMode\(\)\{if\(busy\|\|firmwareBusy\|\|networkBlocked\)return/);
 assert.match(ui,/useState\(!native\)/);
 assert.match(css,/\.shell\[data-mode="simulation"\] \.mode-indicator/);
 assert.match(css,/\.shell\[data-mode="simulation"\] \.notice/);
 assert.match(css,/\.shell\[data-mode="simulation"\] \.primary/);
 assert.match(css,/@media\(prefers-color-scheme:dark\)[\s\S]*\.shell\[data-mode="simulation"\]/);
});


test('헤더와 설치 단계 및 본문 사이의 세로 간격만 늘리고 작은 창에서는 줄인다',()=>{
 const ui=read('src/main.tsx'),css=read('src/style.css');
 assert.match(ui,/<\/header>\s*<nav aria-label="설치 단계">/);
 assert.match(ui,/<\/nav>\s*<div class="wizard-content"/);
 assert.match(css,/\.shell\{padding:12px 28px;gap:8px\}/);
 assert.match(css,/\.shell>nav\{margin-block:8px\}/);
 assert.match(css,/@media\(max-height:650px\)\{\.shell>nav\{margin-block:4px\}/);
 assert.doesNotMatch(css,/\.shell>header\{padding-right:|\.shell>nav\{padding:/);
});
