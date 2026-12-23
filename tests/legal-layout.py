# Optional Chromium layout check using representative HTML and actual disclosure text.
from pathlib import Path
import re, html, os
from playwright.sync_api import sync_playwright
r=Path(__file__).resolve().parents[1]
css=(r/'src/style.css').read_text(); t=(r/'src/legal.ts').read_text()
def val(key): return re.search(r"export const "+key+r" = '([^']*)';",t).group(1)
def arr(key): return re.findall(r"'([^']*)'",re.search(r'export const '+key+r' = \[([\s\S]*?)\];',t).group(1))
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or None,args=['--no-sandbox'])
 for w,h in [(1280,800),(650,600)]:
  for theme in ['light','dark']:
   for stock in [False,True]:
    page=b.new_page(viewport={'width':w,'height':h},color_scheme=theme)
    risks=''.join(f'<li>{html.escape(x)}</li>' for x in arr('RISK_COMMON')+arr('RESTORE_RISKS' if stock else 'INSTALL_RISKS')+([] if stock else ['최초 부팅 시 저장공간이 자동 초기화될 수 있습니다. 별도 펌웨어 설치는 일반적으로 필요하지 않습니다.']))
    warning='<p class="error"><strong>경고: 잘못된 펌웨어를 설치하면 공유기가 영구적으로 고장날 수 있습니다.</strong></p>' if stock else '<p>LAN 케이블을 준비하고, 정식 펌웨어 다운로드 전 인터넷 연결을 확인하세요.</p>'
    d='<p class="muted">'+html.escape(val('INSTALLER_LOCAL_NOTICE'))+'</p>' if stock else '<details class="muted" open><summary>개인정보 및 보호 통계 안내</summary><p>'+html.escape(val('INSTALL_PRIVACY_NOTICE'))+'</p><p>'+html.escape(val('INSTALLER_LOCAL_NOTICE'))+'</p></details><p class="muted">'+html.escape(val('DOWNLOAD_NOTICE'))+'</p>'
    body=f'<div class="shell" data-step="1"><header><div class="brand"><div class="logo"></div><div><strong>SmartSafeHub</strong><small>INSTALLER · 1.0.32</small></div></div><button class="subtle">시뮬레이션으로 전환</button></header><nav>'+''.join('<div class="step"><span>1</span><small>설치 준비</small></div>' for _ in range(6))+f'</nav><div class="wizard-content"><main><div class="step-kicker">2 / 6 · 설치 준비</div><h1>설치를 준비해 주세요</h1><p>ipTIME AX3000SM</p><p class="independence-notice">{val("INDEPENDENCE_NOTICE")}</p><div class="compact-columns prep-columns legal-prep-columns"><section class="info guide-panel legal-risk-panel"><strong>설치 전 확인</strong>{warning}<ul class="legal-risks">{risks}</ul></section><div class="legal-prep-action"><div class="info"><strong>위험 확인</strong><p class="muted">{val("LIABILITY_NOTICE")}</p>{d}<label class="check"><input type="checkbox">모델·하드웨어 버전의 호환성을 확인했습니다. 기존 설정이 초기화될 수 있음을 확인했고, 필요한 설정은 백업했습니다. 위 설치 위험을 이해했습니다. 저장공간 자동 초기화 및 기존 데이터 삭제 가능성에도 동의합니다.</label></div><section class="info"><strong>펌웨어 준비</strong><p>펌웨어를 다운로드하고 파일이 손상되지 않았는지 확인합니다. AX3000SM은 추가 설치 파일도 함께 준비합니다.</p><div class="firmware-ready"><strong>파일 검사 완료</strong><p>버전 1.0.0 · 10.15 MiB</p><p>openwrt-iptime_ax3000sm-squashfs-factory.bin</p></div><button class="primary">다시 다운로드</button></section></div></div></main></div><div class="notice">실제 설치 · 설치 중 공유기 설정이 초기화될 수 있습니다.</div><footer><button class="subtle">이전</button><div class="footer-tools"><small>Windows</small><button class="diagnostic-button" onclick="document.querySelector(\'dialog\').showModal()">법적 고지 및 정보</button><button class="diagnostic-button">진단 정보 다운로드</button><dialog class="legal-dialog"><div class="legal-dialog-header"><h2>법적 고지 및 정보</h2><button class="subtle" onclick="this.closest(\'dialog\').close()">닫기</button></div><div class="legal-dialog-content"><p>{val("INDEPENDENCE_NOTICE")}</p><pre class="legal-text">{html.escape((r/"LICENSE").read_text())}</pre></div></dialog></div><button class="primary">다음</button></footer></div>'
    page.set_content('<html><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+css+'</style><body>'+body+'</body></html>')
    data=page.evaluate('''()=>{const s=document.querySelector('.wizard-content');return [s.scrollHeight,s.clientHeight,s.scrollWidth-s.clientWidth,document.querySelector('footer').getBoundingClientRect().bottom]}''')
    page.locator('.check').scroll_into_view_if_needed(); assert page.locator('.check').evaluate('e=>e.getBoundingClientRect().bottom<=document.querySelector(".wizard-content").getBoundingClientRect().bottom+1')
    assert data[2]<=1 and data[3]<=h, data
    page.get_by_text('법적 고지 및 정보',exact=True).first.click(); assert page.locator('dialog').is_visible()
    modal=page.locator('dialog').evaluate('e=>[e.getBoundingClientRect().top,e.getBoundingClientRect().bottom,e.querySelector(".legal-dialog-content").scrollHeight,e.querySelector(".legal-dialog-content").clientHeight]'); assert modal[0]>=0 and modal[1]<=h and modal[2]>modal[3],modal
    page.keyboard.press('Escape'); assert not page.locator('dialog').is_visible()
    print(w,h,theme,'restore' if stock else 'install',data,'modal PASS')
    page.close()
 b.close()
