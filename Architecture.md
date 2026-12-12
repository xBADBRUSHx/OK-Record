# Architecture

Last Updated: 2026-12-12

`Architecture.md` is the level-1 architecture contract map and the single architecture authority for OK-Record. Scoped docs may own build, packaging, or platform procedures, but they must not duplicate architecture truth.

## Product Boundary

Status: implemented

Contract: OK-Record is a Photoshop UXP Hybrid plugin for interval-based canvas snapshot recording and MP4 timelapse export. It is not real-time screen recording and does not record cursor, menus, dialogs, or other screen content.

Owners: `uxp/`, `native/`, `shared/recorder-contract.json`.

Topic docs:

- None. Keep product architecture truth in this file.

Code anchors:

- `uxp/main.js`
- `native/src/module.cpp`
- `native/src/storage_recovery.cpp`
- `native/src/export_progress.cpp`

Verification anchors: UXP panel smoke, shared contract test, native recovery/export-progress tests, Photoshop runtime acceptance.

Forbidden paths: CEP rewrite, real-time screen capture, browser automation as recorder core.

Predicted wrong defaults: Treating OK-Record as a screen recorder instead of a canvas snapshot recorder.

WHY: The product value is clean artwork-state snapshots that can survive interruptions and export later. Screen recording would capture unrelated UI, increase file size, and move ownership outside the current UXP/native recorder architecture.

## Product Naming

Status: implemented

Contract: `OK-Record` is the user-visible product spelling, including package names, release assets, project folders, and generated export file prefixes. `ok-record` is the technical slug for schemas, CSS classes, addon filenames, and web/update paths. `okRecord` is used for JavaScript identifiers, and `ok_record` is used for C++ namespaces. The stable install identity remains `com.badbrush.okrecord`.

Owners: `shared/recorder-contract.json`, `uxp/manifest.json`, `packaging/`, `docs/`, `native/src/export_runner.cpp`.

Code anchors:

- `shared/recorder-contract.json`
- `uxp/manifest.json`
- `native/src/export_runner.cpp`

Verification anchors: shared contract test and residual source scan for the old space-separated product spelling and retired export prefixes.

Forbidden paths: three-letter abbreviation, user-facing space-separated product spelling, or retired Stage-era naming without explicit user approval of a product rename; cosmetic manifest-id changes.

Predicted wrong defaults: Renaming the install identity to match the visible product spelling.

WHY: The product should read as one branded project in user-facing surfaces and generated files, while technical identifiers still need platform-appropriate stable forms. Changing the manifest install identity would create upgrade and uninstall risk without improving the user-facing brand.

## UXP Shell And JS Domain

Photoshop can switch documents inside a modal operation without sending a document selection notification. A visible panel checks the step destination once per second. It only rescans after a folder change or explicit restoration. Ignore stale scan results after a switch or capture. Successful recording and manual step retries dismiss only their own failure notices.

Status: implemented

Contract: UXP owns Photoshop API calls, panel lifecycle, DOM events, and status display. Critical recording/export failures keep the bottom selectable detail notice and also show a native blocking alert so users cannot miss the failure. Successful export uses the compact completion dialog described under Native Export and retains selectable result details. The project save-folder picker uses the same local PSD/PSB requirement as recording and preserves project state on cancel. One UXP action opens the resolved sequence-frame, step-image or export folder. A failed save-folder selection or folder open displays a native alert and preserves existing panel details. Scheduled capture treats recognized document-read Photoshop `executeAsModal` host-modal collisions, such as an active Free Transform operation, as transient host-busy state: recording stays active, no blocking failure alert is shown, and the capture is retried shortly. Active recording document continuity is classified before capture from the locked recording context, the current document context, and Photoshop's locked document-reference validity. A `close` notification triggers bounded reconciliation but is not itself proof that the locked document closed. Closing the locked document ends recording normally without a failure alert, including when closure occurs after scheduled-capture preflight or while document pixels are being read. A confirmed close request remains authoritative until the in-flight capture settles. Frame-capture execution reports its failure phase to the scheduled-capture owner: document-read failures caused by a confirmed close become normal termination, while native frame-commit failures remain visible recording failures. Switching to another open document suspends scheduled capture without ending the locked timeline; returning to the locked document starts a full new sampling interval, unless the user manually paused or stopped recording. The locked Photoshop document ID is supplied to frame pixel reads so a switch during capture cannot source pixels from another document. Changing the locked document's own path or project identity remains a recording failure; temporary host document unavailability receives a bounded retry and never reuses the start-recording save-first error. Pure JS domain modules own recorder state transitions, target-duration export profile math, path policy, settings parsing, and painting timer rules. Native addon calls route through a single service bridge before entering UI workflow code. Application foreground/background color `set` events do not mark the canvas dirty; unknown and document/layer settings retain change detection. Deferred captures preserve their original force intent. Unknown errors (including Code 1000) remain visible; the latest failure is persisted by `uxp/services/capture-failure-log.js` with read/write phase and pixel-read substage, without artwork data.

Owners: `uxp/main.js`, `uxp/status-messages.js`, `uxp/panel-view.js`, `uxp/panel-dom.js`, `uxp/panel-styles.js`, `uxp/domain/`, `uxp/services/native-bridge.js`.

Topic docs:

- None. Keep UXP/domain architecture truth in this file.

Code anchors:

- `uxp/main.js`
- `uxp/status-messages.js`
- `uxp/panel-view.js`
- `uxp/panel-dom.js`
- `uxp/panel-styles.js`
- `uxp/recorder-scheduler.js`
- `uxp/domain/export-profile.js`
- `uxp/domain/path-policy.js`
- `uxp/domain/recording-context.js`
- `uxp/domain/settings-model.js`
- `uxp/domain/painting-timer.js`
- `uxp/domain/recorder-state.js`
- `uxp/services/native-bridge.js`

Verification anchors: JS syntax checks, UXP panel smoke, focused domain/status-message/native-bridge/panel-styles/panel-dom/panel-view/recording-context tests, shared contract test. The broad shared contract test is intentionally reserved for cross-layer, packaging, documentation, native protocol, and retired-surface sentinels.

Forbidden paths: durable storage truth in UI code, domain rules coupled directly to DOM nodes, Photoshop calls inside pure domain modules, plugin-data fallback for automatic recording, using `activeDocument.saved` as the "has ever been saved locally" gate, reintroducing separate sequence-frame and step-image save roots, applying a manual OK-Record project folder globally across unrelated PSD/PSB documents, treating every Photoshop `close` event as the active recording document closing, treating one zero-delay close recheck as document-lifecycle truth, clearing the locked recording context before an in-flight capture has settled, emitting capture-failure UI from both the frame executor and scheduled-capture owner, masking native frame-commit errors as normal document closure, or reusing the start-recording save-first message for runtime document closure.

Predicted wrong defaults: Splitting into generic managers before there is a real domain boundary.

WHY: The OK-Record project folder is the user-visible continuity boundary, but the default directory must follow the current saved PSD/PSB to prevent a new document from silently writing into the previous document's timeline. A manual project-folder selection is scoped to the current document identity; artists who use incremental PSD/PSB saves can still continue one project by explicitly choosing that same OK-Record folder in each saved variant.

Implemented owner split:

- `uxp/domain/export-profile.js` owns target-duration export timing, source-frame hold previews, representative-frame count previews, and profile normalization.
- `uxp/domain/path-policy.js` owns native path helpers, saved-PSD project roots, and bilingual recording/step directory names.
- `uxp/domain/recording-context.js` owns local PSD/PSB document identity, the OK-Record project output directory, document-scoped manual project-directory overrides, recording output context, active-session/current-document matching, and pure active-recording continuity classification. It intentionally ignores `activeDocument.saved` because that flag means "saved since last edit", not "has a local file path". Default recording roots are derived from the current saved PSD/PSB path. A manual project root applies only when the persisted `frameOutputDocumentKey` matches the current document key, so incremental PSD/PSB saves can continue one project only after the user explicitly selects that project folder for the current document; active recording writes still lock to the currently opened document identity to prevent accidental writes after a document switch. UXP supplies Photoshop document-reference validity to the pure continuity classifier and uses the same reconciliation result from close notifications, capture preflight, and pre-commit capture failure handling. `uxp/main.js` retains a confirmed close request until the in-flight capture settles and owns the single failure-notice decision, so closing an unrelated document cannot stop the active timeline, closing the locked document cannot be misreported as a capture failure, and a real native write failure is not hidden by a concurrent close.
- `uxp/domain/settings-model.js` owns persisted panel settings defaults and normalization. Adobe scopes the plugin data folder by Photoshop major version, install channel, and plugin ID. Settings and the painting timer use the storage supplied by the current host.
- `uxp/domain/painting-timer.js` owns timer state transitions and restoration. Recording and timing share one document subscription. Both ignore foreground and background color picks. Timer activity updates memory immediately. The one-second tick saves changed state, coalescing slow writes to the latest snapshot. Start, idle, pause and end save immediately. Disposal drains outstanding writes. Abrupt termination can lose the latest unsaved activity.
- `uxp/domain/recorder-state.js` owns recorder state transitions and active/busy predicates.
- `uxp/services/native-bridge.js` owns the native addon call boundary.
- `uxp/status-messages.js`, `uxp/panel-view.js`, `uxp/panel-dom.js`, and `uxp/panel-styles.js` own status copy, panel construction, DOM helpers, and panel styling.

### Timeline identity and actions

- Start and resume share preflight. Lock the clicked document ID and normalized path across settings restoration, then check the project after asynchronous setup. The first successful capture starts the timeline. Resuming before that capture retries it immediately. Normal resume waits a full interval. A panel remount preserves a manual pause and active work.
- The default project strips the document extension. New frame sidecars record only the optional `documentExtension` for this decision. On a PSD/PSB conflict, ask whether to append or select another directory. On legacy timelines without that field, the presence of the same-name sibling triggers the choice. A manually selected project already represents an explicit binding. No existing directory is renamed.
- Button and menu clear share one confirmation naming the document and frame directory. Refuse an unrelated or busy document and check the target again after asynchronous cleanup and addon loading. An unavailable action must leave an active export and its status intact.
- The update badge stays independent of the selectable notice. Late checks keep existing recovery, error and export details visible. Invalid numeric commits restore the actual values with an explanation. Input drafts and focus precision are preserved.

### Panel Controls

The compact panel requests 320x520 logical CSS pixels for its initial docked/floating size, with a 280x200 minimum. Photoshop owns the actual panel/window size; folding content does not resize it. The primary timer/recording/sampling actions stay visible at 36px height, common text is 14px, group titles are 16px, and panel padding is 10px. Layout fills the available width and scrolls when height is insufficient. All numeric inputs reserve 60 logical pixels. Unfocused fields show at most two decimal places without trailing zeroes; focused native editing shows the precise text. Longer values use the native editor's own text scrolling.

Recording and export groups start collapsed. Their quiet native button headings own expansion through `aria-expanded`/`aria-controls`, without custom keyboard activation. Collapse hides the existing body without rebuilding controls or changing recording settings. `uxp/panel-view.js` retains expanded group IDs in memory across panel remounts; no new persisted setting is introduced. WHY: reducing blank space and hiding infrequent settings frees drawing space while keeping text and native interaction readable; scaling the entire panel would shrink click targets. The update badge occupies width only when visible, so a centering spacer cannot squeeze the timer in narrow panels.

`uxp/panel-dom.js` owns one native button entry: `createButton` uses built-in UXP `sp-button variant="secondary"` for panel/dialog actions and `variant="warning"` for clearing sequence frames. This provides the accepted outlined appearance and red destructive action through the host. The host owns keyboard/focus/press/disabled behavior and click modifiers, including the painting timer's Alt-click end action; no synthetic activation or pointer-modifier reconstruction is retained. The shared click handler checks the native disabled property before invoking an action.

Presets use native `select`/`option`. Numeric fields use one always-visible native `input type="text"` in normal layout. `panel-dom.js` owns the precise edit text, last presented text and editing flag in a per-input WeakMap. `setNumericInputValue` writes the precise value; `getNumericInputValue` is the shell's numeric read boundary and never treats an unchanged rounded presentation as a new edit. Focus presents exact text, input events keep drafts untouched, and blur presents at most two decimals; change invokes the business handler once before any unfocused formatting. Both blur/change orders preserve precision and controller corrections. Native widgets own their surface, alignment, focus, selection and disabled behavior; there is no passive readout, hidden editor, absolute-positioned overlay, focus forwarding, timer or synthetic edit event. Committed recording settings remain in the existing domain state; the WeakMap is transient field presentation/edit state, not a persisted store. No custom dropdown overlay or selector disposal is retained. Recording state, sampled count, timer total and export result remain visible; active step capture says `正在采样…`. The three primary actions use the native `icon` slot for status dots: red for active timing/recording or recording failure, green for timer readiness or saved manual samples, and yellow for paused/idle timing, paused/away recording or in-flight sampling. No state reserves an empty icon slot. Label updates reuse their node and preserve the icon; unchanged text and icon classes are not reassigned. Progress remains in its existing separate display. Per-frame hold recalculation commits on native `change`, because recalculating on every `input` rewrites an in-progress decimal such as `2.`. Status-only `updateControlState` refreshes never write this field. Explicit profile/settings initialization owns timing synchronization; timeline commits and asynchronous recovery compare effective export frame counts before/after applying their result and update the hold display only when that count changes. The selected external source takes priority over local recording counts. WHY: painting-timer idle transitions and unchanged background scans must not erase uncommitted edits; native frame commits must still refresh derived timing, including the first frame.

`uxp/panel-styles.js` owns layout, text hierarchy, status-dot colors and explicit Windows/macOS font families. Buttons, presets and numeric inputs retain native surfaces and interaction feedback; do not repaint their backgrounds, borders, corners or hover/focus states. Numeric inputs remain visible and in normal flow, including while unfocused or disabled. UXP documents that text-edit alignment cannot be overridden.

WHY: Display rounding must not become calculation or storage rounding: a 0.001-second source hold can display as 0 while its precise getter remains positive. The shell must pass unformatted values to numeric controls and split/recombine duration without millisecond rounding. Duration seconds are validated as 0 <= seconds < 60, even when an unchanged 59.999999 displays as 60. Native events, exact text on focus and one numeric getter avoid a second visual layer while preserving editing and export precision. The creator reported that v1.0.17 numeric fields could not be edited. Its transparent native editor plus right-aligned readout depended on opacity, overlap and pointer hit testing that local DOM mocks did not establish in Photoshop. This path is removed rather than supplemented with focus forwarding. Reliable native editing takes priority over the previously requested right-aligned transparent display; the exact failing host mechanism remains unproven. One built-in button family and native icon slots preserve status feedback and timer modifiers without per-tick widget reconstruction. Persistent text inputs preserve fractional values such as `0.909` and `0.000001`; existing JS handlers own numeric validation instead of relying on UXP numeric widgets or browser-style HTML5 validation.

References: [built-in UXP button variants and icon slots](https://developer.adobe.com/photoshop/uxp/2022/uxp-api/reference-spectrum/spectrum-uxp-widgets/user-interface/sp-button), [native numeric-field limitations](https://developer.adobe.com/photoshop/uxp/2022/uxp-api/reference-spectrum/spectrum-uxp-widgets/user-interface/sp-textfield), [text-edit alignment restriction](https://developer.adobe.com/uxp/uxp-api/reference-css/styles/text-align), [native text-edit layering restrictions](https://developer.adobe.com/photoshop/uxp/2022/uxp-api/known-issues), [opacity visibility warning](https://developer.adobe.com/photoshop/uxp/2022/uxp/reference-css/Styles/opacity/). Verify in Photoshop using `packaging/RUNTIME_SMOKE_CHECKLIST.md`; browser previews and mock tests cannot prove native focus, editing, rendering, icon-slot updates or host performance.

### Capture Color Contract

Step-image capture snapshots the document identity and its output directory together before any asynchronous preparation. The controller validates that same context after preparation, at modal entry, after pixel read and before native commit. A switched or closed document cancels the sample before its data can be written to another document's project. The step-save operation owns its busy indicator separately from timeline Recording/Paused state; overlapping saves cannot retire the first operation. Disposal prevents late capture work from committing or updating the retired view.

`uxp/services/canvas-capture.js` owns the Photoshop composite read. Automatic recording requires an 8-bit-per-channel local PSD/PSB at start, on resume and on every modal read. Reject unknown or unsupported depth before `getPixels` and validate the returned RGB/RGBA handle before `getData`. Photoshop 25.12 can crash on invalid CMYK handles. No operation changes the source document, profile, history, layers or active document.

Manual PNG steps retain 8-bit and 16-bit document support. Request source depth with `componentSize: -1` to preserve transparency on layered 16-bit composites. Only the manual 16-bit path rounds and clamps `fullRange: false` samples (including alpha) from 0..32768 to 0..255. The native writer gets an owned RGB8 or RGBA8 buffer before the Photoshop handle is released. Reject HDR input. Existing frame export and painting time are independent of the open document's bit depth.

Photoshop converts non-RGB and untagged composites to sRGB on read. Tagged RGB retains the source profile. Native JPEG and PNG writers embed the corresponding ICC profile. Both Windows and Mac export check embedded profiles against recording metadata.

Verification covers [panel workflows](tests/uxp-panel-smoke.test.js), [color fixtures](tests/native-frame-color.test.cpp) and [Photoshop checks](packaging/RUNTIME_SMOKE_CHECKLIST.md). Test real artwork at full size and scaled, alpha and profiles, unchanged source state, rejected formats and disposal.

## Native Storage And Recovery

Clear/reset owns recovery-plan retirement: an explicit clear first records `recovery/clear-in-progress.txt`, moves unfinished plans into `recovery/retired/` without discarding quarantined bytes, then clears the live frames and manifest. Scan/write/export reject an unfinished clear until clear is retried. Missing old source files must not prevent retiring a plan. Metadata is parsed as complete JSON with the v1 schema and required typed fields before it can establish a committed frame. `RecoverAndCollectCommittedFrames` reuses one validated, sorted run for the current scan, append or export. It falls back to a strict disk scan after a quarantine or ambiguous result. There is no cross-call cache. A gap leaves the prior manifest in place and blocks append and export. The panel reports the missing index. Only an explicit clear retires unfinished recovery plans.

The `scan_steps` summary reads filenames to count steps and locate the last index without decoding images. Step numbers have a minimum of three digits. Export checks the files, including numbering continuity. A transition from `step_999.png` to `step_1000.png` is valid. Ordinary sequence scans return `exportsDir` so panel and encoder use the same directory. Unavailable selected sources stay selected until the artist changes the source.

Export selection uses the read-only native `inspect_recording_project` boundary before scanning. Managed projects, recording roots and their frames directories retain timeline identity and use native timeline recovery/export; ordinary image sequences use the sequence path, and ambiguous roots fail explicitly. The panel's “使用当前录制时间线” action explicitly clears a previous external source preference. Export failures after quarantine carry recovery count, directory and reason on the native Error so the panel can still explain the filesystem change.

Status: implemented

Contract: Native storage owns frame writing, metadata writing, manifest summaries, timeline scanning, and recovery. In v2, a frame is committed only when its metadata sidecar is valid. Orphan frame files are reported and ignored instead of invalidating the entire timeline. The explicit scan/write/timeline-export boundary may quarantine a confirmed damaged contiguous terminal suffix after a complete valid prefix starting at frame 1. `CollectCommittedFrames` remains strict. Middle corruption, missing indices, ambiguous duplicates and I/O errors never authorize discarding frames. Original bytes and a resumable plan are retained under `recovery/tail-*`; interrupted uncommitted next-write artifacts are preserved under `recovery/interrupted-*`. Recovery counts and paths are returned for a visible UI notice. Validation checks metadata and file length, not full JPEG/PNG decoding; same-length pixel corruption is outside this boundary. Recovery plans support process interruption; no power-loss durability guarantee is made.

Owners: `native/src/module.cpp`, `native/src/storage_recovery.cpp`, `native/src/storage_recovery.h`.

Topic docs:

- None. Keep storage/recovery architecture truth in this file.

Code anchors:

- `native/src/storage_recovery.cpp`
- `tests/native-recovery-scan.test.cpp`

Verification anchors: native recovery scan tests for orphan frames, gapped sessions, valid prefix recovery, and manifest rebuild.

Forbidden paths: frame-file-only commit authority, silent recovery guesses, automatic migration of old session internals in the v2 core.

Predicted wrong defaults: Marking the whole timeline invalid because a trailing orphan frame exists.

WHY: Crashes can occur after a frame file is written but before metadata is written. Metadata sidecars are the commit boundary because they let recovery distinguish committed frames from orphan files without guessing.

Clean-state decision: v2 does not automatically migrate old panel settings, old manifest internals, or old `Record_*` internals. Existing user files are not deleted or rewritten. Usable old raw-frame directories remain manually exportable as an implemented compatibility path, but there is no migration framework.

## Native Export

Status: implemented

Contract: Native export owns frame-set discovery, representative-frame sampling for short target durations, FFmpeg discovery, structured argv command assembly, logs, progress parsing, aspect-ratio normalization, and output publishing. Timeline export and directory export share one FFmpeg runner while keeping frame discovery separate in `export_frame_set.*`.

Owners: `native/src/module.cpp`, `native/src/export_task.cpp`, `native/src/export_task.h`, `native/src/export_frame_set.cpp`, `native/src/export_frame_set.h`, `native/src/export_runner.cpp`, `native/src/export_runner.h`, `native/src/export_progress.cpp`, `native/src/export_progress.h`.

`native/src/aspect_ratio.h` groups both recordings and ordinary images. Padding is offered first. Filtering requires a confirmed ratio and the native exporter rechecks that it still has the most frames. Ties require an explicit choice. Count original images, aspect exclusions, sampled-out images, representative images and encoded video frames separately.

The JS preview and native encoder use one frame budget, `round(target seconds × output fps)`. Keep every eligible image if it fits. Otherwise sample uniformly with endpoints. Actual duration is the encoded frame count divided by output fps. Source hold edits retain their full precision and the requested duration stays distinct from the encoded duration.

Automatic capture caps the canvas long edge at the selected preset. Export caps the stored frames the same way. Older recordings may already contain enlarged frames. Manual step PNGs retain their original size.

Video uses 8-bit limited-range H.264 YUV 4:2:0 with BT.709 primaries and matrix and an sRGB transfer tag. Both JPEG and PNG paths preserve sRGB tone values. Other color profiles are converted to sRGB using the embedded profile or recording metadata. Transparency is composited on white. Export uses the selected frame snapshot, displayed image orientation, and requested output frame count across canvas size changes.

Each addon environment owns one asynchronous export task. Frame discovery, staging and FFmpeg run on its native worker; only result/error construction runs on the scripting queue. Storage mutation entrypoints cannot race an active export. Cancellation checks belong to native work and terminate/reap the export's FFmpeg process; cleanup is restricted to this task's temporary artifacts. Source frames and previously published videos are preserved. Final MP4 publication is the success boundary, including when cancellation arrives afterward. Environment termination cancels and joins the worker and prevents completion into a closed environment.

The task owns a mutex-protected progress snapshot and monotonic elapsed time. The worker reads bounded complete FFmpeg progress reports; `get_export_progress` exposes the in-memory snapshot, not file reads on the UXP thread. UXP polls only during export and renders preparation, encoding percentage and saving. Only a resolved, published export displays 100%. Panel hide/show preserves the task; disposal cancels it and invalidates late UI updates. The encoder supplies progress independently of timer ticks.

UXP modal settlement owns removal of the completion-dialog DOM node. A close request leaves the node attached through settlement, including panel remount; removing it immediately causes a real UXP detached-node rejection. The normal completion dialog says “视频已导出” with “打开导出目录” and “确定”. Its open action uses that completed result's directory. Dismissing or failing to open the directory cannot change export success. Recovery information and diagnostics remain available outside the short dialog. Recording, step capture and the painting timer remain independently accessible.

Topic docs:

- None. Keep export architecture truth in this file.

Code anchors:

- `native/src/module.cpp`
- `native/src/export_frame_set.cpp`
- `native/src/export_runner.cpp`
- `native/src/export_progress.cpp`

Verification anchors: native export frame-set discovery checks inside the native export-runner test, native export-progress tests, native export-runner smoke, `packaging/RUNTIME_SMOKE_CHECKLIST.md`, bundled and PATH-based FFmpeg checks.

Forbidden paths: shell-string FFmpeg commands, duplicated FFmpeg runner logic, export logs outside the timeline/directory export root.

Predicted wrong defaults: Reintroducing `Record_*` as the recording unit, or merging timeline and directory frame discovery instead of only sharing the FFmpeg runner.

WHY: A drawing document should export as one continuous timelapse across pauses and restarts, while the user-facing target video duration should remain controllable even when the source timeline has many frames. Timeline export and arbitrary sequence export have different discovery rules, but they share the same FFmpeg execution, representative-frame sampling, progress, log, and publishing semantics.

## Documentation And Build Routing

Status: implemented

Contract: Root docs route development work. `docs/index.html` is the single user-facing documentation source for GitHub Pages and packaged local help. `docs/update.json` is the static GitHub Pages update manifest consumed by the UXP panel for update reminders only. `packaging/INSTALL.md` owns install/package contents. Build and packaging scripts copy `docs/index.html` and `docs/images/` into the installed plugin payload without becoming architecture truth.

Public GitHub source uploads expose `Architecture.md` as the single development canon. Public installation, release, and contribution instructions are operational entry points, not parallel architecture authorities. Keep local collaboration docs (`AGENTS.md`, `PLAN.md`, `Checklist.md`, `docs/README.md` and its Chinese mirror) and scoped macOS notes (`docs/mac-build.md` and its Chinese mirror) on the maintainer's disk, outside the tracked public source. The public `README.md` and `README.en.md` contain the Mac source-build commands so a public clone remains buildable.

Owners: `README.md`, `AGENTS.md`, `Architecture.md`, `PLAN.md`, `Checklist.md`, `docs/README.md`, `docs/index.html`, `docs/update.json`, `docs/images/`, `packaging/INSTALL.md`, `packaging/`.

Topic docs:

- `docs/README.md`
- `docs/mac-build.md`
- `docs/update.json`
- `packaging/INSTALL.md`

Code anchors:

- `packaging/build-release.ps1`
- `tests/recorder-contract.test.js`

Verification anchors: docs routing review, contract test, open-source audit, package manifest inspection.

Forbidden paths: un-routed planning docs, duplicate active plans, treating user docs as the architecture source of truth.

Predicted wrong defaults: Recreating a second HTML documentation source under `uxp/docs/` or adding a new planning file outside the root doc chain.

Retired documentation paths: `docs/v2-architecture.md` and `docs/zh-CN/v2-architecture.md` were duplicate scoped architecture mirrors. Their stable contracts now live in this file, so they must not be recreated as parallel architecture authorities.

## Windows Customer Diagnostics

Contract: The standalone Windows collector runs without the plugin, produces a local ZIP for manual email, and reads only app/version information, exact OK-Record installation evidence, filtered UPIA registration and bounded matching Photoshop UXP log excerpts. It never changes Adobe registration, installs/removes plugins, copies artwork or uploads data. Missing evidence and collection limits are explicit; installation, registration and actual host loading remain separate claims. Existing v1.0.5 sampling failures have no dedicated persistent log, so collection cannot reconstruct errors Adobe did not record.

Owners: `tools/windows-diagnostics/`, `packaging/build-windows-diagnostics.ps1`. Procedures and source references: `packaging/INSTALL.md`. Verification: `tests/windows-diagnostics.test.ps1`, packaged Windows PowerShell 5.1 collection and ZIP inspection.

WHY: A tool that depends on opening the plugin cannot diagnose a plugin missing from Photoshop's menu. The ZIP contains allowlisted text reports rather than raw Adobe directories or user project files; the user reviews and sends it manually. Payload hashes use the installed manifest for consistency checks and are not proof of an authentic release.

## Verification Baseline

Minimum architecture verification uses the smallest checks that prove the touched owner path:

```powershell
node --check uxp\main.js
node --check uxp\status-messages.js
node --check uxp\panel-styles.js
node --check uxp\panel-dom.js
node --check uxp\panel-view.js
node --check uxp\services\native-bridge.js
node tests\uxp-panel-smoke.test.js
node tests\panel-styles.test.js
node tests\panel-dom.test.js
node tests\panel-view.test.js
node tests\native-bridge.test.js
node tests\recorder-contract.test.js
node tests\status-messages.test.js
node tests\recorder-scheduler.test.js
.\tools\test-native-recovery-scan.ps1
.\tools\test-native-export-progress.ps1
.\tools\test-native-export-runner.ps1
.\packaging\verify-installed-payload.ps1
.\tools\open-source-audit.ps1
git diff --check
```

Focused domain tests:

- `tests/export-profile.test.js`
- `tests/path-policy.test.js`
- `tests/recording-context.test.js`
- `tests/settings-model.test.js`
- `tests/painting-timer.test.js`
- `tests/recorder-domain.test.js`
