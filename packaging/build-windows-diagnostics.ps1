param([string]$OutputDirectory = (Join-Path $PSScriptRoot '..\dist\diagnostics-tool'))
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
$source = Join-Path $PSScriptRoot '..\tools\windows-diagnostics'
[void](New-Item -ItemType Directory -Path $OutputDirectory -Force)
$path = Join-Path ([IO.Path]::GetFullPath($OutputDirectory)) 'OK-Record_DiagnosticTool_1.1.0.zip'
$temporaryPath = $path + '.' + [Guid]::NewGuid().ToString('N') + '.tmp'
$stream = [IO.File]::Open($temporaryPath, [IO.FileMode]::CreateNew)
try {
    $zip = New-Object IO.Compression.ZipArchive($stream, [IO.Compression.ZipArchiveMode]::Create, $true)
    try {
        foreach ($name in @('Start-Diagnostics.cmd','Collect-Diagnostics.ps1','Diagnostics.psm1','使用说明.txt')) {
            $entry = $zip.CreateEntry('OK-Record_DiagnosticTool/' + $name)
            $entryStream = $entry.Open()
            try {
                # Windows PowerShell 5.1 requires BOM for Chinese source. CMD stays ASCII.
                $content = [IO.File]::ReadAllText((Join-Path $source $name), [Text.Encoding]::UTF8) -replace '\r?\n', "`r`n"
                $encoding = if ($name.EndsWith('.cmd')) { [Text.Encoding]::ASCII } else { New-Object Text.UTF8Encoding($true) }
                $writer = New-Object IO.StreamWriter($entryStream, $encoding)
                try { $writer.Write($content) } finally { $writer.Dispose() }
            } finally { $entryStream.Dispose() }
        }
    } finally { $zip.Dispose() }
} finally { $stream.Dispose() }
$hash = (Get-FileHash -LiteralPath $temporaryPath -Algorithm SHA256).Hash.ToLowerInvariant()
[IO.File]::WriteAllText($temporaryPath + '.sha256', "$hash  $([IO.Path]::GetFileName($path))`r`n")
Move-Item -LiteralPath $temporaryPath -Destination $path -Force
Move-Item -LiteralPath ($temporaryPath + '.sha256') -Destination ($path + '.sha256') -Force
Write-Host $path
