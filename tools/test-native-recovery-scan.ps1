$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$buildDir = Join-Path $repoRoot "tests\out\native-recovery-scan"
$testSource = Join-Path $repoRoot "tests\native-recovery-scan.test.cpp"
$coreSource = Join-Path $repoRoot "native\src\storage_recovery.cpp"
$includeDir = Join-Path $repoRoot "native\src"
$exePath = Join-Path $buildDir "native-recovery-scan.test.exe"

. (Join-Path $PSScriptRoot "windows-native-env.ps1")

New-Item -ItemType Directory -Path $buildDir -Force | Out-Null

$compileArgs = @(
    "/nologo",
    "/std:c++17",
    "/EHsc",
    "/W3",
    "/utf-8",
    "/DUNICODE",
    "/D_UNICODE",
    "/I$includeDir",
    "/Fe$exePath",
    "/Fo$buildDir\",
    "/Fd$buildDir\native-recovery-scan.test.pdb",
    $testSource,
    $coreSource
)

$vcvars = Resolve-VcVars
if ($vcvars) {
    $quotedArgs = $compileArgs | ForEach-Object { Quote-CmdArg $_ }
    $command = "call $(Quote-CmdArg $vcvars) >nul && cl.exe $($quotedArgs -join ' ')"
    & cmd.exe /d /s /c $command
} else {
    & cl.exe @compileArgs
}

if ($LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
}

& $exePath
exit $LASTEXITCODE
