$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$repoRoot = Split-Path -Parent $PSScriptRoot
$builder = Join-Path $repoRoot "packaging\build-user-package.ps1"
$releaseBuilder = Join-Path $repoRoot "packaging\build-release.ps1"
$temporaryBase = [System.IO.Path]::GetFullPath([System.IO.Path]::GetTempPath()).TrimEnd("\", "/")
$testRoot = Join-Path $temporaryBase ("ok-record-user-package-test-" + [Guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $testRoot | Out-Null

function Add-TestZipEntry {
    param(
        [System.IO.Compression.ZipArchive]$Archive,
        [string]$Name,
        [string]$Text
    )

    $writer = [System.IO.StreamWriter]::new($Archive.CreateEntry($Name).Open(), [System.Text.UTF8Encoding]::new($false))
    try { $writer.Write($Text) } finally { $writer.Dispose() }
}

function New-TestCcx {
    param(
        [string]$Path,
        [string]$Version,
        [bool]$Bundled,
        [string]$PluginId = "com.badbrush.okrecord",
        [string]$ReleaseVersion = "",
        [bool]$IncludeRuntime = $true,
        [bool]$IncludeLicense = $true
    )

    if (-not $ReleaseVersion) { $ReleaseVersion = $Version }
    $manifest = [ordered]@{
        id = $PluginId
        name = "OK-Record"
        version = $Version
        addon = @{ name = "ok-record-addon.uxpaddon" }
    }
    $releaseManifest = [ordered]@{
        schema = "ok-record.release-manifest.v1"
        packageVersion = $ReleaseVersion
        pluginId = $PluginId
        pluginName = "OK-Record"
        addonName = "ok-record-addon.uxpaddon"
        bundledFfmpeg = @{
            included = $Bundled
            runtimePath = if ($Bundled) { "vendor/ffmpeg/win/x64/ffmpeg.exe" } else { "" }
        }
    }
    $archive = [System.IO.Compression.ZipFile]::Open($Path, [System.IO.Compression.ZipArchiveMode]::Create)
    try {
        Add-TestZipEntry $archive "manifest.json" ($manifest | ConvertTo-Json -Depth 5)
        Add-TestZipEntry $archive "release-manifest.json" ($releaseManifest | ConvertTo-Json -Depth 5)
        if ($Bundled -and $IncludeRuntime) {
            Add-TestZipEntry $archive "vendor/ffmpeg/win/x64/ffmpeg.exe" "fixture executable"
        }
        if ($Bundled -and $IncludeLicense) {
            Add-TestZipEntry $archive "vendor/ffmpeg/licenses/LICENSE.txt" "fixture license"
        }
    } finally {
        $archive.Dispose()
    }
}

function Assert-Rejected {
    param(
        [scriptblock]$Action,
        [string]$ExpectedMessage
    )

    $actual = ""
    try { & $Action | Out-Null } catch { $actual = $_.Exception.Message }
    if ($actual -notlike "*$ExpectedMessage*") {
        throw "Expected rejection containing '$ExpectedMessage', got '$actual'."
    }
}

try {
    $lite = Join-Path $testRoot "lite.ccx"
    $bundled = Join-Path $testRoot "bundled.ccx"
    New-TestCcx -Path $lite -Version "9.8.7" -Bundled $false
    New-TestCcx -Path $bundled -Version "9.8.7" -Bundled $true
    $validOutput = Join-Path $testRoot "valid"
    & $builder -LiteInstallerPath $lite -BundledInstallerPath $bundled -OutputRoot $validOutput | Out-Null
    $userZip = Join-Path $validOutput "OK-Record_v9.8.7_User-Package.zip"
    if (-not (Test-Path -LiteralPath $userZip -PathType Leaf)) {
        throw "User-package name must come from the verified CCX version."
    }
    $checksum = (Get-Content -LiteralPath "$userZip.sha256" -Raw).Split(" ")[0].Trim()
    if ($checksum -cne (Get-FileHash -LiteralPath $userZip -Algorithm SHA256).Hash.ToLowerInvariant()) {
        throw "User-package checksum does not match its archive."
    }
    $archive = [System.IO.Compression.ZipFile]::OpenRead($userZip)
    try {
        $names = @($archive.Entries | ForEach-Object { $_.FullName.Replace("\", "/") })
        foreach ($name in @("OK-Record.ccx", "OK-Record_with-ffmpeg.ccx", "OK-Record-User-Guide.html")) {
            if (@($names | Where-Object { $_.EndsWith("/$name") }).Count -ne 1) {
                throw "User package must contain exactly one $name."
            }
        }
    } finally {
        $archive.Dispose()
    }

    $wrongVersion = Join-Path $testRoot "wrong-version.ccx"
    New-TestCcx -Path $wrongVersion -Version "9.8.8" -Bundled $true
    Assert-Rejected { & $builder -LiteInstallerPath $lite -BundledInstallerPath $wrongVersion -OutputRoot (Join-Path $testRoot "version") } "same plugin identity and version"

    $wrongIdentity = Join-Path $testRoot "wrong-identity.ccx"
    New-TestCcx -Path $wrongIdentity -Version "9.8.7" -Bundled $false -PluginId "other.plugin"
    Assert-Rejected { & $builder -LiteInstallerPath $wrongIdentity -BundledInstallerPath $bundled -OutputRoot (Join-Path $testRoot "identity") } "product identity or version"

    $wrongVariant = Join-Path $testRoot "wrong-variant.ccx"
    New-TestCcx -Path $wrongVariant -Version "9.8.7" -Bundled $false
    Assert-Rejected { & $builder -LiteInstallerPath $lite -BundledInstallerPath $wrongVariant -OutputRoot (Join-Path $testRoot "variant") } "FFmpeg variant"

    $missingLicense = Join-Path $testRoot "missing-license.ccx"
    New-TestCcx -Path $missingLicense -Version "9.8.7" -Bundled $true -IncludeLicense $false
    Assert-Rejected { & $builder -LiteInstallerPath $lite -BundledInstallerPath $missingLicense -OutputRoot (Join-Path $testRoot "license") } "missing its FFmpeg runtime or license"

    $mismatchedManifest = Join-Path $testRoot "mismatched-manifest.ccx"
    New-TestCcx -Path $mismatchedManifest -Version "9.8.7" -Bundled $true -ReleaseVersion "9.8.6"
    Assert-Rejected { & $builder -LiteInstallerPath $lite -BundledInstallerPath $mismatchedManifest -OutputRoot (Join-Path $testRoot "manifest") } "product identity or version"

    Assert-Rejected { & $releaseBuilder -OutputRoot (Join-Path $testRoot "wrong-public-bundle") -ReleasePackageName "OK-Record_with-ffmpeg" -SkipVerify } "requires -BundledFfmpegPath"
    Assert-Rejected { & $releaseBuilder -OutputRoot (Join-Path $testRoot "wrong-public-lite") -ReleasePackageName "OK-Record" -BundledFfmpegPath "unused.exe" -SkipVerify } "lightweight package"

    Write-Host "PASS: user-package CCX identity, version, variant, license and archive checks"
} finally {
    $resolved = [System.IO.Path]::GetFullPath($testRoot)
    if ($resolved.StartsWith($temporaryBase + [System.IO.Path]::DirectorySeparatorChar, [System.StringComparison]::OrdinalIgnoreCase) -and
        (Split-Path -Leaf $resolved).StartsWith("ok-record-user-package-test-")) {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
