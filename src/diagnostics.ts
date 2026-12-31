// Bounded categorical milestones. Error text is a separate note that native code redacts before saving.
export const diagnosticCodes=['q_network_failed','q_verify_failed','q_auto_start','q_auto_ready','q_auto_failed','q_dhcp_required','q_before_767_free_0','q_after_265_free_502','q_upgrade_start','q_upgrade_scheduled','q_upgrade_verified','q_upgrade_failed','q_outcome_unknown','q_check_compact','q_check_expanded','q_check_failed','q_oem_present','firmware_start','firmware_ready','firmware_failed','adapter_found','adapter_missing','adapter_failed','network_apply','network_applied','network_failed','win_firewall_ready','win_firewall_clean','win_firewall_prepare_failed','win_firewall_cleanup_failed','win_network_boot_address','win_network_boot_route','win_network_boot_arp','win_network_boot_neighbor','win_network_admin','win_network_pending','win_network_baseline','win_network_baseline_interface_count','win_network_baseline_dhcp_mode','win_network_baseline_saved_address','win_network_baseline_saved_route','win_network_baseline_active_address','win_network_baseline_active_route','win_network_baseline_static_incomplete','win_network_baseline_static_address','win_network_baseline_static_route','win_network_address_in_use','win_network_subnet_conflict','win_network_adapter','win_network_snapshot_interface','win_network_snapshot_address','win_network_snapshot_route','win_network_snapshot_dns','win_network_netsh','win_network_dhcp','address_auto_start','address_auto_done','address_auto_cancelled','address_auto_failed','win_network_alias','win_network_verify','win_network_persistent','win_network_config_changed','win_network_other','win_network_rollback','win_network_start','win_network_exit','win_network_response','restore_start','restored','restore_failed','reset_idle','reset_wait_off','reset_wait_on','reset_buffer','reset_countdown','reset_done','reset_timeout','reset_led_confirmed','probe_start','probe_found','probe_no_response','probe_failed','transfer_start','transfer_acked','transfer_failed','recovery_revalidate_start','transfer_io_start','transfer_socket_ready','transfer_not_started','recovery_revalidate_failed','transfer_prepare_failed','transfer_io_failed','transfer_outcome_unknown','authorization_cancelled','authorization_failed','authorization_unknown','network_command_failed','arp_refresh_failed','probe_arp_lookup_failed','probe_ping_failed','probe_local_network_denied','boot_settling','boot_restoring','boot_checking','boot_failure_settling','boot_failure_restoring','web_ready','web_unconfirmed','identity_match','identity_mismatch','identity_unavailable','storage_factory_pending','storage_persistent','storage_volatile','storage_invalid','storage_initializing','storage_unknown','failsafe_verify_start','failsafe_verified','failsafe_verify_failed','stock_recovery_prepare_start','stock_recovery_prepared','stock_oem_volume_prepared','stock_recovery_prepare_failed','stock_manual_required','stock_manual_confirmed','stock_http_ready','stock_http_unconfirmed','stock_reset_confirmed','boot_checking_temporary','boot_restoring_verified','pilot_network_dhcp','pilot_network_manual','pilot_network_unknown','pilot_support','pilot_arming','pilot_reconnecting','pilot_inspecting','pilot_approval','pilot_preparing','pilot_ready','pilot_returning','pilot_link_down','pilot_route_gap','pilot_alias_lost','pilot_conflict','pilot_key_source','pilot_key_transport','pilot_key_missing','pilot_key_forbidden','pilot_key_redirect','pilot_key_http','pilot_key_invalid','pilot_inspect_connect','pilot_inspect_auth','pilot_inspect_kex','pilot_inspect_host_key','pilot_inspect_key_rejected','pilot_inspect_retry','pilot_waiting_return','pilot_normal_api_returned','pilot_approval_expired','pilot_inspect_command','pilot_inspect_remote','finish','boot_route_not_checked','boot_route_pending','boot_route_unavailable','boot_route_missing','boot_route_peer_mismatch','boot_route_error','boot_route_permission','boot_route_neighbor','boot_route_ping','boot_route_changed','boot_route_ok','boot_http_not_checked','boot_http_source','boot_http_client','boot_http_timeout','boot_http_connect','boot_http_transport','boot_http_redirect','boot_http_forbidden','boot_http_missing','boot_http_unavailable','boot_http_status','boot_http_format','boot_http_body','boot_http_json','boot_http_schema2','boot_http_schema3','boot_http_schema4','boot_http_schema6','boot_http_schema5','boot_http_schema5_unsupported','boot_http_peer_mismatch','boot_shell_not_checked','boot_shell_ready','boot_shell_no_http','boot_shell_redirect','boot_shell_other','stage_two_required','stage_two_not_required','stage_two_unverified','storage_optimization_available','storage_optimization_exported','storage_optimization_expanded','stage_two_exported','stage_two_storage_ready','overlay_metadata_stale'] as const;
export type DiagnosticCode=typeof diagnosticCodes[number];
export type DiagnosticEvent={code:DiagnosticCode;elapsedMs:number};
export function addDiagnostic(events:DiagnosticEvent[],code:DiagnosticCode,elapsedMs:number):DiagnosticEvent[]{
 if(!diagnosticCodes.includes(code)||!Number.isFinite(elapsedMs)||elapsedMs<0||events.length>=256)return events;
 if(events.at(-1)?.code===code)return events;
 return [...events,{code,elapsedMs:Math.min(86_400_000,Math.floor(elapsedMs))}];
}

// The message behind a plain-language error. Bounded here and again in native code.
export type DiagnosticNote={elapsedMs:number;text:string};
export function addNote(notes:DiagnosticNote[],value:unknown,elapsedMs:number):DiagnosticNote[]{
 if(typeof value!=='string'||!Number.isFinite(elapsedMs)||elapsedMs<0||notes.length>=20)return notes;
 const text=[...value.replace(/[\u0000-\u001f\u007f-\u009f]+/g,' ').trim()].slice(0,400).join('');
 if(!text||notes.some(n=>n.text===text))return notes;
 return [...notes,{elapsedMs:Math.min(86_400_000,Math.floor(elapsedMs)),text}];
}

// Expected and actual firmware. MAC addresses are compared here and never exported.
export function installedSummary(r:{expectedVersion:string;expectedBuildId?:string;actualBuildId?:string|null;expectedSha256:string;storage?:string;peerMac:string;recoveryMac?:string}){
 const id=(v:unknown)=>typeof v==='string'&&/^[A-Za-z0-9._+-]{1,128}$/.test(v)?v:null;
 return {expectedVersion:id(r.expectedVersion),expectedBuildId:id(r.expectedBuildId),actualBuildId:id(r.actualBuildId),expectedSha256:id(r.expectedSha256),storage:id(r.storage),sameMac:(r.recoveryMac??r.peerMac)===r.peerMac};
}

// Windows errors contain fixed native categories, never raw PowerShell errors.
export function windowsNetworkFailure(error:unknown):DiagnosticCode[]{
 if(typeof error!=='string')return [];
 const code=/^\[(win_network_[a-z_]+)\]/.exec(error)?.[1] as DiagnosticCode|undefined;
 if(!code||code==='win_network_rollback'||!diagnosticCodes.includes(code))return [];
 return error.endsWith(' [win_network_rollback]')?[code,'win_network_rollback']:[code];
}

// An unexpected IPC error is not proof that the native transfer did not start.
export function decodeTransferFailure(error:unknown):{message:string;code:DiagnosticCode;transferNotStarted:boolean}{
 const before=['recovery_revalidate_failed','transfer_prepare_failed','authorization_cancelled','authorization_failed','authorization_unknown','network_command_failed','arp_refresh_failed','probe_arp_lookup_failed','probe_ping_failed','probe_local_network_denied'];
 if(typeof error==='object'&&error!==null&&'message' in error&&typeof error.message==='string'&&'code' in error&&typeof error.code==='string'&&'transferNotStarted' in error){
   if(error.transferNotStarted===true&&before.includes(error.code))return {message:error.message,code:error.code as DiagnosticCode,transferNotStarted:true};
   if(error.transferNotStarted===false&&['transfer_io_failed','transfer_outcome_unknown'].includes(error.code))return {message:error.message,code:error.code as DiagnosticCode,transferNotStarted:false};
 }
 return {message:typeof error==='string'?error:'전송 결과를 확인하지 못했습니다. 공유기 상태를 직접 확인하세요.',code:'transfer_outcome_unknown',transferNotStarted:false};
}

// Only bounded native categories are written to the diagnostics report.
export function decodeProbeFailure(error:unknown):{message:string;code:DiagnosticCode}{
 const codes=['probe_failed','authorization_cancelled','authorization_failed','authorization_unknown','network_command_failed','arp_refresh_failed','probe_arp_lookup_failed','probe_ping_failed','probe_local_network_denied'];
 if(typeof error==='object'&&error!==null&&'message' in error&&typeof error.message==='string'&&'code' in error&&typeof error.code==='string'&&codes.includes(error.code))return {message:error.message,code:error.code as DiagnosticCode};
 return {message:typeof error==='string'?error:'복구 연결 확인 작업이 중단되었습니다.',code:'probe_failed'};
}

// Native TFTP summary contains only counters, block numbers and allowlisted error categories.
const outcomes=['completed','invalid_input','bind_failed','socket_config_failed','send_failed','receive_failed','ack_timeout','deadline_exceeded','peer_error'] as const;
const ioKinds=['timed_out','would_block','interrupted','permission_denied','addr_not_available','addr_in_use','connection_reset','connection_refused','network_unreachable','other'] as const;
export type TftpSummary={imageSize:number;acknowledgedBytes:number;lastAckBlock:number|null;failedBlock:number|null;retransmissions:number;ackTimeouts:number;sendTimeouts:number;duplicateAcks:number;ignoredPackets:number;interruptedIo:number;elapsedMs:number;outcome:typeof outcomes[number];peerErrorCode:number|null;ioErrorKind:typeof ioKinds[number]|null};
export function parseTftpSummary(value:unknown):TftpSummary|null {
 if(!value||typeof value!=='object')return null;
 const v=value as Record<string,unknown>;
 const integer=(n:unknown,max:number):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0&&n<=max;
 const nullable=(n:unknown,max:number)=>n===null||integer(n,max);
 const counters=['retransmissions','ackTimeouts','sendTimeouts','duplicateAcks','ignoredPackets','interruptedIo'];
 if(!integer(v.imageSize,32*1024*1024-1024)||v.imageSize===0||!integer(v.acknowledgedBytes,v.imageSize)||!nullable(v.lastAckBlock,65535)||!nullable(v.failedBlock,65535)||!nullable(v.peerErrorCode,65535)||!integer(v.elapsedMs,86_400_000)||!counters.every(key=>integer(v[key],0xffffffff))||!outcomes.includes(v.outcome as TftpSummary['outcome'])||(v.ioErrorKind!==null&&!ioKinds.includes(v.ioErrorKind as NonNullable<TftpSummary['ioErrorKind']>)))return null;
 const t=v as TftpSummary;
 const finalBlock=Math.floor(t.imageSize/512)+1, ack=t.lastAckBlock??0;
 if(ack>finalBlock||t.acknowledgedBytes!==Math.min(ack*512,t.imageSize)||(t.failedBlock!==null&&(t.failedBlock>finalBlock||t.failedBlock!==(t.lastAckBlock===null?0:ack+1))))return null;
 if(t.outcome==='completed'?(t.lastAckBlock!==finalBlock||t.failedBlock!==null||t.peerErrorCode!==null||t.ioErrorKind!==null):((t.outcome==='peer_error')!==(t.peerErrorCode!==null)||t.ioErrorKind===null))return null;
 // Rebuild from the allowlist, even if an unexpected event contains extra fields.
 return {imageSize:t.imageSize,acknowledgedBytes:t.acknowledgedBytes,lastAckBlock:t.lastAckBlock,failedBlock:t.failedBlock,retransmissions:t.retransmissions,ackTimeouts:t.ackTimeouts,sendTimeouts:t.sendTimeouts,duplicateAcks:t.duplicateAcks,ignoredPackets:t.ignoredPackets,interruptedIo:t.interruptedIo,elapsedMs:t.elapsedMs,outcome:t.outcome,peerErrorCode:t.peerErrorCode,ioErrorKind:t.ioErrorKind};
}

// Only a recognized failure before password authentication/arming permits a fresh manual path.
export function recoveryKeyFailure(error:unknown):DiagnosticCode|null {
 if(typeof error!=='string')return null;
 const match=/^\[RECOVERY_KEY_(SOURCE|TRANSPORT|MISSING|FORBIDDEN|REDIRECT|HTTP|INVALID)\]/.exec(error);
 return match?`pilot_key_${match[1].toLowerCase()}` as DiagnosticCode:null;
}

export function canResetRecoveryKeyFailure(error:unknown):boolean {
 return typeof error==='string'&&recoveryKeyFailure(error)!==null&&error.endsWith(' 기존 PC 네트워크 설정을 자동 복원했습니다.');
}

// Inspection occurs after arm; these codes do not permit resetting or retrying recovery.
export function recoveryInspectFailure(error:unknown):DiagnosticCode|null {
 if(typeof error!=='string')return null;
 if(error.startsWith('[RECOVERY_APPROVAL_EXPIRED]'))return 'pilot_approval_expired';
 const match=/^\[RECOVERY_INSPECT_(CONNECT|AUTH|KEX|HOST_KEY|KEY_REJECTED|COMMAND|REMOTE)\]/.exec(error);
 return match?`pilot_inspect_${match[1].toLowerCase()}` as DiagnosticCode:null;
}

// Export only native allowlisted categories, never a MAC, IP, build ID or raw HTTP body.
export function bootDiagnosticCodes(report: {expectedModel:string;identity?:string;storage?:string;observation:string;routeCheck?:string;identityCheck?:string;shellCheck?:string}):DiagnosticCode[] {
 const values=[report.routeCheck,report.identityCheck,report.shellCheck];
 const allowed=new Set<string>(['boot_route_not_checked','boot_route_pending','boot_route_unavailable','boot_route_missing','boot_route_peer_mismatch','boot_route_error','boot_route_permission','boot_route_neighbor','boot_route_ping','boot_route_changed','boot_route_ok','boot_http_not_checked','boot_http_source','boot_http_client','boot_http_timeout','boot_http_connect','boot_http_transport','boot_http_redirect','boot_http_forbidden','boot_http_missing','boot_http_unavailable','boot_http_status','boot_http_format','boot_http_body','boot_http_json','boot_http_schema2','boot_http_schema3','boot_http_schema4','boot_http_schema6','boot_http_schema5','boot_http_schema5_unsupported','boot_http_peer_mismatch','boot_shell_not_checked','boot_shell_ready','boot_shell_no_http','boot_shell_redirect','boot_shell_other']);
 const result=values.filter((v):v is DiagnosticCode=>typeof v==='string'&&allowed.has(v));
 if(report.expectedModel==='iptime-ax3000sm'){
  const verified=report.identity==='match'&&['shell_ready','identity_ready'].includes(report.observation);
  result.push(verified&&report.storage==='persistent'?'stage_two_not_required':verified&&report.storage==='factory_pending'?'stage_two_required':'stage_two_unverified');
 }
 return result;
}

// Only fixed native categories can enter the export, never the error string.
export function qFailureCode(message:string):DiagnosticCode|null {
 const key=recoveryKeyFailure(message.replace(/^\[Q_VERIFY\] /,''));
 if(key)return key;
 const detail=/^\[Q_NET:([a-z_]+)\]/.exec(message)?.[1];
 if(detail && /^(authorization_|network_command_|arp_refresh_|probe_)/.test(detail) &&
    diagnosticCodes.includes(detail as DiagnosticCode))return detail as DiagnosticCode;
 if(message.startsWith('[Q_NETWORK]'))return 'q_network_failed';
 if(message.startsWith('[Q_VERIFY]')){
   const identity=/^\[Q_VERIFY\] \[Q_IDENTITY:(boot_http_[a-z0-9_]+)\]/.exec(message)?.[1];
   if(identity && diagnosticCodes.includes(identity as DiagnosticCode))return identity as DiagnosticCode;
   return 'q_verify_failed';
 }
 return null;
}
