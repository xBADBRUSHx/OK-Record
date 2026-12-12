param(
    [string]$HybridSdkPath = $env:UXP_HYBRID_SDK,
    [string]$Configuration = "Release",
    [string]$Platform = "x64"
)

$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$projectPath = Join-Path $repoRoot "native\win\OK-Record-Addon.vcxproj"

. (Join-Path $PSScriptRoot "windows-native-env.ps1")

function Resolve-MSBuild {
    $command = Get-Command msbuild.exe -ErrorAction SilentlyContinue
    if ($command) {
        return $command.Source
    }

    $vswhere = "C:\Program Files (x86)\Microsoft Visual Studio\Installer\vswhere.exe"
    if (Test-Path -LiteralPath $vswhere) {
        $installPath = & $vswhere -latest -products * -requires Microsoft.Component.MSBuild -property installationPath
        if ($installPath) {
            $msbuild = Join-Path $installPath "MSBuild\Current\Bin\MSBuild.exe"
            if (Test-Path -LiteralPath $msbuild) {
                return $msbuild
            }
        }
    }

    throw "MSBuild was not found. Install Visual Studio Build Tools with C++ workload."
}

$resolvedHybridSdkPath = Resolve-HybridSdkPath -RequestedPath $HybridSdkPath
$msbuild = Resolve-MSBuild

& $msbuild $projectPath `
    "/p:Configuration=$Configuration" `
    "/p:Platform=$Platform" `
    "/p:UxpHybridSdkDir=$resolvedHybridSdkPath" `
    /m

exit $LASTEXITCODE
