param(
    [switch]$NonInteractive,
    [string]$OutputDirectory = [Environment]::GetFolderPath('Desktop'),
    [string]$Issue = '未说明',
    [string]$Description = ''
)
$ErrorActionPreference = 'Stop'
try {
    Import-Module (Join-Path $PSScriptRoot 'Diagnostics.psm1') -Force -DisableNameChecking
    if (-not $NonInteractive) {
        Add-Type -AssemblyName System.Windows.Forms
        Add-Type -AssemblyName System.Drawing
        [Windows.Forms.Application]::EnableVisualStyles()
        $form = New-Object Windows.Forms.Form
        $form.Text = 'OK-Record 诊断工具'
        $form.ClientSize = New-Object Drawing.Size(540, 365)
        $form.StartPosition = 'CenterScreen'
        $form.FormBorderStyle = 'FixedDialog'
        $form.MaximizeBox = $false
        $form.Font = New-Object Drawing.Font('Microsoft YaHei UI', 10)
        $intro = New-Object Windows.Forms.Label
        $intro.Text = "请先打开出现问题的 Photoshop，再生成诊断包。`n若能重现报错，请报错后立即运行，并保留截图。"
        $intro.SetBounds(20, 18, 500, 52)
        $form.Controls.Add($intro)
        $label = New-Object Windows.Forms.Label
        $label.Text = '遇到的问题'
        $label.SetBounds(20, 80, 160, 25)
        $form.Controls.Add($label)
        $combo = New-Object Windows.Forms.ComboBox
        $combo.DropDownStyle = 'DropDownList'
        $combo.SetBounds(180, 77, 338, 30)
        [void]$combo.Items.AddRange(@('录制 / 定时采样报错', '重启 Photoshop 后插件消失', '其他问题'))
        $combo.SelectedIndex = 0
        $form.Controls.Add($combo)
        $label2 = New-Object Windows.Forms.Label
        $label2.Text = '补充说明（选填）：出错时在做什么、大约几点？'
        $label2.SetBounds(20, 120, 500, 25)
        $form.Controls.Add($label2)
        $box = New-Object Windows.Forms.TextBox
        $box.Multiline = $true
        $box.MaxLength = 2000
        $box.SetBounds(20, 150, 498, 65)
        $form.Controls.Add($box)
        $privacy = New-Object Windows.Forms.Label
        $privacy.Text = "只收集版本、安装状态和相关日志片段，不收集作品。`n不会修改 PS 或自动上传。发送前可打开 ZIP 检查内容。"
        $privacy.SetBounds(20, 232, 500, 52)
        $form.Controls.Add($privacy)
        $button = New-Object Windows.Forms.Button
        $button.Text = '生成诊断包'
        $button.SetBounds(340, 305, 178, 40)
        $button.DialogResult = [Windows.Forms.DialogResult]::OK
        $form.Controls.Add($button)
        $form.AcceptButton = $button
        if ($form.ShowDialog() -ne [Windows.Forms.DialogResult]::OK) { $form.Dispose(); exit 0 }
        $Issue = [string]$combo.SelectedItem
        $Description = $box.Text
        $form.Dispose()
    }
    $archive = Invoke-OKRecordDiagnostics -OutputDirectory $OutputDirectory -Issue $Issue -Description $Description
    Write-Host "`n已生成：$archive"
    if (-not $NonInteractive) {
        [void][Windows.Forms.MessageBox]::Show("已在桌面生成诊断 ZIP：`n`n$([IO.Path]::GetFileName($archive))`n`n请通过邮件发送给向您提供工具的人。`n如有报错截图，请一起附上。", 'OK-Record 诊断完成', 'OK', 'Information')
        Start-Process -FilePath explorer.exe -ArgumentList ('/select,"' + $archive + '"')
    }
    exit 0
} catch {
    Write-Host ("诊断包未生成：" + $_.Exception.Message) -ForegroundColor Red
    if (-not $NonInteractive) {
        Add-Type -AssemblyName System.Windows.Forms
        [void][Windows.Forms.MessageBox]::Show("诊断包未生成，请截下此提示发送给工具提供者。`n`n$($_.Exception.Message)", 'OK-Record 诊断失败', 'OK', 'Error')
    }
    exit 1
}
