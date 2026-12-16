import { useRef } from 'preact/hooks';
import license from '../LICENSE?raw';
import notices from '../THIRD-PARTY-NOTICES.md?raw';
import { INDEPENDENCE_NOTICE, LEGAL_NOTICE_VERSION, LIABILITY_NOTICE, RISK_COMMON, INSTALL_RISKS, RESTORE_RISKS, PRIVACY_SECTIONS } from './legal.ts';

type Props={windows:boolean; disabled:boolean; sshNotices:string; loadSshNotices:()=>void};
export function LegalInfo({windows,disabled,sshNotices,loadSshNotices}:Props){
 const dialog=useRef<HTMLDialogElement>(null);
 return <>
  <button type="button" class="diagnostic-button" disabled={disabled} onClick={()=>dialog.current?.showModal()}>법적 고지 및 정보</button>
  <dialog ref={dialog} class="legal-dialog" aria-labelledby="legal-title">
   <div class="legal-dialog-header"><h2 id="legal-title">법적 고지 및 정보</h2><button type="button" class="subtle" autoFocus onClick={()=>dialog.current?.close()}>닫기</button></div>
   <div class="legal-dialog-content">
    <p class="muted">안내 기준일: {LEGAL_NOTICE_VERSION}</p>
    <section><h2>제조사와의 관계</h2><p>{INDEPENDENCE_NOTICE}</p><p>제품 그림은 직접 촬영한 사진을 기반으로 제작한 참고 이미지입니다.</p></section>
    <section><h2>설치 및 복원 안내</h2><ul>{[...RISK_COMMON,...INSTALL_RISKS,...RESTORE_RISKS].map(t=><li key={t}>{t}</li>)}</ul><p>{LIABILITY_NOTICE}</p><p>복원이 필요하면 SmartSafeHub Installer의 제조사 펌웨어 복원 기능 또는 제조사의 복구 안내를 이용하세요. 지원 모델과 복구 가능 여부를 먼저 확인하세요.</p></section>
    <section><h2>개인정보 및 로컬 데이터 처리 안내</h2>{PRIVACY_SECTIONS.map(s=><div key={s.title}><strong>{s.title}</strong><p>{s.text}</p></div>)}</section>
    <section><h2>오픈소스 라이선스 및 소스 코드</h2><p>Installer 자체 코드는 GPL-3.0-or-later로 제공됩니다. 해당 라이선스가 허용하는 복제·수정·재배포 권리를 제한하지 않습니다. 펌웨어와 제3자 구성요소에는 각각의 라이선스가 적용됩니다.</p><details><summary>GNU GPL v3 라이선스 전문</summary><pre class="legal-text">{license}</pre></details><details><summary>제3자 구성요소 및 저작권 고지 (검토 중)</summary><pre class="legal-text">{notices}</pre></details>{windows&&<details onToggle={e=>{if(e.currentTarget.open)loadSshNotices();}}><summary>내장 OpenSSH 라이선스 및 저작권</summary><pre class="legal-text">{sshNotices||'라이선스 정보를 읽는 중입니다.'}</pre></details>}
    <p><strong>대응 소스 제공 안내</strong></p><p>Installer와 공유기 펌웨어의 대응 소스는 별도입니다. 배포본을 받은 장소에서 해당 버전의 소스, 빌드 설정·패치·스크립트와 라이선스 고지를 확인해야 합니다. SmartSafeHub Installer 배포 페이지: <span class="legal-address">https://www.smartsafehub.com/installer/</span></p><p>배포 페이지의 해당 버전 대응 소스 링크와 라이선스 고지를 확인하세요. 이전 버전의 소스 및 고지 자료는 공개 저장소의 해당 릴리스에서 확인할 수 있어야 합니다. 공개 전에는 공개 소스 제공 주소와 전체 제3자 라이선스 검토가 확정되지 않았습니다. 정식 배포 전에 실제 제공 주소와 해당 배포본의 소스·고지 자료를 확인해야 합니다.</p></section>
   </div>
  </dialog>
 </>;
}
