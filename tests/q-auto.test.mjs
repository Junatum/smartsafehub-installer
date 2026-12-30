import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {qUpgradeReady,canPrepareSysupgrade,qExpanded,qExpansionRequired,canConfirmInstallation,installationProgress,Q_MODEL,SE_MODEL} from '../src/model.ts';
import {diagnosticCodes} from '../src/diagnostics.ts';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const build='20261223T123456Z-252b729f6060';
for(const model of [Q_MODEL,SE_MODEL])test(`${model}: compact eligibility is distinct from expanded completion`,()=>{
 const report={expectedModel:model,networkRestored:true,identity:'match',storage:'persistent',observation:'identity_ready',overlayMetadata:'matches',
 allocation:{overlay_lebs:265,available_lebs:502,overlay_total_kib:28440}};
 const net={pending:false};
 assert.ok(canPrepareSysupgrade(report,net));assert.ok(!qExpanded(report));
 assert.ok(!canPrepareSysupgrade({...report,overlayMetadata:'stale'},net));
 assert.ok(!canPrepareSysupgrade(report,{pending:true}));
 const after={...report,allocation:{overlay_lebs:767,available_lebs:0,overlay_total_kib:85900}};
 assert.ok(qExpanded(after));assert.ok(!canPrepareSysupgrade(after,net));
 for(const delta of [{identity:'mismatch'},{networkRestored:false},{allocation:{...after.allocation,available_lebs:1}}])assert.ok(!qExpanded({...after,...delta}));
});
test('Q automation never invokes erase or TFTP and logs only fixed categories',()=>{
 const app=read('src/main.tsx'),run=app.slice(app.indexOf('async function runQ'),app.indexOf('async function checkQStock'));
 assert.doesNotMatch(run,/stock_prepare_recovery|recovery_transfer|record\(password/);
 assert.ok(!run.includes('setFailsafeConfirmed(true)'));
 for(const c of ['q_before_767_free_0','q_after_265_free_502','q_auto_ready','q_dhcp_required','q_upgrade_verified'])assert.ok(diagnosticCodes.includes(c));
});
for(const model of [Q_MODEL,SE_MODEL])test(`${model}: stage two survives Factory consumption but requires a valid pair and compact identity`,()=>{
 const r={expectedModel:model,expectedBuildId:build,actualBuildId:build,identity:'match',
  observation:'identity_ready',networkRestored:true,storage:'persistent',overlayMetadata:'matches',
  allocation:{overlay_lebs:265,available_lebs:502,overlay_total_kib:28440}};
 const net={pending:false};
 assert.ok(qUpgradeReady(r,net,build,1150,1000));
 for(const expiry of [0,1149,NaN,Infinity])assert.ok(!qUpgradeReady(r,net,build,expiry,1000));
 for(const other of [null,undefined,'other'])assert.ok(!qUpgradeReady(r,net,other,1150,1000));
 for(const change of [{actualBuildId:null},{expectedModel:'iptime-ax3000sm'},{identity:'mismatch'},
  {allocation:{overlay_lebs:767,available_lebs:0,overlay_total_kib:85900}}])
  assert.ok(!qUpgradeReady({...r,...change},net,build,1150,1000));
 assert.ok(!qUpgradeReady(r,{pending:true},build,1150,1000));
 const ui=read('src/main.tsx');
 assert.match(ui,/setQExpires\(!stock&&isQ\(r\.model\)/);
 assert.doesNotMatch(ui,/QAction upgrade disabled=\{[^}]*firmwareReady/);
 assert.doesNotMatch(ui.split('async function runQ(')[1].split('if(upgrade?')[0],/firmwareReady/);
});
test('Q second step runs only in the session that installed Factory',()=>{
 const ui=read('src/main.tsx');
 assert.doesNotMatch(ui,/resumeQ|q_resume|이어서 진행|'resumed'/);
 for(const file of ['main','firmware','boot'])assert.doesNotMatch(read(`src-tauri/src/${file}.rs`),/q_resume|resume_q/);
 assert.match(ui,/진행할 수 있는 시간이 지났습니다[^<]*‘처음으로’를 눌러 다시 설치/);
});
for(const model of [Q_MODEL,SE_MODEL])test(`${model}: finishes after automatic expansion and requires step two only without it`,()=>{
 const net={pending:false},boot={stage:'',remaining:0},bytes={acknowledged:1,total:1};
 const report=(overlay_lebs,available_lebs,overlay_total_kib)=>({expectedModel:model,networkRestored:true,identity:'match',storage:'persistent',
  observation:'identity_ready',overlayMetadata:'matches',allocation:{overlay_lebs,available_lebs,overlay_total_kib}});
 const progress=r=>installationProgress(bytes,boot,'acked',r,net);
 const expanded=report(767,0,85900),compact=report(265,502,28440);
 assert.ok(!qExpansionRequired(expanded));
 assert.ok(canConfirmInstallation(expanded,net,'','',false));
 assert.equal(progress(expanded).percent,100);
 assert.ok(qExpansionRequired(compact));
 assert.ok(!canConfirmInstallation(compact,net,model,compact.expectedVersion??'',true));
 assert.deepEqual(progress(compact),{percent:99,completed:3,current:3,label:'2단계 저장공간 확장 필요'});
 // Optional expansion on AX3000SM is unchanged.
 const sm={...compact,expectedModel:'iptime-ax3000sm'};
 assert.ok(!qExpansionRequired(sm));assert.ok(canConfirmInstallation(sm,net,'','',false));assert.equal(progress(sm).percent,100);
 assert.ok(!qExpansionRequired(null));
});

test('Q sends only a validated build and digest to the fixed ROM controller',()=>{
 const native=read('src-tauri/src/recovery_pilot.rs').split('pub fn q_request(')[1];
 assert.ok(native.includes("/rom/usr/libexec/smartsafehub-recovery arm-failsafe {build} {id}"));
 assert.ok(native.includes("RECOVERY_FAILSAFE_ARMED session={id}"));
 assert.ok(native.includes("RECOVERY_EXPAND_SCHEDULED sha256={digest}"));
 assert.doesNotMatch(native,/q-control/);
 assert.ok(native.indexOf('is_q(model)')<native.indexOf('probe_peer_identity(s.source,model'));
 assert.ok(native.indexOf('valid_build(build)')<native.indexOf('smartsafehub-recovery expand {build} {digest} {}'));
 assert.ok(native.indexOf('digest.len()!=64')<native.indexOf('smartsafehub-recovery expand'));
 assert.match(native,/probe_peer_identity[\s\S]*q_key\(s\.source,model\)[\s\S]*verify\(\)\?;\s*before_send\(\)\?;/);
});
test('Q Stable install trusts the Hub pair without an embedded build list',()=>{
 const native=read('src-tauri/src/firmware.rs'),prepare=native.slice(native.indexOf('pub fn prepare('),native.indexOf('pub fn take_for_transfer'));
 assert.match(prepare,/prepare_pair\(code\)[\s\S]*valid_build\(&info\.build_id\)[\s\S]*COMPANION[\s\S]*InstallImage::Hub/);
 for(const file of ['engine/src/ax3000q.rs','engine/src/boot.rs','src-tauri/src/main.rs','src-tauri/src/firmware.rs','src-tauri/src/recovery_pilot.rs','src-tauri/src/oem_recovery.rs'])
  assert.doesNotMatch(read(file),/q_catalog|q_release|q_pin_for|load_extension|20261223T/,file);
});

test('macOS app explains LAN access and Q diagnostics retain only safe categories',async()=>{
 const {qFailureCode}=await import('../src/diagnostics.ts');
 assert.match(read('src-tauri/Info.plist'),/<key>NSLocalNetworkUsageDescription<\/key>\s*<string>[^<]+<\/string>/);
 for(const [message,code] of [
  ['[Q_NETWORK] private','q_network_failed'],
  ['[Q_VERIFY] private','q_verify_failed'],
  ['[Q_NET:probe_local_network_denied] private','probe_local_network_denied'],
  ['[Q_VERIFY] [Q_IDENTITY:boot_http_timeout] private','boot_http_timeout'],
  ['[Q_VERIFY] [RECOVERY_KEY_FORBIDDEN] private','pilot_key_forbidden'],
  ['[Q_NET:private] secret',null],['[Q_UNKNOWN] private',null]
 ]){
  assert.equal(qFailureCode(message),code);
  if(code)assert.ok(diagnosticCodes.includes(code));
 }
});
test('Q transport retries stay before the single reboot or expansion command',()=>{
 const body=read('src-tauri/src/recovery_pilot.rs').split('pub fn q_request(')[1];
 assert.equal(body.match(/ssh_payload\(/g)?.length,1);
 assert.ok(body.lastIndexOf('q_key(s.source,model)')<body.indexOf('before_send()?'));
 assert.ok(body.indexOf('before_send()?')<body.indexOf('ssh_payload('));
 assert.match(body,/\[Q_UNKNOWN\]/);
});
