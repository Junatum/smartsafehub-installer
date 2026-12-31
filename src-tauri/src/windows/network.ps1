# Fixed Windows backend; operation and identity are data, never executable text.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$ip = '192.168.0.100'
$peerIp = '192.168.0.1'
$peerMac = $null
$bootSource = $null
$prefix = 24
$dir = Join-Path $env:LOCALAPPDATA 'SmartSafeHub\Installer'
$journal = Join-Path $dir 'network-recovery.json'
$lock = $null
$script:applyFailure = $null
function Admin {
    $p = [Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())
    return $p.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}
function Require-Admin { if (!(Admin)) { throw 'ADMIN_REQUIRED' } }
function Guid-Of($a) { ([guid]$a.InterfaceGuid).ToString('D') }
function Resolve-Adapter($id, $mac) {
    if ($id -notmatch '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$' -or $mac -notmatch '^([0-9A-Fa-f]{2}-){5}[0-9A-Fa-f]{2}$') { throw 'BAD_IDENTITY' }
    $found = @(Physical | Where-Object { (Guid-Of $_) -eq $id -and $_.MacAddress -eq $mac })
    if ($found.Count -ne 1) { throw 'ADAPTER_MISSING' }
    return $found[0]
}
# NetTCPIP may expose named enums or their documented numeric values.
# Unknown values remain unknown and cannot satisfy a safety check.
function Network-Enum($value,$kind) {
    $names = switch ($kind) {
        'dhcp' { @{ '0'='Disabled'; '1'='Enabled' } }
        'origin' { @{ '1'='Manual'; '2'='WellKnown'; '3'='Dhcp' } }
        'state' { @{ '0'='Invalid'; '1'='Tentative'; '2'='Duplicate'; '3'='Deprecated'; '4'='Preferred' } }
        'protocol' { @{ '2'='Local'; '3'='NetMgmt'; '19'='Dhcp' } }
        default { throw 'SNAPSHOT_FAILED' }
    }
    $text = [string]$value
    if ($names.ContainsKey($text)) { return $names[$text] }
    return $text
}
function Address-Record($a) { @{ip=[string]$a.IPAddress; prefix=[int]$a.PrefixLength; origin=(Network-Enum $a.PrefixOrigin 'origin'); state=(Network-Enum $a.AddressState 'state'); skip=[bool]$a.SkipAsSource} }
# NetTCPIP reports some DHCP default routes as NetMgmt (see Microsoft's
# Find-NetRoute example). Only accept a computed, non-advertised default
# with a finite lease; NetMgmt alone does not establish DHCP provenance.
function Route-Record($r) {
    $protocol = Network-Enum $r.Protocol 'protocol'
    $lifetime = $r.ValidLifetime
    $leased = ($protocol -eq 'NetMgmt' -and $r.DestinationPrefix -eq '0.0.0.0/0' -and
        [string]$r.TypeOfRoute -in @('3','Computed') -and [string]$r.Publish -in @('0','No') -and
        $r.IsStatic -ne $true -and $lifetime -is [TimeSpan] -and
        $lifetime.TotalSeconds -gt 0 -and $lifetime.TotalSeconds -lt [uint32]::MaxValue)
    return @{destination=[string]$r.DestinationPrefix; nextHop=[string]$r.NextHop; protocol=$protocol; metric=[int]$r.RouteMetric; leasedDefault=[bool]$leased}
}
# Only an on-subnet unicast gateway of a DHCP address can qualify. Never
# accept arbitrary NetMgmt host/network routes, even if they are temporary.
function Dhcp-GatewayOnLink($gateway,$addresses) {
    $gw = $null
    if (![Net.IPAddress]::TryParse([string]$gateway,[ref]$gw) -or $gw.AddressFamily -ne [Net.Sockets.AddressFamily]::InterNetwork) { return $false }
    $right = $gw.GetAddressBytes()
    if ($right[0] -eq 0 -or $right[0] -eq 127 -or $right[0] -ge 224) { return $false }
    foreach ($a in @($addresses | Where-Object { $_.origin -eq 'Dhcp' -and $_.prefix -ge 1 -and $_.prefix -le 32 })) {
        $addr = $null
        if (![Net.IPAddress]::TryParse([string]$a.ip,[ref]$addr) -or $addr.AddressFamily -ne [Net.Sockets.AddressFamily]::InterNetwork -or $addr.Equals($gw)) { continue }
        $left = $addr.GetAddressBytes(); $bits = [int]$a.prefix; $match = $true
        for ($b=0; $b -lt $bits; $b++) {
            $n=[int][Math]::Floor($b/8); $m=128 -shr ($b%8)
            if (($left[$n] -band $m) -ne ($right[$n] -band $m)) { $match=$false; break }
        }
        if (!$match) { continue }
        if ($bits -lt 31) {
            $zero=$true; $ones=$true
            for ($b=$bits; $b -lt 32; $b++) {
                $n=[int][Math]::Floor($b/8); $m=128 -shr ($b%8)
                if (($right[$n] -band $m) -ne 0) { $zero=$false } else { $ones=$false }
            }
            if ($zero -or $ones) { continue }
        }
        return $true
    }
    return $false
}
function Dhcp-RoutesCompatible($s) {
    $other = @($s.routes | Where-Object { $_.protocol -notin @('Dhcp','Local') })
    if ($other.Count -eq 0) { return $true }
    if ($s.dhcp -ne 'Enabled' -or $s.persistentRouteCount -ne 0 -or $other.Count -ne 1 -or
        @($s.routes | Where-Object destination -eq '0.0.0.0/0').Count -ne 1) { return $false }
    $r = $other[0]
    return ($r.protocol -eq 'NetMgmt' -and $r.destination -eq '0.0.0.0/0' -and
        $r.leasedDefault -is [bool] -and $r.leasedDefault -and (Dhcp-GatewayOnLink $r.nextHop $s.addresses))
}
# NetTCPIP CDXML cmdlets can report an empty store as ObjectNotFound,
# rather than returning an empty collection. Only the specific no-match error
# from the expected cmdlet is an empty result; provider/access errors fail closed.
function Read-NetworkRows($kind, $store) {
    if ($kind -notin @('address','route') -or $store -notin @('ActiveStore','PersistentStore')) { throw 'SNAPSHOT_FAILED' }
    $command = if ($kind -eq 'address') { 'Get-NetIPAddress' } else { 'Get-NetRoute' }
    try {
        $rows = @(& $command -AddressFamily IPv4 -PolicyStore $store -ErrorAction Stop)
        return $rows
    } catch {
        $id = [string]$_.FullyQualifiedErrorId
        if ($store -eq 'PersistentStore' -and $_.CategoryInfo.Category -eq [System.Management.Automation.ErrorCategory]::ObjectNotFound -and
            $id -match ('^CmdletizationQuery_NotFound(?:_(?:AddressFamily|PolicyStore))?,' + $command + '$')) { return }
        throw $(if ($kind -eq 'address') { 'SNAPSHOT_ADDRESS_FAILED' } else { 'SNAPSHOT_ROUTE_FAILED' })
    }
}
function Snapshot($i) {
    try {
        $active = Get-NetIPInterface -InterfaceIndex $i -AddressFamily IPv4 -PolicyStore ActiveStore -ErrorAction Stop
        $persistent = Get-NetIPInterface -InterfaceIndex $i -AddressFamily IPv4 -PolicyStore PersistentStore -ErrorAction Stop
    } catch { throw 'SNAPSHOT_INTERFACE_FAILED' }
    if ($null -eq $active -or $null -eq $persistent -or @($active).Count -ne 1 -or @($persistent).Count -ne 1) { throw 'BASELINE_INTERFACE_COUNT' }
    $addresses = @(Read-NetworkRows 'address' 'ActiveStore' | Where-Object InterfaceIndex -eq $i | ForEach-Object { Address-Record $_ })
    $savedAddressRecords = @(Read-NetworkRows 'address' 'PersistentStore' | Where-Object InterfaceIndex -eq $i | ForEach-Object { Address-Record $_ })
    $savedAddresses = @($savedAddressRecords | ForEach-Object { $_.ip })
    $routes = @(Read-NetworkRows 'route' 'ActiveStore' | Where-Object InterfaceIndex -eq $i | ForEach-Object { Route-Record $_ })
    $savedRoutes = @(Read-NetworkRows 'route' 'PersistentStore' | Where-Object InterfaceIndex -eq $i | ForEach-Object { Route-Record $_ })
    try { $dns = @((Get-DnsClientServerAddress -InterfaceIndex $i -AddressFamily IPv4 -ErrorAction Stop).ServerAddresses | Where-Object { $_ }) }
    catch { throw 'SNAPSHOT_DNS_FAILED' }
    return @{dhcp=(Network-Enum $active.Dhcp 'dhcp'); persistentDhcp=(Network-Enum $persistent.Dhcp 'dhcp'); addresses=$addresses; persistentAddresses=$savedAddresses; routes=$routes; persistentRouteCount=$savedRoutes.Count; dns=$dns; persistentAddressRecords=$savedAddressRecords; persistentRoutes=$savedRoutes}
}
# DHCP is an ActiveStore-only property (including its reboot-persistent mode).
# PersistentStore may return an interface row with no Dhcp value. Snapshot
# records that as an empty string, not Enabled/Disabled. Older journals may
# have a named value; keep checking it if present, never accept unknown values.
# This does not replace the independent saved address/route checks.
function Saved-DhcpCompatible($s,$expected) {
    return ($expected -in @('Enabled','Disabled') -and $s.persistentDhcp -is [string] -and $s.persistentDhcp -in @('', $expected))
}
function Check-Baseline($s,$model) {
    if ($s.dhcp -ne 'Enabled' -or !(Saved-DhcpCompatible $s 'Enabled')) { throw 'BASELINE_DHCP_MODE' }
    if (@($s.persistentAddresses).Count -ne 0) { throw 'BASELINE_SAVED_ADDRESS' }
    if ($s.persistentRouteCount -ne 0) { throw 'BASELINE_SAVED_ROUTE' }
    if (@($s.addresses | Where-Object { $_.origin -notin @('Dhcp','WellKnown') }).Count -ne 0) { throw 'BASELINE_ACTIVE_ADDRESS' }
    if (!(Dhcp-RoutesCompatible $s)) { throw 'BASELINE_ACTIVE_ROUTE' }
    $same = @($s.addresses | Where-Object ip -eq $ip)
    if ($same.Count -and !($model -in @('iptime-ax3000q','iptime-ax3000se') -and $ip -eq '192.168.1.100' -and
        $same.Count -eq 1 -and $same[0].origin -eq 'Dhcp' -and $same[0].state -eq 'Preferred' -and
        !$same[0].skip -and $same[0].prefix -eq 24)) { throw 'ADDRESS_IN_USE' }
}
# Static connections are never replaced: add only one ActiveStore address, and
# remove only that exact address on recovery. Preserve existing routing and DNS.
function Address-Keys($items) {
    @($items | Where-Object { $_ -and $_.origin -ne 'WellKnown' } | ForEach-Object { "$($_.ip)/$($_.prefix)|$($_.origin)|$($_.skip)" } | Sort-Object)
}
function Route-Keys($items) {
    @($items | Where-Object { $_ -and $_.protocol -ne 'Local' } | ForEach-Object { "$($_.destination)|$($_.nextHop)|$($_.protocol)|$($_.metric)" } | Sort-Object)
}
function Same-List($left,$right) {
    # Compare cardinality as well as each value; DNS ordering matters.
    if (@($left).Count -ne @($right).Count) { return $false }
    for ($k=0; $k -lt @($left).Count; $k++) { if ($left[$k] -cne $right[$k]) { return $false } }
    return $true
}
function Check-StaticBaseline($s) {
    if ($s.dhcp -ne 'Disabled' -or !(Saved-DhcpCompatible $s 'Disabled')) { throw 'BASELINE_DHCP_MODE' }
    if ($null -eq $s.persistentAddressRecords -or $null -eq $s.persistentRoutes -or $null -eq $s.dns) { throw 'BASELINE_STATIC_INCOMPLETE' }
    $manual = @($s.addresses | Where-Object { $_.origin -ne 'WellKnown' })
    if ($manual.Count -lt 1 -or @($manual | Where-Object { $_.origin -ne 'Manual' }).Count -ne 0 -or @($s.persistentAddressRecords | Where-Object { $_.origin -ne 'Manual' }).Count -ne 0) { throw 'BASELINE_ACTIVE_ADDRESS' }
    if (@($s.addresses | Where-Object ip -eq $ip).Count -ne 0 -or @($s.persistentAddresses | Where-Object { $_ -eq $ip }).Count -ne 0) { throw 'ADDRESS_IN_USE' }
    if (!(Same-List @(Address-Keys $s.addresses) @(Address-Keys $s.persistentAddressRecords))) { throw 'BASELINE_STATIC_ADDRESS' }
    # Ordinary static routes: default gateway(s) and OS-generated local routes.
    # VPN/custom host or network routes are not validated by this release.
    if (@(@($s.routes) + @($s.persistentRoutes) | Where-Object { $_ -and $_.protocol -ne 'Local' -and ($_.destination -ne '0.0.0.0/0' -or $_.protocol -ne 'NetMgmt') }).Count -ne 0) { throw 'BASELINE_STATIC_ROUTE' }
    if (!(Same-List @(Route-Keys $s.routes) @(Route-Keys $s.persistentRoutes))) { throw 'BASELINE_STATIC_ROUTE' }
}
function Static-Unchanged($s,$original) {
    return ($s.dhcp -eq 'Disabled' -and (Saved-DhcpCompatible $s 'Disabled') -and
        (Same-List @(Address-Keys @($s.addresses | Where-Object ip -ne $ip)) @(Address-Keys $original.addresses)) -and
        (Same-List @(Address-Keys $s.persistentAddressRecords) @(Address-Keys $original.persistentAddressRecords)) -and
        (Same-List @(Route-Keys $s.routes) @(Route-Keys $original.routes)) -and
        (Same-List @(Route-Keys $s.persistentRoutes) @(Route-Keys $original.persistentRoutes)) -and
        (Same-List @($s.dns) @($original.dns)))
}
function Add-TestAddress($i) {
    New-NetIPAddress -InterfaceIndex $i -AddressFamily IPv4 -IPAddress $ip -PrefixLength $prefix -SkipAsSource $true -PolicyStore ActiveStore -ErrorAction Stop | Out-Null
}
function Remove-TestAddress($i) {
    Remove-NetIPAddress -InterfaceIndex $i -AddressFamily IPv4 -IPAddress $ip -PrefixLength $prefix -PolicyStore ActiveStore -Confirm:$false -ErrorAction Stop
}
function Restore-Static($i,$original) {
    $s = Snapshot $i
    if (!(Static-Unchanged $s $original)) { throw 'CONFIG_CHANGED' }
    $temp = @($s.addresses | Where-Object ip -eq $ip)
    if ($temp.Count -gt 1 -or @($temp | Where-Object { $_.prefix -ne $prefix -or $_.origin -ne 'Manual' -or $_.skip -ne $true }).Count -ne 0) { throw 'CONFIG_CHANGED' }
    if ($temp.Count -eq 1) { Remove-TestAddress $i }
    $s = Snapshot $i
    if (!(Static-Unchanged $s $original) -or @($s.addresses | Where-Object ip -eq $ip).Count -ne 0) { throw 'RESTORE_VERIFY_FAILED' }
}
function Write-Journal($data) {
    # Flush before any network mutation; rename a complete file on the same volume.
    $tmp = "$journal.tmp"
    $bytes = [Text.UTF8Encoding]::new($false).GetBytes(($data | ConvertTo-Json -Depth 8 -Compress))
    $f = [IO.File]::Open($tmp, [IO.FileMode]::Create, [IO.FileAccess]::Write, [IO.FileShare]::None)
    try { $f.Write($bytes,0,$bytes.Length); $f.Flush($true) } finally { $f.Dispose() }
    [IO.File]::Move($tmp,$journal)
}
function Read-Journal {
    $j = Get-Content -LiteralPath $journal -Raw -Encoding UTF8 | ConvertFrom-Json
    # Legacy 0.1.1–0.1.4 journals used 192.168.1.2. Never accept an arbitrary address.
    if ($j.prefix -ne $prefix -or $j.ip -notin @('192.168.1.2','192.168.0.100','192.168.1.100')) { throw 'BAD_JOURNAL' }
    if ($j.ip -eq '192.168.0.100' -and $j.model -notin @('iptime-ax3000sm','iptime-ax3000se','iptime-ax3000q')) { throw 'BAD_JOURNAL' }
    if ($j.ip -eq '192.168.1.100' -and $j.model -notin @('iptime-ax3000sm','iptime-ax3000se','iptime-ax3000q')) { throw 'BAD_JOURNAL' }
    $script:ip = [string]$j.ip
    if ($j.schema -eq 1) { Check-Baseline $j.original $j.model }
    elseif ($j.schema -eq 2 -and $j.mode -eq 'static-alias') { Check-StaticBaseline $j.original }
    else { throw 'BAD_JOURNAL' }
    return $j
}
function Set-Address($i, $mode, $store) {
    $exe = Join-Path $env:SystemRoot 'System32\netsh.exe'
    $netshArgs = @('interface','ipv4','set','address',"name=$i","source=$mode")
    if ($mode -eq 'static') { $netshArgs += @("address=$ip",'mask=255.255.255.0','gateway=none') }
    $netshArgs += "store=$store"
    try { & $exe @netshArgs | Out-Null } catch { throw 'NETSH_FAILED' }
    if ($LASTEXITCODE -ne 0) { throw 'NETSH_FAILED' }
}
# Remove manual IPv4 addresses and the manual default gateway of one adapter only.
# Custom host/network routes are never deleted; the final check then fails instead.
function Clear-Manual($i) {
    foreach ($store in @('ActiveStore','PersistentStore')) {
        Read-NetworkRows 'address' $store | Where-Object { $_.InterfaceIndex -eq $i -and (Network-Enum $_.PrefixOrigin 'origin') -eq 'Manual' } |
            Remove-NetIPAddress -Confirm:$false -ErrorAction Stop
        Read-NetworkRows 'route' $store | Where-Object { $_.InterfaceIndex -eq $i } |
            Where-Object { $r = Route-Record $_; $r.destination -eq '0.0.0.0/0' -and $r.protocol -eq 'NetMgmt' -and !$r.leasedDefault } |
            Remove-NetRoute -Confirm:$false -ErrorAction Stop
    }
}
# Called only after a native confirmation. This becomes the PC's own setting, so
# there is no journal and nothing to restore. DNS servers are not changed.
function Use-Dhcp {
    Require-Admin
    if (Test-Path -LiteralPath $journal) { throw 'PENDING_RESTORE' }
    $a = Resolve-Adapter $env:SSHUB_GUID $env:SSHUB_MAC
    $i = [uint32]$a.ifIndex
    if ($i -ne [uint32]$env:SSHUB_INDEX -or [string]$a.Status -ne 'Up') { throw 'ADAPTER_CHANGED' }
    # No temporary address is involved, so a lease of that address is not a conflict.
    $script:ip = ''
    $s = Snapshot $i
    try {
        if ($s.dhcp -ne 'Enabled' -or !(Saved-DhcpCompatible $s 'Enabled')) { Set-Address $i 'dhcp' 'persistent' }
        Clear-Manual $i
    } catch { throw 'DHCP_FAILED' }
    # The setting must be verified. A lease may be absent, so only wait for it briefly.
    for ($n=0; $n -lt 20; $n++) {
        try { $s = Snapshot $i; Check-Baseline $s $env:SSHUB_MODEL; $ok = $true } catch { $ok = $false }
        if ($ok -and @($s.addresses | Where-Object { $_.origin -eq 'Dhcp' -and $_.state -eq 'Preferred' }).Count) { break }
        Start-Sleep -Milliseconds 500
    }
    if (!$ok) { throw 'DHCP_FAILED' }
}
function Restore {
    if (!(Test-Path -LiteralPath $journal)) { return }
    Require-Admin
    $j = Read-Journal
    $a = Resolve-Adapter $j.guid $j.mac
    $i = [uint32]$a.ifIndex
    if ($j.schema -eq 2) {
        Restore-Static $i $j.original
        Remove-Item -LiteralPath $journal -Force
        return
    }
    $s = Snapshot $i
    # Do not overwrite a user's later manual configuration or unrelated persistent settings.
    if (@($s.addresses | Where-Object { $_.origin -notin @('Dhcp','WellKnown') -and ($_.origin -ne 'Manual' -or $_.ip -ne $ip -or $_.prefix -ne $prefix) }).Count -ne 0 -or @($s.persistentAddresses | Where-Object { $_ -ne $ip }).Count -ne 0 -or $s.persistentRouteCount -ne 0 -or !(Dhcp-RoutesCompatible $s)) { throw 'CONFIG_CHANGED' }
    if (!(Saved-DhcpCompatible $s 'Enabled') -or @($s.persistentAddresses).Count -ne 0) {
        # A blank saved Dhcp value does not require repair. Only attempt a
        # persistent repair when the saved store actually contains our exact
        # test address. An active temporary address alone proves nothing about
        # a changed persistent store.
        if (@($s.persistentAddresses | Where-Object { $_ -eq $ip }).Count -ne 1) { throw 'CONFIG_CHANGED' }
        if ($null -eq $s.persistentAddressRecords -or @($s.persistentAddressRecords).Count -ne 1 -or
            @($s.persistentAddressRecords | Where-Object { $_.ip -eq $ip -and $_.prefix -eq $prefix -and $_.origin -eq 'Manual' }).Count -ne 1) { throw 'CONFIG_CHANGED' }
        Set-Address $i 'dhcp' 'persistent'
    }
    if ($s.dhcp -ne 'Enabled' -or @($s.addresses | Where-Object { $_.ip -eq $ip -and $_.origin -eq 'Manual' }).Count -ne 0) { Set-Address $i 'dhcp' 'active' }
    $s = Snapshot $i
    if ($s.dhcp -ne 'Enabled' -or !(Saved-DhcpCompatible $s 'Enabled') -or @($s.persistentAddresses).Count -ne 0 -or $s.persistentRouteCount -ne 0 -or @($s.addresses | Where-Object { $_.origin -notin @('Dhcp','WellKnown') }).Count -ne 0 -or !(Dhcp-RoutesCompatible $s)) { throw 'RESTORE_VERIFY_FAILED' }
    Remove-Item -LiteralPath $journal -Force
}
function Check-Overlap($i) {
    # Conservative: reject other interfaces with a route overlapping the test /24.
    foreach ($r in @(Read-NetworkRows 'route' 'ActiveStore' | Where-Object { $_.InterfaceIndex -ne $i -and $_.DestinationPrefix -ne '0.0.0.0/0' })) {
        $parts = $r.DestinationPrefix.Split('/')
        $bits = [Math]::Min([int]$parts[1],24)
        $left = [Net.IPAddress]::Parse($parts[0]).GetAddressBytes()
        $right = [Net.IPAddress]::Parse($ip).GetAddressBytes()
        $match = $true
        for ($b=0; $b -lt $bits; $b++) { $n=[int][Math]::Floor($b/8); $m=128 -shr ($b%8); if (($left[$n] -band $m) -ne ($right[$n] -band $m)) { $match=$false; break } }
        if ($match) { throw 'SUBNET_CONFLICT' }
    }
}
function Apply {
    Require-Admin
    if (Test-Path -LiteralPath $journal) { throw 'PENDING_RESTORE' }
    if ($env:SSHUB_MODEL -notin @('iptime-ax3000sm','iptime-ax3000se','iptime-ax3000q')) { throw 'BAD_MODEL' }
    $a = Resolve-Adapter $env:SSHUB_GUID $env:SSHUB_MAC
    $i = [uint32]$a.ifIndex
    if ($i -ne [uint32]$env:SSHUB_INDEX -or [string]$a.Status -ne 'Up') { throw 'ADAPTER_CHANGED' }
    $s = Snapshot $i
    $static = $s.dhcp -eq 'Disabled'
    if ($static) { Check-StaticBaseline $s } else { Check-Baseline $s $env:SSHUB_MODEL }
    $owners = @(Read-NetworkRows 'address' 'ActiveStore' | Where-Object { $_.IPAddress -eq $ip })
    # The controller requires .100. Only the selected NIC's own preferred
    # DHCP lease may transition to the same temporary ActiveStore address.
    if ($owners.Count -or @($s.addresses | Where-Object ip -eq $ip).Count) {
        $ownLease = !$static -and $ip -eq '192.168.1.100' -and $env:SSHUB_MODEL -in @('iptime-ax3000q','iptime-ax3000se') -and
            $owners.Count -eq 1 -and $owners[0].InterfaceIndex -eq $i -and
            (Network-Enum $owners[0].PrefixOrigin 'origin') -eq 'Dhcp' -and
            (Network-Enum $owners[0].AddressState 'state') -eq 'Preferred' -and
            !$owners[0].SkipAsSource -and $owners[0].PrefixLength -eq 24 -and
            @($s.addresses | Where-Object { $_.ip -eq $ip -and $_.origin -eq 'Dhcp' -and $_.state -eq 'Preferred' -and !$_.skip -and $_.prefix -eq 24 }).Count -eq 1
        if (!$ownLease) { throw 'ADDRESS_IN_USE' }
    }
    Check-Overlap $i
    $original = $s
    if ($static) {
        Write-Journal @{schema=2; model=$env:SSHUB_MODEL; mode='static-alias'; guid=(Guid-Of $a); mac=[string]$a.MacAddress; ip=$ip; prefix=$prefix; original=$s}
    } else {
        Write-Journal @{schema=1; model=$env:SSHUB_MODEL; guid=(Guid-Of $a); mac=[string]$a.MacAddress; ip=$ip; prefix=$prefix; original=$s}
    }
    try {
        if ($static) {
            try { Add-TestAddress $i } catch { throw 'ALIAS_APPLY_FAILED' }
            $ready = $false
            for ($n=0; $n -lt 20; $n++) {
                $s = Snapshot $i
                if (!(Static-Unchanged $s $original)) { throw 'CONFIG_CHANGED' }
                if (@($s.addresses | Where-Object { $_.ip -eq $ip -and $_.prefix -eq $prefix -and $_.origin -eq 'Manual' -and $_.skip -eq $true -and $_.state -eq 'Preferred' }).Count -eq 1) { $ready=$true; break }
                Start-Sleep -Milliseconds 500
            }
            if (!$ready) { throw 'APPLY_VERIFY_FAILED' }
            return
        }
        Set-Address $i 'static' 'active'
        $ready = $false
        for ($n=0; $n -lt 20; $n++) {
            $s = Snapshot $i
            if (!(Saved-DhcpCompatible $s 'Enabled') -or @($s.persistentAddresses).Count -ne 0 -or $s.persistentRouteCount -ne 0) { throw 'PERSISTENT_CHANGED' }
            if ($s.dhcp -eq 'Disabled' -and @($s.addresses | Where-Object { $_.origin -notin @('WellKnown') }).Count -eq 1 -and @($s.addresses | Where-Object { $_.ip -eq $ip -and $_.prefix -eq $prefix -and $_.origin -eq 'Manual' -and $_.state -eq 'Preferred' }).Count -eq 1 -and @($s.routes | Where-Object destination -eq '0.0.0.0/0').Count -eq 0 -and @($s.routes | Where-Object { $_.protocol -ne 'Local' }).Count -eq 0) { $ready=$true; break }
            Start-Sleep -Milliseconds 500
        }
        if (!$ready) { throw 'APPLY_VERIFY_FAILED' }
    } catch {
        $cause = [string]$_.Exception.Message
        $script:applyFailure = if ($cause -in @('NETSH_FAILED','APPLY_VERIFY_FAILED','PERSISTENT_CHANGED','CONFIG_CHANGED','SNAPSHOT_FAILED','SNAPSHOT_INTERFACE_FAILED','SNAPSHOT_ADDRESS_FAILED','SNAPSHOT_ROUTE_FAILED','SNAPSHOT_DNS_FAILED','ALIAS_APPLY_FAILED')) { $cause } else { 'NETWORK_OPERATION_FAILED' }
        try { Restore } catch { throw 'ROLLBACK_FAILED' }
        throw 'APPLY_ROLLED_BACK'
    }
}
function Get-PeerMac($i) {
    # Windows IPv4 ARP resolution with the selected source address. No TFTP WRQ/RRQ
    # is sent during discovery. Invalidate only the selected dynamic neighbor
    # before SendARP, and never remove a configured permanent entry.
    $prior = @(Get-NetNeighbor -InterfaceIndex $i -AddressFamily IPv4 -IPAddress $peerIp -ErrorAction SilentlyContinue)
    if ($prior.Count -gt 1 -or @($prior | Where-Object State -eq 'Permanent').Count -ne 0) { throw 'CONFIG_CHANGED' }
    if ($prior.Count -eq 1) { Remove-NetNeighbor -InputObject $prior[0] -Confirm:$false -ErrorAction Stop }
    # Require Reachable on the selected interface as well; still only a candidate.
    if (!('SshubArp' -as [type])) {
        Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class SshubArp {
    [DllImport("iphlpapi.dll", ExactSpelling=true)]
    public static extern uint SendARP(uint dest, uint src, [Out] byte[] mac, ref uint len);
}
'@
    }
    $dest = [BitConverter]::ToUInt32(([Net.IPAddress]::Parse($peerIp)).GetAddressBytes(),0)
    $src = [BitConverter]::ToUInt32(([Net.IPAddress]::Parse($ip)).GetAddressBytes(),0)
    $buf = New-Object byte[] 6; [uint32]$len = 6
    if ([SshubArp]::SendARP($dest,$src,$buf,[ref]$len) -ne 0 -or $len -ne 6) { return $null }
    return (($buf | ForEach-Object { $_.ToString('X2') }) -join '-')
}
function Pending-Adapter {
    Require-Admin
    if (!(Test-Path -LiteralPath $journal)) { throw 'PENDING_REQUIRED' }
    $expectedIp = $ip
    $j = Read-Journal
    if ($j.ip -ne $expectedIp -or $j.model -ne $env:SSHUB_MODEL -or $j.guid -ne $env:SSHUB_GUID -or $j.mac -ne $env:SSHUB_MAC) { throw 'CONFIG_CHANGED' }
    $a = Resolve-Adapter $j.guid $j.mac
    $i = [uint32]$a.ifIndex
    if ($i -ne [uint32]$env:SSHUB_INDEX -or [string]$a.Status -ne 'Up') { throw 'ADAPTER_CHANGED' }
    $s = Snapshot $i
    if (@($s.addresses | Where-Object { $_.ip -eq $ip -and $_.prefix -eq $prefix -and $_.origin -eq 'Manual' -and $_.state -eq 'Preferred' }).Count -ne 1) { throw 'CONFIG_CHANGED' }
    if ($j.schema -eq 2) {
        if (!(Static-Unchanged $s $j.original) -or @($s.addresses | Where-Object { $_.ip -eq $ip -and $_.skip -eq $true }).Count -ne 1) { throw 'CONFIG_CHANGED' }
    } elseif ($s.dhcp -ne 'Disabled' -or !(Saved-DhcpCompatible $s 'Enabled') -or @($s.persistentAddresses).Count -ne 0 -or $s.persistentRouteCount -ne 0 -or @($s.addresses | Where-Object { $_.origin -notin @('WellKnown') }).Count -ne 1 -or @($s.routes | Where-Object { $_.protocol -ne 'Local' }).Count -ne 0) { throw 'CONFIG_CHANGED' }
    Check-Overlap $i
    # Reject custom more-specific routes even on the selected interface.
    if (@($s.routes | Where-Object { $_.destination -eq ($peerIp -replace '\.1$','.0/24') -and $_.nextHop -eq '0.0.0.0' -and $_.protocol -eq 'Local' }).Count -ne 1) { throw 'CONFIG_CHANGED' }
    return $i
}
function Wait-Peer($i,$mac) {
    # SendARP can finish before the neighbor table reflects its result.
    for ($attempt=0; $attempt -lt 6; $attempt++) {
        if ($attempt) { Start-Sleep -Milliseconds 150 }
        $n = @(Get-NetNeighbor -InterfaceIndex $i -AddressFamily IPv4 -IPAddress $peerIp -ErrorAction SilentlyContinue)
        if ($n.Count -gt 1) { return $false }
        if (!$n.Count) { continue }
        $ll = ([string]$n[0].LinkLayerAddress).Replace(':','-')
        if ($ll -and $ll -ne '00-00-00-00-00-00' -and $ll -ne $mac) { return $false }
        if ($n[0].State -eq 'Reachable' -and $ll -eq $mac) { break }
    }
    if ($attempt -ge 6) { return $false }
    return $true
}
function Probe {
    $i = Pending-Adapter
    $mac = Get-PeerMac $i
    if (!$mac) { return $null }
    if ($mac -notmatch '^([0-9A-F]{2}-){5}[0-9A-F]{2}$' -or $mac -eq '00-00-00-00-00-00' -or $mac -eq $env:SSHUB_MAC -or ([Convert]::ToInt32($mac.Substring(0,2),16) -band 1)) { throw 'BAD_PEER' }
    if (Wait-Peer $i $mac) { return $mac }
    return $null
}
# Read-only check after network restoration. No DHCP renewal, new aliases or route changes.
function Boot-Candidate([bool]$stock = $false) {
    Require-Admin
    if (Test-Path -LiteralPath $journal) { throw 'PENDING_RESTORE' }
    $a = Resolve-Adapter $env:SSHUB_GUID $env:SSHUB_MAC
    $i = [uint32]$a.ifIndex
    if ($i -ne [uint32]$env:SSHUB_INDEX -or [string]$a.Status -ne 'Up') { throw 'ADAPTER_CHANGED' }
    $subnet = if ($stock) { '192.168.0' } else { '192.168.1' }
    $script:peerIp = "$subnet.1"
    # Check-Overlap uses the current /24. Never probe through another interface.
    $script:ip = "$subnet.2"
    Check-Overlap $i
    # A read-only route check needs only the currently active IPv4 addresses.
    $script:bootIssue = 'BOOT_ADDRESS'
    $active = @(Read-NetworkRows 'address' 'ActiveStore' | Where-Object { $_.InterfaceIndex -eq $i } | ForEach-Object { Address-Record $_ } |
        Where-Object { $_.prefix -eq 24 -and $_.state -eq 'Preferred' -and !$_.skip -and $_.ip.StartsWith("$subnet.") -and $_.ip -notin @("$subnet.0","$subnet.1","$subnet.255") })
    if (!$active.Count) { return $null }
    $script:bootIssue = 'BOOT_ROUTE'
    try { $found = @(Find-NetRoute -RemoteIPAddress $peerIp -ErrorAction Stop) } catch { return $null }
    $source = @($found | Where-Object { $_.IPAddress })
    $route = @($found | Where-Object { $_.DestinationPrefix })
    if ($source.Count -ne 1 -or $route.Count -ne 1 -or $source[0].InterfaceIndex -ne $i -or $route[0].InterfaceIndex -ne $i -or
        $route[0].DestinationPrefix -ne "$subnet.0/24" -or $route[0].NextHop -ne '0.0.0.0' -or (Network-Enum $route[0].Protocol 'protocol') -ne 'Local') { return $null }
    $src = [string]$source[0].IPAddress
    if (@($active | Where-Object { $_.ip -eq $src }).Count -ne 1) { return $null }
    $script:ip = $src
    $script:bootIssue = 'BOOT_ARP'
    $mac = Get-PeerMac $i
    if (!$mac -or $mac -notmatch '^([0-9A-F]{2}-){5}[0-9A-F]{2}$' -or $mac -eq $env:SSHUB_MAC) { return $null }
    $script:bootIssue = 'BOOT_NEIGHBOR'
    if (!(Wait-Peer $i $mac)) { return $null }
    $script:bootIssue = $null
    $script:bootSource = $src
    return $mac
}
try {
    [IO.Directory]::CreateDirectory($dir) | Out-Null
    $lock = [IO.File]::Open((Join-Path $dir 'network-operation.lock'),[IO.FileMode]::OpenOrCreate,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None)
    switch ($env:SSHUB_OPERATION) {
        'status' { }
        'apply' { Apply }
        'restore' { Restore }
        'use_dhcp' { Use-Dhcp }
        'probe' { $peerMac = Probe }
        'boot' { $peerMac = Boot-Candidate }
        'q_check' {
            if ($env:SSHUB_MODEL -notin @('iptime-ax3000q','iptime-ax3000se')) { throw 'BAD_MODEL' }
            $peerMac = Boot-Candidate
            if (!$peerMac) { throw $script:bootIssue }
        }
        'stock_boot' { if ($env:SSHUB_MODEL -notin @('iptime-ax3000sm','iptime-ax3000se','iptime-ax3000q')) { throw 'BAD_MODEL' }; $peerMac = Boot-Candidate $true }
        'stock_handoff' {
            if ($env:SSHUB_MODEL -notin @('iptime-ax3000sm','iptime-ax3000se','iptime-ax3000q')) { throw 'BAD_MODEL' }
            # Keep only the exact existing recovery transaction. No network write,
            # no peer requirement while the new firmware is starting.
            Pending-Adapter | Out-Null
        }
        'stock_pending' {
            if ($env:SSHUB_MODEL -notin @('iptime-ax3000sm','iptime-ax3000se','iptime-ax3000q')) { throw 'BAD_MODEL' }
            $peerMac = Probe
            if ($peerMac) { $bootSource = $ip }
        }
        'failsafe_apply' {
            if ($env:SSHUB_MODEL -notin @('iptime-ax3000sm','iptime-ax3000se','iptime-ax3000q')) { throw 'BAD_MODEL' }
            $ip = '192.168.1.100'; $peerIp = '192.168.1.1'; Apply
        }
        { $_ -in @('failsafe_probe','failsafe_verify') } {
            if ($env:SSHUB_MODEL -notin @('iptime-ax3000sm','iptime-ax3000se','iptime-ax3000q')) { throw 'BAD_MODEL' }
            $ip = '192.168.1.100'; $peerIp = '192.168.1.1'; $peerMac = Probe
            if ($peerMac) { $bootSource = $ip }
        }
        default { throw 'BAD_OPERATION' }
    }
    @{pending=(Test-Path -LiteralPath $journal); elevated=(Admin); supported=$true; peerMac=$peerMac; bootSource=$bootSource} | ConvertTo-Json -Compress
} catch {
    # Only fixed codes cross IPC; do not expose paths, addresses, or PowerShell internals.
    $code = $_.Exception.Message
    if ($code -notmatch '^[A-Z_]+$') { $code='NETWORK_OPERATION_FAILED' }
    @{error=$code; cause=$script:applyFailure} | ConvertTo-Json -Compress
} finally { if ($null -ne $lock) { $lock.Dispose() } }
