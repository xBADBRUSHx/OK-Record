$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$buildDir = Join-Path $repoRoot "tests\out\native-export-progress"
$testSource = Join-Path $repoRoot "tests\native-export-progress.test.cpp"
$progressSource = Join-Path $repoRoot "native\src\export_progress.cpp"
$recoverySource = Join-Path $repoRoot "native\src\storage_recovery.cpp"
$includeDir = Join-Path $repoRoot "native\src"
$exePath = Join-Path $buildDir "native-export-progress.test.exe"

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
    "/Fd$buildDir\native-export-progress.test.pdb",
    $testSource,
    $progressSource,
    $recoverySource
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
