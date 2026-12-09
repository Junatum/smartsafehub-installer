# Shared read-only adapter inventory for discovery, link polling and network
# transactions. Read numeric CIM properties, not localized display strings.
function Adapter-Value($a, $name) {
    if ($a -is [Microsoft.Management.Infrastructure.CimInstance]) {
        $p = $a.CimInstanceProperties[$name]
        if ($null -ne $p) { return $p.Value }
    }
    $p = $a.PSObject.Properties[$name]
    if ($null -ne $p) { return $p.Value }
    return $null
}
function Wired-Adapter($a) {
    $type = Adapter-Value $a 'InterfaceType'
    if ($null -eq $type) { $type = Adapter-Value $a 'ifType' }
    $medium = Adapter-Value $a 'NdisPhysicalMedium'
    # Unspecified is common on older Ethernet drivers. Explicit wireless,
    # Bluetooth and other non-Ethernet media must never be accepted.
    if ($null -ne $medium -and $medium -notin @(0,14)) { return }
    if ($type -ne 6 -and !($null -eq $type -and $medium -eq 14)) { return }
    if ((Adapter-Value $a 'Virtual') -eq $true -or (Adapter-Value $a 'Hidden') -eq $true) { return }
    $hardware = Adapter-Value $a 'HardwareInterface'
    if ($hardware -ne $true) {
        # Some USB drivers omit/misreport the hardware flag. Accept only an
        # explicit non-virtual USB PnP device with a physical connector.
        if ((Adapter-Value $a 'Virtual') -ne $false -or
            (Adapter-Value $a 'ConnectorPresent') -ne $true -or
            [string](Adapter-Value $a 'PnPDeviceID') -notmatch '^USB\\VID_[0-9A-F]{4}&PID_[0-9A-F]{4}(?:&[^\\]+)?\\.+$') { return }
    }
    $index = Adapter-Value $a 'InterfaceIndex'
    if ($null -eq $index) { $index = Adapter-Value $a 'ifIndex' }
    $guid = [guid]::Empty
    if (!$index -or ![guid]::TryParse([string]$a.InterfaceGuid,[ref]$guid) -or $guid -eq [guid]::Empty) { return }
    $mac = ([string]$a.MacAddress).Replace(':','-').ToUpperInvariant()
    if ($mac -notmatch '^([0-9A-F]{2}-){5}[0-9A-F]{2}$' -or $mac -eq '00-00-00-00-00-00' -or ([Convert]::ToInt32($mac.Substring(0,2),16) -band 1)) { return }
    $oper = Adapter-Value $a 'InterfaceOperationalStatus'
    $admin = Adapter-Value $a 'InterfaceAdminStatus'
    $media = Adapter-Value $a 'MediaConnectState'
    $up = if ($null -ne $oper) { $oper -eq 1 } else { [string]$a.Status -eq 'Up' }
    if (($null -ne $admin -and $admin -ne 1) -or $media -eq 2) { $up = $false }
    $status = if ($up) { 'Up' } else { 'Down' }
    $name = [string]$a.Name
    if (!$name) { $name = [string]$a.InterfaceDescription }
    [pscustomobject]@{ifIndex=[uint32]$index; Name=$name; InterfaceDescription=[string]$a.InterfaceDescription; Status=$status; MacAddress=$mac; InterfaceGuid=$guid.ToString('D')}
}
function Physical {
    # Do not prefilter with -Physical: the driver may omit HardwareInterface.
    @(Get-NetAdapter -ErrorAction Stop | ForEach-Object { Wired-Adapter $_ })
}
function Adapter-Json {
    $items = @(Physical | ForEach-Object { [pscustomobject]@{index=$_.ifIndex; name=$_.Name; description=$_.InterfaceDescription; status=$_.Status; mac=$_.MacAddress; guid=$_.InterfaceGuid} })
    ConvertTo-Json -InputObject $items -Compress
}
