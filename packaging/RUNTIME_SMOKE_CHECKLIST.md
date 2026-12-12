# OK-Record Runtime Smoke Checklist

Run the relevant workflows in Photoshop. Use disposable documents and separate copies of recordings for recovery, cancellation and clear tests. A scan may move damaged files and rebuild the manifest.

Record results separately for each tested build. Include the CCX name, version, variant and SHA-256 or the exact development build, loading method, Photoshop build, OS and display scaling. Record observed failures and untested cases. Keep verification on sample files separate from an artist's assessment during real drawing.

## Environment

- [ ] Check the loaded plugin against the intended payload where possible. Open the panel and its local help without UXP errors.
- [ ] For lightweight Windows and Mac source builds, check FFmpeg on `PATH`. For bundled Windows builds, check `vendor/ffmpeg/win/x64/ffmpeg.exe` in the loaded plugin.
- [ ] For an upgrade test, compare sampling and export settings before and after replacing the package with the same plugin ID, Photoshop major version and install channel.

## Native Panel Controls Across Photoshop Versions

- [ ] Compare Photoshop 27.11 and an older supported version. On a 1920 × 1080 display, try 100%, 125%, 150% and 200% scaling, including moving between monitors. Resize a remembered window manually.
- [ ] Check widths of 280, 320 and 450 px and heights of 240 and 520 px. Keep primary actions readable, settings scrollable and Chinese labels unclipped. At 280 px, check the timer and download entry with the update badge visible.
- [ ] Recording and export groups start collapsed. Use mouse, Tab, Enter and Space to toggle each once. Check edit commits, values, fold state after hide/show, unchanged window size and uninterrupted recording or export.
- [ ] Check the outlined buttons in the panel and dialogs, red clear action, hover, press, focus and disabled feedback. Verify icons and counts stay synchronized through timer ticks and panel remounts.
- [ ] Check timer dots for active red, ready green, idle or paused yellow and no dot before start or after end. Check recording red when active or failed, yellow while paused or away. Check manual sampling yellow while saving and green after a save.
- [ ] On Windows 11 and Photoshop 2025, click the timer to start, draw, pause and resume. Alt-click its label and icon in separate sessions. Verify the total appears and the next click starts a new session. Record whether Alt-click ended, paused or left timing unchanged.
- [ ] Use both presets by mouse and keyboard near panel edges, after scrolling and after hide/show. Escape and outside clicks cancel. A selection applies once and a restored value leaves settings intact.
- [ ] Check caret placement, selection, Tab, Shift+Tab, typing, deletion, paste and Enter in all seven 60 px fields. Long focused text should scroll. Check normal editing after recording or export re-enables a field.
- [ ] Enter `0.1`, `0.909` and `0.000001` for per-frame hold. Check that `0.909` displays as `0.91` on blur and returns exactly on focus. A tiny hold displayed as zero and seconds rounded to 60 must retain their original precision through focus, save and export.
- [ ] With five frames, leave `2.` uncommitted while painting timing goes idle. Check that an unchanged scan preserves it. Commit `2.5` and verify a 12.5-second duration. Check recalculation after adding or recovering frames and corrections for invalid values.
- [ ] Try repeated clicks, menu opening and numeric edits while drawing. Record any missed actions, lag or lost focus in the affected host.

## Capture And Storage

- [ ] Start recording with a never-saved document. Verify the save-first dialog, selectable notice and absence of frames. Save locally as PSD or PSB, make another unsaved edit and start recording.
- [ ] With the default folder and a one-second interval, verify the first frame and its matching JSON under `OK-Record_<name>/延时录制_Recordings/frames/`. Pause, resume and reopen the same project. Confirm it continues one timeline.
- [ ] Check `manifest.json`, `frames/`, `exports/`, `logs/` and `temp/` in the recording root. Open the sequence and step folders from the panel. A first manual sample in a new project should produce `步骤图_Steps/step_001.png` at full size.
- [ ] While paused, cancel `指定 OK-Record 保存目录` and check that the project stays unchanged. Select a different project and verify the pause ends before restoration. Check that another PSD uses its own default until explicitly linked and that the picker is unavailable during recording or a write.
- [ ] For builds with folder error dialogs, try choosing a project with an unsaved document or PNG active. Check for the local PSD/PSB prompt. Try opening a missing output folder and confirm the reason appears while previous export details remain available.
- [ ] Switch to another document. Check that no frame from it enters the original timeline. Return and wait a full interval. Repeat after manually pausing and confirm recording stays paused. Switch during a manual capture and check for misplaced images.
- [ ] Close an unrelated document, then cancel closing the recorded document. Both should leave recording active. In separate runs, close the recorded document with Save and Don't Save near the next capture. Check for a clean stop without an extra capture or delayed failure alert.
- [ ] Alt-pick colors without changing the canvas, then draw long strokes. Color picking alone should add no frame. During Free Transform, check that a busy Photoshop defers sampling and recording resumes after the operation.
- [ ] For an unexpected capture failure, record the operation and exact error before another attempt. Check the alert and copyable details. On Windows, review the local diagnostic report before sharing any excerpts. Leave artwork and recordings out of the report.
- [ ] On a copy with a known damaged final frame, check the reported recovery location, preserved original bytes and usable prefix. For a missing or damaged middle frame, check that no later frames are discarded or silently skipped.
- [ ] Try the clear button and panel menu on a disposable timeline. Cancel first and check that the sequence survives. Then confirm clearing and verify earlier videos and manual steps survive.
- [ ] Try to clear using both the menu and panel while away from the recorded document, during export and while switching back. Check the named document and path before confirming. Verify that changing documents while the confirmation is open aborts the action.
- [ ] Pause before frame one during a Free Transform, dismiss the transform and resume. Check for one initial capture. Pause again, hide and show the panel, resume and check that the next frame waits a full interval.
- [ ] Try a same-name PSD and PSB. Check both explicit continuation and choosing a separate folder. Cancel the picker and check the original pause and files.
- [ ] Check a sequence crossing `step_999.png` to `step_1000.png`. Count after reopening and export both.

## Color Modes And Source Preservation

- [ ] In Photoshop 25.12, repeat automatic capture and full-size manual sampling on layered RGB and CMYK artwork at 8 bits/channel. Repeat document switching with the recorded CMYK document.
- [ ] Compare mode, profile, layer identity and visibility, history state and active document before and after each capture. Confirm the original remains unchanged.
- [ ] Compare a manual step from a transparent 16-bit gradient with Photoshop's 8-bit reference. Check PNG alpha, tagged RGB profiles on reopening, grayscale and Lab conversion to RGB, and video compositing on white.
- [ ] Try 16-bit and 32-bit documents at start, on resume and after a depth change during recording. Check for a visible error, no new timeline frame and no source changes. Verify a manual 16-bit step, export of old frames and independent timing. Reject 32-bit manual capture.

## Export

- [ ] With five frames and a ten-second target, enter a 0.1-second hold. Check the explanation and restored two-second hold. Verify the original duration remains displayed.
- [ ] Export 31 distinct images at 30 fps with a 1.02-second target. Check all 31 images and a 1.033-second result. Try a horizontal/vertical tie and verify padding, each explicit group, cancellation and reported counts.
- [ ] Try an ordinary folder named `Frames` and check the folder button against the actual finished MP4. Remove an external source from a disposable fixture and verify the folder button never opens an unrelated project.
- [ ] Select a recording project, its `延时录制_Recordings/` folder and its `frames/` folder. All should resolve to the same timeline. Try an ordinary sequence, a missing source and `使用当前录制时间线`. Confirm a failed selection never silently changes the source.
- [ ] Export a short MP4. Hide and reopen the panel during encoding. Check progress, output under `exports/` and FFmpeg log and `.progress` files under `logs/`. Completion should appear only once the video exists.
- [ ] Check duration, framing and orientation after a canvas resize. Compare the same illustration in the intended player and sharing platform, including midtones, wide-gamut color and white backgrounds.
- [ ] Check `视频已导出`, `确定` and `打开导出目录`. Confirm the folder belongs to the finished video and the result remains selectable even if opening fails. Check that an export failure leaves a visible reason.
- [ ] For a development unload test, unload during a separate long export. Verify the encoder stops and its temporary output is removed. Preserve input frames and every previously completed video.
