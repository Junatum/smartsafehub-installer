import {useEffect,useId,useState} from 'preact/hooks';
import type {Ref} from 'preact';

// The value stays only in the input. It is hidden again whenever the field is locked,
// which includes every submission.
export function PasswordField({inputRef,disabled,onFilled}:{inputRef:Ref<HTMLInputElement>;disabled:boolean;onFilled:(filled:boolean)=>void}){
 const id=useId();
 const [shown,setShown]=useState(false);
 useEffect(()=>{if(disabled)setShown(false);},[disabled]);
 // Preact types each input kind separately and rejects a union here.
 const type=(shown?'text':'password') as 'password';
 const action=shown?'비밀번호 숨기기':'비밀번호 보기';
 return <div class="password-field">
  <label for={id}>공유기 관리자 비밀번호</label>
  <div class="password-input">
   <input id={id} ref={inputRef} type={type} maxLength={512} autocomplete="off" autocapitalize="off" spellcheck={false} disabled={disabled} onInput={e=>onFilled(!!e.currentTarget.value)}/>
   <button type="button" disabled={disabled} aria-label={action} title={action} onMouseDown={e=>e.preventDefault()} onClick={()=>setShown(!shown)}>
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/>{shown&&<path d="M4 4l16 16"/>}</svg>
   </button>
  </div>
 </div>;
}
