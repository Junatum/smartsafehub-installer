# Windows PowerShell 5.1 parser and mocked transaction tests. Never touches a real NIC.
$ErrorActionPreference = 'Stop'
# Load the same shared inventory used by both embedded native entrypoints.
foreach ($relative in @('../src-tauri/src/windows/adapters.ps1','../src-tauri/src/windows/network.ps1')) {
    $path = Join-Path $PSScriptRoot $relative
    $tokens = $null; $errors = $null
    $ast = [System.Management.Automation.Language.Parser]::ParseFile($path,[ref]$tokens,[ref]$errors)
    if ($errors.Count) { throw ($errors | Out-String) }
    # Load function definitions only, not the entrypoint.
    foreach ($fn in $ast.FindAll({param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst]},$false)) {
        . ([scriptblock]::Create($fn.Extent.Text))
    }
}
$ip='192.168.0.100'; $peerIp='192.168.0.1'; $prefix=24
$dir=Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString('D'))
[IO.Directory]::CreateDirectory($dir) | Out-Null
$journal=Join-Path $dir 'network-recovery.json'
$env:SSHUB_MODEL='iptime-ax3000sm'; $env:SSHUB_INDEX='4'; $env:SSHUB_GUID='11111111-2222-3333-4444-555555555555'; $env:SSHUB_MAC='00-11-22-33-44-55'
function Assert($ok,$msg) { if (!$ok) { throw "Assertion failed: $msg" } }
function Assert-Throws([scriptblock]$f,$expected) {
    try { & $f } catch { if ($_.Exception.Message -eq $expected) { return }; throw }
    throw "Expected $expected"
}
# Discovery uses real shared functions with an isolated mock of Get-NetAdapter.
# No DNS, DHCP, default route, internet or localized name is needed.
function Get-NetAdapter { [CmdletBinding()]param() $script:adapterFixtures }
function Adapter-Fixture($overrides) {
    $values = @{InterfaceIndex=4; Name='이더넷 2'; InterfaceDescription='Realtek USB FE Family Controller';
        InterfaceGuid=$env:SSHUB_GUID; MacAddress=$env:SSHUB_MAC; InterfaceType=6;
        NdisPhysicalMedium=14; HardwareInterface=$true; Virtual=$false; Hidden=$false;
        ConnectorPresent=$true; PnPDeviceID='USB\VID_0BDA&PID_8152\TEST';
        InterfaceOperationalStatus=1; InterfaceAdminStatus=1; MediaConnectState=1; Status='연결됨'}
    foreach ($key in $overrides.Keys) { $values[$key]=$overrides[$key] }
    [pscustomobject]$values
}
$script:adapterFixtures=@()
Assert ((Adapter-Json) -eq '[]') 'empty inventory is JSON array'
$script:adapterFixtures=@((Adapter-Fixture @{}))
$found=@(Physical)
Assert ($found.Count -eq 1 -and $found[0].Status -eq 'Up' -and $found[0].ifIndex -eq 4) 'numeric link state, localized display'
Assert ((Adapter-Json).StartsWith('[')) 'single adapter is JSON array'
Assert ((Resolve-Adapter $env:SSHUB_GUID $env:SSHUB_MAC).ifIndex -eq 4) 'same discovery and transaction identity'
$script:adapterFixtures=@((Adapter-Fixture @{HardwareInterface=$false;NdisPhysicalMedium=0}))
Assert (@(Physical).Count -eq 1) 'USB FE driver incomplete hardware flags'
$script:adapterFixtures=@((Adapter-Fixture @{InterfaceType=$null;NdisPhysicalMedium=14;HardwareInterface=$null}))
Assert (@(Physical).Count -eq 1) 'USB explicit Ethernet medium without interface type'
$script:adapterFixtures=@((Adapter-Fixture @{InterfaceType=$null;ifType=6;NdisPhysicalMedium=0;PnPDeviceID='PCI\VEN_1234&DEV_5678\TEST'}))
Assert (@(Physical).Count -eq 1) 'legacy interface type alias, physical PCI Ethernet'
foreach ($override in @(@{MediaConnectState=2},@{InterfaceOperationalStatus=2},@{InterfaceAdminStatus=2})) {
    $script:adapterFixtures=@((Adapter-Fixture $override))
    Assert (@(Physical)[0].Status -eq 'Down') 'disconnected/disabled link cannot be selected'
}
foreach ($override in @(@{Virtual=$true},@{Hidden=$true},@{NdisPhysicalMedium=9},@{NdisPhysicalMedium=10},@{InterfaceType=71},@{HardwareInterface=$false;PnPDeviceID='ROOT\VPN\TEST'},@{HardwareInterface=$false;ConnectorPresent=$false},@{HardwareInterface=$false;Virtual=$null},@{MacAddress='01-11-22-33-44-55'},@{InterfaceGuid='invalid'},@{InterfaceIndex=0})) {
    $script:adapterFixtures=@((Adapter-Fixture $override))
    Assert (@(Physical).Count -eq 0) 'unsupported adapter must not enter transaction inventory'
    Assert-Throws {Resolve-Adapter $env:SSHUB_GUID $env:SSHUB_MAC} 'ADAPTER_MISSING'
}
# Exercise the real Snapshot against NetTCPIP-shaped errors. A normal DHCP
# interface can have no saved IPv4 addresses or routes. Never ignore access or
# provider failures, even when the query would otherwise return no rows.
function Get-NetIPInterface {
    [CmdletBinding()]param($InterfaceIndex,$AddressFamily,$PolicyStore)
    [pscustomobject]@{Dhcp=$(if ($PolicyStore -eq 'PersistentStore' -and $script:blankSavedDhcp) {$null} elseif ($script:numericEnums) {[uint8]1} else {'Enabled'})}
}
function Get-NetIPAddress {
    [CmdletBinding()]param($AddressFamily,$PolicyStore)
    if ($PolicyStore -eq 'PersistentStore') {
        if ($script:queryFailure -eq 'address') { Write-Error -Message 'private provider detail' -Category PermissionDenied -ErrorId 'ProviderFailed'; return }
        Write-Error -Message 'localized no matches' -Category ObjectNotFound -ErrorId 'CmdletizationQuery_NotFound_AddressFamily'; return
    }
    if ($script:queryFailure -eq 'active-address') { Write-Error -Message 'no active rows' -Category ObjectNotFound -ErrorId 'CmdletizationQuery_NotFound_AddressFamily'; return }
    [pscustomobject]@{InterfaceIndex=4;IPAddress='192.168.0.2';PrefixLength=24;PrefixOrigin=$(if ($script:numericEnums) {[uint16]3} else {'Dhcp'});AddressState=$(if ($script:numericEnums) {[uint16]4} else {'Preferred'});SkipAsSource=$false}
}
function Get-NetRoute {
    [CmdletBinding()]param($AddressFamily,$PolicyStore)
    if ($PolicyStore -eq 'PersistentStore') {
        if ($script:queryFailure -eq 'route') { Write-Error -Message 'private provider detail' -Category ObjectNotFound -ErrorId 'ProviderFailed'; return }
        Write-Error -Message 'localized no matches' -Category ObjectNotFound -ErrorId 'CmdletizationQuery_NotFound'; return
    }
    [pscustomobject]@{InterfaceIndex=4;DestinationPrefix='192.168.0.0/24';NextHop='0.0.0.0';Protocol=$(if ($script:numericEnums) {[uint16]2} else {'Local'});RouteMetric=256}
    [pscustomobject]@{InterfaceIndex=4;DestinationPrefix='0.0.0.0/0';NextHop='192.168.0.1';Protocol=$(if ($script:numericEnums) {[uint16]19} else {'Dhcp'});RouteMetric=0}
}
function Get-DnsClientServerAddress {
    [CmdletBinding()]param($InterfaceIndex,$AddressFamily)
    [pscustomobject]@{ServerAddresses=@('192.168.0.1')}
}
$script:queryFailure=''; $script:numericEnums=$false; $script:blankSavedDhcp=$true
$snapshot=Snapshot 4
Assert ($snapshot.dhcp -eq 'Enabled' -and $snapshot.persistentDhcp -eq '' -and $snapshot.addresses.Count -eq 1 -and $snapshot.persistentAddresses.Count -eq 0 -and $snapshot.persistentRouteCount -eq 0) 'empty DHCP persistent store is valid'
Check-Baseline $snapshot
$script:numericEnums=$true; $script:blankSavedDhcp=$false
$numeric=Snapshot 4
Check-Baseline $numeric
Assert ($numeric.dhcp -eq 'Enabled' -and $numeric.persistentDhcp -eq 'Enabled' -and $numeric.addresses[0].origin -eq 'Dhcp' -and $numeric.addresses[0].state -eq 'Preferred' -and $numeric.routes[0].protocol -eq 'Local') 'numeric CIM enum normalization'
Assert ((Network-Enum ([uint16]19) 'protocol') -eq 'Dhcp' -and (Network-Enum 3 'protocol') -eq 'NetMgmt' -and (Network-Enum 0 'dhcp') -eq 'Disabled') 'documented numeric values only'
Assert ((Network-Enum $null 'dhcp') -eq '' -and (Network-Enum 99 'origin') -eq '99') 'missing and unknown values never become trusted defaults'
$script:numericEnums=$false
foreach ($case in @(
    @{key='persistentDhcp'; value='Disabled'; error='BASELINE_DHCP_MODE'},
    @{key='persistentDhcp'; value='Unknown'; error='BASELINE_DHCP_MODE'},
    @{key='persistentDhcp'; value=$null; error='BASELINE_DHCP_MODE'},
    @{key='dhcp'; value=''; error='BASELINE_DHCP_MODE'},
    @{key='persistentAddresses'; value=@('10.0.0.2'); error='BASELINE_SAVED_ADDRESS'},
    @{key='persistentRouteCount'; value=1; error='BASELINE_SAVED_ROUTE'},
    @{key='addresses'; value=@(@{origin='Manual';ip='10.0.0.2'}); error='BASELINE_ACTIVE_ADDRESS'},
    @{key='routes'; value=@(@{protocol='NetMgmt';destination='10.0.0.0/24'}); error='BASELINE_ACTIVE_ROUTE'}
)) {
    $candidate=$snapshot.Clone(); $candidate[$case.key]=$case.value
    Assert-Throws {Check-Baseline $candidate} $case.error
}
# A DHCP default route can be reported as NetMgmt, as in Microsoft's
# Find-NetRoute example. Only a finite computed on-link default qualifies.
$leaseRoute = @{DestinationPrefix='0.0.0.0/0';NextHop='192.168.0.1';Protocol=3;RouteMetric=0;
    TypeOfRoute=3;Publish='No';ValidLifetime=[TimeSpan]::FromHours(8);IsStatic=$null}
$candidate=$snapshot.Clone(); $candidate.routes=@((Route-Record ([pscustomobject]$leaseRoute)))
Check-Baseline $candidate
Assert ($candidate.routes[0].leasedDefault) 'finite NetMgmt default accepted with DHCP address'
foreach ($override in @(
    @{DestinationPrefix='10.0.0.0/24'}, @{NextHop='10.0.0.1'}, @{NextHop='0.0.0.0'},
    @{NextHop='192.168.0.0'}, @{NextHop='192.168.0.255'}, @{NextHop='192.168.0.2'},
    @{ValidLifetime=[TimeSpan]::MaxValue}, @{ValidLifetime=$null}, @{ValidLifetime=[TimeSpan]::Zero},
    @{TypeOfRoute=2}, @{Publish='Yes'}, @{IsStatic=$true}
)) {
    $r=$leaseRoute.Clone(); foreach ($key in $override.Keys) { $r[$key]=$override[$key] }
    $candidate=$snapshot.Clone(); $candidate.routes=@((Route-Record ([pscustomobject]$r)))
    Assert-Throws {Check-Baseline $candidate} 'BASELINE_ACTIVE_ROUTE'
}
$candidate=$snapshot.Clone(); $candidate.routes=@((Route-Record ([pscustomobject]$leaseRoute)),@{destination='0.0.0.0/0';nextHop='192.168.0.3';protocol='Dhcp'})
Assert-Throws {Check-Baseline $candidate} 'BASELINE_ACTIVE_ROUTE'
$candidate=$snapshot.Clone(); $candidate.routes=@((Route-Record ([pscustomobject]$leaseRoute))); $candidate.persistentRouteCount=1
Assert-Throws {Check-Baseline $candidate} 'BASELINE_SAVED_ROUTE'
$candidate=$snapshot.Clone(); $candidate.routes=@((Route-Record ([pscustomobject]$leaseRoute))); $candidate.addresses=@()
Assert-Throws {Check-Baseline $candidate} 'BASELINE_ACTIVE_ROUTE'
$script:queryFailure='address'; Assert-Throws {Snapshot 4} 'SNAPSHOT_ADDRESS_FAILED'
$script:queryFailure='route'; Assert-Throws {Snapshot 4} 'SNAPSHOT_ROUTE_FAILED'
$script:queryFailure='active-address'; Assert-Throws {Snapshot 4} 'SNAPSHOT_ADDRESS_FAILED'
$script:queryFailure=''
# Existing network transaction mocks below replace only OS-facing functions.
function Admin { return $script:admin }
function Resolve-Adapter($id,$mac) {
    if ($script:missing) { throw 'ADAPTER_MISSING' }
    $index=if ($script:wrongIndex) {8} else {4}
    return [pscustomobject]@{ifIndex=$index; Status='Up'; InterfaceGuid=$env:SSHUB_GUID; MacAddress=$env:SSHUB_MAC}
}
function Snapshot($i) {
    if ($script:mode -eq 'boot') {
        return @{addresses=@(@{ip='192.168.1.20';prefix=24;state='Preferred'})}
    }
    if ($script:mode -eq 'fixed') {
        $original=@{ip='10.0.0.2';prefix=24;origin='Manual';state='Preferred';skip=$false}
        $secondary=@{ip='10.0.0.3';prefix=24;origin='Manual';state='Preferred';skip=$true}
        $saved=@($original,$secondary)
        if ($script:existingTarget) { $saved+=@{ip=$ip;prefix=24;origin='Manual';state='Preferred';skip=$false} }
        $addresses=@($saved)
        if ($script:alias) {
            $state=if ($script:dadFail) {'Duplicate'} else {'Preferred'}
            $addresses+=@{ip=$ip;prefix=24;origin='Manual';state=$state;skip=(!$script:aliasChanged)}
        }
        if ($script:manualChange) { $addresses+=@{ip='10.0.0.9';prefix=24;origin='Manual';state='Preferred';skip=$false} }
        $routes=@(@{destination='0.0.0.0/0';nextHop='10.0.0.1';protocol='NetMgmt';metric=15})
        if ($script:specialRoute) { $routes+=@{destination='10.1.0.0/16';nextHop='10.0.0.1';protocol='NetMgmt';metric=10} }
        $dns=if ($script:dnsChanged) {@('8.8.8.8','1.1.1.1')} else {@('1.1.1.1','8.8.8.8')}
        if ($script:noGateway) { $routes=@(); $dns=@() }
        $savedDhcp=if ($script:mixed) {'Enabled'} elseif ($script:blankSavedDhcp) {''} else {'Disabled'}
        $savedRoutes=@($routes)
        if ($script:alias -and $script:probeRoute) { $routes+=@{destination=($peerIp -replace '\.1$','.0/24');nextHop='0.0.0.0';protocol='Local';metric=256} }
        return @{dhcp='Disabled';persistentDhcp=$savedDhcp;addresses=$addresses;persistentAddresses=@($saved | ForEach-Object {$_.ip});persistentAddressRecords=$saved;routes=$routes;persistentRoutes=$savedRoutes;persistentRouteCount=$savedRoutes.Count;dns=@($dns)}
    }
    $addresses=@(); $routes=@()
    if ($script:mode -eq 'static') { $addresses=@(@{ip=$ip;prefix=24;origin='Manual';state='Preferred'}); if ($script:probeRoute) { $routes=@(@{destination=($peerIp -replace '\.1$','.0/24');nextHop='0.0.0.0';protocol='Local';metric=256}) } }
    if ($script:mode -eq 'custom') { $addresses=@(@{ip='10.0.0.2';prefix=24;origin='Manual';state='Preferred'}) }
    if ($script:mode -eq 'dhcp' -and $script:netMgmtLease) {
        $addresses=@(@{ip='192.168.0.2';prefix=24;origin='Dhcp';state='Preferred';skip=$false})
        $routes=@((Route-Record ([pscustomobject]$leaseRoute)))
    }
    $dhcp=if ($script:mode -eq 'dhcp') {'Enabled'} else {'Disabled'}
    $savedDhcp=if ($script:changedSavedDhcp) {'Disabled'} elseif ($script:blankSavedDhcp) {''} else {'Enabled'}
    $saved=if ($script:changedSavedAddress) {@{ip='10.0.0.9';prefix=24;origin='Manual'}} else {$null}
    $savedRecords=@($saved | Where-Object {$_})
    return @{dhcp=$dhcp;persistentDhcp=$savedDhcp;addresses=$addresses;persistentAddresses=@($savedRecords | ForEach-Object {$_.ip});persistentAddressRecords=$savedRecords;routes=$routes;persistentRouteCount=0;dns=@('1.1.1.1')}
}
function Get-NetRoute { [CmdletBinding()]param($AddressFamily,$PolicyStore) if ($script:conflict) { [pscustomobject]@{InterfaceIndex=8;NextHop='0.0.0.0';DestinationPrefix=$script:conflictPrefix} } }
function Get-NetIPAddress { [CmdletBinding()]param($AddressFamily,$PolicyStore) }
function Find-NetRoute {
    $index=if ($script:wrongBootNic) {8} else {4}
    $prefix=if ($script:wrongBootRoute) {'0.0.0.0/0'} else {'192.168.1.0/24'}
    [pscustomobject]@{IPAddress='192.168.1.20';InterfaceIndex=$index}
    [pscustomobject]@{DestinationPrefix=$prefix;InterfaceIndex=$index;NextHop='0.0.0.0';Protocol='Local'}
}
function Start-Sleep { param($Milliseconds) }
function Get-PeerMac($i) { Assert ($i -eq 4) 'ARP selected interface'; if ($script:peerAvailable) { '02-22-33-44-55-66' } }
function Get-NetNeighbor { if ($script:peerReachable) { [pscustomobject]@{State='Reachable';LinkLayerAddress='02-22-33-44-55-66'} } }
function Set-Address($i,$mode,$store) {
    Assert (Test-Path -LiteralPath $journal) 'write-ahead journal exists'
    Assert ($i -eq 4) 'only target interface'
    $script:writes++
    $script:stores+=@($store)
    if ($mode -eq 'static') { $script:mode='static'; if ($script:applyFail) { throw 'NETSH_FAILED' } }
    else { if ($script:restoreFail) { throw 'NETSH_FAILED' }; $script:mode='dhcp' }
}
function Add-TestAddress($i) {
    Assert (Test-Path -LiteralPath $journal) 'static journal exists before write'
    Assert ($i -eq 4 -and $script:mode -eq 'fixed') 'only target static adapter'
    $script:writes++; $script:alias=$true
    if ($script:applyFail) { throw 'ADD_FAILED' }
}
function Remove-TestAddress($i) {
    Assert (Test-Path -LiteralPath $journal) 'static journal exists during restore'
    Assert ($i -eq 4 -and $script:mode -eq 'fixed') 'only target static adapter'
    $script:writes++
    if ($script:restoreFail) { throw 'REMOVE_FAILED' }
    $script:alias=$false
}
function Reset-Case {
    if (Test-Path -LiteralPath $journal) { Remove-Item -LiteralPath $journal -Force }
    $script:applyFailure=$null
    $script:netMgmtLease=$false; $script:blankSavedDhcp=$false; $script:changedSavedDhcp=$false; $script:changedSavedAddress=$false; $script:stores=@()
    $script:admin=$true; $script:missing=$false; $script:mode='dhcp'; $script:conflict=$false; $script:applyFail=$false; $script:restoreFail=$false; $script:writes=0
    $script:conflictPrefix='192.168.0.0/24'
    $script:wrongIndex=$false; $script:wrongBootNic=$false; $script:wrongBootRoute=$false; $script:bootSource=$null; $script:peerIp='192.168.0.1'
    $script:probeRoute=$false; $script:peerAvailable=$false; $script:peerReachable=$false; $script:ip='192.168.0.100'
    $script:alias=$false; $script:aliasChanged=$false; $script:manualChange=$false; $script:specialRoute=$false; $script:mixed=$false; $script:dnsChanged=$false; $script:existingTarget=$false; $script:dadFail=$false; $script:noGateway=$false
}
try {
    Reset-Case; Apply; Assert ($script:mode -eq 'static') 'apply'; Assert (Test-Path $journal) 'pending'; Assert-Throws {Apply} 'PENDING_RESTORE'; Restore; Assert ($script:mode -eq 'dhcp' -and !(Test-Path $journal)) 'restore'; Restore; Assert ($script:writes -eq 2) 'idempotence'
    # Actual Realtek/Windows observation: valid ActiveStore DHCP, blank saved
    # Dhcp field, no saved addresses/routes. Exercise the full transaction,
    # not just the initial guard; the read-only probe and journal must work too.
    Reset-Case; $script:blankSavedDhcp=$true; $script:conflict=$true; $script:conflictPrefix='172.16.3.0/24'; Apply
    Assert ((Read-Journal).original.persistentDhcp -eq '') 'blank saved mode survives journal serialization'
    $script:probeRoute=$true; $script:peerAvailable=$true; $script:peerReachable=$true
    Assert ((Probe) -eq '02-22-33-44-55-66') 'blank saved DHCP permits probe'
    Restore; Assert ($script:mode -eq 'dhcp' -and !(Test-Path $journal) -and ($script:stores -join ',') -eq 'active,active') 'blank saved mode only writes ActiveStore'
    Reset-Case; $script:blankSavedDhcp=$true; $script:netMgmtLease=$true; Apply
    Assert ((Read-Journal).original.routes[0].leasedDefault -eq $true) 'DHCP route evidence survives journal'
    $script:probeRoute=$true; $script:peerAvailable=$true; $script:peerReachable=$true
    Assert ((Probe) -eq '02-22-33-44-55-66') 'NetMgmt DHCP baseline allows probe on temporary local route'
    Restore; Assert ($script:mode -eq 'dhcp' -and !(Test-Path $journal) -and ($script:stores -join ',') -eq 'active,active') 'NetMgmt DHCP restore validates renewed default route'
    Reset-Case; $script:blankSavedDhcp=$true; $script:netMgmtLease=$true; $script:applyFail=$true; Assert-Throws {Apply} 'APPLY_ROLLED_BACK'
    Assert (!(Test-Path $journal) -and ($script:stores -join ',') -eq 'active,active') 'NetMgmt DHCP rollback'
    Reset-Case; $script:blankSavedDhcp=$true; $script:applyFail=$true; Assert-Throws {Apply} 'APPLY_ROLLED_BACK'
    Assert (!(Test-Path $journal) -and ($script:stores -join ',') -eq 'active,active') 'blank saved mode rollback'
    Reset-Case; $script:blankSavedDhcp=$true; Apply; $script:changedSavedDhcp=$true
    Assert-Throws {Restore} 'CONFIG_CHANGED'; Assert ($script:writes -eq 1 -and (Test-Path $journal)) 'contradictory saved mode never triggers persistent write'
    $script:changedSavedDhcp=$false; Restore
    Reset-Case; $script:blankSavedDhcp=$true; Apply; $script:changedSavedAddress=$true
    Assert-Throws {Restore} 'CONFIG_CHANGED'; Assert ($script:writes -eq 1 -and (Test-Path $journal)) 'foreign persistent address preserved'
    $script:changedSavedAddress=$false; Restore
    Reset-Case; $script:blankSavedDhcp=$true; $script:mode='fixed'; Apply; Restore
    Assert ($script:writes -eq 2 -and !(Test-Path $journal)) 'static mode with blank saved DHCP still requires matching saved addresses/routes'
    Reset-Case; $script:applyFail=$true; Assert-Throws {Apply} 'APPLY_ROLLED_BACK'; Assert ($script:mode -eq 'dhcp' -and !(Test-Path $journal)) 'rollback'; Assert ($script:applyFailure -eq 'NETSH_FAILED') 'rollback retains original failure'
    Reset-Case; $script:applyFail=$true; $script:restoreFail=$true; Assert-Throws {Apply} 'ROLLBACK_FAILED'; Assert (Test-Path $journal) 'failed rollback preserves journal'; Assert ($script:applyFailure -eq 'NETSH_FAILED') 'failed rollback retains cause'; $script:restoreFail=$false; Restore; Assert (!(Test-Path $journal)) 'retry'
    Reset-Case; Apply; $script:missing=$true; Assert-Throws {Restore} 'ADAPTER_MISSING'; Assert (Test-Path $journal) 'missing adapter preserves journal'; $script:missing=$false; Restore
    Reset-Case; Apply; $script:mode='custom'; Assert-Throws {Restore} 'CONFIG_CHANGED'; Assert ($script:writes -eq 1 -and (Test-Path $journal)) 'manual change preserved'
    Reset-Case; $script:mode='custom'; Assert-Throws {Apply} 'BASELINE_DHCP_MODE'; Assert ($script:writes -eq 0 -and !(Test-Path $journal)) 'mixed static/DHCP rejected'
    Reset-Case; $script:admin=$false; Assert-Throws {Apply} 'ADMIN_REQUIRED'; Assert ($script:writes -eq 0) 'no elevation, no mutation'
    Reset-Case; $script:conflict=$true; Assert-Throws {Apply} 'SUBNET_CONFLICT'; Assert ($script:writes -eq 0) 'subnet overlap rejected'
    Reset-Case; $script:mode='fixed'; $before=Snapshot 4; Apply
    Assert ($script:alias -and $script:mode -eq 'fixed' -and (Test-Path $journal)) 'static alias applied'
    Assert ((Read-Journal).schema -eq 2) 'static journal schema'
    Assert (Static-Unchanged (Snapshot 4) $before) 'original IPs, gateways, DNS preserved'
    Restore; Assert (!$script:alias -and !(Test-Path $journal) -and (Static-Unchanged (Snapshot 4) $before)) 'static exact restore'; Restore; Assert ($script:writes -eq 2) 'static idempotence'
    Reset-Case; $script:mode='fixed'; $script:applyFail=$true; Assert-Throws {Apply} 'APPLY_ROLLED_BACK'; Assert (!$script:alias -and !(Test-Path $journal)) 'static partial apply rolled back'; Assert ($script:applyFailure -eq 'ALIAS_APPLY_FAILED') 'alias failure category'
    Reset-Case; $script:mode='fixed'; $script:applyFail=$true; $script:restoreFail=$true; Assert-Throws {Apply} 'ROLLBACK_FAILED'; Assert ($script:alias -and (Test-Path $journal)) 'static failed rollback retained'; $script:restoreFail=$false; Restore
    Reset-Case; $script:mode='fixed'; Apply; $script:missing=$true; Assert-Throws {Restore} 'ADAPTER_MISSING'; Assert (Test-Path $journal) 'static unplug retained'; $script:missing=$false; Restore
    Reset-Case; $script:mode='fixed'; Apply; $script:alias=$false; Restore; Assert ($script:writes -eq 1 -and !(Test-Path $journal)) 'reboot removed alias already'
    Reset-Case; $script:mode='fixed'; Apply; $script:manualChange=$true; Assert-Throws {Restore} 'CONFIG_CHANGED'; Assert ($script:writes -eq 1 -and (Test-Path $journal)) 'new static IP preserved'; $script:manualChange=$false; Restore
    Reset-Case; $script:mode='fixed'; Apply; $script:dnsChanged=$true; Assert-Throws {Restore} 'CONFIG_CHANGED'; Assert ($script:writes -eq 1 -and (Test-Path $journal)) 'DNS order change preserved'; $script:dnsChanged=$false; Restore
    Reset-Case; $script:mode='fixed'; Apply; $script:aliasChanged=$true; Assert-Throws {Restore} 'CONFIG_CHANGED'; Assert ($script:writes -eq 1 -and (Test-Path $journal)) 'modified alias not removed'; $script:aliasChanged=$false; Restore
    Reset-Case; $script:mode='fixed'; $script:specialRoute=$true; Assert-Throws {Apply} 'BASELINE_STATIC_ROUTE'; Assert ($script:writes -eq 0) 'custom route rejected'
    Reset-Case; $script:mode='fixed'; $script:mixed=$true; Assert-Throws {Apply} 'BASELINE_DHCP_MODE'; Assert ($script:writes -eq 0) 'mixed store rejected'
    Reset-Case; $script:mode='fixed'; $script:admin=$false; Assert-Throws {Apply} 'ADMIN_REQUIRED'; Assert ($script:writes -eq 0) 'static without privilege rejected'
    Reset-Case; $script:mode='fixed'; $script:noGateway=$true; Apply; Restore; Assert ($script:writes -eq 2 -and !(Test-Path $journal)) 'no default route or DNS supported'
    Reset-Case; $script:mode='fixed'; $script:existingTarget=$true; Assert-Throws {Apply} 'ADDRESS_IN_USE'; Assert ($script:writes -eq 0 -and !(Test-Path $journal)) 'existing test address never removed'
    Reset-Case; $script:mode='fixed'; $script:dadFail=$true; Assert-Throws {Apply} 'APPLY_ROLLED_BACK'; Assert (!$script:alias -and !(Test-Path $journal)) 'duplicate address detection rolled back'; Assert ($script:applyFailure -eq 'APPLY_VERIFY_FAILED') 'verification failure category'
    Reset-Case; Assert-Throws {Probe} 'PENDING_REQUIRED'
    Reset-Case; Apply; $script:probeRoute=$true; $script:peerAvailable=$true; $script:peerReachable=$true
    Assert ((Probe) -eq '02-22-33-44-55-66') 'reachable peer candidate'; Assert ($script:writes -eq 1) 'probe does not change IP'
    $script:peerAvailable=$false; Assert ($null -eq (Probe)) 'missing peer'; $script:peerAvailable=$true; $script:peerReachable=$false; Assert ($null -eq (Probe)) 'unreachable neighbor'
    $script:peerReachable=$true; $script:conflict=$true; Assert-Throws {Probe} 'SUBNET_CONFLICT'
    $script:conflictPrefix='192.168.0.1/32'; Assert-Throws {Probe} 'SUBNET_CONFLICT'
    $script:conflictPrefix='192.168.0.0/16'; Assert-Throws {Probe} 'SUBNET_CONFLICT'
    $script:conflictPrefix='192.168.1.0/24'; Assert ((Probe) -eq '02-22-33-44-55-66') 'unrelated boot subnet does not block recovery'; $script:conflict=$false
    $script:probeRoute=$false; Assert-Throws {Probe} 'CONFIG_CHANGED'; Restore
    Reset-Case; $script:ip='192.168.1.2'; Apply; $legacy=Read-Journal; $legacy.PSObject.Properties.Remove('model'); Remove-Item -LiteralPath $journal; Write-Journal $legacy; $script:ip='192.168.0.100'; Restore; Assert (!(Test-Path $journal) -and $script:mode -eq 'dhcp') 'legacy address journal restored'
    Reset-Case; $script:mode='boot'; $script:peerAvailable=$true; $script:peerReachable=$true
    Assert ((Boot-Candidate) -eq '02-22-33-44-55-66' -and $script:bootSource -eq '192.168.1.20' -and $script:writes -eq 0) 'boot route and MAC verified without mutation'
    $script:wrongBootNic=$true; Assert ($null -eq (Boot-Candidate)) 'boot rejects other NIC'; $script:wrongBootNic=$false
    $script:wrongBootRoute=$true; Assert ($null -eq (Boot-Candidate)) 'boot rejects default route'; $script:wrongBootRoute=$false
    # Boot uses 192.168.1.0/24, not the recovery subnet 192.168.0.0/24.
    $script:conflict=$true; $script:conflictPrefix='192.168.1.0/24'; Assert-Throws {Boot-Candidate} 'SUBNET_CONFLICT'
    $script:conflictPrefix='192.168.1.1/32'; Assert-Throws {Boot-Candidate} 'SUBNET_CONFLICT'
    $script:conflictPrefix='192.168.0.0/16'; Assert-Throws {Boot-Candidate} 'SUBNET_CONFLICT'
    $script:conflictPrefix='192.168.0.0/24'; Assert ((Boot-Candidate) -eq '02-22-33-44-55-66') 'unrelated recovery subnet does not block boot'; $script:conflict=$false
    Assert ($script:writes -eq 0) 'boot overlap checks do not change IP'
    $script:peerAvailable=$false; Assert ($null -eq (Boot-Candidate)) 'boot without ARP response'; $script:peerAvailable=$true
    $script:peerReachable=$false; Assert ($null -eq (Boot-Candidate)) 'boot without reachable neighbor'
    Reset-Case; Apply; Assert-Throws {Boot-Candidate} 'PENDING_RESTORE'; Restore
    # Post-ACK stock handoff is local validation only: no live peer is required.
    Reset-Case; Apply; $script:probeRoute=$true
    $before=Get-Content -LiteralPath $journal -Raw
    Assert ((Pending-Adapter) -eq 4) 'stock handoff without peer'
    Assert ($script:writes -eq 1 -and (Get-Content -LiteralPath $journal -Raw) -ceq $before) 'stock handoff retains exact journal'
    Assert ($null -eq (Probe)) 'OEM can still be booting'
    $script:peerAvailable=$true; $script:peerReachable=$true
    Assert ((Probe) -eq '02-22-33-44-55-66') 'OEM direct LAN check after handoff'
    $script:wrongIndex=$true; Assert-Throws {Pending-Adapter} 'ADAPTER_CHANGED'; $script:wrongIndex=$false
    $script:conflict=$true; Assert-Throws {Pending-Adapter} 'SUBNET_CONFLICT'; $script:conflict=$false
    Assert ($script:writes -eq 1 -and (Test-Path $journal)) 'failed check preserves journal'
    Restore; Assert ($script:writes -eq 2 -and !(Test-Path $journal)) 'restore after OEM persistence check'
    # The .1 boot check is a distinct transaction after the .0 journal is closed.
    foreach ($initial in @('dhcp','fixed')) {
        Reset-Case; $script:mode=$initial; Apply; Restore
        $script:ip='192.168.1.100'; $script:peerIp='192.168.1.1'; Apply; $script:probeRoute=$true
        Assert ((Read-Journal).ip -eq '192.168.1.100') 'boot check uses separate .1 journal'
        $script:peerAvailable=$true; $script:peerReachable=$true
        Assert ((Probe) -eq '02-22-33-44-55-66') 'boot check uses selected .1 route'
        $script:ip='192.168.0.100'; $script:peerIp='192.168.0.1'
        Assert-Throws {Pending-Adapter} 'CONFIG_CHANGED'
        Restore; Assert ($script:mode -eq $initial -and !$script:alias -and $script:writes -eq 4 -and !(Test-Path $journal)) 'restore original configuration after boot check'
    }
    Write-Output 'Windows network mocked transaction and discovery tests passed.'
} finally { Remove-Item -LiteralPath $dir -Recurse -Force }
