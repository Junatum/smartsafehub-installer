// Only bounded categorical milestones; never export raw exception text or network identifiers.
export const diagnosticCodes=['firmware_start','firmware_ready','firmware_failed','adapter_found','adapter_missing','adapter_failed','network_apply','network_applied','network_failed','restore_start','restored','restore_failed','reset_idle','reset_wait_off','reset_wait_on','reset_countdown','reset_done','reset_timeout','reset_led_confirmed','probe_start','probe_found','probe_no_response','probe_failed','transfer_start','transfer_acked','transfer_failed','recovery_revalidate_start','transfer_io_start','transfer_not_started','recovery_revalidate_failed','transfer_prepare_failed','transfer_io_failed','transfer_outcome_unknown','authorization_cancelled','authorization_failed','authorization_unknown','network_command_failed','arp_refresh_failed','boot_settling','boot_restoring','boot_checking','boot_failure_settling','boot_failure_restoring','web_ready','web_unconfirmed','identity_match','identity_mismatch','identity_unavailable','stock_recovery_prepare_start','stock_recovery_prepared','stock_recovery_prepare_failed','stock_manual_required','stock_manual_confirmed','finish'] as const;
export type DiagnosticCode=typeof diagnosticCodes[number];
export type DiagnosticEvent={code:DiagnosticCode;elapsedMs:number};
export function addDiagnostic(events:DiagnosticEvent[],code:DiagnosticCode,elapsedMs:number):DiagnosticEvent[]{
 if(!diagnosticCodes.includes(code)||!Number.isFinite(elapsedMs)||elapsedMs<0||events.length>=256)return events;
 if(events.at(-1)?.code===code)return events;
 return [...events,{code,elapsedMs:Math.min(86_400_000,Math.floor(elapsedMs))}];
}

// An unexpected IPC error is not proof that the native transfer did not start.
export function decodeTransferFailure(error:unknown):{message:string;code:DiagnosticCode;transferNotStarted:boolean}{
 const before=['recovery_revalidate_failed','transfer_prepare_failed','authorization_cancelled','authorization_failed','authorization_unknown','network_command_failed','arp_refresh_failed'];
 if(typeof error==='object'&&error!==null&&'message' in error&&typeof error.message==='string'&&'code' in error&&typeof error.code==='string'&&'transferNotStarted' in error){
   if(error.transferNotStarted===true&&before.includes(error.code))return {message:error.message,code:error.code as DiagnosticCode,transferNotStarted:true};
   if(error.transferNotStarted===false&&['transfer_io_failed','transfer_outcome_unknown'].includes(error.code))return {message:error.message,code:error.code as DiagnosticCode,transferNotStarted:false};
 }
 return {message:typeof error==='string'?error:'전송 결과를 확인하지 못했습니다. 공유기 상태를 직접 확인하세요.',code:'transfer_outcome_unknown',transferNotStarted:false};
}

// Only bounded native categories are written to the diagnostics report.
export function decodeProbeFailure(error:unknown):{message:string;code:DiagnosticCode}{
 const codes=['probe_failed','authorization_cancelled','authorization_failed','authorization_unknown','network_command_failed','arp_refresh_failed'];
 if(typeof error==='object'&&error!==null&&'message' in error&&typeof error.message==='string'&&'code' in error&&typeof error.code==='string'&&codes.includes(error.code))return {message:error.message,code:error.code as DiagnosticCode};
 return {message:typeof error==='string'?error:'복구 연결 확인 작업이 중단되었습니다.',code:'probe_failed'};
}
