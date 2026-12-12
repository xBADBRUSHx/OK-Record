param(
    [string]$HybridSdkPath = $env:UXP_HYBRID_SDK
)

$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$buildDir = Join-Path $repoRoot "tests\out\native-export-task"
$testSource = Join-Path $repoRoot "tests\native-export-task.test.cpp"
$taskSource = Join-Path $repoRoot "native\src\export_task.cpp"
. (Join-Path $PSScriptRoot "windows-native-env.ps1")

$sdkRoot = Resolve-HybridSdkPath -RequestedPath $HybridSdkPath
$sdkUtility = Join-Path $sdkRoot "src\utilities\UxpAddon.cpp"
$includeDir = Join-Path $repoRoot "native\src"
$sdkInclude = Join-Path $sdkRoot "src\utilities"
$exePath = Join-Path $buildDir "native-export-task.test.exe"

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
