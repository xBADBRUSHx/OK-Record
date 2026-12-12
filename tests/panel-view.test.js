const assert = require("assert");
const path = require("path");

const repoRoot = path.resolve(__dirname, "..");
const panelView = require(path.join(repoRoot, "uxp", "panel-view.js"));
const { getNumericInputValue } = require("../uxp/panel-dom");
const { MockDocument, MockEvent, hasClass, textOf } = require("./helpers/mock-dom");

function makeHandlers(overrides = {}) {
  return new Proxy(overrides, {
    get(target, name) {
      return target[name] || (() => {});
    },
  });
}

function assertNativeButtonText(button, expected, tagName = "SP-BUTTON") {
  assert.strictEqual(button.tagName, tagName);
  assert.strictEqual(button.textContent, expected);
}

function assertStatusIndicator(button, indicator) {
  const icon = button.querySelector(".ok-record-status-icon");
  if (indicator === "none") {
    assert.strictEqual(icon, null, "inactive controls must not reserve an empty icon slot");
    return;
  }
  assert(icon, `missing status icon: ${indicator}`);
  assert.strictEqual(icon.getAttribute("slot"), "icon", "status graphics must use the native icon slot");
  assert.strictEqual(icon.getAttribute("aria-hidden"), "true");
  assert(hasClass(icon, `ok-record-status-icon-${indicator}`));
  assert.strictEqual(icon.eventListeners.size, 0, "status graphics must not add another activation handler");
}

function assertSettingsGroupState(group, expanded) {
  const body = group.querySelector(".ok-record-group-body");
  const toggle = group.querySelector(".ok-record-group-toggle");
  assert.strictEqual(toggle.tagName, "SP-BUTTON");
  assert.notStrictEqual(toggle.getAttribute("quiet"), null, "settings headings must use the native quiet button");
  assert.strictEqual(toggle.getAttribute("aria-controls"), body.id);
  assert.strictEqual(toggle.getAttribute("aria-expanded"), String(expanded));
  assert.strictEqual(body.style.display, expanded ? "flex" : "none");
  return { body, toggle };
}

function makeRenderOptions(document) {
  return {
    body: document.body,
    styles: ".ok-record-panel {}",
    state: {
      intervalSeconds: 2,
      idleCaptureDelaySeconds: 0,
      idleCaptureMaxWaitSeconds: 5,
      paintingTimerIdleTimeoutSeconds: 10,
      exportHoldSeconds: 0.1,
      exportDurationParts: { minutes: 0, seconds: 10 },
      frameQualityPresetId: "default",
      captureResolutionPresetId: "1080p",
      updateAvailable: false,
      updateVersion: "",
    },
    ranges: {
      minIntervalSeconds: 1,
      maxIntervalSeconds: 86400,
      minIdleCaptureDelaySeconds: 0,
      maxIdleCaptureDelaySeconds: 3600,
      minIdleCaptureMaxWaitSeconds: 0,
      maxIdleCaptureMaxWaitSeconds: 3600,
      minPaintingTimerTimeoutSeconds: 1,
      maxPaintingTimerTimeoutSeconds: 86400,
      minExportHoldSeconds: 0.000001,
      maxExportHoldSeconds: 3600,
      maxExportDurationSeconds: 3600,
      secondsPerMinute: 60,
    },
    presets: {
      frameQualityPresets: [
        { id: "low", label: "低" },
        { id: "default", label: "默认" },
        { id: "high", label: "高" },
      ],
      captureResolutionPresets: [
        { id: "1080p", label: "1080p" },
        { id: "original", label: "原始尺寸" },
      ],
    },
    buttonStates: {
      recording: {
        indicator: "active",
        labelText: "录制中 3 张",
      },
      stepCapture: {
        frameCount: 2,
      },
      paintingTimer: {
        indicator: "waiting",
        labelText: "绘画计时 00:00:05",
      },
      export: {
        labelText: "导出视频",
      },
    },
    handlers: makeHandlers(),
  };
}

function assertPanelShell(panel) {
  assert(panel, "renderPanel must create the panel root");
  assert.strictEqual(global.document.body.children[0].tagName, "STYLE", "renderPanel must install the style node first");
  assert.strictEqual(global.document.body.children[1], panel, "renderPanel must append the panel after styles");
  assert.strictEqual(panel.children.length, 7, "panel must render three groups, two section gaps, the export notice, and the update dialog");

  assert(hasClass(panel.children[0], "ok-record-primary-actions-group"), "primary recording actions must render before settings");
  assert(hasClass(panel.children[1], "ok-record-panel-section-gap"), "first section gap must be a real spacer node");
  assert(hasClass(panel.children[2], "ok-record-recording-group"), "OK-Record settings group must render after primary actions");
  assert(hasClass(panel.children[3], "ok-record-panel-section-gap"), "second section gap must be a real spacer node");
  assert(hasClass(panel.children[4], "ok-record-export-group"), "export group must render after OK-Record settings");
  assert(hasClass(panel.children[5], "ok-record-export-notice"), "export notice must render after the visible groups");
  assert(hasClass(panel.children[6], "ok-record-update-dialog"), "update download dialog must render as the final overlay surface");

  const groupTitles = global.document.querySelectorAll(".ok-record-group-title-text").map(textOf);
  assert.deepStrictEqual(groupTitles, ["OK-Record 设置", "导出设置"], "only settings and export groups should have visible titles");

  const panelText = textOf(panel);
  assert(!panelText.includes("状态摘要"), "panel-view must not render the retired persistent status summary group");
  assert(!panelText.includes("测试 Native"), "panel-view must not expose the retired native test action");
  assert(!panelText.includes("捕获探测"), "panel-view must not expose the retired capture probe action");
  assert(!panelText.includes("立即采样"), "panel-view must not expose the retired old manual-capture label");
  assert(!panelText.includes("仅在变化时采样"), "panel-view must not expose a redundant change-only capture checkbox");
  assert(!panelText.includes("每帧停留时长"), "panel-view must not keep the retired longer per-frame hold label");
  assert(!panelText.includes("每秒输出序列帧"), "panel-view must not expose the retired sequence-frames-per-second field");
  assert(!panelText.includes("输出帧率"), "panel-view must not expose output FPS as an editable control");
  assert(!panelText.includes("采样/导出最大宽度"), "panel-view must not expose a manual sampling/export max-width field");
  assert.strictEqual(panel.querySelector(".ok-record-section"), null, "panel-view must not render boxed workflow sections");
  assert.strictEqual(panel.querySelector(".ok-record-group-title-indicator"), null, "panel-view group headers must not copy the OP indicator control");
}

function assertPaintingTimerControls(refs) {
  assert.strictEqual(refs.paintingTimerDisplayButtonNode.getAttribute("aria-live"), "polite", "painting timer button must announce label updates");
  assert.strictEqual(refs.paintingTimerDisplayButtonNode.getAttribute("aria-label"), "开始、暂停或继续绘画计时；Alt+点击结束并显示绘画总时长");
  assert.strictEqual(refs.paintingTimerDisplayButtonNode.style.fontSize, "14px", "painting timer button must set compact UXP-safe text metrics directly");
  assert.strictEqual(refs.paintingTimerDisplayButtonNode.style.lineHeight, "20px", "painting timer button must set UXP-safe line height directly");
  assert.strictEqual(refs.paintingTimerDisplayButtonNode.style.fontWeight, "700", "painting timer button must keep bold status text");
  assertNativeButtonText(refs.paintingTimerDisplayButtonNode, "绘画计时 00:00:05", "SP-BUTTON");
  assert.strictEqual(refs.paintingTimerDisplayButtonNode.getAttribute("variant"), "secondary",
    "the painting timer must retain the native Spectrum variant for Alt-click");
}

function assertPrimaryActionsGroup(group, refs) {
  const body = group.querySelector(".ok-record-group-body");
  assert(body, "primary actions group must have a body");
  assert(hasClass(body.children[0], "ok-record-timer-control-row"), "painting timer button must be the first visible action");
  assert.deepStrictEqual(body.children[0].children, [refs.paintingTimerDisplayButtonNode, refs.updateBadgeSlotNode],
    "the timer row must contain only the timer and its update badge, without a width-consuming balance slot");
  assert(hasClass(body.children[1], "ok-record-recording-button-row-gap"), "painting timer and recording actions must use a compact spacer node");
  assert(hasClass(body.children[2], "ok-record-recording-row"), "recording button must sit directly under painting timer");
  assert(hasClass(body.children[3], "ok-record-recording-button-row-gap"), "recording and manual sampling actions must use a compact spacer node");
  assert(hasClass(body.children[4], "ok-record-step-row"), "manual sampling button must sit under recording");
  assertPaintingTimerControls(refs);
  assert.strictEqual(textOf(refs.startRecordingButtonNode), "录制中 3 张", "recording button must render status text through panel-view");
  assert.strictEqual(refs.startRecordingButtonNode.getAttribute("aria-label"), "开始、暂停或继续录制", "recording button must expose only recording control");
  assertNativeButtonText(refs.startRecordingButtonNode, "录制中 3 张");
  assert.strictEqual(textOf(refs.captureNowButtonNode), "手动采样 2 张", "manual sampling button must show the sampled count");
  assertNativeButtonText(refs.captureNowButtonNode, "手动采样 2 张");
}

function assertRecordingGroup(group, refs) {
  const body = group.querySelector(".ok-record-group-body");
  assert(body, "recording group must have a body");
  assert(hasClass(body.children[0], "ok-record-field"), "sampling interval must be the first OK-Record setting");
  assert(hasClass(body.children[1], "ok-record-recording-input-row-gap"), "recording input rows must be separated by real spacer nodes");
  assert(hasClass(body.children[3], "ok-record-recording-input-row-gap"), "recording delay and max wait fields must be separated by a real spacer node");
  assert(hasClass(body.children[5], "ok-record-recording-input-row-gap"), "painting timer idle field must sit under max wait with a real spacer node");
  assert(hasClass(body.children[7], "ok-record-recording-button-row-gap"), "directory buttons must start under the painting timer idle field");
  assert(hasClass(body.children[8], "ok-record-directory-row"), "recording save directory buttons must be a compact directory row");
  assert(hasClass(body.children[9], "ok-record-recording-button-row-gap"), "save and open directory rows must use a compact spacer node");
  assert(hasClass(body.children[10], "ok-record-directory-row"), "recording open directory buttons must be a compact directory row");
  assert(hasClass(body.children[11], "ok-record-recording-button-row-gap"), "open and clear directory rows must use a compact spacer node");
  assert(hasClass(body.children[12], "ok-record-clear-recording-row"), "clear sequence-frame button must sit under the directory controls");

  assert.deepStrictEqual(
    group.querySelectorAll(".ok-record-field-label").map(textOf),
    ["采样间隔", "延迟采样", "最长等待时间", "空闲暂停绘画计时"],
    "OK-Record settings group must expose the expected field labels",
  );
  assert.strictEqual(textOf(refs.chooseProjectOutputDirButtonNode), "指定 OK-Record 保存目录");
  assert.strictEqual(textOf(refs.openFrameOutputDirButtonNode), "打开序列帧目录");
  assert.strictEqual(refs.chooseStepOutputDirButtonNode, undefined, "step image directory must not have an independent picker");
  assert.strictEqual(textOf(refs.openStepOutputDirButtonNode), "打开步骤图目录");
  assert.strictEqual(textOf(refs.clearRecordingTimelineButtonNode), "清空序列帧");
  assert(hasClass(refs.clearRecordingTimelineButtonNode, "ok-record-danger-button"), "clear sequence frames must retain its danger action class");
  assert.strictEqual(refs.intervalSecondsInputNode.value, "2");
  assert.strictEqual(refs.intervalMinutesInputNode, undefined, "recording interval must not keep a retired minute input ref");
  assert.strictEqual(refs.captureOnlyChangedInputNode, undefined, "recording settings must not keep a retired change-only checkbox ref");
  assert.strictEqual(refs.idleCaptureDelaySecondsInputNode.value, "0");
  assert.strictEqual(refs.idleCaptureMaxWaitSecondsInputNode.value, "5");
  assert.strictEqual(refs.paintingTimerSecondsInputNode.value, "10", "painting timer idle threshold ref must point to the native input");
  assert.strictEqual(refs.paintingTimerMinutesInputNode, undefined, "painting timer idle threshold must not keep a retired minute input ref");
}

function assertExportGroup(group, refs) {
  const body = group.querySelector(".ok-record-group-body");
  assert(body, "export group must have a body");
  assert(hasClass(body.children[0], "ok-record-field"), "per-frame hold field must be first in export settings");
  assert(hasClass(body.children[1], "ok-record-export-input-row-gap"), "hold duration and video duration must be separated by one compact spacer node");
  assert(hasClass(body.children[2], "ok-record-field"), "video duration field must stay above quality presets");
  assert(hasClass(body.children[3], "ok-record-field"), "quality presets must sit above export action buttons");
  assert(hasClass(body.children[4], "ok-record-export-action-row-gap"), "quality presets and export directory row must use an explicit zero-height spacer node");
  assert(hasClass(body.children[5], "ok-record-directory-row"), "export directory actions must be paired as one compact row");
  assert(hasClass(body.children[6], "ok-record-directory-row"), "return to the current timeline must be an explicit export source action");
  assert(hasClass(body.children[7], "ok-record-export-button-row-gap"), "export video button must sit under the source actions with a compact spacer");
  assert(hasClass(body.children[8], "ok-record-button-row"), "export video button must occupy the final full row");
  assert.strictEqual(body.children[9], refs.exportProgressNodes.root, "export progress must sit immediately below the export button");
  assert.strictEqual(refs.exportProgressNodes.root.style.display, "none", "idle export progress must be hidden");
  assert.strictEqual(refs.exportProgressNodes.track.getAttribute("role"), "progressbar");
  assert.strictEqual(refs.exportProgressNodes.track.getAttribute("aria-label"), "视频导出进度");

  assert.deepStrictEqual(
    group.querySelectorAll(".ok-record-field-label").map(textOf),
    ["每帧停留", "视频时长", "质量预设"],
    "export group must expose the expected field labels",
  );
  assert.deepStrictEqual(
    group.querySelectorAll(".ok-record-quality-option-label").map(textOf),
    ["质量", "分辨率"],
    "quality presets must use short visible labels beside each dropdown",
  );
  assert.strictEqual(textOf(refs.exportButtonNode), "导出视频");
  assert(hasClass(refs.exportButtonNode, "ok-record-export-status-button"), "export video button must own the export status class");
  assert(hasClass(refs.exportButtonNode, "ok-record-control-button"), "export video button must share the status-control surface");
  assert.strictEqual(refs.exportButtonNode.querySelector(".ok-record-export-indicator-slot"), null, "idle export button must not reserve a status indicator slot");
  assert.strictEqual(refs.exportButtonNode.querySelector(".ok-record-export-indicator"), null, "idle export button must not show a neutral status dot");
  assert.strictEqual(textOf(refs.chooseExportSequenceDirButtonNode), "选择序列帧目录");
  assert.strictEqual(textOf(refs.useCurrentRecordingTimelineButtonNode), "使用当前录制时间线");
  assert.strictEqual(textOf(refs.openExportFolderButtonNode), "打开导出目录");
  assert.strictEqual(refs.exportHoldSecondsInputNode.value, "0.1");
  assert.strictEqual(refs.exportDurationMinutesInputNode.value, "0");
  assert.strictEqual(refs.exportDurationSecondsInputNode.value, "10");
  assert.strictEqual(refs.exportOutputFpsInputNode, undefined, "export settings must not expose output FPS as an editable ref");
  assert.strictEqual(refs.exportMaxWidthInputNode, undefined, "export settings must not expose a manual max-width ref");
  assert.strictEqual(refs.frameQualityPresetSelectNode.value, "default");
  assert.strictEqual(refs.frameQualityPresetSelectNode.tagName, "SELECT");
  assert.deepStrictEqual(refs.frameQualityPresetSelectNode.children.map((option) => option.value), ["low", "default", "high"]);
  assert.strictEqual(refs.frameQualityPresetSelectNode.title, "质量");
  assert.strictEqual(refs.frameQualityPresetSelectNode.getAttribute("aria-label"), "质量");
  assert.strictEqual(refs.captureResolutionPresetSelectNode.value, "1080p");
  assert.strictEqual(refs.captureResolutionPresetSelectNode.tagName, "SELECT");
  assert.deepStrictEqual(refs.captureResolutionPresetSelectNode.children.map((option) => option.value), ["1080p", "original"]);
  assert.strictEqual(refs.captureResolutionPresetSelectNode.title, "分辨率预设：限制录制帧和视频的长边，小画布保留原尺寸");
  assert.strictEqual(refs.captureResolutionPresetSelectNode.getAttribute("aria-label"), "分辨率预设：限制录制帧和视频的长边，小画布保留原尺寸");
}

function assertNoticeOnly(refs) {
  assert.strictEqual(global.document.querySelector(".ok-record-documentation-button"), null, "visible local documentation button must stay retired from the panel body");
  assert.strictEqual(refs.exportNoticeNode.getAttribute("aria-live"), "polite");

  panelView.showExportNotice(refs, "导出完成", ["输出：test.mp4", "质量：默认"], "success");
  assert(hasClass(refs.exportNoticeNode, "ok-record-export-notice-visible"), "shown export notice must become visible");
  assert(hasClass(refs.exportNoticeNode, "ok-record-export-notice-success"), "success notice must use the success tone");
  assert.strictEqual(textOf(refs.exportNoticeTitleNode), "导出完成");
  assert.strictEqual(refs.exportNoticeBodyNode.tagName, "TEXTAREA", "export notice details must render as selectable text");
  assert.strictEqual(refs.exportNoticeBodyNode.readOnly, true, "export notice details must be read-only");
  assert.strictEqual(refs.exportNoticeBodyNode.getAttribute("aria-label"), "导出或更新详情，可选中复制");
  assert.strictEqual(refs.exportNoticeBodyNode.value, "输出：test.mp4\n质量：默认", "export notice details must be available for Ctrl+C copying");
  assert.strictEqual(textOf(refs.exportNoticeBodyNode), "输出：test.mp4\n质量：默认");

  panelView.hideExportNotice(refs);
  assert.strictEqual(refs.exportNoticeNode.className, "ok-record-export-notice", "hidden export notice must reset to its base class");
  assert.strictEqual(textOf(refs.exportNoticeTitleNode), "");
  assert.strictEqual(refs.exportNoticeBodyNode.value, "");
  assert.strictEqual(textOf(refs.exportNoticeBodyNode), "");
}

function assertUpdateSurfaces(refs) {
  assert.strictEqual(textOf(refs.updateBadgeButtonNode), "可更新", "update badge must use the requested visible label");
  assert(!hasClass(refs.updateBadgeSlotNode, "ok-record-update-badge-slot-visible"), "update badge slot must stay hidden before a newer manifest is found");
  assert.strictEqual(refs.updateBadgeButtonNode.disabled, true, "hidden update badge must also be disabled");

  panelView.renderUpdateBadge(refs, {
    updateAvailable: true,
    updateVersion: "1.0.4",
  });
  assert(hasClass(refs.updateBadgeSlotNode, "ok-record-update-badge-slot-visible"), "newer manifest must reveal the painting-timer-row update badge");
  assert.strictEqual(refs.updateBadgeButtonNode.disabled, false, "visible update badge must be clickable");
  assert.strictEqual(refs.updateBadgeButtonNode.getAttribute("aria-label"), "发现新版本 1.0.4，点击查看下载链接");

  panelView.showUpdateDialog(refs, {
    currentVersion: "1.0.2",
    version: "1.0.4",
    summary: "测试更新摘要",
    githubUrl: "https://github.com/xBADBRUSHx/OK-Record/releases/tag/v1.0.4",
    netdiskUrl: "",
  });
  assert(hasClass(refs.updateDialogNode, "ok-record-update-dialog-visible"), "clicking the update badge must show the download dialog");
  assert.strictEqual(textOf(refs.updateDialogTitleNode), "发现新版本 1.0.4");
  assert(textOf(refs.updateDialogVersionNode).includes("当前版本：1.0.2"), "update dialog must show the installed version");
  assert.strictEqual(textOf(refs.updateDialogSummaryNode), "测试更新摘要");
  assert.strictEqual(textOf(refs.updateDialogGithubButtonNode), "GitHub");
  assert.strictEqual(textOf(refs.updateDialogNetdiskButtonNode), "网盘");
  assert.strictEqual(refs.updateDialogGithubButtonNode.disabled, false, "GitHub download button must be enabled when the release URL is present");
  assert.strictEqual(refs.updateDialogNetdiskButtonNode.disabled, true, "netdisk button must be disabled when update.json has no netdisk URL");
  assert.strictEqual(textOf(refs.updateDialogHintNode), "网盘链接未配置，可以先使用 GitHub 下载。");

  panelView.showUpdateDialog(refs, {
    currentVersion: "1.0.2",
    version: "1.0.4",
    summary: "测试更新摘要",
    githubUrl: "https://github.com/xBADBRUSHx/OK-Record/releases/tag/v1.0.4",
    netdiskUrl: "https://pan.example.com/ok-record",
  });
  assert.strictEqual(refs.updateDialogNetdiskButtonNode.disabled, false, "netdisk button must become enabled when update.json supplies a URL");
  assert.strictEqual(textOf(refs.updateDialogHintNode), "请选择 GitHub 或网盘下载新版 .ccx 安装文件。");

  panelView.hideUpdateDialog(refs);
  assert.strictEqual(refs.updateDialogNode.className, "ok-record-update-dialog", "hidden update dialog must reset to its base class");
}

function testRenderPanel() {
  const document = new MockDocument();
  global.document = document;
  const refs = panelView.renderPanel(makeRenderOptions(document));
  const panel = document.querySelector(".ok-record-panel");

  assertPanelShell(panel);
  assertUpdateSurfaces(refs);
  assertPrimaryActionsGroup(panel.children[0], refs);
  assertRecordingGroup(panel.children[2], refs);
  assertExportGroup(panel.children[4], refs);
  assertSettingsGroupState(panel.children[2], false);
  assertSettingsGroupState(panel.children[4], false);
  assert.strictEqual(panel.children[0].querySelector(".ok-record-group-toggle"), null,
    "the timer, recording and manual capture actions must remain outside foldable settings");
  assertNoticeOnly(refs);
  const buttons = document.querySelectorAll("sp-button");
  assert(buttons.length > 0);
  assert.strictEqual(buttons.length, document.querySelectorAll(".ok-record-control-button").length,
    "all actions must share built-in UXP button rendering");
  assert.strictEqual(document.querySelectorAll("button").length, 0);
  for (const button of buttons) {
    assert.strictEqual(button.getAttribute("variant"), button === refs.clearRecordingTimelineButtonNode ? "warning" : "secondary");
  }
  assertStatusIndicator(refs.paintingTimerDisplayButtonNode, "waiting");
  assertStatusIndicator(refs.startRecordingButtonNode, "active");
  assertStatusIndicator(refs.captureNowButtonNode, "success");
  assert.strictEqual(document.querySelectorAll("select").length, 2, "both presets must use native selectors");
  const inputs = document.querySelectorAll(".ok-record-number-input");
  assert.strictEqual(inputs.length, 7, "all numeric fields must render persistent native inputs");
  for (const input of inputs) {
    assert.strictEqual(input.tagName, "INPUT");
    assert.strictEqual(input.type, "text", "native numeric fields must preserve fractional text");
    assert.strictEqual(input.getAttribute("inputmode"), "decimal");
  }
}

function testNativeControlsOnRemount() {
  const document = new MockDocument();
  global.document = document;
  const changes = [];
  const options = makeRenderOptions(document);
  options.handlers = makeHandlers({
    onFrameQualityPresetChange: (event) => changes.push(["quality", event.target.value]),
    onCaptureResolutionPresetChange: (event) => changes.push(["resolution", event.target.value]),
    onHoldSecondsChange: (event) => changes.push(["hold", event.target.value]),
    onCaptureNow: () => changes.push(["capture"]),
  });
  const refs = panelView.renderPanel(options);
  const recordingGroup = document.querySelector(".ok-record-recording-group");
  const exportGroup = document.querySelector(".ok-record-export-group");
  const recording = assertSettingsGroupState(recordingGroup, false);
  const exporting = assertSettingsGroupState(exportGroup, false);
  recording.toggle.dispatchEvent(new MockEvent("click"));
  assertSettingsGroupState(recordingGroup, true);
  assertSettingsGroupState(exportGroup, false);
  exporting.toggle.dispatchEvent(new MockEvent("click"));
  assertSettingsGroupState(exportGroup, true);
  refs.frameQualityPresetSelectNode.value = "high";
  refs.frameQualityPresetSelectNode.dispatchEvent(new MockEvent("change"));
  refs.exportHoldSecondsInputNode.value = "0.909";
  refs.exportHoldSecondsInputNode.dispatchEvent(new MockEvent("change"));
  assert.deepStrictEqual(changes, [["quality", "high"], ["hold", "0.909"]]);

  const inputs = document.querySelectorAll(".ok-record-number-input");
  const selects = document.querySelectorAll("select");
  for (const [group, surface] of [[recordingGroup, recording], [exportGroup, exporting]]) {
    for (const key of ["Enter", " "]) {
      surface.toggle.dispatchEvent(new MockEvent("keydown", { key }));
    }
    assertSettingsGroupState(group, true);
    for (const expanded of [false, true]) {
      surface.toggle.dispatchEvent(new MockEvent("click"));
      assertSettingsGroupState(group, expanded);
      assert.strictEqual(group.querySelector(".ok-record-group-body"), surface.body);
      for (const [selector, previous] of [[".ok-record-number-input", inputs], ["select", selects]]) {
        const current = document.querySelectorAll(selector);
        assert.strictEqual(current.length, previous.length);
        current.forEach((control, index) => assert.strictEqual(control, previous[index],
          "folding must preserve each existing native field"));
      }
      assert.strictEqual(refs.frameQualityPresetSelectNode.value, "high");
      assert.strictEqual(refs.exportHoldSecondsInputNode.value, "0.91");
      assert.strictEqual(getNumericInputValue(refs.exportHoldSecondsInputNode), "0.909");
    }
  }
  assert.deepStrictEqual(changes, [["quality", "high"], ["hold", "0.909"]],
    "folding and keydown must not write settings or repeat their change callbacks");

  options.state.frameQualityPresetId = "high";
  options.state.captureResolutionPresetId = "original";
  options.state.exportHoldSeconds = "0.909";
  let nextRefs = panelView.renderPanel(options);
  assert.strictEqual(document.querySelectorAll(".ok-record-panel").length, 1, "remount must replace the previous view");
  assert.notStrictEqual(nextRefs.frameQualityPresetSelectNode, refs.frameQualityPresetSelectNode);
  assert.strictEqual(nextRefs.frameQualityPresetSelectNode.value, "high", "remount must render the owner's current quality preset");
  assert.strictEqual(nextRefs.captureResolutionPresetSelectNode.value, "original");
  assert.strictEqual(nextRefs.exportHoldSecondsInputNode.value, "0.91");
  assert.strictEqual(getNumericInputValue(nextRefs.exportHoldSecondsInputNode), "0.909");
  const rememberedRecording = assertSettingsGroupState(document.querySelector(".ok-record-recording-group"), true);
  assertSettingsGroupState(document.querySelector(".ok-record-export-group"), true);
  rememberedRecording.toggle.dispatchEvent(new MockEvent("click"));
  nextRefs = panelView.renderPanel(options);
  assertSettingsGroupState(document.querySelector(".ok-record-recording-group"), false);
  const rememberedExport = assertSettingsGroupState(document.querySelector(".ok-record-export-group"), true);
  nextRefs.captureResolutionPresetSelectNode.value = "1080p";
  nextRefs.captureResolutionPresetSelectNode.dispatchEvent(new MockEvent("change"));
  nextRefs.captureNowButtonNode.dispatchEvent(new MockEvent("click"));
  assert.deepStrictEqual(changes, [["quality", "high"], ["hold", "0.909"], ["resolution", "1080p"], ["capture"]],
    "the replacement controls must keep their native events wired to the owner's handlers");
  assert.strictEqual(document.querySelector(".ok-record-preset-menu"), null, "native presets must not create body-mounted menus");
  rememberedExport.toggle.dispatchEvent(new MockEvent("click"));
  assertSettingsGroupState(document.querySelector(".ok-record-export-group"), false);
}

function testStatusButtonNativeEvents() {
  const document = new MockDocument();
  global.document = document;
  const events = [];
  const options = makeRenderOptions(document);
  options.handlers = makeHandlers({
    onPaintingTimerControl: (event) => events.push(event),
    onToggleRecording: (event) => events.push(event),
    onCaptureNow: (event) => events.push(event),
  });
  const refs = panelView.renderPanel(options);
  for (const button of [refs.paintingTimerDisplayButtonNode, refs.startRecordingButtonNode, refs.captureNowButtonNode]) {
    const icon = button.querySelector(".ok-record-status-icon");
    const click = new MockEvent("click", { altKey: true });
    click.target = icon;
    const previousCount = events.length;
    button.dispatchEvent(click);
    assert.strictEqual(events.length, previousCount + 1, "a click delivered from the native icon area must activate once");
    assert.strictEqual(events[previousCount], click, "icon decoration must preserve the native event and modifiers");
    button.disabled = true;
    button.dispatchEvent(click);
    assert.strictEqual(events.length, previousCount + 1, "disabled native controls must reject clicks from the icon area");
    button.disabled = false;
    assert.strictEqual(button.eventListeners.get("click").length, 1);
  }
}

function testLabelRenderers() {
  const document = new MockDocument();
  global.document = document;

  const recordingButton = document.createElement("sp-button");
  for (const [indicator, labelText] of [["none", "开始录制"], ["active", "录制中 8 张"],
    ["paused", "暂停录制 8 张"], ["paused", "等待原文档 8 张"], ["error", "录制失败"], ["none", "开始录制"]]) {
    panelView.renderRecordingStatusLabel(recordingButton, { indicator, labelText });
    assertNativeButtonText(recordingButton, labelText);
    assertStatusIndicator(recordingButton, indicator);
  }

  const timerButton = document.createElement("sp-button");
  for (const [indicator, labelText] of [["none", "绘画计时 00:00:00"], ["waiting", "00:01:02"],
    ["active", "00:01:03"], ["idle", "空闲状态 00:01:03"], ["idle", "已暂停 00:01:03"], ["none", "绘画总时长 00:01:03"]]) {
    panelView.renderPaintingTimerStatusLabel(timerButton, { indicator, labelText });
    assertNativeButtonText(timerButton, labelText);
    assertStatusIndicator(timerButton, indicator);
  }
  panelView.renderPaintingTimerStatusLabel(timerButton, { indicator: "active", labelText: "00:01:04" });
  const label = timerButton.querySelector(".ok-record-status-text");
  const icon = timerButton.querySelector(".ok-record-status-icon");
  for (const labelText of ["00:01:05", "00:01:05", "00:01:06"]) {
    panelView.renderPaintingTimerStatusLabel(timerButton, { indicator: "active", labelText });
    assertNativeButtonText(timerButton, labelText);
    assert.strictEqual(timerButton.querySelector(".ok-record-status-text"), label, "clock ticks must reuse the label node");
    assert.strictEqual(timerButton.querySelector(".ok-record-status-icon"), icon, "clock ticks must preserve the native icon slot");
  }

  const stepButton = document.createElement("sp-button");
  for (const [state, expected, indicator] of [
    [{ frameCount: 0, active: false }, "手动采样", "none"],
    [{ frameCount: 0, active: true }, "正在采样…", "sampling"],
    [{ frameCount: 5, active: true }, "正在采样…", "sampling"],
    [{ frameCount: 5, active: false }, "手动采样 5 张", "success"],
    [{ frameCount: 0, active: false }, "手动采样", "none"],
  ]) {
    panelView.renderStepCaptureButtonLabel(stepButton, state);
    assertNativeButtonText(stepButton, expected);
    assertStatusIndicator(stepButton, indicator);
    assert.strictEqual(stepButton.getAttribute("aria-busy"), String(state.active));
  }

  const exportButton = document.createElement("sp-button");
  for (const labelText of ["导出视频", "导出视频（正在导出）", "导出视频（成功）", "导出视频（失败）"]) {
    panelView.renderExportStatusLabel(exportButton, { labelText });
    assertNativeButtonText(exportButton, labelText);
  }
}

function testExportProgress() {
  const document = new MockDocument();
  global.document = document;
  const { exportProgressNodes: nodes } = panelView.renderPanel(makeRenderOptions(document));

  panelView.renderExportProgress(nodes, {
    active: true,
    phase: "preparing",
    elapsedSeconds: 3,
    progressPercent: 100,
  });
  assert.strictEqual(nodes.root.style.display, "block");
  assert.strictEqual(textOf(nodes.label), "正在准备…　已用时 0:03");
  assert.strictEqual(nodes.track.getAttribute("aria-valuenow"), null, "preparation has no measured percentage");
  assert.strictEqual(nodes.fill.style.width, "0%");

  panelView.renderExportProgress(nodes, {
    active: true,
    phase: "encoding",
    elapsedSeconds: 65.8,
    progressPercent: 42.9,
  });
  assert.strictEqual(textOf(nodes.label), "正在导出 42%　已用时 1:05");
  assert.strictEqual(nodes.track.getAttribute("aria-valuenow"), "42");
  assert.strictEqual(nodes.fill.style.width, "42%");
  assert.strictEqual(nodes.track.getAttribute("aria-valuetext"), textOf(nodes.label));

  panelView.renderExportProgress(nodes, { active: true, phase: "encoding" });
  assert.strictEqual(textOf(nodes.label), "正在导出…", "missing measurements must not become a fabricated 0% or elapsed time");
  assert.strictEqual(nodes.track.getAttribute("aria-valuenow"), null);

  panelView.renderExportProgress(nodes, {
    active: true,
    phase: "encoding",
    elapsedSeconds: 66,
    progressPercent: 100,
  });
  assert.strictEqual(nodes.track.getAttribute("aria-valuenow"), "99", "encoding cannot announce completion before the final file is published");

  panelView.renderExportProgress(nodes, {
    active: true,
    phase: "finishing",
    elapsedSeconds: 68,
    progressPercent: 100,
  });
  assert.strictEqual(textOf(nodes.label), "正在保存视频…　已用时 1:08");
  assert.strictEqual(nodes.track.getAttribute("aria-valuenow"), "99", "saving the file must remain below 100%");

  panelView.renderExportProgress(nodes, {
    completed: true,
    phase: "idle",
    elapsedSeconds: 70,
    progressPercent: 0,
  });
  assert.strictEqual(textOf(nodes.label), "视频已导出");
  assert.strictEqual(nodes.track.getAttribute("aria-valuenow"), "100");
  assert.strictEqual(nodes.fill.style.width, "100%");

  panelView.renderExportProgress(nodes, { active: false, completed: false });
  assert.strictEqual(nodes.root.style.display, "none");
  assert.strictEqual(nodes.track.getAttribute("aria-valuenow"), null);
}

function createDialogDocument() {
  const document = new MockDocument();
  const createElement = document.createElement.bind(document);
  document.createElement = (tagName) => {
    const element = createElement(tagName);
    if (tagName === "dialog") {
      element.uxpShowModal = (options) => {
        element.modalOptions = options;
        return new Promise((resolve, reject) => {
          element.settleModal = () => {
            if (!element.parentNode) {
              reject(new Error("The node has been detached from the dom tree."));
            } else {
              resolve(element.returnValue);
            }
          };
        });
      };
      element.close = (value) => {
        element.returnValue = value;
      };
    }
    return element;
  };
  return document;
}

async function testExportSuccessDialog() {
  for (const [buttonClass, expected] of [
    ["ok-record-export-success-open", "open"],
    ["ok-record-export-success-ok", "ok"],
  ]) {
    const document = createDialogDocument();
    global.document = document;
    const handle = panelView.createExportSuccessDialog();
    const dialog = document.querySelector("dialog");
    assert(dialog, "success dialog must attach to the document while open");
    assert.strictEqual(textOf(dialog.querySelector(".ok-record-export-success-title")), "视频已导出");
    assert.strictEqual(dialog.modalOptions.title, "OK-Record");
    const button = dialog.querySelector(`.${buttonClass}`);
    assert.strictEqual(button.tagName, "SP-BUTTON", "completion actions must share the native widget family");
    assert.strictEqual(button.getAttribute("variant"), "secondary");
    assert.strictEqual(button.children.length, 0);
    button.dispatchEvent(new MockEvent("click"));
    assert.strictEqual(document.querySelector("dialog"), dialog, "button close must keep UXP's dialog attached until modal settlement");
    dialog.settleModal();
    assert.strictEqual(await handle.result, expected);
    assert.strictEqual(document.querySelector("dialog"), null, "settled success dialog must remove its DOM");
    handle.close();
  }

  const escapeDocument = createDialogDocument();
  global.document = escapeDocument;
  const escapeHandle = panelView.createExportSuccessDialog();
  const escapeDialog = escapeDocument.querySelector("dialog");
  const cancel = new MockEvent("cancel");
  escapeDialog.dispatchEvent(cancel);
  assert.strictEqual(cancel.defaultPrevented, true, "Escape must use the explicit OK close action");
  assert.strictEqual(escapeDocument.querySelector("dialog"), escapeDialog);
  escapeDialog.settleModal();
  assert.strictEqual(await escapeHandle.result, "ok");
  assert.strictEqual(escapeDocument.querySelector("dialog"), null);

  const disposeDocument = createDialogDocument();
  global.document = disposeDocument;
  const disposeHandle = panelView.createExportSuccessDialog();
  const disposeDialog = disposeDocument.querySelector("dialog");
  disposeHandle.close();
  disposeHandle.close();
  assert.strictEqual(disposeDocument.querySelector("dialog"), disposeDialog, "disposal must leave UXP's node attached until modal settlement");
  panelView.renderPanel(makeRenderOptions(disposeDocument));
  assert.strictEqual(disposeDocument.querySelector("dialog"), disposeDialog, "panel remount must preserve a closing UXP dialog");
  disposeDialog.settleModal();
  assert.strictEqual(await disposeHandle.result, "dispose");
  assert.strictEqual(disposeDocument.querySelector("dialog"), null, "modal settlement must remove the dialog after remount");
}

async function main() {
  testRenderPanel();
  testNativeControlsOnRemount();
  testStatusButtonNativeEvents();
  testLabelRenderers();
  testExportProgress();
  await testExportSuccessDialog();
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
