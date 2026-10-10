# Windows PowerShell 5.1; standalone customer collector. Never loads a plugin or changes Adobe state.
$ErrorActionPreference = 'Stop'
$script:ToolVersion = '1.1.0'
$script:PluginId = 'com.badbrush.okrecord'

function Protect-DiagnosticText {
    param([AllowEmptyString()][string]$Text)
    if ($env:USERPROFILE) {
        $Text = [regex]::Replace($Text, [regex]::Escape($env:USERPROFILE), '<USERPROFILE>', 'IgnoreCase')
        $Text = [regex]::Replace($Text, [regex]::Escape($env:USERPROFILE.Replace('\', '\\')), '<USERPROFILE>', 'IgnoreCase')
    }
    $Text = [regex]::Replace($Text, '(?i)[A-Z]:[\\/]+Users[\\/]+[^\\/\s"<>]+', '<USERPROFILE>')
    $Text = [regex]::Replace($Text, '(?i)Bearer\s+[A-Za-z0-9._~+/-]+=*', 'Bearer <REDACTED>')
    $Text = [regex]::Replace($Text, '(?i)(["'']?(?:access_token|refresh_token|authorization|password|api_key)["'']?\s*[:=]\s*")[^"]*(")', '$1<REDACTED>$2')
    $Text = [regex]::Replace($Text, '(?i)(["'']?(?:access_token|refresh_token|authorization|password|api_key)["'']?\s*[:=]\s*)(?![\s"])[^\s",;]+', '$1<REDACTED>')
    $Text = [regex]::Replace($Text, '[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}', '<EMAIL>')
    return $Text
}

function Get-SafePayloadPath {
    param([string]$Root, [string]$RelativePath)
    if (-not $RelativePath -or [IO.Path]::IsPathRooted($RelativePath) -or $RelativePath.Contains(':')) {
        throw 'Invalid payload relative path.'
    }
    $base = [IO.Path]::GetFullPath($Root).TrimEnd('\')
    if ($base.StartsWith('\\')) { throw 'Network paths are excluded from diagnostic reads.' }
    $drive = New-Object IO.DriveInfo([IO.Path]::GetPathRoot($base))
    if ($drive.DriveType -eq [IO.DriveType]::Network) { throw 'Mapped network drives are excluded from diagnostic reads.' }
    $full = [IO.Path]::GetFullPath((Join-Path $base $RelativePath))
    if (-not $full.StartsWith($base + '\', [StringComparison]::OrdinalIgnoreCase)) {
        throw 'Payload path escapes plugin directory.'
    }
    # Check every existing component, including the root, before opening any file.
    $cursor = $full
    while ($cursor) {
        if (Test-Path -LiteralPath $cursor) {
            if ((Get-Item -LiteralPath $cursor -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) {
                throw 'Reparse point is excluded from diagnostic reads.'
            }
        }
        $cursor = Split-Path -Parent $cursor
    }
    return $full
}

function Read-SmallJson {
    param([string]$Path)
    if ((Get-Item -LiteralPath $Path).Length -gt 1MB) { throw 'JSON exceeds 1 MiB limit.' }
    return (Get-Content -LiteralPath $Path -Raw -Encoding UTF8 | ConvertFrom-Json)
}

function Get-PluginEvidence {
    param([string]$Directory)
    $manifest = Read-SmallJson (Get-SafePayloadPath $Directory 'manifest.json')
    if ($manifest.id -ne $script:PluginId) { return }
    $result = [ordered]@{
        directory = $Directory; id = $manifest.id; version = $manifest.version
        host = $manifest.host; main = $manifest.main; addon = $manifest.addon
        release = $null; files = @(); errors = @()
    }
    $entries = @([pscustomobject]@{path = 'manifest.json'; sha256 = ''},
        [pscustomobject]@{path = [string]$manifest.main; sha256 = ''})
    $releasePath = Get-SafePayloadPath $Directory 'release-manifest.json'
    if (Test-Path -LiteralPath $releasePath) {
        try {
            $release = Read-SmallJson $releasePath
            if ($release.schema -ne 'ok-record.release-manifest.v1' -or $release.pluginId -ne $script:PluginId) {
                throw 'Release manifest schema or plugin identity mismatch.'
            }
            $result.release = [ordered]@{ packageName = $release.packageName; version = $release.packageVersion; gitCommit = $release.gitCommit }
            $entries = @($release.pluginPayload) + @($release.bundledFfmpeg.files)
            $entries = @($entries | Where-Object { $null -ne $_ })
            if ($entries.Count -eq 0 -or $entries.Count -gt 256) { throw 'Invalid payload entry count (1-256 required).' }
        } catch { $result.errors += $_.Exception.Message }
    } else { $result.errors += 'release-manifest.json absent; no expected package hashes available.' }
    $bytesHashed = 0L
    $timer = [Diagnostics.Stopwatch]::StartNew()
    foreach ($entry in ($entries | Select-Object -First 256)) {
        $row = [ordered]@{ path = [string]$entry.path; status = ''; bytes = $null; sha256 = $null; expectedSha256 = [string]$entry.sha256 }
        try {
            $path = Get-SafePayloadPath $Directory ([string]$entry.path)
            if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { $row.status = 'missing' }
            elseif ([IO.Path]::GetExtension($path) -notin @('.json','.js','.html','.css','.png','.jpg','.jpeg','.webp','.svg','.txt','.md','.uxpaddon','.dll','.exe')) {
                $row.status = 'excluded-file-type'
            } else {
                $file = Get-Item -LiteralPath $path
                $row.bytes = $file.Length
                if ($file.Length -gt 32MB -or ($bytesHashed + $file.Length) -gt 64MB) { $row.status = 'hash-byte-limit' }
                elseif ($timer.Elapsed.TotalSeconds -gt 5) { $row.status = 'hash-time-limit' }
                else {
                    $row.sha256 = (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant()
                    $bytesHashed += $file.Length
                    $row.status = if (-not $row.expectedSha256) { 'present-unverified' } elseif ($row.sha256 -eq $row.expectedSha256) { 'matches-local-manifest' } else { 'hash-mismatch' }
                }
            }
        } catch { $row.status = 'read-error'; $row['error'] = $_.Exception.Message }
        $result.files += $row
    }
    return $result
}

function Find-PluginDirectories {
    param([string[]]$Roots, [Collections.Generic.List[string]]$Notes)
    foreach ($root in ($Roots | Select-Object -Unique)) {
        try { [void](Get-SafePayloadPath $root 'manifest.json') } catch { $Notes.Add("Plugin root excluded: ${root}: $($_.Exception.Message)"); continue }
        if (-not (Test-Path -LiteralPath $root -PathType Container)) { $Notes.Add("Plugin root absent: $root"); continue }
        $queue = New-Object 'Collections.Generic.Queue[object]'
        $queue.Enqueue(@{ path = $root; depth = 0 })
        $count = 0
        $timer = [Diagnostics.Stopwatch]::StartNew()
        while ($queue.Count -gt 0 -and $count -lt 500 -and $timer.Elapsed.TotalSeconds -lt 5) {
            $node = $queue.Dequeue(); $count++
            try {
                # Validate ancestors as well as the current directory.
                $manifestPath = Get-SafePayloadPath $node.path 'manifest.json'
                if (Test-Path -LiteralPath $manifestPath -PathType Leaf) {
                    $m = Read-SmallJson $manifestPath
                    if ($m.id -eq $script:PluginId) { $node.path }
                    continue
                }
                if ($node.depth -ge 4) { $Notes.Add("Plugin scan depth limit: $($node.path)"); continue }
                foreach ($child in (Get-ChildItem -LiteralPath $node.path -Directory -Force)) {
                    if ($child.Attributes -band [IO.FileAttributes]::ReparsePoint) { continue }
                    $queue.Enqueue(@{ path = $child.FullName; depth = $node.depth + 1 })
                }
            } catch { $Notes.Add("Plugin scan: $($node.path): $($_.Exception.Message)") }
        }
        if ($queue.Count -gt 0) { $Notes.Add("Plugin scan stopped at directory/time limit (500 directories / 5 seconds between reads): $root") }
    }
}

function Select-RegistrationLines {
    param([string]$Text)
    return @($Text -split '\r?\n' | Where-Object {
        $_ -match '(?i)com\.badbrush\.okrecord|^\s*(Enabled|Disabled)\s+OK[ -]?Record\s|^\s*\d+\s+extensions?\s+installed\s+for\s+Photoshop\b|^\s*(PS|PHSP|Photoshop|Host|Application)\b'
    }) -join "`n"
}

function Get-RegistrationEvidence {
    param([string]$Executable, [int]$TimeoutMilliseconds = 15000)
    if (-not (Test-Path -LiteralPath $Executable -PathType Leaf)) { return 'UPIA not found at standard path.' }
    $process = New-Object Diagnostics.Process
    $process.StartInfo = New-Object Diagnostics.ProcessStartInfo
    $process.StartInfo.FileName = $Executable
    $process.StartInfo.Arguments = '/list all'
    $process.StartInfo.UseShellExecute = $false
    $process.StartInfo.CreateNoWindow = $true
    $process.StartInfo.RedirectStandardOutput = $true
    $process.StartInfo.RedirectStandardError = $true
    try {
        [void]$process.Start()
        $timer = [Diagnostics.Stopwatch]::StartNew()
        $channels = @()
        foreach ($reader in @($process.StandardOutput, $process.StandardError)) {
            $buffer = New-Object char[] 2048
            $channels += @{ reader = $reader; buffer = $buffer; text = (New-Object Text.StringBuilder); done = $false; task = $reader.ReadAsync($buffer, 0, $buffer.Length) }
        }
        while (-not $process.HasExited -or @($channels | Where-Object { -not $_.done }).Count -gt 0) {
            if ($timer.ElapsedMilliseconds -ge $TimeoutMilliseconds) {
                if (-not $process.HasExited) { $process.Kill() }
                return 'UPIA /list all timed out; registration is unknown (not absent).'
            }
            foreach ($channel in $channels) {
                if ($channel.done -or -not $channel.task.IsCompleted) { continue }
                $count = $channel.task.GetAwaiter().GetResult()
                if ($count -eq 0) { $channel.done = $true; continue }
                if ($channel.text.Length + $count -gt 64KB) {
                    if (-not $process.HasExited) { $process.Kill() }
                    return 'UPIA output exceeds 64 KiB per stream; registration is unknown.'
                }
                [void]$channel.text.Append($channel.buffer, 0, $count)
                $channel.task = $channel.reader.ReadAsync($channel.buffer, 0, $channel.buffer.Length)
            }
            [Threading.Thread]::Sleep(25)
        }
        $text = $channels[0].text.ToString() + "`n" + $channels[1].text.ToString()
        # Preserve host section labels and target plugin lines, never the unrelated plugin inventory.
        $lines = Select-RegistrationLines $text
        return "UPIA version: $((Get-Item -LiteralPath $Executable).VersionInfo.FileVersion)`nExit code: $($process.ExitCode)`n" +
            "Filtered /list all output (host headings and OK-Record lines only):`n" + $lines +
            "`nNo matching line does not establish that the plugin is uninstalled."
    } finally { $process.Dispose() }
}

function Read-LogExcerpt {
    param([string]$Path)
    # Read only the last 256 KiB, sharing with a running Photoshop process.
    $stream = [IO.File]::Open($Path, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::ReadWrite)
    try {
        $start = [Math]::Max(0, $stream.Length - 256KB)
        [void]$stream.Seek($start, [IO.SeekOrigin]::Begin)
        $buffer = New-Object byte[] ([int][Math]::Min(256KB, $stream.Length - $start))
        $read = $stream.Read($buffer, 0, $buffer.Length)
        $text = [Text.Encoding]::UTF8.GetString($buffer, 0, $read)
        $lines = @($text -split '\r?\n')
        if ($start -gt 0 -and $lines.Count -gt 1) { $lines = $lines[1..($lines.Count - 1)] }
        $matches = @($lines | Where-Object { $_ -match '(?i)OK[ -]?Record|com\.badbrush\.okrecord|ok-record-addon|定时采样|无法使用画笔|Photoshop Error.*1000' } | Select-Object -Last 100)
        $matches = @($matches | ForEach-Object { if ($_.Length -gt 2000) { $_.Substring(0, 2000) + ' [truncated]' } else { $_ } })
        return "SOURCE: $Path`nModified UTC: $((Get-Item -LiteralPath $Path).LastWriteTimeUtc.ToString('o'))`nRead: final $read bytes; matching lines: $($matches.Count)`n" + ($matches -join "`n")
    } finally { $stream.Dispose() }
}

function Get-CaptureFailureEvidence {
    param([string]$StorageRoot, [Collections.Generic.List[string]]$Notes)
    try { [void](Get-SafePayloadPath $StorageRoot 'capture-failure.json') }
    catch { $Notes.Add("Capture failure storage excluded: $($_.Exception.Message)"); return }
    if (-not (Test-Path -LiteralPath $StorageRoot -PathType Container)) {
        $Notes.Add('Photoshop plugin storage absent; no persistent capture failure found.'); return
    }
    # Only enumerate host-version directories, then inspect the exact product/file path.
    # Never read another plugin, SettingsStorage, artwork, or arbitrary JSON files.
    foreach ($version in (Get-ChildItem -LiteralPath $StorageRoot -Directory | Where-Object { $_.Name -match '^\d+$' } | Select-Object -First 20)) {
        foreach ($channel in @('External', 'Developer')) {
            try {
                $relative = $version.Name + '\' + $channel + '\' + $script:PluginId + '\PluginData\capture-failure.json'
                $path = Get-SafePayloadPath $StorageRoot $relative
                if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { continue }
                $file = Get-Item -LiteralPath $path
                if ($file.Length -gt 64KB) { throw 'Capture failure log exceeds 64 KiB limit.' }
                $record = Read-SmallJson $path
                if ($record.schema -ne 'ok-record.capture-failure.v1') { throw 'Unknown capture failure schema.' }
                if ($null -eq $record.error -or $record.error -isnot [pscustomobject]) { throw 'Missing structured capture error.' }
                $selected = [ordered]@{ schema = $record.schema }
                foreach ($field in @('occurredAt','operation','phase','stage','hostVersion','pluginVersion','documentId','targetWidth','documentChangeGeneration','photoshopIdle')) {
                    $value = $record.$field
                    if ($null -eq $value) { continue }
                    if ($value -isnot [string] -and $value -isnot [bool] -and $value -isnot [ValueType]) { throw "Invalid diagnostic field: $field" }
                    $selected[$field] = $value
                }
                $selected.error = [ordered]@{}
                foreach ($field in @('name','number','code','message','stack')) {
                    $value = $record.error.$field
                    if ($null -eq $value) { continue }
                    if ($value -isnot [string] -and $value -isnot [bool] -and $value -isnot [ValueType]) { throw "Invalid error field: $field" }
                    $selected.error[$field] = $value
                }
                [pscustomobject]@{ source = $path; modifiedUtc = $file.LastWriteTimeUtc.ToString('o'); record = $selected }
            } catch { $Notes.Add("Capture failure log ($($version.Name)/$channel): $($_.Exception.Message)") }
        }
    }
    $Notes.Add('Capture failure selection: only capture-failure.json for OK-Record in External/Developer storage, across at most 20 numeric Photoshop version directories. The file contains the most recent recorded failure only; absence does not prove no error occurred.')
}

function Write-DiagnosticArchive {
    param([string]$Path, [Collections.IDictionary]$Entries)
    Add-Type -AssemblyName System.IO.Compression
    $stream = [IO.File]::Open($Path, [IO.FileMode]::CreateNew)
    try {
        $zip = New-Object IO.Compression.ZipArchive($stream, [IO.Compression.ZipArchiveMode]::Create, $true)
        try {
            foreach ($name in $Entries.Keys) {
                if ($name -notin @('report.txt','environment.json','plugins.json','registration.txt','adobe-log-excerpts.txt','capture-failures.json','collection-notes.txt')) {
                    throw 'Unexpected diagnostic archive entry.'
                }
                $entry = $zip.CreateEntry($name)
                $writer = New-Object IO.StreamWriter($entry.Open(), (New-Object Text.UTF8Encoding($true)))
                try { $writer.Write((Protect-DiagnosticText ([string]$Entries[$name]))) } finally { $writer.Dispose() }
            }
        } finally { $zip.Dispose() }
    } finally { $stream.Dispose() }
}

function Invoke-OKRecordDiagnostics {
    param([string]$OutputDirectory, [string]$Issue, [string]$Description = '')
    if (-not (Test-Path -LiteralPath $OutputDirectory -PathType Container)) { throw 'Output directory does not exist.' }
    $notes = New-Object 'Collections.Generic.List[string]'
    $environment = [ordered]@{
        toolVersion = $script:ToolVersion; collectedAt = (Get-Date).ToString('o')
        timezone = [TimeZoneInfo]::Local.Id; osVersion = [Environment]::OSVersion.VersionString
        is64BitOS = [Environment]::Is64BitOperatingSystem; is64BitCollector = [Environment]::Is64BitProcess
        powershell = $PSVersionTable.PSVersion.ToString(); runningPhotoshop = @(); installedAdobe = @()
    }
    Write-Host '1/4 Checking Photoshop and installed applications...'
    $photoshopDirs = @()
    foreach ($process in (Get-Process -Name Photoshop -ErrorAction SilentlyContinue)) {
        try {
            $exe = $process.MainModule.FileName
            $environment.runningPhotoshop += [ordered]@{ pid = $process.Id; path = $exe; version = (Get-Item -LiteralPath $exe).VersionInfo.FileVersion }
            $photoshopDirs += Split-Path -Parent $exe
        } catch { $notes.Add("Running Photoshop path inaccessible: $($_.Exception.Message)") }
    }
    if ($environment.runningPhotoshop.Count -eq 0) { $notes.Add('No readable running Photoshop process. Open the affected Photoshop before collecting if possible.') }
    foreach ($root in @('HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall','HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall','HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall')) {
        if (-not (Test-Path -LiteralPath $root)) { continue }
        try {
            foreach ($key in (Get-ChildItem -LiteralPath $root)) {
                $app = Get-ItemProperty -LiteralPath $key.PSPath
                if ($app.DisplayName -match '(?i)^Adobe Photoshop(?:\s|$)|^Adobe Creative Cloud(?:\s|$)') {
                    $environment.installedAdobe += [ordered]@{ name = $app.DisplayName; version = $app.DisplayVersion; location = $app.InstallLocation }
                    if ($app.DisplayName -match 'Photoshop' -and $app.InstallLocation) { $photoshopDirs += $app.InstallLocation }
                }
            }
        } catch { $notes.Add("Installed application registry: $($_.Exception.Message)") }
    }
    Write-Host '2/4 Checking OK-Record package files...'
    $common = [Environment]::GetFolderPath('CommonProgramFiles')
    $roots = @((Join-Path $env:APPDATA 'Adobe\UXP\Plugins'),
        (Join-Path $common 'Adobe\UXP\Plugins\External'),
        (Join-Path $common "Adobe\UXP\Plugins\$env:USERNAME\External"))
    foreach ($dir in ($photoshopDirs | Select-Object -Unique)) { $roots += Join-Path $dir 'Plug-ins' }
    $plugins = @()
    foreach ($dir in (Find-PluginDirectories $roots $notes | Select-Object -Unique)) {
        try { $plugins += Get-PluginEvidence $dir } catch { $notes.Add("Plugin inspection: ${dir}: $($_.Exception.Message)") }
    }
    Write-Host '3/4 Querying Adobe plugin registration (up to 15 seconds)...'
    $upia = Join-Path $common 'Adobe\Adobe Desktop Common\RemoteComponents\UPI\UnifiedPluginInstallerAgent\UnifiedPluginInstallerAgent.exe'
    try { $registration = Get-RegistrationEvidence $upia } catch { $registration = "UPIA query failed: $($_.Exception.Message)" }
    Write-Host '4/4 Collecting matching Adobe log excerpts...'
    $logs = @()
    # Photoshop session logs; do not use the different InDesign TEMP/UXPLogs path.
    $logRoots = @()
    try {
        foreach ($dir in (Get-ChildItem -LiteralPath (Join-Path $env:APPDATA 'Adobe') -Directory | Where-Object { $_.Name -match '^Adobe Photoshop (CC )?\d{4}$' } | Select-Object -First 20)) {
            $logRoots += Join-Path $dir.FullName 'Logs'
        }
    } catch { $notes.Add("Photoshop log roots: $($_.Exception.Message)") }
    $logFiles = @()
    foreach ($root in $logRoots) {
        try { [void](Get-SafePayloadPath $root 'UXPLogs_probe.log') } catch { $notes.Add("Log root excluded: ${root}: $($_.Exception.Message)"); continue }
        if (-not (Test-Path -LiteralPath $root)) { $notes.Add("Log root absent: $root"); continue }
        try {
            $logFiles += Get-ChildItem -LiteralPath $root -File -Filter 'UXPLogs_*.log'
        } catch { $notes.Add("Log discovery: ${root}: $($_.Exception.Message)") }
    }
    $notes.Add('Log selection: two most recently modified Photoshop UXP logs across discovered versions. Older sessions and other paths are not collected; timestamps do not prove which session contained the error.')
    foreach ($file in ($logFiles | Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 2)) {
        try {
            [void](Get-SafePayloadPath $file.DirectoryName $file.Name)
            $logs += Read-LogExcerpt $file.FullName
        } catch { $notes.Add("Log read: $($file.Name): $($_.Exception.Message)") }
    }
    $captureFailures = @(Get-CaptureFailureEvidence (Join-Path $env:APPDATA 'Adobe\UXP\PluginsStorage\PHSP') $notes)
    $report = @"
OK-Record 用户诊断报告
问题类型：$Issue
补充说明：$Description
采集时间：$($environment.collectedAt)

请将本 ZIP 通过邮件发送给向您提供工具的人。有报错截图时请一起附上。
这是排查资料，不是自动诊断结果。未发现安装或日志不代表插件被卸载、也不代表没有发生错误。
支持持久诊断的新版本会记录最近一次采样失败；旧版或日志缺失时，本工具不能还原未记录的错误。
包内含版本、安装路径、文件校验结果、最近一次采样失败、相关 Adobe 日志片段和您填写的说明。
不复制作品、PSD/PSB、录制帧、视频、插件设置或 Adobe 账号数据库；不自动上传。
已遮盖常见用户目录、邮箱与令牌格式，但自定义路径和说明可能仍含个人信息，请发送前检查。

OK-Record Windows diagnostics $script:ToolVersion
Collected: $($environment.collectedAt)
Issue: $Issue
Customer description: $Description
Matching installed packages found: $($plugins.Count)

This is evidence, not an automatic diagnosis. Registration, files on disk and
actual Photoshop loading are different states. Hashes are compared with the
installed release-manifest.json, not an independently trusted release.

Newer builds record the most recent capture failure in capture-failure.json.
Older builds and Adobe log excerpts may not contain the reported error. Please include the error screenshot in your
email, if available, and describe what you were doing when it happened.

Only system/app versions, plugin paths/file hashes, filtered registration and
matching Adobe log lines and the dedicated capture failure record are included. No PSD/PSB, frames, videos, plugin settings,
Adobe account databases or full system inventory is copied. Common user paths,
email addresses and token patterns are masked; excerpts/notes can still contain
custom paths or personal text. Review the ZIP before emailing it to support.
No automatic upload, installation, removal, registry edits or Photoshop changes.
Collection gaps and limits are recorded in collection-notes.txt.
"@
    $entries = [ordered]@{
        'report.txt' = $report
        'environment.json' = ($environment | ConvertTo-Json -Depth 8)
        'plugins.json' = (ConvertTo-Json -InputObject @($plugins) -Depth 12)
        'registration.txt' = $registration
        'adobe-log-excerpts.txt' = $(if ($logs.Count) { $logs -join "`r`n`r`n" } else { 'No eligible Adobe log files found. This does not mean no error occurred.' })
        'capture-failures.json' = (ConvertTo-Json -InputObject @($captureFailures) -Depth 8)
        'collection-notes.txt' = ($notes -join "`r`n")
    }
    $name = 'OK-Record_Diagnostics_' + (Get-Date -Format 'yyyyMMdd_HHmmss') + '_' + [Guid]::NewGuid().ToString('N').Substring(0,6) + '.zip'
    $path = Join-Path $OutputDirectory $name
    Write-DiagnosticArchive $path $entries
    return $path
}
