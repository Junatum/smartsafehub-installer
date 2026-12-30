import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {plainError,originalError,needsTemporaryAddress,ERASE_UNKNOWN,JARGON} from '../src/plain.ts';
const root=new URL('../',import.meta.url),read=p=>readFileSync(new URL(p,root),'utf8');
const native=['src-tauri/src/','engine/src/'].flatMap(dir=>readdirSync(new URL(dir,root)).filter(f=>f.endsWith('.rs')).flatMap(f=>
 [...read(dir+f).matchAll(/"((?:[^"\\\n]|\\.)*[가-힣](?:[^"\\\n]|\\.)*)"/g)].map(m=>m[1])));
// OS settings screens use this word, so the instruction must name it.
const allowed=text=>text.replace('TCP/IP에서 ‘DHCP 사용’','').replace('받도록(DHCP)','').replace('USB 어댑터를','');
test('native messages are shown without technical terms',()=>{
 assert.ok(native.length>300);
 for(const raw of native){
  const shown=allowed(plainError(raw));
  assert.doesNotMatch(shown,JARGON,raw+' => '+shown);
  assert.ok(plainError(raw).length>1,raw);
 }
});
test('a possibly started erase always keeps the no-retry warning',()=>{
 for(const raw of ['삭제 결과 불명. 전원 유지, 재시도 금지','[RECOVERY_INSPECT_CONNECT] 연결 실패 삭제가 시작되었을 수 있습니다. 전원을 유지하고 UART로 점검하세요.',
  'x 삭제 완료 후 파일 만료. 일반 부팅하지 말고 상태를 점검하세요.','복원 준비 작업 결과를 확인하지 못했습니다.','삭제 결과 수신 후 네트워크 확인: [win_network_boot_arp] x'])
  assert.ok(plainError(raw).startsWith(ERASE_UNKNOWN),raw);
 for(const raw of ['[RECOVERY_KEY_MISSING] x 비밀번호를 공유기에 보내지 않았습니다.','Failsafe 상태 응답을 확인하지 못했습니다. 데이터를 삭제하지 않았습니다.'])
  assert.ok(!plainError(raw).includes(ERASE_UNKNOWN));
 assert.match(plainError('Failsafe 상태 응답을 확인하지 못했습니다. 데이터를 삭제하지 않았습니다.'),/데이터는 삭제하지 않았습니다/);
 assert.match(plainError('[Q_UNKNOWN] x'),/다시 시도하지 말고/);
 // An older package kept in storage also makes the router refuse, even with a password set.
 assert.match(plainError('[Q_VERIFY] [RECOVERY_KEY_FORBIDDEN] x'),/비밀번호를 설정했다면.*업데이트한 뒤.*‘버튼으로 직접 준비’/);
});
test('PC restoration results stay visible',()=>{
 assert.match(plainError('Failsafe 점검 실패 기존 PC 네트워크 설정을 자동 복원했습니다.'),/원래대로 돌려놓았습니다/);
 assert.match(plainError('x 자동 복원 실패: 임시 IP 복구 기록을 유지하므로 기존 설정 복원을 다시 실행하세요.'),/아직 되돌리지 못했습니다/);
 assert.match(plainError('[win_network_alias] x [win_network_rollback]'),/아직 되돌리지 못했습니다/);
 assert.equal(plainError('삭제를 취소했습니다. 기존 데이터는 유지됩니다.'),'삭제를 취소했습니다. 기존 데이터는 유지됩니다.');
 assert.equal(originalError('사용자가 취소했습니다.'),'');assert.equal(originalError('[Q_OEM] x'),'[Q_OEM] x');
});
test('the AX3000Q check starts by itself and only connection failures use a temporary address',()=>{
 for(const c of ['address','route','arp','neighbor'])assert.ok(needsTemporaryAddress(`[win_network_boot_${c}] x`));
 for(const e of ['[Q_OEM] x','[Q_DHCP] x','[win_network_admin] x','[win_network_pending] x','AX3000Q 펌웨어 불일치',null,{message:'[win_network_boot_arp]'}])assert.equal(needsTemporaryAddress(e),false);
 const app=read('src/main.tsx'),check=app.slice(app.indexOf('async function checkQStock('),app.indexOf('async function prepareStockRecovery'));
 assert.equal((check.match(/check\(false\)/g)||[]).length,1);assert.equal((check.match(/check\(true\)/g)||[]).length,1);
 assert.match(check,/platform!=='windows'\|\|!needsTemporaryAddress\(e\)\)throw e/);
 assert.match(check,/qCheckStarted\.current=true;void checkQStock\(\)/);
 assert.doesNotMatch(check,/stock_prepare_recovery|recovery_transfer|q_action/);
 assert.doesNotMatch(app,/임시 IP로 점검|현재 IP로 점검/);
});
test('install screens and native dialogs avoid technical terms outside developer and support details',()=>{
 for(const f of ['src/QAction.tsx','src/FailsafeGuide.tsx','src/RecoveryPilot.tsx','src/RecoveryGuide.tsx','src/recovery-pilot.ts','src/model.ts'])
  for(const m of read(f).matchAll(/[^'"`<>{}\n]*[가-힣][^'"`<>{}\n]*/g))assert.doesNotMatch(m[0],JARGON,f+': '+m[0]);
 const rs=read('src-tauri/src/main.rs');
 for(const m of rs.matchAll(/(?:message\((?:format!\()?|title\()"([^"]+)"/g))if(!/manifest|Factory|동일 빌드/.test(m[1]))assert.doesNotMatch(m[1],JARGON,m[1]);
 assert.doesNotMatch(read('src/main.tsx'),/\d+ LEB|Failsafe로|WPS로 직접 진입/);
});
