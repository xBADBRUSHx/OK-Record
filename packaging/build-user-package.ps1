param(
    [string]$LiteInstallerPath = "",
    [string]$BundledInstallerPath = "",
    [string]$OutputRoot = "",
    [string]$PackageName = ""
)

$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot 'staging.ps1')

Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$repoRoot = Split-Path -Parent $PSScriptRoot
if (-not $OutputRoot) {
    $OutputRoot = Join-Path $repoRoot "dist"
}

function Read-CcxJsonEntry {
    param(
        [System.IO.Compression.ZipArchive]$Archive,
        [string]$ArchivePath,
        [string]$EntryName
    )

    $entries = @($Archive.Entries | Where-Object { $_.FullName -ceq $EntryName })
    if ($entries.Count -ne 1) {
        throw "CCX must contain exactly one root $EntryName entry: $ArchivePath"
    }
    $reader = [System.IO.StreamReader]::new($entries[0].Open(), [System.Text.Encoding]::UTF8, $true)
    try {
        return ($reader.ReadToEnd() | ConvertFrom-Json)
    } finally {
        $reader.Dispose()
    }
}

function Read-CcxMetadata {
    param(
        [string]$Path,
        [bool]$ExpectBundledFfmpeg
    )

    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) {
        throw "Missing user-package input file: $Path"
    }
    $archive = [System.IO.Compression.ZipFile]::OpenRead([System.IO.Path]::GetFullPath($Path))
    try {
        $manifest = Read-CcxJsonEntry -Archive $archive -ArchivePath $Path -EntryName "manifest.json"
        $releaseManifest = Read-CcxJsonEntry -Archive $archive -ArchivePath $Path -EntryName "release-manifest.json"
        $version = [string]$manifest.version
        if ([string]::IsNullOrWhiteSpace($version) -or
            [string]$manifest.id -cne "com.badbrush.okrecord" -or
            [string]$manifest.name -cne "OK-Record" -or
            [string]$manifest.addon.name -cne "ok-record-addon.uxpaddon" -or
            [string]$releaseManifest.schema -cne "ok-record.release-manifest.v1" -or
            [string]$releaseManifest.packageVersion -cne $version -or
            [string]$releaseManifest.pluginId -cne [string]$manifest.id -or
            [string]$releaseManifest.pluginName -cne [string]$manifest.name -or
            [string]$releaseManifest.addonName -cne [string]$manifest.addon.name) {
            throw "CCX product identity or version does not match its release manifest: $Path"
        }
        $bundle = $releaseManifest.bundledFfmpeg
        if ($null -eq $bundle -or
            $null -eq $bundle.PSObject.Properties["included"] -or
            $bundle.included -isnot [bool] -or
            $bundle.included -ne $ExpectBundledFfmpeg) {
            throw "CCX FFmpeg variant does not match its user-package role: $Path"
        }
        # Version and Git commit can both match a different local trial.
        $files = @{}
        foreach ($entry in $archive.Entries) {
            $name = $entry.FullName.Replace('\','/')
            if ($name.EndsWith('/')) { continue }
            if ($name -match '(^|/)\.\.?(/|$)|^/|:|//') { throw "Invalid CCX file path: $name" }
            if ($files.ContainsKey($name)) { throw "Duplicate CCX file: $name" }
            $stream = $entry.Open()
            try { $files[$name] = (Get-FileHash -InputStream $stream -Algorithm SHA256).Hash }
            finally { $stream.Dispose() }
        }
        $runtime = 'vendor/ffmpeg/win/x64/ffmpeg.exe'
        if ($ExpectBundledFfmpeg) {
            if (!$files.ContainsKey($runtime) -or [string]$bundle.runtimePath -cne $runtime -or
                @($files.Keys | Where-Object { $_ -clike 'vendor/ffmpeg/licenses/*' }).Count -eq 0) {
                throw "Bundled CCX is missing its FFmpeg runtime or license: $Path"
            }
            if ($files[$runtime] -ne [string]$bundle.sha256) { throw "Bundled FFmpeg checksum mismatch: $Path" }
        } elseif ($files.ContainsKey($runtime)) {
            throw "Lightweight CCX unexpectedly contains bundled FFmpeg: $Path"
        }
        $listed = @{}
        foreach ($item in @($releaseManifest.pluginPayload) + @($bundle.files)) {
            if ($null -eq $item) { continue }
            $name = [string]$item.path
            if (!$name -or $listed.ContainsKey($name) -or !$files.ContainsKey($name) -or $files[$name] -ne $item.sha256) {
                throw "CCX payload does not match release manifest: $Path :: $name"
            }
            $listed[$name] = $true
        }
        foreach ($name in @('manifest.json','main.js','win/x64/ok-record-addon.uxpaddon','docs/index.html')) {
            if (!$listed.ContainsKey($name)) { throw "Missing required CCX file: $name" }
        }
        $files.Remove('release-manifest.json')
        foreach ($name in @($files.Keys)) {
            if ($name.StartsWith('vendor/ffmpeg/')) {
                if (!$ExpectBundledFfmpeg -or !$listed.ContainsKey($name)) { throw "Unexpected FFmpeg payload: $name" }
                $files.Remove($name)
            } elseif (!$listed.ContainsKey($name) -and $name -notin @(
                'INSTALL.md','RELEASE_NOTES.md','RUNTIME_SMOKE_CHECKLIST.md','OK-Record-User-Guide.html'
            )) {
                throw "Unlisted CCX payload: $name"
            }
        }
        return [pscustomobject]@{ Version = $version; PluginId = [string]$manifest.id; Files = $files }
    } finally {
        $archive.Dispose()
    }
}

if (-not $LiteInstallerPath) {
    $LiteInstallerPath = Join-Path $OutputRoot "OK-Record.ccx"
}
if (-not $BundledInstallerPath) {
    $BundledInstallerPath = Join-Path $OutputRoot "OK-Record_with-ffmpeg.ccx"
}

# Validate the actual copies that will be shipped.
$stage = New-PackageStage $OutputRoot
try {
    $packageDir = Join-Path $stage 'payload'
    New-Item -ItemType Directory -Path $packageDir | Out-Null
    $lite = Join-Path $packageDir 'OK-Record.ccx'
    $bundled = Join-Path $packageDir 'OK-Record_with-ffmpeg.ccx'
    Copy-Item -LiteralPath $LiteInstallerPath -Destination $lite
    Copy-Item -LiteralPath $BundledInstallerPath -Destination $bundled
    $liteMetadata = Read-CcxMetadata -Path $lite -ExpectBundledFfmpeg $false
    $bundledMetadata = Read-CcxMetadata -Path $bundled -ExpectBundledFfmpeg $true
    if ($liteMetadata.Version -cne $bundledMetadata.Version -or $liteMetadata.PluginId -cne $bundledMetadata.PluginId) {
        throw "User-package installers must have the same plugin identity and version."
    }
    $shared = $liteMetadata.Files
    $other = $bundledMetadata.Files
    foreach ($name in @($shared.Keys) + @($other.Keys)) {
        if ($shared[$name] -ne $other[$name]) { throw "CCX shared content differs: $name" }
    }
    $version = $liteMetadata.Version
    if (-not $PackageName) { $PackageName = "OK-Record_v${version}_User-Package" }
    if ($PackageName.IndexOfAny([IO.Path]::GetInvalidFileNameChars()) -ge 0 -or $PackageName -match '[. ]$') {
        throw "Invalid user package name."
    }
    if ($PackageName -ne 'payload') {
        Rename-Item -LiteralPath $packageDir -NewName $PackageName
        $packageDir = Join-Path $stage $PackageName
    }

    # Take local help from the verified installer even when the checkout has moved on.
    $archive = [IO.Compression.ZipFile]::OpenRead((Join-Path $packageDir 'OK-Record.ccx'))
    try {
        $guide = $archive.Entries | Where-Object { $_.FullName.Replace('\','/') -ceq 'docs/index.html' }
        $reader = [IO.StreamReader]::new($guide.Open())
        try { $html = $reader.ReadToEnd().Replace('images/', 'docs/images/') }
        finally { $reader.Dispose() }
        [IO.File]::WriteAllText((Join-Path $packageDir "OK-Record-User-Guide.html"), $html, [Text.UTF8Encoding]::new($false))
        $imagesDir = Join-Path $packageDir 'docs\images'
        [void][IO.Directory]::CreateDirectory($imagesDir)
        foreach ($entry in $archive.Entries) {
            if ($entry.FullName.Replace('\','/') -match '^docs/images/([^/\\:]+\.(png|jpe?g|webp|gif|svg))$') {
                [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, (Join-Path $imagesDir $Matches[1]))
            }
        }
    } finally { $archive.Dispose() }
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'USER_PACKAGE_README.txt') -Destination (Join-Path $packageDir "README.txt")

    $zipPath = Join-Path $stage "$PackageName.zip"
    [IO.Compression.ZipFile]::CreateFromDirectory($packageDir, $zipPath, [IO.Compression.CompressionLevel]::Optimal, $true)
    $zipHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $zipPath).Hash.ToLowerInvariant()
    Set-Content -LiteralPath "$zipPath.sha256" -Value "$zipHash  $PackageName.zip" -Encoding ASCII
    node (Join-Path $PSScriptRoot 'release-package.js') publish $stage $PackageName user
    if ($LASTEXITCODE -ne 0) { throw 'Could not publish user package.' }
    Write-Host "User package created: $(Join-Path $OutputRoot "$PackageName.zip")"
} finally {
    Remove-PackageStage $OutputRoot $stage
}
