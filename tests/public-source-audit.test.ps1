$ErrorActionPreference = 'Stop'
$base = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\','/')
$root = Join-Path $base ('okr-audit-' + [guid]::NewGuid().ToString('N').Substring(0,12))
$tools = Join-Path $root 'tools'
New-Item -ItemType Directory -Path $tools | Out-Null
$script = Join-Path $tools 'open-source-audit.ps1'
Copy-Item -LiteralPath (Join-Path $PSScriptRoot '..\tools\open-source-audit.ps1') -Destination $script
function Test-AuditResult([bool]$Blocked) {
    $rejected = $false
    Push-Location $root
    try {
        & $script -PublicUpload
    } catch {
        if ($_.Exception.Message -notmatch 'Open-source-blocked') { throw }
        $rejected = $true
    } finally { Pop-Location }
    if ($rejected -ne $Blocked) { throw "Expected audit rejection: $Blocked" }
}
try {
    & git init --quiet $root
    if ($LASTEXITCODE -ne 0) { throw 'Cannot initialize audit fixture' }
    [IO.File]::WriteAllText((Join-Path $root '说明.md'), 'guide')
    Test-AuditResult $false
    $psd = Join-Path $root '测试稿.psd'
    [IO.File]::WriteAllText($psd, 'fixture')
    Test-AuditResult $true
    Remove-Item -LiteralPath $psd
    $diagnostics = Join-Path $root 'ok-record-mac-diagnostics-20261201_183000.tar.gz'
    [IO.File]::WriteAllText($diagnostics, 'fixture')
    Test-AuditResult $true
    Remove-Item -LiteralPath $diagnostics
    $recording = Join-Path $root '延时录制_Recordings'
    New-Item -ItemType Directory -Path $recording | Out-Null
    [IO.File]::WriteAllText((Join-Path $recording 'frame_000001.jpg'), 'fixture')
    Test-AuditResult $true
    Write-Host 'PASS: public audit accepts Chinese source names and rejects artwork, recordings and diagnostics'
} finally {
    $resolved = (Resolve-Path -LiteralPath $root).Path
    if ((Split-Path -Parent $resolved) -eq $base -and (Split-Path -Leaf $resolved) -match '^okr-audit-[0-9a-f]{12}$') {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}

exit 0
