param(
    [switch]$PublicUpload
)

$ErrorActionPreference = "Stop"

$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

# Git's default line output quotes non-ASCII paths and escapes their bytes.
# Read NUL-separated UTF-8 directly, independent of the Windows console code page.
function Get-AuditPaths([string]$Selection) {
    $proc = New-Object Diagnostics.Process
    $proc.StartInfo.FileName = 'git'
    $proc.StartInfo.Arguments = "ls-files -z $Selection --exclude-standard"
    $proc.StartInfo.WorkingDirectory = $RepoRoot
    $proc.StartInfo.UseShellExecute = $false
    $proc.StartInfo.RedirectStandardOutput = $true
    $proc.StartInfo.StandardOutputEncoding = [Text.Encoding]::UTF8
    try {
        [void]$proc.Start()
        $paths = $proc.StandardOutput.ReadToEnd()
        $proc.WaitForExit()
        if ($proc.ExitCode -ne 0) { throw 'Cannot enumerate Git paths for the public source audit.' }
        return $paths.Split([char]0, [StringSplitOptions]::RemoveEmptyEntries)
    } finally { $proc.Dispose() }
}

$untrackedFiles = @(Get-AuditPaths '--others')
$candidateFiles = @(Get-AuditPaths '--cached') + $untrackedFiles
$pathPatterns = @(
    '(^|/)dist/',
    '(^|/)native/(win/x64|mac)/',
    '(^|/)vendor/ffmpeg/',
    '(^|/)延时录制_Recordings/',
    '(^|/)步骤图_Steps/',
    '(^|/)Record_[0-9]{8}_[0-9]{6}(_[0-9]{2})?/',
    '(^|/)uxp/(win|mac)/.*\.uxpaddon$',
    '(^|/)uxp-hybrid-plugin-sdk',
    '(^|/)adobe_photoshop_sdk',
    '(^|/)Photoshop SDK',
    '\.(ccx|zxp|psd|psb|psdc|mp4|mov|avi|dll|exe|zip)$',
    '(^|/)ok-record-mac-diagnostics-[^/]+\.tar\.gz$',
    '\.(ccx|zip)\.sha256$'
)

if ($PublicUpload) {
    $pathPatterns += @(
        '^AGENTS\.md$',
        '^PLAN\.md$',
        '^Checklist\.md$',
        '^docs/README\.md$',
        '^docs/zh-CN/README\.md$',
        '^docs/mac-build\.md$',
        '^docs/zh-CN/mac-build\.md$'
    )
}

$violations = @()
foreach ($file in $candidateFiles) {
    $normalized = $file -replace '\\', '/'
    foreach ($pattern in $pathPatterns) {
        if ($normalized -match $pattern) {
            $violations += $file
            break
        }
    }
}

if ($violations.Count -gt 0) {
    Write-Error ("Open-source-blocked files are tracked or unignored:`n" + ($violations | Sort-Object -Unique | ForEach-Object { "  $_" }) -join "`n")
}

$secretPatterns = @(
    'BEGIN (RSA|DSA|EC|OPENSSH|PGP) PRIVATE KEY',
    '\bapi[_-]?key[[:space:]]*[:=][[:space:]]*[^[:space:]]+',
    '\baccess[_-]?token[[:space:]]*[:=][[:space:]]*[^[:space:]]+',
    '\bpassword[[:space:]]*[:=][[:space:]]*[^[:space:]]+'
)

function Find-AuditText([string]$Pattern, [switch]$IgnoreCase) {
    $options = @('-n', '-I', '-E')
    if ($IgnoreCase) { $options += '-i' }
    & git grep @options -e $Pattern -- . 2>$null
    if ($LASTEXITCODE -notin 0, 1) { throw "Unable to scan tracked source files." }
    if ($untrackedFiles.Count -gt 0) {
        & git grep --no-index @options -e $Pattern -- @untrackedFiles 2>$null
        if ($LASTEXITCODE -notin 0, 1) { throw "Unable to scan untracked source files." }
    }
}

foreach ($pattern in $secretPatterns) {
    $matches = @(Find-AuditText $pattern -IgnoreCase)
    if ($matches.Count -gt 0) {
        Write-Error ("Potential secret pattern found:`n$matches")
    }
}

$localPathMatches = @(Find-AuditText 'C:\\Users\\|E:\\\\|/Users/[^/ ]+')
if ($localPathMatches.Count -gt 0) {
    $localPathMatches = $localPathMatches | Where-Object { $_ -notlike 'tools/open-source-audit.ps1:*' }
}
if ($localPathMatches) {
    Write-Host "Open-source audit warning: local absolute paths are present. Review whether they are examples/evidence only:"
    $localPathMatches | ForEach-Object { Write-Host $_ }
}

$modeLabel = if ($PublicUpload) { "public upload" } else { "local source" }
Write-Host "Open-source audit passed for ${modeLabel}: no tracked or unignored release binaries, SDK folders, capture/export media, PSD/PSB files, zip packages, or obvious secret assignments were found."
exit 0
