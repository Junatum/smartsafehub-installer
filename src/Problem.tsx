import {plainError,originalError,supportGuide} from './plain.ts';
import {SUPPORT_EMAIL} from './legal.ts';

export function Problem({text,note='',tone='error'}:{text:string;note?:string;tone?:'error'|'info'}){
 if(!text)return null;
 const shown=plainError(text);
 return <div class="problem">
  <p class={tone} role={tone==='error'?'alert':'status'}>{shown}{note&&' '+note}</p>
  {originalError(text)&&!shown.includes(SUPPORT_EMAIL)&&<p class="muted">{supportGuide}</p>}
 </div>;
}
