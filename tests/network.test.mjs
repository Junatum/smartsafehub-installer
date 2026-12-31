import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {windowsNetworkFailure,diagnosticCodes} from '../src/diagnostics.ts';
import {initial, canApplyNetwork, demoDevices, demoAdapters} from '../src/model.ts';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const s={...initial(),step:3,device:demoDevices[0].code,consent:true,adapter:1,connected:true};
const ready={supported:true,elevated:true,pending:false};
test('temporary IP requires a supported backend, authorization, explicit consent and selected connected adapter',()=>{
 assert.equal(canApplyNetwork(s,demoDevices,demoAdapters,false,ready,true),true);
 for(const v of [null,{...ready,elevated:false},{...ready,supported:false},{...ready,pending:true}]) assert.equal(canApplyNetwork(s,demoDevices,demoAdapters,false,v,true),false);
 assert.equal(canApplyNetwork(s,demoDevices,demoAdapters,true,ready,true),false);
 assert.equal(canApplyNetwork(s,demoDevices,demoAdapters,false,ready,false),false);
 for(const patch of [{step:2},{consent:false},{connected:false},{device:'other'},{adapter:null}]) assert.equal(canApplyNetwork({...s,...patch},demoDevices,demoAdapters,false,ready,true),false);
 assert.equal(canApplyNetwork(s,demoDevices,[{...demoAdapters[0],status:'Down'}],false,ready,true),false);
});
test('fixed backend validates identity and persists backup before applying IP',()=>{
 const p=read('src-tauri/src/windows/network.ps1');
 const apply=p.slice(p.indexOf('function Apply {'));
 assert.ok(apply.indexOf('Check-Baseline $s')<apply.indexOf('Write-Journal @{'));
 assert.ok(apply.indexOf('Write-Journal @{')<apply.indexOf("Set-Address $i 'static' 'active'"));
 assert.match(p,/\$f\.Flush\(\$true\)/); assert.match(p,/\[IO.File\]::Move\(\$tmp,\$journal\)/);
 assert.match(p,/Guid-Of \$_\) -eq \$id -and \$_\.MacAddress -eq \$mac/);
 assert.match(p,/\[IO.FileShare\]::None/);
 assert.match(p,/throw 'SUBNET_CONFLICT'/);
 assert.doesNotMatch(p,/Invoke-Expression|Set-DnsClientServerAddress|Disable-NetAdapter|netsh.*reset/i);
});
test('rollback preserves journal on failure and close blocks queued mutations',()=>{
 const p=read('src-tauri/src/windows/network.ps1'); const r=p.slice(p.indexOf('function Restore {'),p.indexOf('function Apply {'));
 assert.ok(r.indexOf('RESTORE_VERIFY_FAILED')<r.lastIndexOf('Remove-Item -LiteralPath $journal'));
 assert.match(p,/try \{ Restore \} catch \{ throw 'ROLLBACK_FAILED' \}/);
 assert.match(p,/if \(Test-Path -LiteralPath \$journal\) \{ throw 'PENDING_RESTORE' \}/);
 const rust=read('src-tauri/src/network.rs');assert.match(rust,/CLOSING\.load/);assert.match(rust,/\.share_mode\(0\)/);
 const main=read('src-tauri/src/main.rs');assert.match(main,/network::close\(\)/);assert.match(main,/api\.prevent_close\(\)/);
});
test('static alias is active-only and never overwrites the original IP, DHCP, DNS or gateway',()=>{
 const p=read('src-tauri/src/windows/network.ps1');
 const add=p.slice(p.indexOf('function Add-TestAddress'),p.indexOf('function Remove-TestAddress'));
 const remove=p.slice(p.indexOf('function Remove-TestAddress'),p.indexOf('function Restore-Static'));
 assert.match(add,/New-NetIPAddress -InterfaceIndex \$i -AddressFamily IPv4 -IPAddress \$ip -PrefixLength \$prefix -SkipAsSource \$true -PolicyStore ActiveStore/);
 assert.match(remove,/Remove-NetIPAddress -InterfaceIndex \$i -AddressFamily IPv4 -IPAddress \$ip -PrefixLength \$prefix -PolicyStore ActiveStore/);
 assert.doesNotMatch(add+remove,/Set-Address|DefaultGateway|Set-NetIPInterface|Set-DnsClientServerAddress|PersistentStore/);
 const apply=p.slice(p.indexOf('function Apply {'));
 assert.ok(apply.indexOf('schema=2')<apply.indexOf('Add-TestAddress $i'));
 const restore=p.slice(p.indexOf('function Restore-Static'),p.indexOf('function Write-Journal'));
 assert.ok(restore.indexOf('Static-Unchanged')<restore.indexOf('Remove-TestAddress $i'));
 assert.match(restore,/RESTORE_VERIFY_FAILED/);
 assert.match(p,/if \(\$j.schema -eq 1\) \{ Check-Baseline \$j.original \$j.model \}/);
 assert.match(p,/elseif \(\$j.schema -eq 2 -and \$j.mode -eq 'static-alias'\)/);
});
test('release requests UAC from Windows before startup; debug and other platforms retain default manifest',()=>{
 const m=read('src-tauri/windows-app-manifest.xml');
 assert.match(m,/<requestedExecutionLevel level="requireAdministrator" uiAccess="false"\/>/);
 assert.match(m,/Microsoft\.Windows\.Common-Controls/);
 const build=read('src-tauri/build.rs');
 assert.match(build,/CARGO_CFG_TARGET_OS.*Ok\("windows"\)/);
 assert.match(build,/PROFILE.*Ok\("release"\)/);
 assert.match(build,/\.app_manifest\(include_str!\("windows-app-manifest.xml"\)\)/);
 assert.match(build,/else \{\s*tauri_build::build\(\)/);
 assert.match(read('.github/workflows/ci.yml'),/uac-manifest\.ps1 -Executable target\/x86_64-pc-windows-msvc\/release\/smartsafehub-installer.exe/);
 assert.match(read('tests/uac-manifest.ps1'),/requestedExecutionLevel/);
 assert.match(read('src-tauri/src/windows/network.ps1'),/function Apply \{\s*Require-Admin/);
});


test('Windows discovery and transactions use one numeric, physical adapter inventory',()=>{
 const p=read('src-tauri/src/windows/adapters.ps1');
 for(const native of ['src-tauri/src/platform.rs','src-tauri/src/network.rs']) assert.match(read(native),/include_str!\("windows\/adapters\.ps1"\)/);
 assert.match(p,/Get-NetAdapter -ErrorAction Stop/);
 assert.match(p,/InterfaceOperationalStatus/);
 assert.match(p,/MediaConnectState/);
 assert.match(p,/InterfaceAdminStatus/);
 assert.match(p,/PnPDeviceID/);
 assert.match(p,/ConnectorPresent/);
 assert.match(p,/Virtual/);
 assert.match(p,/NdisPhysicalMedium/);
 assert.match(p,/ConvertTo-Json -InputObject \$items/);
 assert.doesNotMatch(p,/Get-NetConnectionProfile|Test-NetConnection|Get-NetIPAddress|Resolve-DnsName|New-NetIPAddress/);
 assert.doesNotMatch(read('src-tauri/src/windows/network.ps1'),/function Physical/);
});


test('Windows network failures export only fixed categories, including the original rollback cause',()=>{
 const ps=read('src-tauri/src/windows/network.ps1'),native=read('src-tauri/src/network.rs'),report=read('src-tauri/src/diagnostics.rs');
 assert.match(ps,/CmdletizationQuery_NotFound/);
 assert.match(ps,/ErrorCategory\]::ObjectNotFound/);
 assert.match(ps,/cause=\$script:applyFailure/);
 assert.match(ps,/Read-NetworkRows 'address' 'PersistentStore'/);
 assert.match(ps,/Read-NetworkRows 'route' 'PersistentStore'/);
 assert.match(native,/let category = match reason/);
 assert.match(native,/win_network_netsh/);
 assert.match(report,/WinNetworkSnapshotAddress/);
 assert.match(read('src/main.tsx'),/for\(const code of windowsNetworkFailure\(e\)\)record\(code\)/);
});

test('Windows failure parser rejects arbitrary native text and recognizes only exported codes',()=>{
 assert.deepEqual(windowsNetworkFailure('[win_network_netsh] restored'),['win_network_netsh']);
 assert.deepEqual(windowsNetworkFailure('[win_network_verify] error [win_network_rollback]'),['win_network_verify','win_network_rollback']);
 for(const value of ['raw private error','[win_network_unknown] error','[win_network_rollback]','prefix [win_network_netsh]',null,{code:'win_network_netsh'}])assert.deepEqual(windowsNetworkFailure(value),[]);
 const native=read('src-tauri/src/diagnostics.rs');
 for(const code of diagnosticCodes.filter(c=>c.startsWith('win_network_')))assert.ok(native.includes(code.split('_').map(p=>p[0].toUpperCase()+p.slice(1)).join('')),code);
});


test('Windows baseline categories preserve fail-closed guards and support numeric enums',()=>{
 const ps=read('src-tauri/src/windows/network.ps1'),native=read('src-tauri/src/network.rs');
 for(const reason of ['interface_count','dhcp_mode','saved_address','saved_route','active_address','active_route','static_incomplete','static_address','static_route']){
  const code=`win_network_baseline_${reason}`;
  assert.ok(ps.includes(`throw 'BASELINE_${reason.toUpperCase()}'`),reason);
  assert.ok(native.includes(`"BASELINE_${reason.toUpperCase()}" => "${code}"`),reason);
  assert.deepEqual(windowsNetworkFailure(`[${code}] blocked`),[code]);
 }
 assert.match(ps,/Network-Enum \$active\.Dhcp 'dhcp'/);
 assert.match(ps,/Network-Enum \$a\.PrefixOrigin 'origin'/);
 assert.match(ps,/Network-Enum \$r\.Protocol 'protocol'/);
 assert.match(ps,/Network-Enum \$a\.AddressState 'state'/);
 assert.match(ps,/Network-Enum \$route\[0\]\.Protocol 'protocol'/);
});


test('Windows ActiveStore DHCP does not require a populated PersistentStore Dhcp field',()=>{
 const ps=read('src-tauri/src/windows/network.ps1');
 const helper=ps.slice(ps.indexOf('function Saved-DhcpCompatible'),ps.indexOf('function Check-Baseline'));
 assert.match(helper,/\$s\.persistentDhcp -is \[string\]/);
 assert.match(helper,/\$s\.persistentDhcp -in @\('', \$expected\)/);
 for(const [start,end,expected] of [['Check-Baseline','Address-Keys','Enabled'],['Check-StaticBaseline','Static-Unchanged','Disabled'],['Static-Unchanged','Add-TestAddress','Disabled'],['Restore','Check-Overlap','Enabled'],['Apply','Get-PeerMac','Enabled'],['Pending-Adapter','Probe','Enabled']]){
  const body=ps.slice(ps.indexOf(`function ${start}(`)>=0?ps.indexOf(`function ${start}(`):ps.indexOf(`function ${start} {`),ps.indexOf(`function ${end}`));
  assert.ok(body.includes(`Saved-DhcpCompatible $s '${expected}'`),start);
 }
 assert.doesNotMatch(ps,/\$s\.persistentDhcp -(?:eq|ne) '(?:Enabled|Disabled)'/);
 const restore=ps.slice(ps.indexOf('function Restore {'),ps.indexOf('function Check-Overlap'));
 assert.ok(restore.indexOf('persistentAddressRecords')<restore.indexOf("Set-Address $i 'dhcp' 'persistent'"));
});


test('Windows DHCP route compatibility is restricted to a single computed finite on-link NetMgmt default',()=>{
 const ps=read('src-tauri/src/windows/network.ps1');
 const helper=ps.slice(ps.indexOf('function Route-Record'),ps.indexOf('function Read-NetworkRows'));
 for(const guard of ['ValidLifetime','TypeOfRoute','Publish','IsStatic','[TimeSpan]','[uint32]::MaxValue','leasedDefault','Dhcp-GatewayOnLink','persistentRouteCount','other.Count -ne 1'])assert.ok(helper.includes(guard),guard);
 assert.match(helper,/\$r\.destination -eq '0\.0\.0\.0\/0'/);
 assert.match(helper,/\$r\.leasedDefault -is \[bool\]/);
 assert.match(helper,/\$_\.origin -eq 'Dhcp'/);
 const baseline=ps.slice(ps.indexOf('function Check-Baseline'),ps.indexOf('function Address-Keys'));
 const restore=ps.slice(ps.indexOf('function Restore {'),ps.indexOf('function Check-Overlap'));
 const pending=ps.slice(ps.indexOf('function Pending-Adapter'),ps.indexOf('function Probe'));
 assert.match(baseline,/!\(Dhcp-RoutesCompatible \$s\)/);
 assert.equal(restore.split('!(Dhcp-RoutesCompatible $s)').length-1,2);
 assert.match(pending,/\$_\.protocol -ne 'Local'/);
 assert.doesNotMatch(pending,/Dhcp-RoutesCompatible/);
});


test('Windows PowerShell fixtures isolate interface queries and reproduce the Realtek route table',()=>{
 const ps=read('tests/network-windows.ps1');
 assert.match(ps,/function script:Get-NetIPInterface/);
 assert.doesNotMatch(ps,/Set-Alias|\[scriptblock\]::Create/i);
 assert.match(ps,/\$PSModuleAutoLoadingPreference = 'None'/);
 assert.match(ps,/\. \$definitionsPath/);
 assert.match(ps,/\$resolved\.ScriptBlock\.File -eq \$fixturePath/);
 assert.match(ps,/\(Get-Command Snapshot\)\.ScriptBlock\.File -eq \$definitionsPath/);
 assert.match(ps,/\$excluded=@\('Admin','Set-Address','Add-TestAddress','Remove-TestAddress','Clear-Manual','Get-PeerMac'\)/);
 assert.match(ps,/Network mock failed in phase:/);
 assert.match(ps,/\$phase='snapshot with numeric enums'/);
 assert.match(ps,/\$dhcpValue = \[byte\]1/);
 assert.doesNotMatch(ps,/\[uint8\]/i);
 assert.match(ps,/\$phase='mock network transactions'/);
 assert.match(ps,/Mock snapshot failure:/);
 for(const route of ['255.255.255.255/32','224.0.0.0/4','192.168.0.255/32','192.168.0.2/32','192.168.0.0/24','0.0.0.0/0'])assert.ok(ps.includes(route),route);
 assert.match(ps,/\[TimeSpan\]::FromHours\(2\)/);
 assert.match(ps,/actual Realtek finite default and five local routes survive snapshot/);
});

test('AX3000Q preserves only fixed read-only failure codes and rechecks the same peer',()=>{
 for(const reason of ['address','route','arp','neighbor']){
  const code='win_network_boot_'+reason;
  assert.deepEqual(windowsNetworkFailure('['+code+'] private detail'),[code]);
 }
 const fw=read('src-tauri/src/firmware.rs').split('pub fn prepare_q(')[1].split('fn receipt_matches')[0];
 assert.match(fw,/let first=route\(\)\?/);
 assert.match(fw,/route\(\)\?!=first/);
 const ps=['adapters','network'].map(name=>read('src-tauri/src/windows/'+name+'.ps1')).join('\n')
   .split(/\r?\n/).filter(l=>!l.trimStart().startsWith('#')).join('\n');
 assert.ok(ps.length+ps.split('"').length<32000);
});
