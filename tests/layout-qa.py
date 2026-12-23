# Optional representative-HTML layout check; not an end-to-end Tauri or Preact test.
from pathlib import Path
from playwright.sync_api import sync_playwright
import os
import json
root=Path(__file__).resolve().parents[1]
css=(root/'src/style.css').read_text()
window=next(w for w in json.loads((root/'src-tauri/tauri.conf.json').read_text())['app']['windows'] if w['label']=='main')
default_width,default_height=window['width'],window['height']
assert (default_width,default_height)==(1280,800)
assert (window['minWidth'],window['minHeight'])==(650,600)
header='<header><div class="brand"><div class="logo"></div><div><strong>SmartSafeHub</strong><small>INSTALLER · 1.0.35</small></div></div><div class="mode-controls"><div class="mode-indicator"><span><small>현재 모드</small><strong>실제 설치</strong></span></div><button class="subtle mode-switch">시뮬레이션으로 전환</button></div></header>'
notice='<div class="notice"><strong>실제 설치</strong><span>설치 중 공유기 설정이 초기화되거나 인터넷 연결이 일시적으로 끊길 수 있습니다.</span></div>'
nav='<nav>'+''.join(f'<div class="step"><span>{i+1}</span><small>{label}</small></div>' for i,label in enumerate(['공유기 선택','설치 준비','연결 확인','복구 모드','펌웨어 전송','마침']))+'</nav>'
footer='<footer><button class="subtle">이전</button><div class="footer-tools"><small>macOS</small><button class="diagnostic-button">진단 정보 다운로드</button></div><button class="primary">네트워크 테스트</button></footer>'
check=lambda t:f'<label class="check"><input type="checkbox">{t}</label>'
btn=lambda t:f'<button class="primary">{t}</button>'
info=lambda t:f'<div class="info">{t}</div>'
base='<h1>설치를 준비해 주세요</h1><p>ipTIME AX3000SM · 최초 설치</p>'
prep=base+'<div class="compact-columns prep-columns">'+info('<strong>설치 전 준비</strong><ul><li>기존 공유기 설정을 백업하세요.</li><li>LAN 케이블과 필요한 경우 USB 유선 랜 어댑터를 준비하세요.</li><li>인터넷이 연결된 상태에서 펌웨어를 준비하세요.</li></ul>'+check('초기 설치 시 기존 공유기 설정이 초기화될 수 있음을 확인했습니다.'))+'<section class="info firmware-panel"><div class="row"><strong>최신 정식 펌웨어</strong><span class="muted">최초 설치용</span></div><p>인터넷이 연결된 상태에서 다운로드하고, 파일의 크기 및 SHA-256을 확인합니다.</p><div class="firmware-ready"><strong>✓ 파일 검사 완료</strong><p>버전 1.0.0 · 10.15 MiB</p><p class="firmware-filename">openwrt-iptime-ax3000sm-factory.bin</p><small>사용 가능 시간: 15분 · 이후 다시 다운로드 필요</small></div>'+btn('다시 다운로드')+'<p class="muted">설치에 동의하면 자동으로 다운로드합니다.</p></section></div>'
adapters='<h1>유선 연결을 확인합니다</h1><p>공유기의 WAN(인터넷) 케이블을 분리하고 LAN 포트에 PC를 직접 연결하세요.</p><div class="connection"><span>PC</span><i></i><span>공유기 LAN</span></div><div class="row"><strong>유선 랜 어댑터</strong><button class="subtle">새로고침</button></div><div class="adapter-grid">'+''.join(f'<button class="adapter"><span><strong>en{i}</strong><small>Ethernet (en{i})</small></span><span>연결됨</span></button>' for i in range(4,12))+'</div>'+check('공유기 LAN과 PC를 직접 연결했으며 다른 네트워크 장비는 분리했습니다. 임시 네트워크 변경과 일시적인 인터넷 단절에 동의합니다.')
status='<section class="network-status"><div class="network-status-row"><div><strong>설치용 IP가 적용되어 있습니다.</strong><p>설치 작업 종료 시 기존 설정을 자동으로 복원합니다. 필요한 경우 PC 관리자 인증을 다시 요청합니다.</p></div>'+btn('기존 설정 복원')+'</div></section>'
rhead='<h1>복구 모드 연결</h1><p>ipTIME AX3000SM · WAN은 분리하고 PC와 LAN1의 직접 연결을 유지하세요.</p>'
setup=rhead+info('<strong>macOS 임시 네트워크 설정</strong><details><summary>네트워크 세부 정보</summary></details><p>기존 PC 설정을 보관한 뒤 임시 연결을 설정합니다. 다른 네트워크는 분리하세요.</p><p>필요한 경우 PC 관리자 인증을 다시 요청합니다.</p>'+btn('임시 네트워크 설정'))
count=rhead+'<section class="info recovery-guide"><strong>전원 연결 및 RESET 안내</strong><p class="muted">LAN 케이블과 USB 어댑터는 연결한 채 유지하세요.</p><div class="guide-status"><div class="guide-count">06<small>초</small></div><progress value="4" max="10"></progress><h2>RESET 버튼을 계속 누르세요</h2><p>10초가 지나면 알림음이 울립니다. CPU LED도 확인하세요.</p></div><button class="subtle guide-reset">안내 다시 시작</button></section>'
found=rhead+'<section class="info recovery-guide guide-confirmed"><strong>전원 연결 및 RESET 안내</strong><p class="muted">LAN 케이블과 USB 어댑터는 연결한 채 유지하세요.</p><div class="guide-status"><h2>버튼 유지 시간이 지났습니다</h2></div><button class="subtle guide-reset">안내 다시 시작</button>'+check('CPU LED가 복구 모드 상태임을 확인하고 RESET을 놓았습니다.')+'</section>'+info('<strong>복구 연결 확인</strong><p class="success-text">✓ 공유기 응답을 확인했습니다.</p><details><summary>연결 세부 정보</summary></details>'+check('공유기 하단 모델명이 선택한 모델과 일치하며 펌웨어 설치 위험을 이해하고 동의합니다. LAN 직결과 복구 LED 상태를 유지하세요.')+btn('펌웨어 설치 시작'))
progress='<div class="info install-progress"><div class="row"><strong>공유기 웹사이트 확인</strong><strong class="progress-percent">94%</strong></div><progress value="94" max="100"></progress><p class="muted">전체 처리 진행률이며 실제 플래시 기록률을 의미하지 않습니다.</p><div class="install-stages">'+''.join(f'<div class="install-stage complete"><span class="install-stage-marker">✓</span><span class="install-stage-label">{x}</span><small class="install-stage-status">완료</small></div>' for x in ['펌웨어 전송','펌웨어 설치 및 부팅 대기','PC 네트워크 복원','공유기 웹사이트 확인'])+'</div><details><summary>전송 세부 정보</summary></details><p class="error">공유기의 전원을 끄거나 RESET을 누르지 마세요.</p><p>공유기에서 SmartSafeHub 화면이 응답했습니다. 실제 설치된 모델과 버전을 확인해 주세요.</p></div>'
result='<h1>설치 결과 확인</h1><div class="install-layout compact-columns result-columns">'+progress+info('<strong>설치 검증 결과</strong><p>기존 네트워크: 복원 확인</p><p>웹사이트 자동 확인: 자동 확인 불가 · 직접 확인 필요</p><p>예상 모델: iptime-ax3000sm · 예상 펌웨어 버전: 1.0.0</p><details><summary>설치 세부 정보</summary></details><p class="muted">LAN 직접 연결을 유지하세요. 최초 설치 파일을 다시 전송하지 않습니다.</p>'+'<div class="website-actions">'+btn('공유기 웹사이트 열기 ↗')+'<button class="subtle">웹사이트 다시 확인</button></div><p class="muted website-hint">기본 주소: 192.168.1.1 · 실제 SmartSafeHub 화면인지 확인하세요.</p>'+'<p>WAN을 분리한 채 실제 모델과 버전을 직접 확인하세요.</p><div class="confirmation-fields"><label>확인한 모델<select><option>ipTIME AX3000SM</option></select></label><label>확인한 펌웨어 버전<input value="1.0.0"></label></div>'+check('실제 SmartSafeHub 화면과 기기의 모델·펌웨어 버전을 직접 확인했습니다.')+btn('직접 확인 완료'))+'</div>'
finish='<div class="finish"><div class="finish-icon">✓</div><h1>설치 확인 완료</h1><p>ipTIME AX3000SM · 1.0.0</p><p>기존 네트워크 설정을 복원했고 모델 및 버전을 직접 확인했습니다.</p><div class="info finish-next"><strong>인터넷 연결 및 초기 설정</strong><ol><li>인터넷 케이블은 <strong>WAN(인터넷) 포트</strong>에 연결하고, PC는 LAN 포트에 그대로 연결하세요.</li><li>공유기 웹사이트에서 관리자 비밀번호와 인터넷 연결을 설정하세요.</li><li>WAN 연결 후 인터넷과 시간 설정이 안정될 때까지 몇 분간 기다리세요. 이후 업데이트와 SafeShield 보호 상태를 확인하세요.</li></ol><p class="muted"><strong>최초 연결 시 참고:</strong> 초기에는 인터넷이 연결되어도 업데이트나 SafeShield 차단 목록 설치가 실패할 수 있습니다. 재설치하지 말고 잠시 후 다시 확인하세요.</p><p class="muted">인터넷 연결을 직접 확인하세요. 오류가 계속되면 공유기 웹사이트의 진단 기능을 이용하세요.</p></div><div class="website-actions finish-actions"><button class="primary">공유기 웹사이트 열기 ↗</button></div><p class="muted website-hint">기본 주소: 192.168.1.1 · 기본 브라우저에서 열립니다. 실제 SmartSafeHub 화면인지 확인하세요.</p></div>'
select='<h1>어떤 공유기를 사용하시나요?</h1><div class="guide-columns device-layout"><section class="guide-panel"><h2>모델명 확인</h2><p>그림은 참고용이며 모델명을 확인해주세요</p><p class="muted">지원 예정 모델은 아직 설치할 수 없습니다.</p></section><div class="devices">'+''.join(f'<button class="device {"upcoming validation-pending" if label=="정식 펌웨어 준비 중" else "upcoming" if label in {"지원 준비 중","추후 지원 예정"} else ""}" {"disabled" if label in {"정식 펌웨어 준비 중","지원 준비 중","추후 지원 예정"} else ""}><img alt="{m}"><strong>{m}</strong><small>{label}</small></button>' for m,label in [('ipTIME AX3000SM','초기 지원 대상'),('ipTIME AX3000Q','정식 펌웨어 준비 중'),('ipTIME AX3000SE','지원 준비 중'),('ipTIME A3004T','추후 지원 예정'),('Xiaomi AX3000T','추후 지원 예정'),('GL-MT300N-V2','추후 지원 예정')])+'</div></div>'
restored='<section class="network-status"><p>기존 네트워크 설정을 복원했습니다.</p></section>'
wait=rhead+'<section class="info recovery-guide"><strong>전원 연결 및 RESET 안내</strong><p>LAN 케이블과 USB 어댑터는 연결한 채 유지하세요.</p><svg class="recovery-illustration" viewBox="0 0 220 76"><rect x="12" y="22" width="196" height="34" rx="7"/></svg><div class="guide-status"><h2>RESET 버튼을 누른 채 전원을 연결하세요</h2><p>계속 누르세요. 연결이 확인되면 1초 후 10초 카운트다운을 시작합니다.</p></div><p>유선 연결: 연결 끊김</p><button class="subtle">전원 연결 확인 · 수동 카운트다운</button><button class="subtle guide-reset">안내 다시 시작</button></section>'
identity=result[:result.index('<p class="muted">LAN 직접 연결')].replace('자동 확인 불가 · 직접 확인 필요','SmartSafeHub 웹사이트 응답 확인')+'<div class="website-actions">'+btn('공유기 웹사이트 열기 ↗')+'</div>'+'<p class="success-text">✓ 공유기 모델 및 펌웨어 버전 자동 확인 완료</p>'+btn('설치 확인 완료')+'</div></div>'
simPrep=base+'<div class="compact-columns prep-columns">'+info('<strong>설치 전 준비</strong><ul><li>기존 공유기 설정을 백업하세요.</li><li>LAN 케이블과 필요한 경우 USB 유선 랜 어댑터를 준비하세요.</li><li>인터넷이 연결된 상태에서 펌웨어를 준비하세요.</li></ul>'+check('기존 설정이 초기화될 수 있음을 확인했고, 필요한 설정은 백업했습니다.'))+info('<strong>펌웨어 준비 미리보기</strong><p>실제 다운로드 없이 설치 준비를 체험합니다.</p><progress value="50" max="100"></progress><p>50% · 가상 다운로드 및 검증 중</p>')+'</div>'
buffer=rhead+'<section class="info recovery-guide"><strong>전원 연결 및 RESET 안내</strong><p class="muted">LAN 케이블과 USB 어댑터는 연결한 채 유지하세요.</p><div class="guide-status" role="status"><h2>RESET 버튼을 계속 누르세요</h2><p>1초 후 10초 카운트다운을 시작합니다. 아직 버튼을 놓지 마세요.</p></div><button class="subtle guide-reset">안내 다시 시작</button></section>'
stock_picker='<h1>제조사 펌웨어 복원 준비</h1><p>ipTIME AX3000SM</p>'+info('<p class="error"><strong>경고: 잘못된 펌웨어를 설치하면 공유기가 영구적으로 고장날 수 있습니다.</strong></p><p>제조사에서 이 모델의 원본 펌웨어를 다운로드하세요. 설치 프로그램은 파일이 맞는지 확인하지 않습니다.</p>'+check('모델명과 제조사 펌웨어가 일치함을 확인했습니다. 기기 고장 및 데이터 삭제 위험에 동의합니다.')+'<section class="stock-file"><strong>제조사 펌웨어 파일 선택</strong><div class="stock-picker"><svg viewBox="0 0 24 24"><path d="M6 3h8l4 4v14H6z"/></svg><div class="stock-picker-name"><strong>ax3ksm_ml_16_012.bin</strong><small>21.05 MiB · 선택 완료</small></div><button class="subtle">다시 선택</button></div></section><p class="muted">지원 확장자: .bin, .img, .trx, .chk, .fw, .ubi, .itb · 압축 파일은 먼저 해제하세요.</p><div class="firmware-ready"><strong>파일 준비 완료 · 호환성 직접 확인 필요</strong><p>15분 이내 전송 시작</p></div>')
local_prep=base+'<div class="compact-columns prep-columns">'+info('<strong>설치 전 준비</strong><ul><li>기존 공유기 설정을 백업하세요.</li><li>LAN 케이블과 필요한 경우 USB 유선 랜 어댑터를 준비하세요.</li><li>인터넷이 연결된 상태에서 펌웨어를 준비하세요.</li></ul>'+check('기존 설정이 초기화될 수 있음을 확인했고, 필요한 설정은 백업했습니다.'))+'<section class="info firmware-panel local-factory-panel"><strong>로컬 Factory 펌웨어</strong><p class="error">직접 빌드한 AX3000SM용 Factory 이미지와 신뢰할 수 있는 빌드 정보를 사용하세요. 파일명과 해시 일치만 확인하며 호환성이나 서명을 보증하지 않습니다.</p><div class="local-factory-fields"><label>ROM build_id<input value="20261130T010000Z-abc"></label><label>빌드 SHA-256<input value="'+('a'*64)+'"></label></div><div class="firmware-ready"><strong>✓ 빌드 SHA-256 일치</strong><p class="firmware-filename">openwrt-mediatek-filogic-iptime_ax3000sm-squashfs-factory.bin · 10.15 MiB</p><small>15분 이내 전송 시작</small></div><div class="row">'+btn('파일 다시 선택')+'<button class="subtle">빌드 정보 변경</button></div><p class="muted">Sysupgrade 및 initramfs는 지원하지 않습니다. 인터넷 다운로드 없이 진행합니다.</p></section></div>'
stock_finish='<div class="finish finish-stock"><div class="finish-icon">✓</div><h1>제조사 펌웨어 복원 확인 완료</h1><p>ipTIME AX3000SM</p><p>펌웨어 전송 및 기존 PC 네트워크 설정 복원이 완료되었습니다.</p><p>제조사 펌웨어의 정상 부팅과 모델·버전은 사용자가 직접 확인했습니다.</p><div class="info finish-next"><strong>다음 단계</strong><p>제조사 안내에 따라 공유기 관리자 비밀번호와 인터넷 연결을 설정하세요. SmartSafeHub 기능과 설정은 유지되지 않을 수 있습니다.</p></div></div>'
found=found.replace('<div class="info"><strong>복구 연결 확인', '<div class="info recovery-result"><strong>복구 연결 확인')
# Guide-first layout fixtures mirror the production panel wrappers.
connection_layout='<h1>유선 연결을 확인합니다</h1><p>WAN을 분리하고 LAN1에 PC를 직접 연결하세요.</p><div class="guide-columns connection-layout"><section class="guide-panel"><h2>케이블 연결</h2><div class="info port-tip"><strong>AX3000SM 연결 안내</strong><p>복구 및 전송까지 LAN1 연결을 유지하세요. WAN을 분리하고 스위치·허브는 사용하지 마세요.</p></div><div class="connection"><span>PC</span><i></i><span>공유기 LAN1</span></div></section><section class="info action-panel"><div class="row"><strong>유선 랜 어댑터</strong><button class="subtle">새로고침</button></div><p class="success-text">✓ 연결된 어댑터를 자동 선택했습니다.</p><div class="adapter-grid"><button class="adapter selected"><span><strong>en7</strong><small>Ethernet (en7)</small></span><span>연결됨</span></button></div><details class="muted"><summary>연결되지 않은 어댑터 (3)</summary><p>en8</p></details>'+check('공유기 LAN1과 PC를 직접 연결했으며 다른 네트워크 장비는 분리했습니다. 임시 네트워크 변경과 일시적인 인터넷 단절에 동의합니다.')+'</section></div>'
method='<section class="recovery-mode-panel"><div class="method-choice"><button class="method-toggle active"><strong>자동 진입 <small class="recommended">권장</small></strong><small>자동 복구 지원 펌웨어에서 사용</small></button><button class="method-toggle"><strong>수동 WPS 진입</strong><small>자동 진입을 사용할 수 없을 때</small></button></div></section>'
auto=rhead+method+'<section class="guide-columns pilot-layout"><aside class="guide-panel"><h2>진행 순서</h2><ol class="guide-steps"><li>공유기 관리자 인증</li><li>자동 복구 모드 진입 및 안전 검사</li><li>삭제 동의 후 복원 공간 준비</li></ol><p class="muted">자동 복구 지원 펌웨어가 설치된 AX3000SM에서만 사용하세요. 전원과 LAN1 연결을 유지하세요.</p></aside><section class="info failsafe-guide pilot-panel"><h2>자동 진입 준비</h2><div class="pilot-fields">'+check('LAN1에 PC를 케이블로 직접 연결했고 WAN·Wi-Fi·VPN 및 다른 네트워크를 분리했습니다. 스위치나 허브를 사용하지 마세요.')+'<label class="pilot-password-field">공유기 관리자 비밀번호<input type="password" placeholder="공유기 관리자 비밀번호"></label></div><div class="pilot-note"><p class="muted">공유기 웹사이트에서 관리자(root) 비밀번호를 먼저 설정하세요. 입력한 비밀번호는 이번 복구에만 사용하며 저장하지 않습니다. PC 관리자 인증은 별도입니다.</p></div><div class="pilot-danger">데이터를 변경하지 않고 먼저 검사합니다. 별도 승인 창에서 동의하면 기존 데이터가 영구 삭제됩니다.</div><div class="pilot-actions"><button class="primary" disabled>자동 복구 시작</button></div></section><div class="pilot-extra"><details class="muted"><summary>개발자용 복구 시험 (데이터 삭제 없음)</summary><button class="subtle">자동 진입 및 정상 복귀 시험</button></details><details class="muted"><summary>수동 진입 및 복구 시험 안내</summary></details></div></section>'
cases=[('connection',connection_layout,''),('automatic',auto,''),('stock-finish',stock_finish,''),('local-factory',local_prep,''),('stock-picker',stock_picker,''),('buffer',buffer,status),('wait-on',wait,status),('auto-identity',identity,''),('sim-prep',simPrep,''),('select',select,''),('prep-ready',prep,''),('adapters-8',adapters,''),('setup',setup,''),('countdown',count,status),('found',found,status),('transfer','<h1>펌웨어 전송 중</h1>'+progress,status),('result',result,''),('finish',finish,'')]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or None,args=['--no-sandbox'])
 for theme in ['light','dark']:
  page=b.new_page(viewport={'width':default_width,'height':default_height},color_scheme=theme)
  for name,content,network in cases:
   step=0 if name=='select' else 1 if name in {'local-factory','stock-picker','sim-prep','prep-ready'} else 2 if name in {'adapters-8','connection'} else 4 if name in {'transfer','result','auto-identity'} else 5 if name in {'finish','stock-finish'} else 3
   case_footer=footer.replace('class="subtle">이전','class="subtle" disabled>이전').replace('네트워크 테스트','종료') if step==5 else footer
   page.set_content(f'<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>{css}</style></head><body><div class="shell" data-step="{step}" data-mode="install">{header}{nav}<div class="wizard-content" tabindex="0">{network}<main><div class="step-kicker">{step+1} / 6 · 단계 안내</div>{content}</main></div>{notice}{case_footer}</div></body></html>')
   data=page.evaluate('''()=>{const s=document.querySelector('.wizard-content');return [s.scrollHeight,s.clientHeight,document.querySelector('footer').getBoundingClientRect().bottom]}''')
   print(theme,name,data,flush=True)
   spacing=page.evaluate("""()=>{const balanced=e=>{const c=getComputedStyle(e);return c.paddingTop===c.paddingRight&&c.paddingTop===c.paddingBottom&&c.paddingTop===c.paddingLeft};return [balanced(document.querySelector('.shell')),balanced(document.querySelector('main'))]}""")
   assert all(spacing),(theme,name,spacing)
   # Measure the design contract in CSS pixels, not just the window dimensions.
   design=page.evaluate("""()=>{
    const region=document.querySelector('.wizard-content'),main=document.querySelector('main');
    const rc=getComputedStyle(region),px=v=>parseFloat(v);
    const contentWidth=region.clientWidth-px(rc.paddingLeft)-px(rc.paddingRight);
    const heights=[...document.querySelectorAll('.primary,.subtle,input:not([type=checkbox]),select')].filter(e=>e.getClientRects().length).map(e=>e.getBoundingClientRect().height);
    const panels=[...main.querySelectorAll('.info:not(.port-tip),.guide-panel')].filter(e=>e.getClientRects().length);
    const titles=[...main.querySelectorAll('h1,h2,.info > strong,.guide-panel > strong')].filter(e=>e.getClientRects().length);
    return {width:main.getBoundingClientRect().width,available:contentWidth,gutters:[rc.paddingLeft,rc.paddingRight],vertical:rc.paddingTop,body:getComputedStyle(document.documentElement).fontSize,control:Math.min(...heights),padding:panels.every(e=>['paddingTop','paddingRight','paddingBottom','paddingLeft'].every(k=>getComputedStyle(e)[k]==='24px')),titles:titles.every(e=>getComputedStyle(e).fontSize===(e.tagName==='H1'?'28px':'18px'))};
   }""")
   assert abs(design['width']-min(design['available'],1232))<=1,(theme,name,design)
   assert design['gutters']==['24px','24px'] and design['vertical']==('12px' if step in {3,4,5} else '24px'),(theme,name,design)
   assert design['body']=='15px' and design['control']>=44 and design['padding'] and design['titles'],(theme,name,design)
   if name=='select':
    lines=page.locator('.device-layout .guide-panel > p').first.evaluate("""e=>{const r=document.createRange();r.selectNodeContents(e);return new Set([...r.getClientRects()].map(x=>Math.round(x.top))).size}""")
    assert lines==1,(theme,name,lines)
   if name=='transfer':
    geometry=page.evaluate("""()=>{const stages=[...document.querySelectorAll('.install-stage')];const first=stages[0].getBoundingClientRect();const second=stages[1].getBoundingClientRect();const status=stages[0].querySelector('.install-stage-status').getBoundingClientRect();const marker=stages[1].querySelector('.install-stage-marker').getBoundingClientRect();return [getComputedStyle(document.querySelector('.shell')).paddingTop,getComputedStyle(document.querySelector('main')).paddingTop,second.left-first.right,marker.left-status.right]}""")
    assert min(geometry[2:])>=23,(theme,name,geometry)
   if name=='local-factory':
    assert data[2]<=default_height,(theme,name,data)
    continue
   if name=='stock-finish':
    page.evaluate("document.querySelector('.shell').dataset.mode='restore'")
    gaps=page.evaluate("""()=>{const f=document.querySelector('.finish-stock');const h=f.querySelector('h1'),p=f.querySelectorAll(':scope > p'),next=f.querySelector('.finish-next');return [p[0].getBoundingClientRect().top-h.getBoundingClientRect().bottom,p[1].getBoundingClientRect().top-p[0].getBoundingClientRect().bottom,next.getBoundingClientRect().top-p[2].getBoundingClientRect().bottom]}""")
    assert min(gaps)>=12 and data[0]<=data[1]+1 and data[2]<=default_height,(theme,name,data,gaps)
    continue
   if name=='stock-picker':
    page.evaluate("document.querySelector('.shell').dataset.mode='restore'")
    assert data[0]<=data[1]+1 and data[2]<=default_height,(theme,name,data)
    continue
   page.evaluate("""()=>{document.querySelector('.shell').dataset.mode='simulation';document.querySelector('.notice strong').textContent='시뮬레이션 모드';document.querySelector('.notice span').textContent='실제 공유기와 PC 설정을 변경하지 않습니다. 설치 연습용입니다.';}""")
   sim=page.evaluate('''()=>{const s=document.querySelector('.wizard-content');return [s.scrollHeight,s.clientHeight,document.querySelector('footer').getBoundingClientRect().bottom]}''')
   assert sim[2]<=default_height and data[2]<=default_height,(theme,name,data,sim)
   if name in {'select','prep-ready','connection','automatic','setup','countdown','sim-prep'}:
    assert data[0]<=data[1]+1,(theme,name,data)
   assert page.locator('.wizard-content').evaluate('e=>e.scrollWidth<=e.clientWidth+1'),(theme,name)
   for control in page.locator('main button:visible, main input:visible, main select:visible').all():
    control.scroll_into_view_if_needed()
    assert control.evaluate('e=>{const r=e.getBoundingClientRect(),s=document.querySelector(".wizard-content").getBoundingClientRect();return r.top>=s.top-1&&r.bottom<=s.bottom+1}'),(theme,name)
  page.close()
 for w,h in [(900,650),(650,600)]:
  page=b.new_page(viewport={'width':w,'height':h});page.set_content(f'<html><style>{css}</style><body><div class="shell" data-mode="install">{header}{nav}<div class="wizard-content">{status}<main>{result+result}</main></div>{notice}{footer}</div></body></html>'); data=page.evaluate('''()=>{const s=document.querySelector('.wizard-content');s.scrollTop=s.scrollHeight;return [s.scrollTop,document.querySelector('footer').getBoundingClientRect().bottom]}'''); assert data[0]>0 and data[1]<=h;print(w,h,'scroll fallback PASS');page.close()
 # Exercise the real dense-step selectors with long IDs, errors and mandatory controls.
 for w,h in [(default_width,default_height),(1160,720),(900,650),(650,600)]:
  for theme in ['light','dark']:
   page=b.new_page(viewport={'width':w,'height':h},color_scheme=theme)
   long_id='x'*240
   pilot='<section class="info pilot-panel"><strong>자동 Failsafe 진입</strong><div class="pilot-fields">'+check('LAN1 직결 및 다른 네트워크 분리를 확인했습니다.')+'<label>공유기 관리자 비밀번호<input type="password"></label></div><p class="muted">공유기 비밀번호와 PC 인증은 별도입니다.</p><p class="error">'+long_id+'</p><details open><summary>세부 정보</summary><p>'+long_id+'</p></details>'+btn('자동 복구 시작')+'</section>'
   dense='<h1>복구 모드 연결</h1>'+pilot+result+result+'<button id="last-action" class="primary">필수 확인 완료</button>'
   page.set_content(f'<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>{css}</style></head><body><div class="shell" data-step="3" data-mode="restore">{header}{nav}<div class="wizard-content" tabindex="0">{status}<main>{dense}</main></div>{notice}{footer}</div></body></html>')
   page.locator('#last-action').scroll_into_view_if_needed()
   geometry=page.evaluate("""()=>{const s=document.querySelector('.wizard-content'),f=document.querySelector('footer').getBoundingClientRect(),last=document.querySelector('#last-action').getBoundingClientRect(),r=s.getBoundingClientRect();return {scroll:s.scrollTop,wide:s.scrollWidth-s.clientWidth,footer:f.bottom,last:last.bottom,region:r.bottom,doc:document.documentElement.scrollWidth,viewport:innerWidth}}""")
   assert geometry['scroll']>0 and geometry['wide']<=1 and geometry['footer']<=h and geometry['last']<=geometry['region']+1 and geometry['doc']<=w,(w,h,theme,geometry)
   print(w,h,theme,'dense controls and wrapping PASS');page.close()
 # Check the new wide layout itself, not only the scroll container's dimensions.
 manual=rhead+'<section class="info failsafe-guide"><strong>1. Failsafe 모드 연결 (데이터 삭제 없음)</strong><p>AX3000SM LAN1 직결 확인 · 읽기 전용 루트 및 overlay 미마운트 확인</p>'+check('WAN·Wi-Fi·VPN 및 다른 네트워크를 분리했습니다.')+'<p class="failsafe-success">✓ Failsafe 연결 확인 완료</p><p>전원과 LAN1 연결을 유지하세요.</p><button class="subtle">진입 안내 다시 보기</button></section><div class="info stock-space-panel"><strong>2. 제조사 펌웨어 복원 공간 확보</strong><p class="error">기존 설정·앱·사용자 데이터가 영구 삭제됩니다. 반드시 백업하세요.</p>'+check('확인한 AX3000SM의 기존 데이터를 영구 삭제하는 데 동의합니다.')+btn('복원 공간 확보 시작 (데이터 삭제)')+'</div>'
 stock_result='<h1>제조사 펌웨어 복원 결과</h1><div class="install-layout compact-columns result-columns">'+progress+info('<strong>제조사 펌웨어 복원 결과</strong><p>기존 PC 네트워크: 관리 페이지 확인용 임시 네트워크 또는 복원 대기</p><p>WAN을 분리하고 LAN1 직결을 유지하세요.</p><div class="website-actions">'+btn('제조사 관리 페이지 열기 ↗')+'<small>기본 주소: 192.168.0.1 · 웹 응답만으로 복원 성공을 확정할 수는 없습니다.</small></div>'+check('제조사 펌웨어 관리 화면이 열리고 선택한 모델과 버전으로 정상 부팅된 것을 직접 확인했습니다.')+'<details class="info" open><summary>필수 · 제조사 펌웨어 공장 초기화</summary><ol><li>제조사 펌웨어가 정상 부팅된 것을 먼저 확인하세요.</li><li>초기화와 재부팅이 완료될 때까지 전원을 유지하세요.</li><li>관리 페이지에서 테스트용 Wi-Fi 이름을 변경·저장한 뒤 정상 재부팅하세요.</li></ol>'+check('공장 초기화를 수행하고 제조사 펌웨어가 다시 부팅된 것을 확인했습니다.')+'</details>'+check('설정을 저장하고 재부팅한 뒤 변경 사항이 유지되는 것을 확인했습니다.')+btn('검증 완료 · 기존 PC 설정 복원'))+'</div>'
 for w,h in [(default_width,default_height),(1440,900),(1160,720),(1000,720),(999,720),(900,650),(650,600)]:
  for theme in ['light','dark']:
   page=b.new_page(viewport={'width':w,'height':h},color_scheme=theme)
   for name,step,content,left,right in [
    ('connection',2,connection_layout,'.guide-panel','.action-panel'),
    ('automatic',3,auto,'.guide-panel','.pilot-panel'),
    ('recovery',3,found,'.recovery-guide','.recovery-result'),
    ('manual-failsafe',3,manual,'.failsafe-guide','.stock-space-panel'),
    ('install-result',4,result,'.install-progress','.result-columns > .info:not(.install-progress)'),
    ('stock-result',4,stock_result,'.install-progress','.result-columns > .info:not(.install-progress)')]:
    page.set_content(f'<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>{css}</style></head><body><div class="shell" data-step="{step}" data-mode="restore">{header}{nav}<div class="wizard-content" tabindex="0">{status}<main>{content}<button id="last-action" class="primary">필수 확인 완료</button></main></div>{notice}{footer}</div></body></html>')
    geometry=page.evaluate("""([left,right])=>{const s=document.querySelector('.wizard-content'),a=document.querySelector(left).getBoundingClientRect(),b=document.querySelector(right).getBoundingClientRect(),shell=document.querySelector('.shell').getBoundingClientRect(),main=document.querySelector('main').getBoundingClientRect();return {shell:shell.width,main:main.width,wide:s.scrollWidth-s.clientWidth,footer:document.querySelector('footer').getBoundingClientRect().bottom,gap:b.left-a.right,ratio:a.width/(a.width+b.width),top:b.top-a.top,stack:b.top-a.bottom,overflow:[...document.querySelectorAll('main .info,main .install-stage,main .check,main button')].filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.className)}}""",[left,right])
    assert geometry['shell']==w and min(w-80,1232)<=geometry['main']<=1232 and geometry['wide']<=1 and geometry['footer']<=h and not geometry['overflow'],(name,w,h,theme,geometry)
    if w>=1000:
     assert abs(geometry['gap']-20)<=1 and abs(geometry['ratio']-.35)<=.005 and abs(geometry['top'])<=1,(name,w,h,theme,geometry)
    else:
     assert geometry['stack']>=-1,(name,w,h,theme,geometry)
    page.locator('#last-action').scroll_into_view_if_needed()
    assert page.locator('#last-action').evaluate("e=>e.getBoundingClientRect().bottom<=document.querySelector('.wizard-content').getBoundingClientRect().bottom+1"),(name,w,h,theme)
   print(w,h,theme,'guide-first and non-overlapping recovery/result panels PASS');page.close()
 b.close()
