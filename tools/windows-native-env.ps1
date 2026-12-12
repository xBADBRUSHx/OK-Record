function Resolve-HybridSdkPath {
    param([string]$RequestedPath)

    $candidates = @(
        $RequestedPath,
        "C:\SoftwareTools\Adobe\uxp-hybrid-plugin-sdk-main",
        "C:\SoftwareTools\Adobe\uxp-hybrid-plugin-sdk",
        "C:\SoftwareTools\Adobe\UXP Hybrid Plugin SDK"
    )

    foreach ($candidate in $candidates) {
        if (-not $candidate) {
            continue
        }

        $sharedHeader = Join-Path $candidate "src\api\UxpAddonShared.h"
        $utility = Join-Path $candidate "src\utilities\UxpAddon.cpp"
        if ((Test-Path -LiteralPath $sharedHeader -PathType Leaf) -and (Test-Path -LiteralPath $utility -PathType Leaf)) {
            return (Resolve-Path -LiteralPath $candidate).Path
        }
    }

    throw "UXP Hybrid SDK not found. Pass -HybridSdkPath or set UXP_HYBRID_SDK."
}

function Resolve-VcVars {
    if (Get-Command cl.exe -ErrorAction SilentlyContinue) {
        return $null
    }

    $vswhere = "C:\Program Files (x86)\Microsoft Visual Studio\Installer\vswhere.exe"
    if (Test-Path -LiteralPath $vswhere) {
        $installPath = & $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
        if ($installPath) {
            $vcvars = Join-Path $installPath "VC\Auxiliary\Build\vcvars64.bat"
            if (Test-Path -LiteralPath $vcvars) {
                return $vcvars
            }
        }
    }

    throw "MSVC cl.exe was not found. Install Visual Studio Build Tools with the C++ workload."
}

function Quote-CmdArg {
    param([string]$Value)
    $escaped = $Value.Replace('"', '\"')
    $trailingBackslashes = [regex]::Match($escaped, "\\+$").Value.Length
    if ($trailingBackslashes -gt 0) {
        $escaped += ("\" * $trailingBackslashes)
    }
    return '"' + $escaped + '"'
}
