// Only bounded categorical milestones; never export raw exception text or network identifiers.
export const diagnosticCodes=['firmware_start','firmware_ready','firmware_failed','adapter_found','adapter_missing','adapter_failed','network_apply','network_applied','network_failed','restore_start','restored','restore_failed','reset_idle','reset_wait_off','reset_wait_on','reset_countdown','reset_done','reset_timeout','reset_led_confirmed','probe_start','probe_found','probe_failed','transfer_start','transfer_acked','transfer_failed','boot_settling','boot_restoring','boot_checking','boot_failure_settling','boot_failure_restoring','web_ready','web_unconfirmed','identity_match','identity_mismatch','identity_unavailable','finish'] as const;
export type DiagnosticCode=typeof diagnosticCodes[number];
export type DiagnosticEvent={code:DiagnosticCode;elapsedMs:number};
export function addDiagnostic(events:DiagnosticEvent[],code:DiagnosticCode,elapsedMs:number):DiagnosticEvent[]{
 if(!diagnosticCodes.includes(code)||!Number.isFinite(elapsedMs)||elapsedMs<0||events.length>=256)return events;
 if(events.at(-1)?.code===code)return events;
 return [...events,{code,elapsedMs:Math.min(86_400_000,Math.floor(elapsedMs))}];
}
