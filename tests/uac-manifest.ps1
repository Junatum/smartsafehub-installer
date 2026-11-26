# Inspect the built PE manifest, without launching or elevating the executable.
param([Parameter(Mandatory=$true)][string]$Executable)
$ErrorActionPreference = 'Stop'
$sdk = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits\10\bin'
$mt = Get-ChildItem -LiteralPath $sdk -Filter mt.exe -Recurse | Where-Object { $_.Directory.Name -eq 'x64' } | Sort-Object FullName -Descending | Select-Object -First 1
if (!$mt) { throw 'Windows SDK mt.exe not found' }
$exe = (Resolve-Path -LiteralPath $Executable).Path
$out = Join-Path ([IO.Path]::GetTempPath()) ("installer-manifest-" + [guid]::NewGuid().ToString('D') + '.xml')
try {
    & $mt.FullName '-nologo' "-inputresource:$exe;#1" "-out:$out"
    if ($LASTEXITCODE -ne 0) { throw 'Manifest extraction failed' }
    [xml]$xml = Get-Content -LiteralPath $out -Raw
    $nodes = $xml.SelectNodes("//*[local-name()='requestedExecutionLevel']")
    if ($nodes.Count -ne 1 -or $nodes[0].level -ne 'requireAdministrator' -or $nodes[0].uiAccess -ne 'false') { throw 'Unexpected release UAC manifest' }
    Write-Output 'Release EXE UAC manifest verified.'
} finally { if (Test-Path -LiteralPath $out) { Remove-Item -LiteralPath $out -Force } }
