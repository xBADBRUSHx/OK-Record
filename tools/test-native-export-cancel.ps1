$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$buildDir = Join-Path $repoRoot "tests\out\native-export-cancel"
$fakeDir = Join-Path $buildDir "fake"
$testDir = Join-Path $buildDir "test"
$includeDir = Join-Path $repoRoot "native\src"
$fakeSource = Join-Path $repoRoot "tests\native-fake-ffmpeg.cpp"
$testSource = Join-Path $repoRoot "tests\native-export-cancel.test.cpp"
$fakePath = Join-Path $fakeDir "ffmpeg.exe"
$exePath = Join-Path $testDir "native-export-cancel.test.exe"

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

New-Item -ItemType Directory -Path $fakeDir, $testDir -Force | Out-Null
$vcvars = Resolve-VcVars
$commonArgs = @("/nologo", "/std:c++17", "/EHsc", "/W3", "/utf-8")
$fakeArgs = $commonArgs + @("/Fe$fakePath", "/Fo$fakeDir\", $fakeSource)
$testArgs = $commonArgs + @(
    "/I$includeDir", "/Fe$exePath", "/Fo$testDir\",
    $testSource,
    (Join-Path $repoRoot "native\src\export_runner.cpp"),
    (Join-Path $repoRoot "native\src\export_progress.cpp"),
    (Join-Path $repoRoot "native\src\storage_recovery.cpp"),
    (Join-Path $repoRoot "native\src\export_color_frames.cpp"),
    (Join-Path $repoRoot "native\src\rgb_icc_profile.cpp"),
    (Join-Path $repoRoot "native\src\wic_frame_io.cpp"),
    "mscms.lib", "shell32.lib", "uuid.lib", "windowscodecs.lib", "ole32.lib"
)
if ($vcvars) {
    $fakeQuoted = $fakeArgs | ForEach-Object { Quote-CmdArg $_ }
    $testQuoted = $testArgs | ForEach-Object { Quote-CmdArg $_ }
    & cmd.exe /d /s /c "call $(Quote-CmdArg $vcvars) >nul && cl.exe $($fakeQuoted -join ' ') && cl.exe $($testQuoted -join ' ')"
} else {
    & cl.exe @fakeArgs
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    & cl.exe @testArgs
}
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
& $exePath $fakeDir
exit $LASTEXITCODE
