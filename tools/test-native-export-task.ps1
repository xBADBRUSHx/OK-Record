param(
    [string]$HybridSdkPath = $env:UXP_HYBRID_SDK
)

$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$buildDir = Join-Path $repoRoot "tests\out\native-export-task"
$testSource = Join-Path $repoRoot "tests\native-export-task.test.cpp"
$taskSource = Join-Path $repoRoot "native\src\export_task.cpp"
$sdkRoot = if ($HybridSdkPath) { $HybridSdkPath } else { "C:\SoftwareTools\Adobe\uxp-hybrid-plugin-sdk-main" }
$sdkUtility = Join-Path $sdkRoot "src\utilities\UxpAddon.cpp"
$includeDir = Join-Path $repoRoot "native\src"
$sdkInclude = Join-Path $sdkRoot "src\utilities"
$exePath = Join-Path $buildDir "native-export-task.test.exe"

if (-not (Test-Path -LiteralPath $sdkUtility)) {
    throw "UXP Hybrid SDK UxpAddon.cpp not found: $sdkUtility"
}

function Resolve-VcVars {
    if (Get-Command cl.exe -ErrorAction SilentlyContinue) { return $null }
    $vswhere = "C:\Program Files (x86)\Microsoft Visual Studio\Installer\vswhere.exe"
    if (Test-Path -LiteralPath $vswhere) {
        $installPath = & $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
        if ($installPath) {
            $vcvars = Join-Path $installPath "VC\Auxiliary\Build\vcvars64.bat"
            if (Test-Path -LiteralPath $vcvars) { return $vcvars }
        }
    }
    throw "MSVC cl.exe was not found. Install Visual Studio Build Tools with the C++ workload."
}

function Quote-CmdArg {
    param([string]$Value)
    $escaped = $Value.Replace('"', '\"')
    $trailingBackslashes = [regex]::Match($escaped, "\\+$").Value.Length
    if ($trailingBackslashes -gt 0) { $escaped += ("\" * $trailingBackslashes) }
    return '"' + $escaped + '"'
}

New-Item -ItemType Directory -Path $buildDir -Force | Out-Null
$compileArgs = @(
    "/nologo", "/std:c++17", "/EHsc", "/W3", "/utf-8",
    "/I$includeDir", "/I$sdkInclude", "/Fe$exePath",
    "/Fo$buildDir\", "/Fd$buildDir\native-export-task.test.pdb",
    $testSource, $taskSource, $sdkUtility
)
$vcvars = Resolve-VcVars
if ($vcvars) {
    $quotedArgs = $compileArgs | ForEach-Object { Quote-CmdArg $_ }
    & cmd.exe /d /s /c "call $(Quote-CmdArg $vcvars) >nul && cl.exe $($quotedArgs -join ' ')"
} else {
    & cl.exe @compileArgs
}
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
& $exePath
exit $LASTEXITCODE
