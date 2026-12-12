# Scratch space is a fresh sibling of the final package, on the same volume.
function New-PackageStage([string]$OutputRoot) {
    $name = ".ok-record-build-" + [guid]::NewGuid().ToString('N').Substring(0, 12)
    return (New-Item -ItemType Directory -Path (Join-Path $OutputRoot $name) -ErrorAction Stop).FullName
}

function Remove-PackageStage([string]$OutputRoot, [string]$Stage) {
    $directory = Get-Item -LiteralPath $Stage -Force
    $root = (Get-Item -LiteralPath $OutputRoot -Force).FullName
    if ($directory.Parent.FullName -ne $root -or
        $directory.Name -notmatch '^\.ok-record-build-[a-f0-9]{12}$' -or
        ($directory.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw "Unexpected staging path: $Stage"
    }
    Remove-Item -LiteralPath $directory.FullName -Recurse -Force
}
