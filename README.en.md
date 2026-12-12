# OK-Record

[简体中文](README.md) | [English](README.en.md)

OK-Record is a Photoshop time-lapse panel for turning long painting sessions into clean videos.

It does not continuously record your screen. Instead, it saves snapshots of the Photoshop canvas at the interval you choose, then exports those frames into an MP4 video. The result focuses on the artwork, keeps file sizes under control, and is easier to recover if Photoshop or the computer is interrupted.

## Download

Download the `.ccx` installer from GitHub Releases:

[Win OK-Record v1.1.4](https://github.com/xBADBRUSHx/OK-Record/releases/tag/v1.1.4)

User guide with screenshots: [OK-Record User Guide](https://xbadbrushx.github.io/OK-Record/)

When the panel opens, the plugin checks the public version. If a newer version is available, an update button appears at the right side of the painting-timer row. Click it to open the download page, then manually download and install the new `.ccx` file.

The current public package is a Windows test build. The release page provides two `.ccx` installers:

★ Only Photoshop 2023 24.4.0 or newer is supported.

- `OK-Record_with-ffmpeg.ccx`: recommended for most users. FFmpeg is bundled, so video export works out of the box.
- `OK-Record.ccx`: lightweight installer for users who already have FFmpeg installed or want to configure it themselves.

The author currently does not have a macOS development environment and cannot deploy or test the macOS version. macOS users need to download the source code and adapt, build, and test it themselves.

## What's New in v1.1.4

- Automatic recording requires a local 8-bit PSD or PSB. Changing to 16 or 32 bits per channel stops sampling and preserves the document and existing frames. Manual steps from 16-bit documents remain available as 8-bit PNGs.
- The 4K preset caps the long edge at 3840 pixels and keeps smaller images at their original size. Improved sRGB and P3 color handling. Manual PNGs retain transparency.
- Recording follows document switches, pauses and resumes. Step counts follow the current folder. A successful retry dismisses the corresponding error.
- Shared same-name PSD and PSB timelines require confirmation. Gaps block appending and identify the missing frame. Clearing rechecks the target document and folder.
- Improved aspect ratio selection, exported frame counts and duration calculations. Reduced redundant reads on long timelines and timer writes while painting.

## Features

- Saves canvas snapshots while you paint.
- Lets you choose a capture interval, such as every few minutes or every 30 minutes.
- Appends repeated recording work for the same PSD to one continuous frame timeline.
- Pauses sampling while another Photoshop document is active, then starts a full new interval when you return to the original document. A manual pause requires a manual resume.
- Saves manual step images when you want to capture an important stage immediately.
- Exports saved frames into an MP4 time-lapse video.
- Keeps frame files on disk so recordings can be scanned, recovered, and exported again.

## File Locations

Before automatic recording, save the Photoshop document as a local PSD/PSB file first. Documents that have never been saved to a local folder show a save-first warning and do not write sequence frames. A saved PSD/PSB can keep recording even when the current canvas has unsaved edits.
If the Photoshop document has been saved, OK-Record saves recordings in `OK-Record_<PSD filename>/` beside the PSD by default.
If the user manually chooses an OK-Record save folder, sequence frames and step images continue inside that project folder. The manual choice is bound to the current PSD/PSB; newly saved different PSD/PSB files use their own OK-Record project by default. To continue an incremental PSD/PSB in an older project, click `Choose OK-Record Save Folder` again in that file and choose the old project folder. To return to the default, choose the current PSD's default project folder again.
You can choose a new OK-Record save folder while recording is paused. Choosing a new folder ends the current paused recording state and restores or scans the timeline from the new folder. The save folder cannot be switched while recording or writing.
Recording failures, manual capture failures, export completion, and export failures show an alert dialog. After closing the dialog, the panel keeps selectable details at the bottom for copying.
The plugin creates the two folders below directly inside the OK-Record project folder.

Recording folder layout:

```text
OK-Record_<PSD filename>/
  步骤图_Steps/
  延时录制_Recordings/
    frames/
    exports/
    logs/
    temp/
    manifest.json
```

## Requirements

- Photoshop must be able to load UXP Hybrid plugins.
- The lightweight build needs FFmpeg available from the system `PATH`.
- The with-ffmpeg build includes FFmpeg and does not need a separate FFmpeg install.
- Windows users should use the `OK-Record_with-ffmpeg.ccx` installer from the Releases page.
- macOS users need to download the source code and adapt, build, and test it themselves.

For the lightweight build, Windows users can install FFmpeg from PowerShell:

```powershell
winget install --id Gyan.FFmpeg.Essentials -e --source winget
```

Restart Photoshop after installing FFmpeg.

## Build From Source

This repository does not include Adobe SDKs, Photoshop, FFmpeg, generated `.uxpaddon` files, `.ccx` packages, PSD/PSB files, captured frames, or exported videos.

Windows verification:

```powershell
$env:UXP_HYBRID_SDK = "C:\path\to\uxp-hybrid-plugin-sdk-main"
.\tools\verify-local.ps1 -HybridSdkPath $env:UXP_HYBRID_SDK
```

Windows package:

```powershell
.\packaging\build-release.ps1 `
  -HybridSdkPath $env:UXP_HYBRID_SDK `
  -ReleasePackageName "OK-Record"
```

Windows package with bundled FFmpeg:

```powershell
.\packaging\build-release.ps1 `
  -HybridSdkPath $env:UXP_HYBRID_SDK `
  -ReleasePackageName "OK-Record_with-ffmpeg" `
  -BundledFfmpegPath "C:\path\to\ffmpeg.exe"
```

To verify and package from source on a Mac, install Xcode Command Line Tools, Node.js, and PowerShell 7, download the Adobe UXP Hybrid SDK separately, and put FFmpeg on `PATH`:

```bash
export UXP_HYBRID_SDK="/path/to/uxp-hybrid-plugin-sdk-main"
bash tools/verify-local-mac.sh --hybrid-sdk "$UXP_HYBRID_SDK"
bash packaging/build-release-mac.sh --hybrid-sdk "$UXP_HYBRID_SDK" --release-package-name "OK-Record_mac_test"
```

After building on a Mac, test recording, manual capture, and MP4 export in Photoshop.

## Development Docs

The public development documentation is limited to:

- [Architecture.md](Architecture.md)

## Project Layout

- `uxp/`: Photoshop panel source
- `native/`: native plugin source
- `shared/`: shared contracts used by the panel, native code, and tests
- `tests/`: local tests
- `tools/`: build, verification, and diagnostics scripts
- `packaging/`: package and install verification scripts
- `docs/`: public user guide and local scoped build/platform references

## License

MIT License
