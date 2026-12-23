import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initial,canSelectStock,stockFileAllowed,stockFileExtension,STOCK_FILE_ACCEPT,STOCK_EXTENSIONS,STOCK_MAX_BYTES,canConfirmStock,canConfirmInstallation,installationProgress} from '../src/model.ts';
import {addDiagnostic} from '../src/diagnostics.ts';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const code='iptime-ax3000sm';
const action={native:true,demo:false,busy:false,firmwareBusy:false,networkBlocked:false};
test('local file selection requires actual mode, consent, selected model and preparation step',()=>{
 const s={...initial(),step:1,device:code,consent:true};
 assert.equal(canSelectStock(s,action,false),true);
 for(const patch of [{native:false},{demo:true},{busy:true},{firmwareBusy:true},{networkBlocked:true}])assert.equal(canSelectStock(s,{...action,...patch},false),false);
 for(const patch of [{step:0},{step:2},{consent:false},{device:''}])assert.equal(canSelectStock({...s,...patch},action,false),false);
 assert.equal(canSelectStock(s,action,true),false);
});
test('OEM file size guard matches TFTP transport limit',()=>{
 for(const n of [1,STOCK_MAX_BYTES])assert.equal(stockFileAllowed(n),true);
 for(const n of [0,-1,STOCK_MAX_BYTES+1,1.5,NaN,Infinity])assert.equal(stockFileAllowed(n),false);
 assert.match(read('engine/src/tftp.rs'),/MAX_IMAGE: usize = 32 \* 1024 \* 1024 - 1024/);
});
test('OEM finish requires manual boot confirmation and restored networking; cannot finish as SmartSafeHub',()=>{
 const r={observation:'stock_manual',expectedModel:code,expectedVersion:'',identity:'unavailable',networkRestored:true};
 const net={pending:false};
 assert.equal(canConfirmStock(r,net,code,true,true,true),true);
 for(const [reset,saved] of [[false,false],[false,true],[true,false]])assert.equal(canConfirmStock(r,net,code,true,reset,saved),false);
 assert.equal(canConfirmStock(r,net,code,true),false);
 assert.equal(canConfirmStock(r,net,code,false,true,true),false);
 assert.equal(canConfirmStock(r,{pending:true},code,true,true,true),false);
 assert.equal(canConfirmStock(r,null,code,true,true,true),false);
 assert.equal(canConfirmStock(r,net,'iptime-ax3000se',true,true,true),false);
 assert.equal(canConfirmStock({...r,observation:'shell_ready'},net,code,true,true,true),false);
 assert.equal(canConfirmInstallation(r,net,code,'',true),false);
 assert.equal(installationProgress({acknowledged:1,total:1},{stage:'restoring',remaining:0},'acked',r,net).percent,99);
});
test('OEM workflow uses native local selection and separate cache/transfer, no Hub lookup or automatic identity check',()=>{
 const ui=read('src/main.tsx'), main=read('src-tauri/src/main.rs'), fw=read('src-tauri/src/firmware.rs'), boot=read('src-tauri/src/boot.rs');
 assert.match(ui,/invoke<FirmwareInfo\|null>\('stock_prepare',\{code:state.device,confirmed:state.consent\}\)/);assert.match(ui,/if\(stock\)return;\s*autoPrepareFirmware/);
 assert.match(ui,/<p class="error" role="alert"><strong>경고: 잘못된 펌웨어를 설치하면 공유기가 영구적으로 고장날 수 있습니다\.<\/strong><\/p>/);
 assert.doesNotMatch(main,/InvokeBody::Raw\(bytes\)/);assert.match(main,/recovery::transfer_stock\(&request.model,stock,progress,&mut stats,&mut setup\)/);
 assert.match(fw,/Mutex<Option<StockCache>>/);assert.match(fw,/image: installer_engine::stock::LocalStock/);
 const complete=boot.slice(boot.indexOf('pub fn complete_stock'),boot.indexOf('fn retained_identity'));
 assert.match(complete,/settle\("settling"/);assert.match(complete,/session\.restore\(\)/);assert.doesNotMatch(complete,/boot::probe|remember\(/);
});
test('OEM diagnostics contain categorical confirmation milestones',()=>{
 const events=addDiagnostic(addDiagnostic([],'stock_manual_required',10),'stock_manual_confirmed',20);
 assert.deepEqual(events.map(e=>e.code),['stock_manual_required','stock_manual_confirmed']);
 assert.match(read('src-tauri/src/diagnostics.rs'),/StockManualRequired,StockManualConfirmed/);
});

test('OEM filename suffixes are allowlisted regardless of case, not MIME or embedded suffix',()=>{
 const expected=['.bin','.img','.trx','.chk','.fw','.ubi','.itb'];
 assert.deepEqual(STOCK_EXTENSIONS,expected);
 assert.equal(STOCK_FILE_ACCEPT,expected.join(','));
 for(const ext of expected){
  assert.equal(stockFileExtension('firmware'+ext),ext);
  assert.equal(stockFileExtension('펌웨어.v1'+ext.toUpperCase()),ext);
 }
 for(const name of ['firmware','firmware.','.bin','firmware.zip','firmware.tar','firmware.bin.gz','firmware.bin.exe','firmware.pdf','firmware.png','firmware.bin ','firmware.bın','../firmware.bin','x\\firmware.bin','firmware.bin\n']){
  assert.equal(stockFileExtension(name),null,name);
 }
});
test('OEM picker uses one native filter from the engine allowlist with no renderer file access',()=>{
 const ui=read('src/main.tsx'), main=read('src-tauri/src/main.rs'), fw=read('src-tauri/src/firmware.rs'), engine=read('engine/src/stock.rs');
 const extensions=engine.match(/const STOCK_EXTENSIONS:.*?= (\[[^;]+\]);/)?.[1];
 assert.deepEqual(JSON.parse(extensions),STOCK_EXTENSIONS);
 assert.doesNotMatch(ui,/<input[^>]*type="file"|file\.arrayBuffer\(\)|x-stock-extension/);
 const selection=ui.slice(ui.indexOf('async function selectStock'),ui.indexOf('async function selectTask'));
 assert.match(selection,/setFirmware\(null\)[\s\S]*invoke<FirmwareInfo\|null>\('stock_prepare',\{code:state.device,confirmed:state.consent\}\)/);
 assert.match(selection,/if\(info===null\)return;/);
 assert.match(selection,/finally\{preparing.current=false;setFirmwareBusy\(false\);\}/);
 const command=main.slice(main.indexOf('async fn stock_prepare('),main.indexOf('async fn stock_prepare_recovery('));
 assert.match(command,/if !confirmed \|\| !stock_model\(&code\) \|\| !transfer_enabled/);
 assert.match(command,/spawn_blocking/);
 assert.match(command,/STOCK_EXTENSIONS.iter\(\).map\(\|ext\|ext.trim_start_matches\('\.'\)\)/);
 assert.equal((command.match(/\.add_filter\(/g)||[]).length,1);
 assert.match(command,/\.blocking_pick_file\(\)/);
 assert.doesNotMatch(command,/pick_files|pick_folder|InvokeBody|headers\(\)|path:|bytes:/);
 assert.match(main,/\.plugin\(tauri_plugin_dialog::init\(\)\)/);
 assert.deepEqual(JSON.parse(read('src-tauri/capabilities/main.json')).permissions,['core:default']);
 assert.match(read('src-tauri/Cargo.toml'),/tauri-plugin-dialog = "=2\.8\.4"/);
 assert.match(fw,/STOCK_EXTENSIONS.iter\(\).copied\(\)/);
 assert.match(engine,/STOCK_EXTENSIONS.iter\(\).copied\(\).find\(\|ext\|ext.eq_ignore_ascii_case\(extension\)\).ok_or\(/);
});
test('native selection invalidates stale images on cancel and validates the actual file before a bounded read',()=>{
 const fw=read('src-tauri/src/firmware.rs');
 const pick=fw.slice(fw.indexOf('pub fn pick_stock'),fw.indexOf('// Called only under'));
 assert.match(pick,/CACHE.try_lock\(\)[\s\S]*STOCK.try_lock\(\)[\s\S]*\*cache=None;\s*\*stock=None;\s*clear_companion\(\)\?;\s*let Some\(path\)=pick\(\)\? else \{return Ok\(None\);\};/);
 assert.match(pick,/stock_extension\(&path\)\?;\s*let bytes=read_stock_file\(&path\)\?;\s*let image=installer_engine::stock::prepare\(code,&bytes,confirmed,extension\)\?/);
 assert.match(pick,/info.filename=name.to_owned\(\)/);
 const readBody=fw.slice(fw.indexOf('fn read_stock_file'),fw.indexOf('pub fn pick_stock'));
 assert.match(readBody,/meta.is_file\(\) && meta.len\(\)>0 && meta.len\(\)<=MAX_IMAGE as u64/);
 assert.match(readBody,/file.take\(MAX_IMAGE as u64\+1\).read_to_end/);
 assert.match(readBody,/bytes.len\(\)>MAX_IMAGE/);
});

test('public AX3000SM restoration uses supported feature wording while preserving safety notices',()=>{
 const ui=read('src/main.tsx'),legal=read('src/legal.ts');
 assert.match(ui,/AX3000SM과 AX3000Q.*?의 제조사 펌웨어 복원을 지원합니다\. 제조사 펌웨어를 직접 준비해 주세요\. 잘못된 파일을 전송하면 공유기가 고장날 수 있습니다\./);
 assert.match(ui,/stock\?\(d\.code==='iptime-ax3000sm'\?'제조사 펌웨어 복원 지원'/);
 assert.match(ui,/기존 설정·앱·사용자 데이터가 영구 삭제됩니다\. 진행 전에 반드시 백업하세요\./);
 assert.match(ui,/제조사 펌웨어 저장공간 준비 완료<\/strong>/);
 assert.match(ui,/설정 유지 확인은 필수입니다\./);
 assert.match(legal,/제조사 펌웨어 복원은 AX3000SM과 지원 환경의 AX3000Q에서 제공하며 성공을 보장하지 않습니다/);
 assert.doesNotMatch(ui+legal,/복원 시험 기능|복원 시험용|여분의 AX3000SM으로 시험|제조사 펌웨어 저장공간 준비 완료 \(시험 기능\)/);
 assert.match(ui,/시험용 Factory 설치입니다\. 여분의 공유기에서만 사용하세요\./);
 assert.match(ui,/파일 형식만으로 호환성을 판단할 수 없습니다/);
});
