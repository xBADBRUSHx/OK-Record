# OK-Record

[简体中文](README.md) | [English](README.en.md)

OK-Record 是一个 Photoshop 延时录制面板，用来把长时间绘画过程保存成干净的延时视频。

它不是实时录屏。OK-Record 会按你设置的时间间隔保存 Photoshop 画布结果图，之后再把这些序列帧导出成 MP4 视频。这样视频只关注作品本身，文件量更可控，遇到 Photoshop 或电脑中断时也更容易恢复。

## 下载

普通用户请从 GitHub Releases 下载 `.ccx` 安装文件：

[Win OK-Record v1.1.4](https://github.com/xBADBRUSHx/OK-Record/releases/tag/v1.1.4)

图文使用说明：[OK-Record 使用说明](https://xbadbrushx.github.io/OK-Record/)

插件打开面板时会检查公开版本；如果发现新版本，绘画计时行右侧会显示“可更新”按钮，点击后可打开下载页面，手动下载安装新版 `.ccx` 文件。

当前公开包是 Windows 测试版。Release 页面提供两个 `.ccx` 安装文件：

★ 仅支持 Photoshop 2023 24.4.0 或更高版本。

- `OK-Record_with-ffmpeg.ccx`: 推荐普通用户下载。内置 FFmpeg，可以直接导出视频。
- `OK-Record.ccx`: 轻量版。适合已经安装或愿意自己配置 FFmpeg 的用户。

作者目前没有 macOS 开发环境，无法部署和测试 macOS 版本。macOS 用户需要下载源代码自行适配、构建和测试。

## v1.1.4 更新

- 延时录制仅支持本地 8 位/通道 PSD、PSB。录制中改为 16 位或 32 位会停止采样，原画稿和已录帧会保留。16 位画稿仍可手动保存 8 位 PNG 步骤图。
- 4K 按长边限制在 3840 像素以内，小图保持原尺寸。改进 sRGB 和 P3 画稿的明暗与色彩处理，手动步骤图保留透明度。
- 修复切换文档、暂停和恢复时的录制状态。步骤图数量跟随当前目录。重试成功后会收起对应的失败提示。
- 同名 PSD 和 PSB 共用目录时会先确认。录制时间线缺帧时会提示位置并阻止续写，清空前会核对文档和目录。
- 改进混合画幅的选择、导出帧数和时长计算，减少长时间线的重复读取和绘画计时的频繁写入。

## 主要功能

- 绘画时按间隔自动保存画布快照。
- 可以设置采样间隔，例如几分钟一次或 30 分钟一次。
- 同一个 PSD 的多次录制会追加到同一条序列帧时间线。
- 录制中切到其他 Photoshop 文档会暂时停止采样；切回原文档后自动按完整间隔继续。手动暂停后需手动继续。
- 可以手动采样，立即保存一张重要阶段图。
- 可以把已保存的序列帧导出为 MP4 延时视频。
- 序列帧保留在磁盘上，后续可以扫描、恢复和重新导出。

## 文件保存位置

自动录制前必须先把 Photoshop 文档保存为本地 PSD/PSB 文件；从未保存到本地目录的文档点击开始录制时会提示先保存，不会写入序列帧。已经保存过的 PSD/PSB 即使当前画布有未保存修改，也可以继续录制。
如果 Photoshop 文档已经保存，OK-Record 默认把录制内容保存到 PSD 同级目录的 `OK-Record_<PSD文件名>/`。
如果用户手动指定 OK-Record 保存目录，录制序列帧和步骤图都会继续写入所选项目目录。手动指定只绑定当前 PSD/PSB；新保存的其他 PSD/PSB 默认使用自己的 OK-Record 项目。需要让增量 PSD/PSB 续写旧项目时，在那个文件里再次点击 `指定 OK-Record 保存目录` 并选择旧项目目录。需要回到默认目录时，重新选择当前 PSD 同级的默认项目目录即可。
暂停录制时可以重新指定 OK-Record 保存目录；选择新目录会结束当前暂停录制状态，并按新目录恢复或扫描时间线。录制中和正在写入时不能切换保存目录。
录制失败、手动采样失败、导出完成和导出失败都会弹出提醒窗口；关闭弹窗后，面板底部仍保留可选中复制的详情信息。
插件会直接在 OK-Record 项目目录下创建下面两个文件夹。

录制目录结构：

```text
OK-Record_<PSD文件名>/
  步骤图_Steps/
  延时录制_Recordings/
    frames/
    exports/
    logs/
    temp/
    manifest.json
```

## 使用前准备

- Photoshop 需要能加载 UXP Hybrid 插件。
- 轻量版导出视频需要系统能在 `PATH` 中找到 FFmpeg。
- 免配置版已经内置 FFmpeg，不需要用户单独安装。
- Windows 用户优先使用 Release 页面提供的 `OK-Record_with-ffmpeg.ccx` 安装文件。
- macOS 用户需要下载源代码自行适配、构建和测试。

如果使用轻量版，Windows 可以通过 PowerShell 安装 FFmpeg：

```powershell
winget install --id Gyan.FFmpeg.Essentials -e --source winget
```

安装后重启 Photoshop，再导出视频。

## 从源码构建

本仓库不包含 Adobe SDK、Photoshop、FFmpeg、生成的 `.uxpaddon`、`.ccx` 包、PSD/PSB 文件、录制帧或导出视频。

Windows 本地验证：

```powershell
$env:UXP_HYBRID_SDK = "C:\path\to\uxp-hybrid-plugin-sdk-main"
.\tools\verify-local.ps1 -HybridSdkPath $env:UXP_HYBRID_SDK
```

Windows 打包：

```powershell
.\packaging\build-release.ps1 `
  -HybridSdkPath $env:UXP_HYBRID_SDK `
  -ReleasePackageName "OK-Record"
```

Windows 免配置版打包：

```powershell
.\packaging\build-release.ps1 `
  -HybridSdkPath $env:UXP_HYBRID_SDK `
  -ReleasePackageName "OK-Record_with-ffmpeg" `
  -BundledFfmpegPath "C:\path\to\ffmpeg.exe"
```

macOS 源码验证和打包（需在 Mac 上安装 Xcode Command Line Tools、Node.js、PowerShell 7，并单独下载 Adobe UXP Hybrid SDK；FFmpeg 需在 `PATH` 中）：

```bash
export UXP_HYBRID_SDK="/path/to/uxp-hybrid-plugin-sdk-main"
bash tools/verify-local-mac.sh --hybrid-sdk "$UXP_HYBRID_SDK"
bash packaging/build-release-mac.sh --hybrid-sdk "$UXP_HYBRID_SDK" --release-package-name "OK-Record_mac_test"
```

Mac 上完成构建后，仍需在 Photoshop 中实际测试录制、手动采样和 MP4 导出。

## 开发文档入口

公开开发文档只保留：

- [Architecture.md](Architecture.md)

## 项目结构

- `uxp/`: Photoshop 面板代码
- `native/`: 原生插件源码
- `shared/`: 面板、原生代码和测试共用的数据契约
- `tests/`: 本地测试
- `tools/`: 构建、验证和诊断脚本
- `packaging/`: 打包和安装校验脚本
- `docs/`: 公开使用说明和本地 scoped 构建/平台参考

## 许可证

MIT License
