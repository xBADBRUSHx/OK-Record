$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$buildDir = Join-Path $repoRoot "tests\out\native-export-runner"
$testSource = Join-Path $repoRoot "tests\native-export-runner.test.cpp"
$frameSetSource = Join-Path $repoRoot "native\src\export_frame_set.cpp"
$runnerSource = Join-Path $repoRoot "native\src\export_runner.cpp"
$progressSource = Join-Path $repoRoot "native\src\export_progress.cpp"
$recoverySource = Join-Path $repoRoot "native\src\storage_recovery.cpp"
$includeDir = Join-Path $repoRoot "native\src"
$exePath = Join-Path $buildDir "native-export-runner.test.exe"

. (Join-Path $PSScriptRoot "windows-native-env.ps1")

if (-not (Get-Command ffmpeg.exe -ErrorAction SilentlyContinue)) {
    throw "ffmpeg.exe was not found in PATH. Install FFmpeg before running the native export runner smoke test."
}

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
    "/Fd$buildDir\native-export-runner.test.pdb",
    $testSource,
    (Join-Path $repoRoot "tests\native-frame-color.test.cpp"),
    $frameSetSource,
    $runnerSource,
    $progressSource,
    $recoverySource,
    (Join-Path $repoRoot "native\src\export_color_frames.cpp"),
    (Join-Path $repoRoot "native\src\rgb_icc_profile.cpp"),
    (Join-Path $repoRoot "native\src\wic_frame_io.cpp"),
    "mscms.lib",
    "shell32.lib",
    "uuid.lib",
    "windowscodecs.lib",
    "ole32.lib"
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
