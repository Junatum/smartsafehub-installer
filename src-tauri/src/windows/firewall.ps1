# Fixed TFTP-only worker. No renderer-controlled rule name or executable text.
$ErrorActionPreference = 'Stop'
$group = 'SmartSafeHub Installer TFTP v1'
$marker = 'SmartSafeHub Installer temporary TFTP receive rule v1'
function Owned-TftpRule($r) {
    return ($r.Name -cmatch '^SmartSafeHub-TFTP-v1-[0-9a-f]{32}$' -and $r.Group -ceq $group -and $r.Description -ceq $marker)
}
function Clear-TftpRules {
    # Enumerate the local store, not GPO or the effective policy. Never remove
    # a rule by display name, wildcard, program path, or group alone.
    $owned = @(Get-NetFirewallRule -PolicyStore PersistentStore -ErrorAction Stop | Where-Object { Owned-TftpRule $_ })
    foreach ($r in $owned) { Remove-NetFirewallRule -InputObject $r -ErrorAction Stop }
    if (@(Get-NetFirewallRule -PolicyStore PersistentStore -ErrorAction Stop | Where-Object { Owned-TftpRule $_ }).Count -ne 0) { throw 'FIREWALL_CLEANUP' }
}
function Open-TftpRule($name,$program,$alias,[uint16]$port) {
    if ($name -cnotmatch '^SmartSafeHub-TFTP-v1-[0-9a-f]{32}$' -or $port -eq 0 -or !$alias -or $alias -match '[*?\[\]]' -or ![IO.Path]::IsPathRooted($program) -or ![IO.File]::Exists($program)) { throw 'FIREWALL_SCOPE' }
    New-NetFirewallRule -Name $name -DisplayName 'SmartSafeHub temporary TFTP receive' -Group $group -Description $marker `
        -PolicyStore PersistentStore -Enabled True -Direction Inbound -Action Allow -Program $program `
        -Protocol UDP -LocalPort $port -LocalAddress '192.168.0.100' -RemoteAddress '192.168.0.1' `
        -InterfaceAlias $alias -Profile Any -EdgeTraversalPolicy Block -ErrorAction Stop | Out-Null
    $effective = @(Get-NetFirewallRule -PolicyStore ActiveStore -Name $name -ErrorAction Stop)
    if ($effective.Count -ne 1 -or !(Owned-TftpRule $effective[0]) -or [string]$effective[0].Enabled -ne 'True' -or [string]$effective[0].Action -ne 'Allow' -or [string]$effective[0].Direction -ne 'Inbound') { throw 'FIREWALL_POLICY' }
}
function Run-TftpFirewall {
    $mutex = $null; $held = $false; $ok = $false
    try {
        # A child owns the machine-wide mutex until it has removed the rule.
        # If the GUI is killed, its stdin pipe closes and finally still runs.
        $mutex = [Threading.Mutex]::new($false,'Global\SmartSafeHub-Installer-TFTP-v1')
        try { $held = $mutex.WaitOne(5000) } catch [Threading.AbandonedMutexException] { $held = $true }
        if (!$held) { throw 'FIREWALL_BUSY' }
        Clear-TftpRules
        if ($env:SSHUB_FW_MODE -eq 'open') {
            $adapter = @(Physical | Where-Object { $_.ifIndex -eq [uint32]$env:SSHUB_FW_INDEX -and $_.InterfaceGuid -eq $env:SSHUB_FW_GUID -and $_.MacAddress -eq $env:SSHUB_FW_MAC -and $_.Status -eq 'Up' })
            if ($adapter.Count -ne 1) { throw 'FIREWALL_ADAPTER' }
            $name = 'SmartSafeHub-TFTP-v1-' + [guid]::NewGuid().ToString('N')
            Open-TftpRule $name $env:SSHUB_FW_PROGRAM $adapter[0].Name ([uint16]$env:SSHUB_FW_PORT)
            [Console]::Out.WriteLine('READY'); [Console]::Out.Flush()
            # No commands accepted over stdin. Only lifetime of the parent pipe.
            while ([Console]::In.Read() -ne -1) { }
        } elseif ($env:SSHUB_FW_MODE -ne 'cleanup') { throw 'FIREWALL_MODE' }
        $ok = $true
    } catch { $ok = $false }
    finally {
        if ($held) {
            try { Clear-TftpRules } catch { $ok = $false }
            $mutex.ReleaseMutex()
        }
        if ($null -ne $mutex) { $mutex.Dispose() }
    }
    if ($ok) { [Console]::Out.WriteLine('CLEAN'); [Console]::Out.Flush(); exit 0 }
    [Console]::Out.WriteLine('FAILED'); [Console]::Out.Flush(); exit 1
}
Run-TftpFirewall
