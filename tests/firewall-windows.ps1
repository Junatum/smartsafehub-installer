# Mock only: parse production functions without running the worker entrypoint.
$ErrorActionPreference = 'Stop'
$tokens=$null; $errors=$null
$ast=[System.Management.Automation.Language.Parser]::ParseFile((Join-Path $PSScriptRoot '../src-tauri/src/windows/firewall.ps1'),[ref]$tokens,[ref]$errors)
if ($errors.Count) {throw ($errors | Out-String)}
foreach ($fn in $ast.FindAll({param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst]},$false)) {
    . ([scriptblock]::Create(($fn.Extent.Text -replace '^function\s+', 'function script:')))
}
$group='SmartSafeHub Installer TFTP v1'; $marker='SmartSafeHub Installer temporary TFTP receive rule v1'
function Assert($ok,$message) {if (!$ok) {throw "Assertion failed: $message"}}
function Rule($name,$g,$description) {[pscustomobject]@{Name=$name;Group=$g;Description=$description;Enabled='True';Direction='Inbound';Action='Allow'}}
$owned='SmartSafeHub-TFTP-v1-'+('a'*32)
$script:rows=@((Rule $owned $group $marker),(Rule 'user-rule' $group $marker),(Rule ('SmartSafeHub-TFTP-v1-'+('b'*32)) 'other' $marker),(Rule ('SmartSafeHub-TFTP-v1-'+('c'*32)) $group 'other'))
$script:created=$null; $script:removed=@(); $script:failRemove=$false; $script:inactive=$false
function script:Fixture-GetRule { [CmdletBinding()]param($PolicyStore,$Name)
    if ($PolicyStore -eq 'ActiveStore') {if (!$script:inactive) {Rule $Name $group $marker};return}
    if ($PolicyStore -ne 'PersistentStore') {throw 'unexpected store'}
    $script:rows
}
function script:Fixture-NewRule { [CmdletBinding()]param($Name,$DisplayName,$Group,$Description,$PolicyStore,$Enabled,$Direction,$Action,$Program,$Protocol,$LocalPort,$LocalAddress,$RemoteAddress,$InterfaceAlias,$Profile,$EdgeTraversalPolicy)
    $script:created=@{};foreach ($k in $PSBoundParameters.Keys) {$script:created[$k]=$PSBoundParameters[$k]}
    $script:rows+=@(Rule $Name $Group $Description)
}
function script:Fixture-RemoveRule { [CmdletBinding()]param($InputObject)
    if ($script:failRemove){throw 'mock remove failed'}
    $script:removed+=$InputObject.Name
    $script:rows=@($script:rows | Where-Object Name -ne $InputObject.Name)
}
Set-Alias Get-NetFirewallRule Fixture-GetRule -Scope Script
Set-Alias New-NetFirewallRule Fixture-NewRule -Scope Script
Set-Alias Remove-NetFirewallRule Fixture-RemoveRule -Scope Script
foreach ($n in @('Get','New','Remove')) {Assert ((Get-Command "$n-NetFirewallRule").CommandType -eq 'Alias') 'mock is isolated'}
Clear-TftpRules
Assert ($script:rows.Count -eq 3 -and $script:removed.Count -eq 1 -and $script:removed[0] -eq $owned) 'only owned rule removed'
Clear-TftpRules
Assert ($script:removed.Count -eq 1) 'idempotent cleanup'
$name='SmartSafeHub-TFTP-v1-'+('d'*32)
$program=(Get-Process -Id $PID).Path
Open-TftpRule $name $program 'Ethernet 2' 49152
$r=$script:created
Assert ($r.Program -eq $program -and $r.Protocol -eq 'UDP' -and $r.LocalPort -eq 49152 -and $r.LocalAddress -eq '192.168.0.100' -and $r.RemoteAddress -eq '192.168.0.1' -and $r.InterfaceAlias -eq 'Ethernet 2' -and $r.EdgeTraversalPolicy -eq 'Block' -and $r.Direction -eq 'Inbound' -and $r.Action -eq 'Allow' -and $r.PolicyStore -eq 'PersistentStore') 'exact rule scope'
$script:failRemove=$true
try {Clear-TftpRules;throw 'expected failure'} catch {Assert ($_.Exception.Message -eq 'mock remove failed') 'cleanup failure visible'}
$script:failRemove=$false;Clear-TftpRules
Assert ($script:rows.Count -eq 3) 'cleanup preserves unrelated rules after retry'
try {Open-TftpRule $name $program '*' 49152;throw 'expected failure'} catch {Assert ($_.Exception.Message -eq 'FIREWALL_SCOPE') 'wildcard alias rejected'}
$script:inactive=$true
try {Open-TftpRule $name $program 'Ethernet 2' 49152;throw 'expected failure'} catch {Assert ($_.Exception.Message -eq 'FIREWALL_POLICY') 'missing effective rule fails closed'}
Clear-TftpRules
Assert ($script:rows.Count -eq 3) 'partial creation cleaned'
Write-Output 'PASS: temporary TFTP rule scope, policy and cleanup (mock only)'
