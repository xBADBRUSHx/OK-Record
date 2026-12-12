# Contributing

OK-Record is a Photoshop UXP Hybrid plugin for canvas snapshots and timelapse export. See [Architecture.md](Architecture.md) for the current UXP, native and storage contracts.

## Before You Start

- Do not commit Adobe SDKs, Photoshop SDKs, generated `.uxpaddon` files, `.ccx` packages, release archives, capture frames, export videos, PSD/PSB documents, or local logs.
- Download the Adobe UXP Hybrid SDK yourself and point `UXP_HYBRID_SDK` to that local folder.
- Isolate platform-specific behavior and preserve the other supported platforms.
- Refactors, host-specific fixes and bounded retries can proceed within the existing behavior and support policy. Keep failures visible and test the cases that trigger and stop a retry.
- Discuss changes to the drawing workflow, output quality, supported versions or handling of existing recordings before implementing them. Never silently skip frames, switch sources or migrate user data. Use copies for recovery tests because scanning can move damaged tail files and rebuild the manifest.

## Verification

Start with the affected behavior and its failure cases. Use the platform checks below for integration. For changes involving the host, follow the relevant [Photoshop checks](packaging/RUNTIME_SMOKE_CHECKLIST.md) and identify the exact package or development build tested.

### Windows

```powershell
$env:UXP_HYBRID_SDK = "C:\path\to\uxp-hybrid-plugin-sdk-main"
.\tools\verify-local.ps1 -HybridSdkPath $env:UXP_HYBRID_SDK
```

### macOS

```bash
export UXP_HYBRID_SDK="/path/to/uxp-hybrid-plugin-sdk-main"
bash tools/verify-local-mac.sh --hybrid-sdk "$UXP_HYBRID_SDK"
```

For a macOS build or host failure, collect diagnostics before filing an issue. Review the logs for private information before sharing.

```bash
bash tools/collect-mac-diagnostics.sh \
  --verify-log mac-verify.log \
  --package-log mac-package.log \
  --output-root "/path/to/your/test/output/root"
```

## Pull Requests

- Identify the affected UXP, native, shared contract, packaging or documentation behavior.
- Include the verification commands you ran and the relevant output summary.
- For macOS fixes, include macOS version, Apple Silicon or Intel, Photoshop version, UXP Developer Tool version, and whether runtime recording/export was tested.
- Prefer source changes and reproducible build steps over attaching binaries.
