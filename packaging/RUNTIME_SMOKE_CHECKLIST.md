# OK-Record Runtime Smoke Checklist

Run this checklist in Photoshop after loading or installing the release package.

## Environment

- [ ] For the lightweight Windows package, FFmpeg is available from `PATH` as `ffmpeg.exe`.
- [ ] For the no-setup Windows package, `vendor/ffmpeg/win/x64/ffmpeg.exe` is present in the installed payload.
- [ ] On macOS source builds, FFmpeg is available from `PATH` as `ffmpeg`.
- [ ] Photoshop opens the OK-Record panel without UXP errors.
- [ ] The loaded plugin payload matches the release package when payload verification is available.

## Native Panel Controls Across Photoshop Versions

- [ ] On a 1920x1080 display, test Windows scaling at 100%, 125%, 150% and 200%, including moving between monitors. Check widths 280/320/450 and heights 240/520: primary actions remain readable; settings scroll when expanded. A remembered Photoshop window may retain its previous size; resize it manually for these cases.
- [ ] Recording/export groups initially collapse; mouse and native Tab/Enter/Space expand/collapse each heading once. Confirm fields retain edited values, focused edits commit normally, recordings/exports continue, and panel hide/show preserves each group's current expansion. Folding changes content only, not the floating window's outer size.
- [ ] At 280px width, show an available-update badge and check that timer text and the download entry fit. Inspect `0.909`/`0.000001`, duration seconds, Chinese directory buttons and preset wrapping without clipping or overlap.

- [ ] Run on Photoshop 27.11 and an older supported host; record exact versions, OS and display scaling. Browser and mock checks do not prove native rendering or interaction latency.
- [ ] All panel, update/notice and completion-dialog actions use built-in UXP Spectrum buttons with the accepted outlined appearance. The clear action uses native `warning` for red text/border. Check native hover/press/focus feedback and disabled contrast without clipped text.
- [ ] Inspect timer dots (active red, ready green, idle/paused yellow, none before start/after end), recording dots (active/error red, paused/away yellow, none when idle), and manual-sampling dots (sampling yellow, saved green, none before any samples). Labels and counts stay synchronized. Repeated clock ticks must retain the icon, and remount must restore the current status.
- [ ] On Windows 11 with Photoshop 2025, start the timer and change the canvas, then pause and resume with ordinary left-clicks. Hold Alt and left-click the timer to display the total. Repeat on the icon and text, then check restart and native Tab/Enter/Space activation. Record the exact Photoshop build and whether an Alt-click ended, paused, or left the timer unchanged. Check the completion dialog's dismiss and open-folder actions.
- [ ] Before and after replacing a package with the same plugin ID, verify the sampling and export settings in the same Photoshop major version and install channel.
- [ ] Open and switch both native presets repeatedly by mouse and keyboard. Escape/outside click cancel normally; selecting an option updates the setting once, and programmatic restoration does not emit a change.
- [ ] Check dropdown behavior at the panel edges, after scrolling/resizing and after hide/show. No plugin popup or global menu listener should exist.
- [ ] Enter `0.1`, `0.909` and `0.000001` in the per-frame field, then move focus to a preset/button. The persistent text input retains precision through the existing numeric owner; invalid/out-of-range values follow existing validation. Repeat the duration minute/second and recording-delay fields.
- [ ] On supported Photoshop versions, click into every numeric input and type, select, delete, paste and enter fractional values. Verify Tab/Shift+Tab, visible caret/selection and native focus feedback. Inputs must remain visible before/during/after editing; disabled fields cannot edit and re-enabled fields accept edits. No passive readout or invisible editor is used. Record exact host version and result; mock tests do not prove physical editing.
- [ ] Verify controller recalculations/restores and invalid-value normalization update the same native editor, including duration/hold coupling, input precision and panel hide/show; no duplicated edit event should remain.
- [ ] Recording/export state disables and re-enables native fields correctly; presets/settings persist across the existing lifecycle.
- [ ] Inspect normal and narrow widths: readable Chinese labels, native control text, automatic wrapping of the preset row, and scrollable content without overlapping actions.
- [ ] Compare repeated panel clicks, menu open/close and numeric editing in the creator's actual Photoshop workflow. Automated source/package checks are not a performance result.

## Capture And Storage

- [ ] Click `指定 OK-Record 保存目录` with a PNG or unsaved document active and confirm the local PSD/PSB prompt. Open a saved local PSD/PSB, open the picker, cancel, and confirm the project folder is unchanged.
- [ ] Try opening a missing output folder and confirm the alert explains the failure while existing export details remain visible.
- [ ] Open a saved local PSD/PSB and clear any manual sequence-frame output root.
- [ ] Start recording with a 1 second interval and confirm the first frame is written below the document folder.
- [ ] Confirm frames are written under `延时录制_Recordings/frames/`.
- [ ] Pause and resume recording; confirm frames continue in the same Record folder.
- [ ] While paused, click `指定 OK-Record 保存目录`, choose another project folder, and confirm the paused state ends before the new folder is restored or scanned.
- [ ] Stop recording and confirm `manifest.json`, `frames/`, `exports/`, `logs/`, and `temp/` are present.
- [ ] Run manual sampling and confirm `步骤图_Steps/step_001.png` is written when no manual step directory is set.

## Color Modes And Source Preservation

- [ ] On Photoshop 25.12, repeat automatic recording and full-size manual steps with layered RGB and CMYK documents in both 8 and 16 bits/channel.
- [ ] Compare the original mode, color profile, layer IDs/visibility, active history state and active document before/after capture; none should change.
- [ ] Verify PNG step transparency on an RGBA 16-bit gradient, and compare color/white-composite output against Photoshop's corresponding 8-bit rendering.
- [ ] Verify grayscale/Lab snapshots convert to RGB and RGB snapshots retain the profile returned by Photoshop.
- [ ] A 32-bit HDR document must show the explicit unsupported-format error without passing its data to the writer.
- [ ] Repeat the two-document recording continuity cases below while the locked original is CMYK.
- [ ] Measure a representative large 16-bit document; pixel reads, normalization and native writes must fit the user's intended sampling workflow.

## Export

- [ ] Click the sequence-frame folder button and confirm it opens `延时录制_Recordings/`.
- [ ] Select `延时录制_Recordings/` as the export source and confirm OK-Record resolves the latest valid Record frames.
- [ ] Export a short MP4 and confirm output is written under `exports/`.
- [ ] Confirm export success shows a dialog and leaves selectable details in the bottom notice.
- [ ] Confirm FFmpeg log and `.progress` files are written under `logs/`.

## Saved Document Gate

- [ ] Create a new never-saved document and confirm Start Recording shows the save-first warning without writing frames.
- [ ] Confirm the save-first warning appears in a dialog and remains selectable in the bottom notice.
- [ ] Save that document as a local PSD/PSB, make another canvas edit without saving again, and confirm recording is allowed.
- [ ] Close the saved document bound to the active recording and choose Save; confirm recording ends normally without a capture-failure dialog or another frame write.
- [ ] Repeat the active recording document close with unsaved edits, choose Don't Save just before the next sampling interval, and confirm the same normal recording shutdown without a delayed capture-failure dialog.
- [ ] Cancel a dirty-document close and confirm recording remains active.
- [ ] Close an unrelated document and confirm the locked recording remains active.
- [ ] While recording one saved PSD/PSB, switch to a different document and confirm sampling waits without an error or a frame from the other document. Return to the recorded document and confirm sampling resumes after a full interval.
- [ ] Use the panel flyout menu clear-frame action and confirm it shows a destructive confirmation before clearing the current document's sequence frames.

## CMYK Candidate Evidence - 2026-10-09

Local candidate: `OK-Record-1.0.6-CMYK-test.ccx` (bundled FFmpeg). Public version remains 1.0.5 pending acceptance.

- Photoshop 25.12.0 matches the customer's host. The old CMYK8 request returned error objects for colorSpace/pixelFormat and zero components; `getData` terminated Photoshop. Reproduction used disposable documents with no user documents open.
- The corrected production capture functions were embedded unchanged in a UXP script (source SHA-256 recorded in each report). Layered RGB8/16, CMYK8/16, Gray8, Lab16 and RGBA8 passed both full-size and scaled captures (14 cases). Mode, profile, layer identity/visibility/opacity, history and active document were unchanged.
- An invalid CMYK handle was rejected before `getData` and disposed without crashing. RGB32 is rejected with an explicit unsupported-HDR error; it is not converted by an invented tone-mapping rule.
- RGB16/CMYK16 gradient and alpha samples retained alpha values 4..255. Compared with Photoshop's RGB8 white composite, maximum per-channel difference was 1/255 for these samples (not a guarantee for arbitrary images).
- A layered 4000x3000 CMYK16 capture returned 48,000,000 bytes in 247 ms on this machine: getPixels 55 ms, getData plus quantization 192 ms. This excludes the outer copy, native encoding and disk write; it is not a sampling-rate guarantee.
- Source tests, native tests/build and package checks passed. Standalone UXP scripts cannot load the hybrid addon, so these host probes do not establish actual panel-to-native JPEG/PNG/video acceptance. Creator/customer tests through the installed candidate remain required, including real CMYK artwork and document switching.

Local raw evidence: `dist/cmyk-validation/original-25.json`, `production-25.12.0.json`, `color-performance.json`, and `build-candidate-1.0.6.log`. Generated fixtures/reports stay out of the public source upload.

### Installation And PS 2026 Follow-Up - 2026-10-09

- UPIA initially returned -631. After the creator confirmed Creative Cloud login, installation succeeded and UPIA listed OK-Record 1.0.6 enabled for PS 2023–2026. The installed payload, including bundled FFmpeg, matches the candidate. Installed identity is `com.badbrush.okrecord_1.0.6` under the current user's shared Adobe External root.
- PS 25.12 reported the installed 1.0.6 runtime loaded after restart. PS 27.3.1 discovered the installed version. The same 14 production capture cases also passed on PS 27.3.1; HDR rejection remains intentional.
- Adobe prohibits debugging an installed plugin. Loading the candidate's development directory failed on PS 25.12 with `invalid object`, but succeeded on PS 27.3.1. The following interactive automation therefore exercised the unchanged candidate files through development loading, not the installed runtime.
- On PS 27.3.1, panel click events recorded a layered CMYK16 fixture to two valid 1920x1440 JPEGs and a full-size 256x192 PNG. The PNG alpha range is 0..255. Manual capture preserved mode, profile, history and layer state. Switching to and editing an unrelated RGB document left the count at one and displayed `等待原文档`; returning resumed recording, and editing the CMYK fixture produced frame two. Pause worked.
- The export button was disabled with the existing saved export-source configuration. That configuration was preserved. Calling the candidate's production native bridge with the fixture timeline exported a 3-second, 30 fps H.264 MP4 using bundled FFmpeg. FFprobe counted 90 frames; full video decode exited 0. This proves native export, not export-source picking or the export-button/dialog flow.
- Disposable documents were closed without saving test edits, and the development session was unloaded. Installation hashes were verified again. Restart Photoshop before using the normally installed panel after this development session. Real-artwork acceptance and the installed panel's complete export UI flow remain open; no public release was performed.

Follow-up evidence: `installed-payload-1.0.6-final.json`, `production-27.3.1.json`, `panel-recording-flow-result.json`, `panel-images-verified.json`, `native-export-result.json`, `video-probe.json`, and `panel-cleanup-result.json` under `dist/cmyk-validation/`.

## Reliability Candidate Evidence - 2026-10-09

Internal candidate: `dist/reliability-20261009/OK-Record-1.0.7-reliability-test-lite.ccx`; no bundled FFmpeg, uses an existing PATH installation. Public version remains 1.0.5.

- Scheduler/panel behavior tests cover application color descriptors, actual layer `set` dirtiness, modal deferral, document continuity, Code 1000 at getPixels/getData, persistent scheduled-error records and fatal native-write number 9. Invalid session scan errors remain visible; recovery paths are shown in the panel notice.
- Native tests cover corrupt terminal JSON/image lengths, refusal of middle corruption/ambiguity, preservation of originals and next-write artifacts, and interrupted recovery-plan reentry. Full local verification/build passed; diagnostic tool 1.1.0 passed 41 Windows PowerShell 5.1 checks.
- PS 27.3.1 development-loaded candidate, temporary RGB fixture: first capture 1 frame; application foreground-color change remained 1; actual fill produced frame 2; pause worked. This is a scripted application-color change, not a physical Alt-eyedropper/long-stroke acceptance test. PS batchPlay returned the single `_ref:color, _property:foregroundColor` descriptor with `source:photoshopPicker`; the noninteractive script did not emit a set notification. Both recognized descriptor forms are covered in behavior tests.
- The fixture's last JSON was deliberately truncated. The actual addon scan preserved the pair under recovery/tail-1, restored frame 1, and the panel resumed writing frame 2. Then the new last JPEG was truncated to 100 bytes; direct addon timeline export preserved it under recovery/tail-2 and exported the valid prefix. FFmpeg from PATH produced 1920x1440 H.264, 90 frames, 3 seconds, and full decode passed. This proves timeline/native export, not the separately configured directory-sequence export UI flow.
- The pre-existing user document retained its history, layer count and mode; only the newly created fixture was closed, and the original active document was restored. The development plugin was unloaded after testing. Installed plugin files were not replaced.
- Latest final source adds explicit invalid-scan reporting and removes the unused orphan-deletion helper; these paths are covered by focused tests and the final full package gate.

Evidence: ignored `dist/cmyk-validation/reliability-*.json`, `reliability-verify.log`, `reliability-build.log`, and `dist/reliability-20261009/host-fixtures/`.

Remaining creator/customer acceptance:

- [ ] Install 1.0.7 test candidate, repeatedly Alt-pick and make long brush strokes; unchanged color picking should not add frames.
- [ ] If Code 1000 recurs, generate a diagnostic ZIP with tool 1.1.0 immediately. Its exact host interaction cause has not been reproduced or proven fixed.
- [ ] Test a copy of an actually interrupted recording folder; never delete the only copy of a customer's damaged files.
- [ ] Full installed export UI and real artwork acceptance before public release.

Limits: recovery validates metadata/file length, not same-length encoded pixel corruption. It does not fix Windows blue screens. Plans are tested for process interruption, without a guarantee against a second power loss during recovery.

## Review-Fixes Candidate Evidence - 2026-10-10

Follow-up: UPIA installed 1.0.8 successfully, the installed payload matches all candidate files, and PS 2026 discovered the installed version. The creator tested it and confirmed basic use works on 2026-10-10. This is the accepted baseline for the subsequent export-progress and step-capture improvements; it does not establish reproduction of the original Code 1000 interaction.

Internal candidate: `dist/review-fixes-20261010/OK-Record-1.0.8-review-fixes-test-lite.ccx`; uses FFmpeg from PATH. The previous 1.0.7 archive is preserved; installed 1.0.6 and public 1.0.5 are not replaced.

- Full local verification and Windows package gate passed. Focused tests cover strict JSON/schema/type/range/escape rejection, clear retirement/retry, inspector classification (including trailing separators), timeline-aware selection, explicit current-source selection, single initial failure notice, manual diagnostics, and recovery details on export error. Packaging tests reject dangerous names/paths and existing junctions; macOS scripts were syntax checked, without a macOS build claim.
- PS 2026 development-loaded the staged candidate. Synthetic RGB buffers produced three real JPEG/metadata pairs via the production addon. Project, recording-root and frames-directory paths were all classified as managed. This tests storage/addon boundaries, not Photoshop Imaging capture or physical eyedropper use.
- Adding a trailing comma to the final metadata caused timeline export to quarantine exactly that pair. A subsequent strict mixed-aspect error retained all three own properties across the actual addon/UXP bridge: `recoveredTailFrameCount`, `recoveryDirectory`, `recoveryReason`.
- Clear retired an unfinished recovery plan and retained its fixture bytes. The next native write restarted at frame 1, scan restored it, and native export using PATH FFmpeg produced H.264, two decoded frames, one second. Full FFmpeg decode passed.
- The current-timeline button existed in the real panel. Its state transition is covered by behavior tests; the installed folder-picker/dialog flow still requires creator acceptance. Existing user documents were not edited or closed; history count, layer count and mode were unchanged. The development plugin was unloaded.

Raw evidence: `dist/review-fixes-20261010/build.log`, `host-write-result.json`, `host-export-failure-result.json`, `host-clear-result.json`, `host-final-state.json`, and `udt-unload.json`. Structural write-path simplification was verified; no measured speedup is claimed.

- [ ] Install the 1.0.8 candidate and repeat physical Alt-color picking, long strokes, current/external export source switching and export dialogs with real artwork.
- [ ] If Code 1000 recurs, collect diagnostics immediately; its exact host interaction cause remains unproven.
- [ ] Test interrupted customer data only on a copy before public release.

## Export UX Candidate Evidence - 2026-10-10

Internal candidate: `dist/export-ux-20261010/OK-Record-1.0.9-export-ux-test-lite.ccx`; uses existing FFmpeg from PATH. Installed 1.0.8 and public 1.0.5 are unchanged. Three Sol MAX owners implemented native export, controller/step capture, and view/dialog slices; lead integration found and corrected incomplete progress-report parsing and a real UXP modal-detachment race.

- Full local verification includes JS behavior/smoke/bridge/domain checks, native recovery/progress/runner/task/cancellation checks, Windows Release build, package boundary tests, source audit and whitespace checks. macOS build/test routes were updated and shell syntax checked; no macOS runtime/build acceptance is claimed.
- PS 2026 27.3.1 development-loaded the candidate addon. Synthetic 1920x1080 RGB buffers produced two JPEG/metadata pairs without touching Photoshop artwork. A 60-second export returned a Promise immediately (0 ms at JS millisecond resolution); eight JS timer ticks ran before cancellation at about 2.08 seconds. Native progress advanced through approximately 3.8%, 18%, 32.2%. Native clear was rejected while export was active. This proves the exercised async boundary, not a general performance benchmark.
- Cancellation rejected with `Export cancelled`, preserved source frames and the earlier successful video, and removed the current temporary output. Unloading another pending export succeeded and left no FFmpeg process or temporary export artifacts. The successful two-second export produced a 1920x1080 H.264 video with 60 frames; ffprobe and full FFmpeg decode passed.
- A separate disposable fixture contained a damaged terminal metadata pair and a valid mixed-aspect prefix. Async export quarantined exactly one pair, then rejected strict mixed-aspect export while retaining `recoveredTailFrameCount`, `recoveryDirectory`, and `recoveryReason` across the actual addon/UXP Promise boundary.
- Real UXP success-dialog probes resolved `ok`, `open`, and `dispose` and removed their DOM after modal settlement. A first disposal probe exposed premature detachment; the corrected view keeps the closing dialog attached during panel remount, then removes it on settlement. The corrected remount probe passed. These programmatic view probes do not establish final visual preference or OS-folder-opening acceptance.
- Controller behavior tests cover export hide/show without rescans, duplicate actions, pinned completed-output folder, failure to open without undoing success, step overlap/document switching, and cancellation/late-work suppression on disposal. The installed creator workflow remains a separate gate.
- Existing document ID, history count, layer count and color mode were unchanged before/after the probes; no user document was edited or closed. Both temporary developer sessions were unloaded. Installed 1.0.8 still matches its sealed package payload.

Raw evidence under `dist/export-ux-20261010/`: `build-release.log`, `host-distinct-progress-result.json`, `host-success-result.json`, `host-video-info.json`, `host-video-decode.log`, `host-recovery-result.json`, `host-dialog-fixed-result.json`, `host-remount-result.json`, `host-final-state.json`, `udt-unload-pending.json`, `udt-unload-final.json`, `installed-1.0.8-preserved.json`, and `final-package-check.json`.

- [ ] Creator installs the internal candidate and checks progress readability, completion dialog/folder action, hide/show during export and step saving during normal drawing.
- [ ] macOS build/runtime verification remains external to this Windows slice.

No installation, commit, push, or public release was performed in this slice. Prior CMYK and interrupted-recording contracts remain in force; this work does not establish the original Code 1000 cause or fix Windows blue screens.

## Global Release Review - 2026-10-10

The creator tested the 1.0.9 export UX candidate, reported no issues, and authorized a Sol MAX global review followed by push. Three reviewers inspected native storage/capture/export, UXP interaction/state, and delivery/diagnostics/public-source boundaries. This acceptance supersedes the candidate's pending creator check above.

The review found and corrected two existing runtime defects before release: a managed timeline missing committed frame 1 was accepted by scan/export/append, and a successful step-image restore could erase a failed recording-restore indication. Focused regression tests now require rejection without discarding source bytes and a persistent copyable restoration error. Successful recording/export interactions retain the accepted 1.0.9 behavior.

Delivery corrections preserve local collaboration/scoped documents on disk while excluding them from the current public Git tree, retain public Mac source-build instructions, and remove public tests' dependencies on local-only documents. Package inputs must agree on product identity, version and lite/bundled role. Final review/build evidence is under `dist/release-1.0.9-20261010/`.

Release verification includes a clean public-source snapshot, the public-upload audit, local JS/native/diagnostic/package gates, both Windows installers, and an isolated bundled FFmpeg encoding smoke. The public update manifest points to GitHub 1.0.9; its netdisk URL remains empty until the creator replaces the old netdisk package. No Photoshop install is performed by this release task.

Remaining coverage: no macOS build/runtime environment; no claim of a diagnosed root cause for the original Code 1000 report; no power-loss durability guarantee; no demonstrated simultaneous-mutation failure across separate addon environments. The reviewed missing-first-frame and startup-error paths are covered by focused automated fixtures, not a new creator host session.

## v1.0.17 Release Scope - 2026-10-31

The creator authorized publication of the compact panel and its update notification on 2026-10-31. The release includes the current native-control, numeric-readout and folding changes following public v1.0.9; intermediate 1.0.10-1.0.16 packages were local candidates. This authorization does not record a completed Photoshop/DPI interaction matrix: the current host cases above remain open. Build/package checks establish source and delivery consistency, not real-host rendering acceptance. No Photoshop installation is part of publication.


## Numeric Editing Regression - 2026-11-01

v1.0.17 was reported unable to edit numeric fields. The correction removes its opacity-controlled native editor and passive readout entirely, restoring one always-visible native text input in normal flow. Compact dimensions, folding, native presets, status indicators and timer Alt-click are preserved. Source/package checks do not establish that the reported host failure is resolved.

- [ ] Install the local v1.0.18 candidate and physically click/type in all seven numeric fields, including `0.909`, `0.000001`, incomplete `2.` and clearing/replacing a value.
- [ ] Confirm commit/normalization, disabled/re-enabled fields, folding and hide/show in the affected Photoshop version.


### Pending Hold Edit Correction - 2026-11-01

The first local 1.0.18 candidate also contained a second regression: a painting-timer idle transition rewrote an uncommitted per-frame hold. The revised local 1.0.19 candidate removes timing writes from generic control-state refreshes and synchronizes actual frame-count changes at their commit boundaries. Same-count restores and local timeline changes while exporting an external source leave draft text alone.

The controller smoke regression failed before the correction (`2.` became `2`) and passes afterward for both `2.` and `2.5`, followed by a committed 2.5-second hold across five frames producing a 12.5-second duration. Recovery and external-source count cases are also covered by behavior tests. This is controller evidence, not a physical Photoshop editing result.

- [ ] With five frames and painting timing enabled, enter a fractional hold without leaving the field; let painting timing idle and confirm the draft remains. Commit and check the duration.
- [ ] Confirm newly captured/recovered frames update the hold preview, while an unchanged scan preserves a pending edit.


## Compact Numeric Presentation Candidate - 2026-11-02

The creator requested all numeric fields at 60 logical pixels, display at most two decimal places and preserve full calculation precision. Local 1.0.20 includes the prior always-visible input and idle-draft corrections. A per-input WeakMap keeps precise edit text distinct from the last native presentation; no display overlay, synthetic edit event, polling or new persisted settings are introduced. Focus reveals exact text, input does not format per keystroke, blur formats the same native editor, and all shell numeric reads use the precise getter.

Controller tests cover native export receiving 4.545 seconds while the panel displays 4.55, both blur/change orders, exact settings persistence and unchanged reads, 59.999999-second boundaries and positive 0.000001 holds displayed as 0. Layout and event tests cannot prove native Photoshop rendering or selection behavior.

- [ ] Check all seven numeric inputs are 60px at the affected Photoshop/DPI combination. Long focused values must remain editable through native text scrolling.
- [ ] Enter 0.909, leave the field and verify display 0.91; refocus and verify the original text. Check click caret placement, Tab, selection, paste, Enter and both commit/blur sequences.
- [ ] Without editing, focus/blur and export/save must preserve precise parameters, including tiny holds displayed as 0 and seconds rounded to 60.
- [ ] Leave a partial decimal pending while painting timing idles, fold settings and disable/re-enable fields; confirm no input loss, extra activation or interaction slowdown.


## v1.0.20 Release Scope - 2026-11-02

The creator authorized another regression review followed by publication and update-feed push if no defects were found. Independent UI/event and controller/domain reviews plus the local regression checks found no additional confirmed regressions. Version 1.0.20 includes the always-visible native editor, pending-edit protection and uniform 60px/two-decimal presentation with full internal parameter precision; 1.0.18 and 1.0.19 remain superseded local candidates.

The release build runs the full local gate for both Windows variants and checks archive, payload/source, guide and FFmpeg consistency. Publication authorization is separate from Photoshop acceptance: no Photoshop process is currently running for this task, so native focus/caret/keyboard/DPI/performance checks above remain open. This task does not install or replace the creator's Photoshop plugin. Existing video frame-rate quantization and FFmpeg argument serialization are unchanged.
