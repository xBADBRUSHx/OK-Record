# OK-Record Install And Package Notes

OK-Record is distributed as two GitHub Release `.ccx` installers and one local user-package `.zip` that contains both installers plus the local user guide.
The local ZIP includes `packaging/USER_PACKAGE_README.txt` as `README.txt`. Keep it focused on installation and help.

## Build On Windows

From the repository root:

```powershell
$env:UXP_HYBRID_SDK = "C:\path\to\uxp-hybrid-plugin-sdk-main"

.\packaging\build-release.ps1 `
  -HybridSdkPath $env:UXP_HYBRID_SDK `
  -ReleasePackageName "OK-Record"
```

The build writes files under `dist/`:

- `dist/release/OK-Record/`
- `dist/OK-Record.ccx`

Local verification runs by default. Do not publish a package built with `-SkipVerify` as a user release.

The Windows x64 Release addon builds the SDK utility and addon sources with the static MSVC runtime. The host owns its buffers and handles, which the addon uses through the SDK interface. Check the packaged addon for dynamic MSVC runtime imports.

To build the no-setup package with bundled FFmpeg:

```powershell
$env:UXP_HYBRID_SDK = "C:\path\to\uxp-hybrid-plugin-sdk-main"

.\packaging\build-release.ps1 `
  -HybridSdkPath $env:UXP_HYBRID_SDK `
  -ReleasePackageName "OK-Record_with-ffmpeg" `
  -BundledFfmpegPath "C:\path\to\ffmpeg.exe"
```

When `-SealedDate` is omitted, the build records `docs/update.json` `releaseDate` in `release-manifest.json`.

The bundled package places FFmpeg under `vendor/ffmpeg/win/x64/` inside the plugin payload. Runtime export uses that bundled executable first and falls back to system `PATH` only when no bundled executable is present.

After both `.ccx` installers exist, build the local user package:

```powershell
.\packaging\build-user-package.ps1
```

The builder checks each installer against its release manifest, verifies the file hashes and compares the shared files byte for byte by SHA-256. The addon, scripts, help and images must agree even when the installers have the same version or Git commit. Only the release manifest and bundled FFmpeg files may differ. Build both variants from the same checkout and native binary.

The ZIP takes its version, guide and guide images from the verified installers. A later change to the checkout’s documentation or `docs/update.json` cannot change those files. The update feed only advertises published versions.

The user package is local distribution material. Do not upload the user-package `.zip` to GitHub Releases; upload the two `.ccx` installers directly.

## Install On Windows

For normal users, download one `.ccx` installer from GitHub Releases and install it with Creative Cloud Desktop.

Choose the package variant based on the user:

- `OK-Record_with-ffmpeg.ccx`: recommended installer package for normal users. FFmpeg is included for MP4 export.
- `OK-Record.ccx`: lightweight installer. FFmpeg must be installed separately and available from `PATH`.

For the lightweight package, Windows users can install FFmpeg with:

```powershell
winget install --id Gyan.FFmpeg.Essentials -e --source winget
```

For development inspection, load `dist/release/OK-Record/` in UXP Developer Tool.

## Package Contents

A Windows package should contain:

- `manifest.json`
- `main.js`
- `status-messages.js`
- `panel-dom.js`
- `panel-view.js`
- `panel-styles.js`
- `recorder-scheduler.js`
- `domain/`
- `services/`
- `docs/index.html`
- `docs/images/`
- `OK-Record-User-Guide.html`
- `icons/`
- `win/x64/ok-record-addon.uxpaddon`
- `release-manifest.json`
- `INSTALL.md`
- `RELEASE_NOTES.md`
- `RUNTIME_SMOKE_CHECKLIST.md`

The no-setup package also contains:

- `vendor/ffmpeg/win/x64/ffmpeg.exe`
- FFmpeg runtime DLLs when required by the chosen FFmpeg build
- `vendor/ffmpeg/THIRD_PARTY_NOTICES.md`
- At least one FFmpeg license file copied from the source build; the bundled build stops if none is found beside `ffmpeg.exe` or in its parent directory

`OK-Record-User-Guide.html` is a root-level copy of the user guide for users who unzip the package and want to open the instructions directly. The plugin runtime still opens `docs/index.html`.

## Verify Installed Payload

After loading or installing the package, compare the installed payload against the package:

```powershell
.\packaging\verify-installed-payload.ps1 `
  -ReleaseDir "dist\release\OK-Record" `
  -InstalledPluginDir "<installed OK-Record plugin directory>" `
  -OutputPath "dist\OK-Record-installed-payload-verification.json"
```

Release readiness still depends on a real Photoshop smoke test.

## Trial builds and output safety

Set `-PackageVersion <version>` on Windows or `--package-version <version>` on macOS for a local trial. Both builders update the staged manifest before computing hashes and leave `uxp/manifest.json` and `docs/update.json` unchanged. Check the CCX and release manifest versions together before testing.

The builders stage outputs on the destination volume. After the checks pass, they replace only the selected package and its associated files. If a replacement fails, the builder attempts to restore the previous files. A rollback error reports the backup directory to retain for recovery. Use a distinct name or output root to keep a successful earlier build.

## Local macOS test diagnostics

Run `bash tools/collect-mac-diagnostics.sh --verify-log mac-verify.log --package-log mac-package.log --output-root "/path/to/output"` on a Mac with Node.js. The output root is the parent of `延时录制_Recordings`. All inputs are optional. Use `--extra-log` for additional logs, `--dist-root` for a custom build directory and `--out-root` to change the report destination.

The local `.tar.gz` contains only `report.json`. It lists tool versions, architecture, SDK configuration status, release versions and error counts or flags. It checks the last 64 KiB of up to 16 selected text logs and the four newest export logs or progress files. It omits raw text, paths, filenames and artwork. Missing or skipped logs can hide an older error. Inspect the report locally and share only relevant details. Nothing is uploaded.

## Standalone Windows Customer Diagnostics

Build independently of the plugin/SDK with Windows PowerShell 5.1:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File tests\windows-diagnostics.test.ps1
powershell.exe -NoProfile -ExecutionPolicy Bypass -File packaging\build-windows-diagnostics.ps1
```

Send `dist/diagnostics-tool/OK-Record_DiagnosticTool_1.1.0.zip` to the customer. The builder writes exactly four source files, normalizes CRLF and adds UTF-8 BOM to PowerShell/Chinese text for Windows PowerShell 5.1. It replaces only its named generated ZIP/checksum after successful staging; plugin installers and historical packages are unaffected.

Customer flow: fully extract the tool, open the affected Photoshop, double-click `Start-Diagnostics.cmd`, select the symptom, optionally describe the action/time, then click the collection button. The result is a new `OK-Record_Diagnostics_<timestamp>_<id>.zip` on the Desktop. The customer reviews and emails that ZIP to the sender, with an error screenshot if available. No destination email is embedded and nothing is uploaded. A blocked script or collection failure should be reported with a screenshot; do not ask customers to disable security software.

The collector uses current-user UXP payload roots, shared External/current-user External roots, and detected Photoshop Plug-ins directories. It discovers the exact manifest ID `com.badbrush.okrecord`, never edits `PluginsInfo`, and queries UPIA only with `/list all`. It scans at most 500 directories/root, depth 4, checking a five-second budget between directory reads. Hashing allows 32 MiB/file, 64 MiB/plugin and checks a five-second budget between hashes; individual local file-system calls are not preempted. Network/reparse reads are excluded. UPIA has a combined process/pipe deadline of 15 seconds and a 64 KiB limit per output stream. Missing paths, access failures, mismatches and skipped hashes remain visible in the report.

Logs are limited to the two newest `UXPLogs_*.log` files across `%APPDATA%/Adobe/Adobe Photoshop <year>/Logs` (including CC year folders). Only the final 256 KiB/file is inspected and at most 100 matching lines/file, 2,000 characters/line, are kept. No context lines or unrelated raw logs are copied. Recent-file selection may miss an older or parallel-host failure. A report may lack enough evidence to explain Code 1000. Registration and disk presence also do not prove Photoshop loaded the panel.

The report entries are `report.txt`, `environment.json`, `plugins.json`, `registration.txt`, `adobe-log-excerpts.txt`, `collection-notes.txt`, and `capture-failures.json`. They contain versions, installation paths, file hashes and relevant excerpts. No artwork, recording data, plugin settings, account database or full environment dump is included. Common profile paths/email/token patterns are masked; this is not complete anonymization of custom paths or free text. The customer can inspect the ZIP before sending. Installed release-manifest hashes are consistency evidence, not independent release authentication.

For automated local validation, `Collect-Diagnostics.ps1 -NonInteractive -OutputDirectory <existing directory> -Issue <text>` runs the same collector without dialogs/Explorer. This is a developer entry; customers use the launcher.

Adobe references: [UPIA list command](https://helpx.adobe.com/creative-cloud/apps/integration-with-other-apps/manage-plugins/list-plugins-using-upia-tool.html), [UXP installation](https://developer.adobe.com/uxp/guides/how-to/distribution/install/), [Photoshop log location confirmed by Adobe staff](https://forums.creativeclouddeveloper.com/t/where-are-uxp-logs-stored/5925).

Diagnostic tool 1.1.0 also collects the fixed `capture-failure.json` from this plugin's PHSP External/Developer PluginData directories (64 KiB limit, schema checked, same redaction). Plugin builds with capture failure logging persist the latest fatal scheduled or manual capture, including its target width and failure phase. A missing record does not prove there was no failure.
