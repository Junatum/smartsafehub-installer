import type { GuidePhase } from './recovery-guide.ts';
// Schematic only: does not assert the location of the physical port for either model.
export function RecoveryIllustration({phase}:{phase:GuidePhase}){
 const reset=phase==='wait-on'||phase==='countdown'||phase==='done';
 return <svg class="recovery-illustration" viewBox="0 0 220 80" role="img" aria-label={reset?'RESET 표시를 찾고 버튼을 누르는 개념도':'전원 케이블만 분리하는 개념도'} fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
  <rect x="12" y="22" width="196" height="34" rx="7" opacity=".65"/>
  <rect x="24" y="31" width="22" height="15" rx="2"/><rect x="52" y="31" width="22" height="15" rx="2"/>
  <path d="M35 46v18h-20" opacity=".7"/><text x="50" y="76" stroke="none" fill="currentColor" font-size="13" text-anchor="middle">LAN 유지</text>
  {reset?<><circle cx="166" cy="39" r="4"/><circle cx="166" cy="39" r="11" class="guide-highlight"/><path d="M166 3v30m-4-6 4 6 4-6" class="guide-highlight"/><text x="166" y="72" fill="currentColor" stroke="none" font-size="13" text-anchor="middle">RESET</text></>:<><circle cx="166" cy="39" r="5"/><path d="M166 46v5m0 7v9m-8-9h16m-8 9-5-5m5 5 5-5" class="guide-highlight"/><text x="166" y="15" fill="currentColor" stroke="none" font-size="13" text-anchor="middle">전원</text></>}
 </svg>;
}
