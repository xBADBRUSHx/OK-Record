# OK-Record Release Notes

## OK-Record v1.1.3 - 2026-12-03

### 中文

Windows 安装包支持 Photoshop 2023 24.4.0 或更高版本。

- 指定保存目录时，如果当前文档不符合条件，面板会提示先打开或保存为本地 PSD/PSB。
- 选择或打开目录失败时会显示具体原因。
- 面板菜单的下载页会指向最新公开版本。
- Windows 原生组件改为静态链接 Microsoft C++ 运行库，减少安装依赖。

### English

The Windows installers support Photoshop 2023 24.4.0 or newer.

- The save-folder button prompts you to open or save a local PSD/PSB when the current document cannot be used.
- Folder actions explain why a selection or open failed.
- The panel menu links to the latest public release.
- The Windows addon links the Microsoft C++ runtime statically, reducing installation dependencies.

## OK-Record v1.1.2 - 2026-11-30

### 中文

Windows 安装包支持 Photoshop 2023 24.4.0 或更高版本。

- 步骤 PNG 保留 RGB 画稿的色彩配置和透明度。sRGB 和 P3 录制都可直接导出为适合分享的 Rec.709 MP4，视频里的透明区域显示为白色。
- 修正录制中途调整画布尺寸后视频变短、部分竖图导出变形，以及目录名含 `%` 时导出失败的问题。

### English

The Windows installers support Photoshop 2023 24.4.0 or newer.

- Step PNGs preserve the RGB artwork’s color profile and transparency. Export sRGB and P3 recordings directly to a Rec.709 MP4 for sharing, with transparent areas shown on white.
- Fixed shortened videos after a canvas resize, distorted portrait images on export, and failed exports from folders with `%` in their names.

## OK-Record v1.1.1 - 2026-11-28

### 中文

Windows 安装包支持 Photoshop 2023 24.4.0 或更高版本。

- 普通左键点击顶部计时按钮可以开始、暂停或继续绘画计时。按住 Alt 再用左键点击可结束并显示总时长。
- 使用说明补充了旧教程的清空操作、录制和手动采样的面板入口，以及切换 Photoshop 版本或加载方式后设置可能不同的原因。

### English

The Windows installers support Photoshop 2023 24.4.0 or newer.

- Left-click the timer at the top of the panel to start, pause, or resume timing. Hold Alt and left-click to end the session and see the total.
- The guide clarifies the clear action shown in older videos, the recording and manual capture buttons, and why settings can differ across Photoshop versions or plugin loading methods.

## OK-Record v1.0.20 - 2026-11-02

### 中文

Windows 测试版，支持 Photoshop 2023 24.4.0 或更高版本。

- 修复数值输入框无法编辑的问题，恢复始终可见的原生输入框。
- 所有数值输入框统一为 60px，未编辑时最多显示两位小数、不补零；编辑时显示原值。
- 显示舍入不改变内部计算、导出参数或保存精度；修复时长拆分时提前舍入的问题。
- 修复绘画计时空闲暂停等状态刷新覆盖每帧停留未提交输入的问题；帧数未变的恢复不再改写编辑内容，选用外部导出源时本地帧数变化不影响它的停留值。
- 保留紧凑布局、原生按钮/下拉菜单、设置折叠、状态提示和计时 Alt 点击。

### English

Windows test release for Photoshop 2023 24.4.0 or newer.

- Restore always-visible native numeric fields to fix inputs that could not be edited.
- Set every numeric input to 60px. Unfocused values show at most two decimal places without trailing zeroes; editing reveals the original value.
- Preserve full precision in calculations, export parameters and saved settings independently of display rounding; remove premature rounding when splitting duration fields.
- Prevent painting-timer idle transitions and other status updates from overwriting pending Hold per Frame edits. Restoring an unchanged frame count preserves edits, and local frame-count changes do not overwrite timing for a selected external export source.
- Keep the compact layout, native buttons and presets, collapsible settings, status indicators and timer Alt-click.

## OK-Record v1.0.17 - 2026-10-31

### 中文

Windows 测试版，支持 Photoshop 2023 24.4.0 或更高版本。

- 面板默认大小调整为 320×520，缩小按钮、文字和间距，减少绘画空间占用。
- OK-Record 设置和导出设置默认折叠，点击标题展开或收起；折叠保留已输入的参数，再次打开面板时保留本次使用中的展开状态。
- 统一使用 Photoshop 原生按钮和下拉菜单，保留计时、录制和手动采样的状态提示；清空序列帧按钮保持红色警示。
- 修复每帧停留的小数输入被提前改写的问题，保留输入精度。数值框未编辑时显示透明底、细描边和右对齐数字。

### English

Windows test release for Photoshop 2023 24.4.0 or newer.

- Set the default panel size to 320×520 and reduce button, text, and spacing sizes to leave more room for painting.
- Start OK-Record Settings and Export Settings collapsed. Click a heading to expand or collapse its settings. Folding preserves entered values, and reopening the panel retains the expansion state during the current session.
- Use Photoshop's native buttons and dropdowns while keeping status indicators for the painting timer, recording, and manual capture. The Clear Sequence Frames button retains its red warning style.
- Fix premature rewriting of decimal values in Hold per Frame, preserving input precision. Unfocused numeric fields keep a transparent background, a thin outline, and right-aligned values.

## OK-Record v1.0.9 - 2026-10-10

### 中文

- 改善 CMYK 和 16 位文档的 RGB 合成采样，原文档模式、图层和历史记录保持不变。
- 优化取色等未改变画布内容时的采样判断，减少不必要的采样。
- 改善异常中断后末尾损坏帧的识别和恢复，保留隔离文件与恢复信息。
- 视频在后台导出，显示实际进度和已用时间；完成提示可直接打开导出目录。
- 稳定步骤图保存时的文档绑定和录制状态，改善录制目录识别及错误诊断。

### English

- Improve RGB composite capture for CMYK and 16-bit documents without changing the source document mode, layers or history.
- Avoid unnecessary samples for color changes that do not modify the canvas.
- Improve recovery of a confirmed damaged recording tail after interruption, preserving quarantined files and recovery details.
- Export video in the background with actual progress and elapsed time, followed by a concise completion dialog and folder action.
- Stabilize step-image document binding and recording state, and improve export-source detection and failure diagnostics.

## Internal 1.0.9 candidate - export experience (2026-10-10)

- Export runs as a background native task with real progress and elapsed time; 100% means the MP4 is saved. Hiding the panel keeps the job; plugin shutdown cancels unfinished work and preserves input frames.
- Replace the verbose success alert with “视频已导出” and Open export folder / OK actions. Recovery details and troubleshooting logs remain available.
- Keep step-image saving separate from recording/paused state and bind its source document and output directory throughout asynchronous capture.
- Retain the accepted 1.0.8 CMYK, recovery, export-source and diagnostic fixes. Installation and real artwork acceptance are separate from source/package verification.

## Internal 1.0.8 candidate - review fixes (2026-10-10)

- Clear recording retires interrupted recovery plans while retaining quarantined originals; incomplete clears require an explicit retry.
- Validate complete metadata JSON and reuse the validated frame snapshot within each write.
- Preserve native timeline recovery when selecting a recording directory for export. Add an explicit “使用当前录制时间线” action for returning from an external source.
- Report initial capture failures once, log manual failures with capture phase/width, and retain recovery details when a later export step fails.
- Share safe package-target validation between Windows and macOS; apply macOS candidate versions before payload hashing.
- Includes the previous CMYK and reliability candidate changes. Customer reproduction of Code 1000 and installed real-artwork acceptance remain pending; this is not a public release.

## Unreleased - CMYK capture fix (2026-10-09)

- Request RGB snapshots without changing the original document; fixes the reproduced Photoshop 25.12 crash when reading default CMYK image data.
- Preserve 16-bit composite transparency by reading at source depth and quantizing returned RGB/alpha to the native 8-bit frame format.
- Validate returned image metadata before reading pixel buffers; unsupported 32-bit HDR documents show an explicit error.
- Public release metadata remains unchanged while creator/customer acceptance is pending.

## OK-Record v1.0.5 - 2026-09-25

### 中文

- 录制时切到其他 Photoshop 文档，现在会暂时停止采样并等待原文档；切回后按完整间隔自动继续，不再中断录制或弹出失败提示。
- 采样始终绑定开始录制的文档，避免切换过程中把其他文档画面写入原时间线。手动暂停仍需手动继续。

### English

- Switching to another Photoshop document during recording now suspends sampling until the original document is active again. Recording resumes after a full interval without a failure alert.
- Capture remains bound to the original document so another document cannot enter its timeline. Manual pause still requires manual resume.

## OK-Record v1.0.4 - 2026-07-18

### 中文

- 修复录制中的 PSD/PSB 关闭时，Photoshop 的关闭通知与文档引用失效顺序不稳定，或文档在定时采样前置检查之后关闭，导致错误弹出“请先保存”“当前录制文档已经关闭”等采样失败提示的问题。
- 关闭当前录制文档现在会等待在途采样安全收尾后正常结束且不弹失败窗口；关闭无关文档不会停止录制，切换到其它文档和真实序列帧写入失败仍会按原有保护停止并报错。

### English

- Fixed Photoshop document-close timing races where notification/reference ordering or closure after scheduled-capture preflight could incorrectly show save-first or closed-document capture failures.
- Closing the document bound to the active recording now lets any in-flight capture settle and ends recording normally without a failure dialog. Closing an unrelated document does not stop recording, while document switches and real frame-commit failures keep the existing protective failure behavior.

## OK-Record v1.0.3 - 2026-06-09

### 中文

- 导出视频改为目标时长优先：当源帧数量超过目标时长和输出 FPS 可容纳的帧数时，会保留首尾帧并均匀抽取中间代表帧，不再强制导出超长视频。
- 导出完成详情新增源帧数、实际导出帧数、跳过帧数和代表帧停留时间，便于判断是否发生抽帧。
- “每帧停留”设置允许更小的源帧间隔，避免大量帧压成短视频时被旧的 1/FPS 下限阻止。
- 更新提醒改为绘画计时行右侧的蓝色“可更新”入口，点击后可在弹窗中选择 GitHub 或网盘下载新版安装文件。
- 明确当前版本需要 Photoshop 2023 24.4.0 或更高版本，以使用正式 Imaging API。

### English

- Video export now prioritizes the target duration. If the source frame count is higher than the target duration and output FPS can contain, OK-Record keeps the first and last frames and samples representative middle frames evenly instead of forcing an overly long video.
- Export details now include source frame count, exported representative frame count, skipped frame count, and representative-frame hold time.
- The "Hold per Frame" setting allows smaller source-frame intervals so large frame sets can be compressed into short videos without the old 1/FPS lower bound.
- Update reminders now use a blue "Update" entry at the right side of the painting-timer row. Clicking it opens a dialog with GitHub and netdisk download choices.
- The current build explicitly requires Photoshop 2023 24.4.0 or newer for the stable Imaging API.

## OK-Record v1.0.2 - 2026-06-03

### 中文

- 修复同一时间线里 Photoshop/UXP 交替返回 8 位 RGB 和 8 位 RGBA 像素时，后续录制被 metadata 兼容检查阻止的问题。
- 新增红色“清空序列帧”按钮和面板菜单“清空序列帧_Clear Frames”，清空前必须通过 UXP 确认弹窗；`Ctrl+Shift+Alt` 点击录制按钮不再承担清空功能。
- 自动录制现在绑定当前本地 PSD/PSB 文档；从未保存到本地的文档会被阻止，保存过但当前有未保存修改的文档仍可继续录制。
- 录制中切换到其它 Photoshop 文档时会停止并报错，避免把新文档写入上一条时间线。
- 暂停录制时可以重新指定 OK-Record 保存目录；选择新目录会结束当前暂停录制状态，并按新目录恢复或扫描时间线。
- 录制失败、手动采样失败、导出完成和导出失败都会弹出提醒窗口，底部详情仍保留可选中复制。

### English

- Fixed timeline append failures when Photoshop/UXP alternates between 8-bit RGB and 8-bit RGBA source pixels in the same recording timeline.
- Added the red "Clear Frames" button and the panel flyout action "清空序列帧_Clear Frames". Clearing requires a UXP confirmation dialog; Ctrl+Shift+Alt-clicking the recording button no longer clears frames.
- Automatic recording is now bound to the current local PSD/PSB document. Never-saved local documents are blocked, while saved documents with unsaved canvas edits can keep recording.
- Switching to another Photoshop document while recording now stops with an error instead of writing that document into the previous timeline.
- The OK-Record save folder can be changed while recording is paused. Choosing a new folder ends the paused recording state and restores or scans the timeline from the new folder.
- Recording failures, manual capture failures, export completion, and export failures now show an alert dialog while keeping selectable details in the bottom notice.

## OK-Record v1.0.1 - 2026-06-03

### 中文

- 修复部分 Photoshop 2026 环境中，RGB 颜色 / 8 位文档被 UXP 返回为 3 通道 RGB 像素后无法录制的问题。
- OK-Record 现在同时支持 8 位 RGB 和 8 位 RGBA 像素缓冲区；用户不需要为了这个问题调整文档设置。

### English

- Fixed recording failures in some Photoshop 2026 environments where RGB Color / 8-bit documents are returned by UXP as 3-channel RGB pixels.
- OK-Record now accepts both 8-bit RGB and 8-bit RGBA pixel buffers; users do not need to change document settings for this issue.

## OK-Record v1.0 - 2026-06-02

### 中文

这是 OK-Record 的 Windows v1.0 发布版，主要用于 Photoshop 画布延时录制、序列帧恢复和 MP4 导出。

GitHub Release 直接提供两个 `.ccx` 安装文件：

- `OK-Record_with-ffmpeg.ccx`：推荐普通用户下载。内置 FFmpeg，可以直接导出 MP4。
- `OK-Record.ccx`：轻量版。需要系统 `PATH` 中能找到 FFmpeg。

本地用户包 `OK-Record_v1.0_User-Package.zip` 只包含这两个 `.ccx` 安装文件和使用说明，不上传 GitHub。

主要变化：

- 增加启动时更新提醒，发现新版本后引导用户打开 GitHub Release 下载新版 `.ccx` 安装文件。
- 更新提醒的详情文本可以用光标选中并用 Ctrl+C 复制。
- 清空序列帧目录需要通过显式清空入口，并在弹窗中确认。
- 采样间隔最小值固定为 1 秒，输入 0 秒会自动回到 1 秒。
- 默认采样间隔为 30 分钟。

已知限制：

- 当前公开包仅支持 Windows。
- macOS 版本需要在真实 Mac 上构建和测试。
- 只有 `with-ffmpeg` 版本内置 FFmpeg。
- 当前版本不包含实时取消导出和手动指定 FFmpeg 路径功能。

### English

This is the OK-Record Windows v1.0 release for Photoshop canvas time-lapse recording, frame recovery, and MP4 export.

The GitHub Release directly provides two `.ccx` installers:

- `OK-Record_with-ffmpeg.ccx`: recommended for most users. FFmpeg is bundled, so MP4 export works without extra setup.
- `OK-Record.ccx`: lightweight installer. Requires FFmpeg to be available from the system `PATH`.

The local user package `OK-Record_v1.0_User-Package.zip` contains only these two `.ccx` installers and the user guide. It is not uploaded to GitHub.

Main changes:

- Added an update reminder on panel open. When a newer version is available, the panel points users to the GitHub Release page to download the new `.ccx` installer manually.
- Update notice details are selectable and can be copied with Ctrl+C.
- Clearing the sequence-frame directory requires an explicit clear action and a confirmation dialog.
- The minimum capture interval is fixed at 1 second. Entering 0 seconds clamps back to 1 second.
- The default capture interval is 30 minutes.

Known limitations:

- The current public package is Windows only.
- macOS builds must be produced and tested on a real Mac.
- FFmpeg is bundled only in the `with-ffmpeg` package variant.
- Live export cancellation and explicit FFmpeg path configuration are not included in this build.

## Internal reliability candidate 1.0.7 (not published)

- Exclude application color settings from scheduled canvas-change capture.
- Preserve deferred capture intent; native write failures cannot be swallowed as host modal collisions.
- Preserve damaged terminal frames and interrupted write artifacts before resuming/exporting a valid timeline.
- Persist the latest fatal capture stage; diagnostic tool 1.1.0 includes it. Code 1000 root cause still requires a real interaction report.
