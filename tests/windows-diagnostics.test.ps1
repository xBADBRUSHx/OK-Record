$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSScriptRoot '..\tools\windows-diagnostics\Diagnostics.psm1') -Force -DisableNameChecking
Add-Type -AssemblyName System.IO.Compression.FileSystem
$base = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\','/')
$testRoot = Join-Path $base ('okr-diag-' + [Guid]::NewGuid().ToString('N').Substring(0,12))
[void](New-Item -ItemType Directory -Path $testRoot -Force)
$testRoot = (Resolve-Path -LiteralPath $testRoot).Path
Write-Host "Temporary diagnostic fixtures: $testRoot"
$script:checks = 0
function Assert-True([bool]$Condition, [string]$Message) {
    if (-not $Condition) { throw $Message }; $script:checks++
}
function Assert-Throws([scriptblock]$Action, [string]$Message) {
    $thrown = $false
    try { & $Action | Out-Null } catch { $thrown = $true }
    Assert-True $thrown $Message
}
function Write-Utf8([string]$Path, [string]$Content) {
    [IO.File]::WriteAllText($Path, $Content, (New-Object Text.UTF8Encoding($true)))
}

$plugin = Join-Path $testRoot 'plugin'
[void](New-Item -ItemType Directory -Path $plugin)
Write-Utf8 (Join-Path $plugin 'manifest.json') '{"id":"com.badbrush.okrecord","version":"1.0.5","main":"main.js","host":{"app":"PS","minVersion":"24.4.0"}}'
Write-Utf8 (Join-Path $plugin 'main.js') '// valid test payload'
$hash = (Get-FileHash -LiteralPath (Join-Path $plugin 'main.js')).Hash
$release = @{ schema = 'ok-record.release-manifest.v1'; pluginId = 'com.badbrush.okrecord'; pluginPayload = @(
    @{path='main.js';sha256=$hash}, @{path='missing.js';sha256=$hash}, @{path='../outside.txt';sha256=$hash}, @{path='art.psd';sha256=$hash}
)}
Write-Utf8 (Join-Path $plugin 'art.psd') 'DO NOT COLLECT ARTWORK'
Write-Utf8 (Join-Path $plugin 'release-manifest.json') ($release | ConvertTo-Json -Depth 5)
$evidence = Get-PluginEvidence $plugin
Assert-True ($evidence.files[0].status -eq 'matches-local-manifest') 'Valid file must match.'
Assert-True ($evidence.files[1].status -eq 'missing') 'Missing file must be explicit.'
Assert-True ($evidence.files[2].status -eq 'read-error') 'Path escape must be rejected.'
Assert-True ($evidence.files[3].status -eq 'excluded-file-type') 'Artwork must not be hashed.'
Write-Utf8 (Join-Path $plugin 'main.js') '// modified'
Assert-True ((Get-PluginEvidence $plugin).files[0].status -eq 'hash-mismatch') 'Changed file must be detected.'
foreach ($path in @('..\outside.txt', '\outside.txt', 'C:\outside.txt', 'main.js:stream', '..\plugin-sibling\file.js')) {
    Assert-Throws { Get-SafePayloadPath $plugin $path } "Must reject $path"
}
$junction = Join-Path $testRoot 'junction'
[void](New-Item -ItemType Junction -Path $junction -Target $plugin)
Assert-Throws { Get-SafePayloadPath $junction 'main.js' } 'Junction reads must be rejected.'
$notes = New-Object 'Collections.Generic.List[string]'
$found = @(Find-PluginDirectories @($testRoot, (Join-Path $testRoot 'absent')) $notes)
Assert-True ($found.Count -eq 1 -and $found[0] -eq $plugin) 'Discovery should find exact identity, not follow junction.'
Assert-True ($notes.Count -gt 0) 'Missing root should be recorded.'

$privateText = $env:USERPROFILE + '\file.log contact=artist@example.com ' + ('access_' + 'token=sample-secret') + ' Authorization: Bearer abc.def.ghi'
$protected = Protect-DiagnosticText $privateText
Assert-True (-not $protected.Contains($env:USERPROFILE)) 'Profile path must be masked.'
Assert-True (-not $protected.Contains('artist@example.com')) 'Email must be masked.'
Assert-True (-not $protected.Contains('sample-secret')) 'Token must be masked.'
Assert-True (-not $protected.Contains('abc.def.ghi')) 'Bearer token must be masked.'
$json = @{ path = $env:USERPROFILE + '\install'; message = 'sample' } | ConvertTo-Json
$protectedJson = Protect-DiagnosticText $json
Assert-True (($protectedJson | ConvertFrom-Json).path -eq '<USERPROFILE>\install') 'Redacted JSON must remain valid.'

$log = Join-Path $testRoot 'UXPLogs_test.log'
Write-Utf8 $log (('Unrelated private line' + "`n") * 16000 + "OK-Record Photoshop Error. Code: 1000. 无法使用画笔工具`nUnrelated secret`n")
$excerpt = Read-LogExcerpt $log
Assert-True ($excerpt.Contains('无法使用画笔工具')) 'Recent Chinese error must be retained.'
Assert-True (-not $excerpt.Contains('Unrelated secret')) 'Unrelated log lines must be excluded.'
Assert-True ($excerpt.Length -lt 3000) 'Excerpt must be bounded.'

$storage = Join-Path $testRoot 'PluginsStorage\PHSP'
$captureDir = Join-Path $storage '27\External\com.badbrush.okrecord\PluginData'
[void](New-Item -ItemType Directory -Path $captureDir -Force)
$captureRecord = [ordered]@{
    schema = 'ok-record.capture-failure.v1'; occurredAt = '2026-10-09T08:00:00Z'
    stage = 'getPixels'; documentId = 17; photoshopIdle = $false
    error = @{ number = 1000; message = '无法使用画笔工具'; stack = ('at ' + $env:USERPROFILE + '\private.js:1') }
    artworkPath = 'DO NOT COLLECT'; pixels = @(1,2,3)
}
Write-Utf8 (Join-Path $captureDir 'capture-failure.json') ($captureRecord | ConvertTo-Json -Depth 5)
Write-Utf8 (Join-Path $captureDir 'settings.json') '{"private":"DO NOT COLLECT"}'
$otherDir = Join-Path $storage '27\External\other.plugin\PluginData'
[void](New-Item -ItemType Directory -Path $otherDir -Force)
Write-Utf8 (Join-Path $otherDir 'capture-failure.json') ($captureRecord | ConvertTo-Json -Depth 5)
$captureNotes = New-Object 'Collections.Generic.List[string]'
$captureEvidence = @(Get-CaptureFailureEvidence $storage $captureNotes)
Assert-True ($captureEvidence.Count -eq 1) 'Only the exact product capture failure file should be read.'
Assert-True ($captureEvidence[0].record.error.number -eq 1000) 'Structured error number should be preserved.'
Assert-True ($captureEvidence[0].record.stage -eq 'getPixels') 'Capture substage should be preserved.'
Assert-True (-not ($captureEvidence | ConvertTo-Json -Depth 8).Contains('DO NOT COLLECT')) 'Unapproved diagnostic fields should be excluded.'
Write-Utf8 (Join-Path $captureDir 'capture-failure.json') '{"schema":"other.schema"}'
Assert-True (@(Get-CaptureFailureEvidence $storage $captureNotes).Count -eq 0) 'Unknown log schema should be rejected.'
Write-Utf8 (Join-Path $captureDir 'capture-failure.json') ('x' * 65537)
Assert-True (@(Get-CaptureFailureEvidence $storage $captureNotes).Count -eq 0) 'Oversized capture log should be rejected.'
Assert-True (($captureNotes -join ' ').Contains('64 KiB')) 'Oversize rejection must be reported explicitly.'
$captureJunction = Join-Path $storage '28'
[void](New-Item -ItemType Junction -Path $captureJunction -Target (Join-Path $storage '27'))
Write-Utf8 (Join-Path $captureDir 'capture-failure.json') ($captureRecord | ConvertTo-Json -Depth 5)
Assert-True (@(Get-CaptureFailureEvidence $storage $captureNotes).Count -eq 1) 'Version junctions must not be followed.'
$captureZipPath = Join-Path $testRoot 'capture-report.zip'
Write-DiagnosticArchive $captureZipPath ([ordered]@{'capture-failures.json'=($captureEvidence | ConvertTo-Json -Depth 8)})
$captureZip = [IO.Compression.ZipFile]::OpenRead($captureZipPath)
try {
    $reader = New-Object IO.StreamReader($captureZip.GetEntry('capture-failures.json').Open())
    try { $captureText = $reader.ReadToEnd() } finally { $reader.Dispose() }
    Assert-True (-not $captureText.Contains($env:USERPROFILE.Replace('\','\\'))) 'JSON stack paths must be redacted on collection.'
    Assert-True (($captureText | ConvertFrom-Json).record.error.stack.Contains('<USERPROFILE>')) 'Redacted failure JSON must remain parseable.'
} finally { $captureZip.Dispose() }
Assert-True ((Get-RegistrationEvidence (Join-Path $testRoot 'absent.exe')).Contains('not found')) 'Missing UPIA must be explicit.'
$registration = Select-RegistrationLines "3 extensions installed for Photoshop 2026 64 (ver 27.3.1)`n Enabled    OP Perspective Photoshop Bridge    0.1.2`n Enabled    OK-Record    1.0.5"
Assert-True (-not $registration.Contains('OP Perspective')) 'Unrelated plugins with Photoshop in name must be excluded.'
Assert-True ($registration.Contains('27.3.1') -and $registration.Contains('OK-Record')) 'Target and host mapping must be retained.'
$fakeUpia = Join-Path $testRoot 'fake-upia.exe'
Add-Type -TypeDefinition 'public class DiagnosticFakeUpia { public static void Main() { System.Threading.Thread.Sleep(10000); } }' -OutputAssembly $fakeUpia -OutputType ConsoleApplication
$timer = [Diagnostics.Stopwatch]::StartNew()
Assert-True ((Get-RegistrationEvidence $fakeUpia 100).Contains('timed out')) 'Hung UPIA must report unknown registration.'
Assert-True ($timer.Elapsed.TotalSeconds -lt 5) 'UPIA timeout must return promptly.'
$noisyUpia = Join-Path $testRoot 'noisy-upia.exe'
Add-Type -TypeDefinition 'public class DiagnosticNoisyUpia { public static void Main() { for (int i=0;i<100000;i++) System.Console.WriteLine("noisy"); } }' -OutputAssembly $noisyUpia -OutputType ConsoleApplication
Assert-True ((Get-RegistrationEvidence $noisyUpia 5000).Contains('exceeds')) 'Excess UPIA output must be bounded.'

$zipPath = Join-Path $testRoot 'report.zip'
Write-DiagnosticArchive $zipPath ([ordered]@{'report.txt'=$privateText;'plugins.json'=$protectedJson})
$zip = [IO.Compression.ZipFile]::OpenRead($zipPath)
try {
    Assert-True ($zip.Entries.Count -eq 2) 'ZIP should contain only explicit entries.'
    $reader = New-Object IO.StreamReader($zip.GetEntry('report.txt').Open())
    try { $zipText = $reader.ReadToEnd() } finally { $reader.Dispose() }
    Assert-True (-not $zipText.Contains('sample-secret')) 'Archive output must apply redaction.'
} finally { $zip.Dispose() }
Assert-Throws { Write-DiagnosticArchive $zipPath ([ordered]@{'report.txt'='overwrite'}) } 'Must not overwrite an existing ZIP.'
Assert-Throws { Write-DiagnosticArchive (Join-Path $testRoot 'bad.zip') ([ordered]@{'art.psd'='bad'}) } 'Archive must reject artwork entry.'

Write-Host "PASS: $script:checks diagnostic checks ($($PSVersionTable.PSVersion))"
# Only remove this run's fixtures after success. Unlink the two test junctions
# without traversing them, including on Windows PowerShell 5.1.
if ((Split-Path -Parent $testRoot) -ne $base -or
    (Split-Path -Leaf $testRoot) -notmatch '^okr-diag-[0-9a-f]{12}$' -or
    ((Get-Item -LiteralPath $testRoot -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    throw 'Unexpected diagnostic test directory'
}
foreach ($link in @($junction, $captureJunction)) {
    if (!([IO.Path]::GetFullPath($link).StartsWith($testRoot + '\', [StringComparison]::OrdinalIgnoreCase)) -or
        !((Get-Item -LiteralPath $link -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Unexpected diagnostic test junction'
    }
    [IO.Directory]::Delete($link)
}
Remove-Item -LiteralPath $testRoot -Recurse -Force
