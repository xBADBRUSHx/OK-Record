"use strict";

const {
  clearChildren,
  appendChildren,
  createSpacer,
  createPanelSectionGap,
  createFieldContainer,
  createFieldLabel,
  createMinuteSecondField,
  createSecondField,
  createInlineSelectControl,
  createPresetSelect,
  appendFieldControls,
  createPanelGroup,
  createButton,
  createControlButton,
  createButtonRow,
  setButtonLabel,
  setButtonTextMetrics,
  setControlDisabled,
} = require("./panel-dom");

function createQualityPresetField({ presets, state, handlers }) {
  const field = createFieldContainer();
  const fieldLabel = createFieldLabel("质量预设");
  const controls = document.createElement("div");
  controls.className = "ok-record-quality-controls";

  const qualitySelect = createPresetSelect({
    title: "质量",
    options: presets.frameQualityPresets,
    value: state.frameQualityPresetId,
    onChange: handlers.onFrameQualityPresetChange,
  });
  const resolutionSelect = createPresetSelect({
    title: "分辨率预设",
    options: presets.captureResolutionPresets,
    value: state.captureResolutionPresetId,
    onChange: handlers.onCaptureResolutionPresetChange,
  });

  appendChildren(controls, [
    createInlineSelectControl("质量", qualitySelect),
    createSpacer("ok-record-quality-control-gap"),
    createInlineSelectControl("分辨率", resolutionSelect),
  ]);
  appendFieldControls(field, fieldLabel, [controls]);
  return { field, qualitySelect, resolutionSelect };
}

function renderPaintingTimerStatusLabel(button, state) {
  if (!button) {
    return;
  }

  let label = button.querySelector(".ok-record-button-label");
  if (!label) {
    clearChildren(button);
    label = document.createElement("span");
    label.className = "ok-record-button-label";
    button.appendChild(label);
  }

  clearChildren(label);
  const indicatorClassName = state.indicatorClassName || "ok-record-timer-indicator-hidden";
  const indicatorHidden = indicatorClassName === "ok-record-timer-indicator-hidden";

  const indicatorSlot = document.createElement("span");
  indicatorSlot.className = [
    "ok-record-timer-indicator-slot",
    indicatorHidden ? "ok-record-timer-indicator-slot-hidden" : "",
  ].filter(Boolean).join(" ");
  indicatorSlot.setAttribute("aria-hidden", "true");

  const indicator = document.createElement("span");
  indicator.className = [
    "ok-record-timer-indicator",
    indicatorClassName,
  ].filter(Boolean).join(" ");
  indicatorSlot.appendChild(indicator);

  const text = document.createElement("span");
  text.className = "ok-record-timer-text";
  text.textContent = state.labelText || "";

  appendChildren(label, [indicatorSlot, text]);
}

function renderRecordingStatusLabel(button, state) {
  if (!button) {
    return;
  }

  const indicatorClassName = state.indicatorClassName || "";
  const labelText = state.labelText || "";
  if (!indicatorClassName) {
    setButtonLabel(button, labelText);
    return;
  }

  let label = button.querySelector(".ok-record-button-label");
  if (!label) {
    clearChildren(button);
    label = document.createElement("span");
    label.className = "ok-record-button-label";
    button.appendChild(label);
  }

  clearChildren(label);

  const indicator = document.createElement("span");
  indicator.className = [
    "ok-record-record-indicator",
    indicatorClassName,
  ].join(" ");
  indicator.setAttribute("aria-hidden", "true");

  const indicatorSlot = document.createElement("span");
  indicatorSlot.className = "ok-record-record-indicator-slot";
  indicatorSlot.setAttribute("aria-hidden", "true");
  indicatorSlot.appendChild(indicator);

  const text = document.createElement("span");
  text.className = "ok-record-record-text";
  text.textContent = labelText;

  appendChildren(label, [indicatorSlot, text]);
}

function renderExportStatusLabel(button, state = {}) {
  if (!button) {
    return;
  }

  const indicatorClassName = state.indicatorClassName || "";
  const labelText = state.labelText || "";

  let label = button.querySelector(".ok-record-button-label");
  if (!label) {
    clearChildren(button);
    label = document.createElement("span");
    label.className = "ok-record-button-label";
    button.appendChild(label);
  }

  clearChildren(label);

  const text = document.createElement("span");
  text.className = "ok-record-export-text";
  text.textContent = labelText;

  if (indicatorClassName) {
    const indicator = document.createElement("span");
    indicator.className = [
      "ok-record-export-indicator",
      indicatorClassName,
    ].join(" ");
    indicator.setAttribute("aria-hidden", "true");

    const indicatorSlot = document.createElement("span");
    indicatorSlot.className = "ok-record-export-indicator-slot";
    indicatorSlot.setAttribute("aria-hidden", "true");
    indicatorSlot.appendChild(indicator);
    appendChildren(label, [indicatorSlot, text]);
    return;
  }

  appendChildren(label, [text]);
}

function renderStepCaptureButtonLabel(button, state) {
  if (!button) {
    return;
  }

  let label = button.querySelector(".ok-record-button-label");
  if (!label) {
    clearChildren(button);
    label = document.createElement("span");
    label.className = "ok-record-button-label";
    button.appendChild(label);
  }

  clearChildren(label);
  const frameCount = Number(state.frameCount) || 0;
  const indicatorClassName = state.indicatorClassName ||
    (frameCount > 0 ? "ok-record-step-indicator-success" : "ok-record-step-indicator-hidden");
  const indicator = document.createElement("span");
  indicator.className = [
    "ok-record-step-indicator",
    indicatorClassName,
  ].filter(Boolean).join(" ");
  indicator.setAttribute("aria-hidden", "true");

  const text = document.createElement("span");
  text.textContent = state.labelText || (frameCount > 0 ? `手动采样 ${frameCount} 张` : "手动采样");
  appendChildren(label, [indicator, text]);
}

function setTimerStatusButtonMetrics(button) {
  setButtonTextMetrics(button, "16px", "22px");
  button.style.fontWeight = "700";
  const label = button.querySelector(".ok-record-button-label");
  if (label) {
    label.style.fontWeight = "700";
  }
}

function renderUpdateBadge(refs, state = {}) {
  if (!refs.updateBadgeSlotNode || !refs.updateBadgeButtonNode) {
    return;
  }

  const updateAvailable = Boolean(state.updateAvailable);
  const versionText = String(state.updateVersion || "").trim();
  refs.updateBadgeSlotNode.className = [
    "ok-record-update-badge-slot",
    updateAvailable ? "ok-record-update-badge-slot-visible" : "",
  ].filter(Boolean).join(" ");
  refs.updateBadgeButtonNode.disabled = !updateAvailable;
  refs.updateBadgeButtonNode.setAttribute("aria-disabled", String(!updateAvailable));
  refs.updateBadgeButtonNode.title = updateAvailable ?
    `发现新版本${versionText ? ` ${versionText}` : ""}，点击查看下载链接` :
    "暂无可用更新";
  refs.updateBadgeButtonNode.setAttribute("aria-label", refs.updateBadgeButtonNode.title);
}

function createUpdateBadgeSlot({ refs, state, handlers }) {
  refs.updateBadgeSlotNode = document.createElement("div");
  refs.updateBadgeSlotNode.className = "ok-record-update-badge-slot";
  refs.updateBadgeButtonNode = createButton("可更新", handlers.onShowUpdateDialog, "ok-record-update-badge");
  refs.updateBadgeSlotNode.appendChild(refs.updateBadgeButtonNode);
  renderUpdateBadge(refs, state);
  return refs.updateBadgeSlotNode;
}

function createUpdateBadgeBalanceSlot() {
  const slot = document.createElement("div");
  slot.className = "ok-record-update-badge-balance-slot";
  slot.setAttribute("aria-hidden", "true");
  return slot;
}

function createUpdateDialog({ refs, handlers }) {
  refs.updateDialogNode = document.createElement("div");
  refs.updateDialogNode.className = "ok-record-update-dialog";
  refs.updateDialogNode.setAttribute("role", "dialog");
  refs.updateDialogNode.setAttribute("aria-modal", "true");
  refs.updateDialogNode.setAttribute("aria-labelledby", "ok-record-update-dialog-title");

  const panel = document.createElement("div");
  panel.className = "ok-record-update-dialog-panel";

  const header = document.createElement("div");
  header.className = "ok-record-update-dialog-header";

  refs.updateDialogTitleNode = document.createElement("div");
  refs.updateDialogTitleNode.className = "ok-record-update-dialog-title";
  refs.updateDialogTitleNode.id = "ok-record-update-dialog-title";
  refs.updateDialogTitleNode.setAttribute("id", "ok-record-update-dialog-title");

  refs.updateDialogCloseButtonNode = createButton("X", handlers.onHideUpdateDialog, "ok-record-notice-close-button");
  refs.updateDialogCloseButtonNode.setAttribute("aria-label", "关闭更新下载面板");
  refs.updateDialogCloseButtonNode.title = "关闭";

  refs.updateDialogVersionNode = document.createElement("div");
  refs.updateDialogVersionNode.className = "ok-record-update-dialog-version";

  refs.updateDialogSummaryNode = document.createElement("div");
  refs.updateDialogSummaryNode.className = "ok-record-update-dialog-summary";

  const actions = document.createElement("div");
  actions.className = "ok-record-update-dialog-actions";
  refs.updateDialogGithubButtonNode = createButton("GitHub", handlers.onOpenUpdateGithub, "ok-record-update-link-button ok-record-update-link-primary");
  refs.updateDialogNetdiskButtonNode = createButton("网盘", handlers.onOpenUpdateNetdisk, "ok-record-update-link-button");
  appendChildren(actions, [refs.updateDialogGithubButtonNode, refs.updateDialogNetdiskButtonNode]);

  refs.updateDialogHintNode = document.createElement("div");
  refs.updateDialogHintNode.className = "ok-record-update-dialog-hint";

  appendChildren(header, [refs.updateDialogTitleNode, refs.updateDialogCloseButtonNode]);
  appendChildren(panel, [
    header,
    refs.updateDialogVersionNode,
    refs.updateDialogSummaryNode,
    actions,
    refs.updateDialogHintNode,
  ]);
  refs.updateDialogNode.appendChild(panel);
  return refs.updateDialogNode;
}

function createPrimaryActionsGroup({ refs, state, buttonStates, handlers }) {
  refs.paintingTimerDisplayButtonNode = createControlButton(
    buttonStates.paintingTimer.labelText,
    handlers.onPaintingTimerControl,
    "ok-record-timer-status-button ok-record-timer-status-action",
  );
  refs.paintingTimerDisplayButtonNode.title = "开始、暂停或继续绘画计时；Alt+点击结束并显示绘画总时长";
  refs.paintingTimerDisplayButtonNode.setAttribute("aria-label", "开始、暂停或继续绘画计时；Alt+点击结束并显示绘画总时长");
  refs.paintingTimerDisplayButtonNode.setAttribute("aria-live", "polite");
  renderPaintingTimerStatusLabel(refs.paintingTimerDisplayButtonNode, buttonStates.paintingTimer);
  setTimerStatusButtonMetrics(refs.paintingTimerDisplayButtonNode);

  refs.startRecordingButtonNode = createControlButton(
    "开始录制",
    handlers.onToggleRecording,
    "ok-record-record-status-button",
  );
  refs.startRecordingButtonNode.title = "开始、暂停或继续录制";
  refs.startRecordingButtonNode.setAttribute("aria-label", "开始、暂停或继续录制");
  renderRecordingStatusLabel(refs.startRecordingButtonNode, buttonStates.recording);

  refs.captureNowButtonNode = createControlButton(
    "手动采样",
    handlers.onCaptureNow,
    "ok-record-step-status-button",
  );
  renderStepCaptureButtonLabel(refs.captureNowButtonNode, buttonStates.stepCapture);

  const timerActionRow = document.createElement("div");
  timerActionRow.className = "ok-record-primary-action-row ok-record-timer-control-row";
  appendChildren(timerActionRow, [
    createUpdateBadgeBalanceSlot(),
    refs.paintingTimerDisplayButtonNode,
    createUpdateBadgeSlot({ refs, state, handlers }),
  ]);
  const recordingActionRow = createButtonRow([refs.startRecordingButtonNode], "ok-record-primary-action-row ok-record-recording-row");
  const stepActionRow = createButtonRow([refs.captureNowButtonNode], "ok-record-primary-action-row ok-record-step-row");

  const group = createPanelGroup("", [
    timerActionRow,
    createSpacer("ok-record-recording-button-row-gap", "div"),
    recordingActionRow,
    createSpacer("ok-record-recording-button-row-gap", "div"),
    stepActionRow,
  ], { showTitle: false });
  group.classList.add("ok-record-primary-actions-group");
  return group;
}

function createRecordingGroup({ refs, state, ranges, handlers }) {
  const intervalField = createSecondField({
    label: "采样间隔",
    value: String(state.intervalSeconds),
    min: ranges.minIntervalSeconds,
    max: ranges.maxIntervalSeconds,
    step: 1,
    onChange: handlers.onIntervalChange,
  });
  refs.intervalSecondsInputNode = intervalField.input;

  const idleCaptureDelayField = createSecondField({
    label: "延迟采样",
    value: state.idleCaptureDelaySeconds,
    min: ranges.minIdleCaptureDelaySeconds,
    max: ranges.maxIdleCaptureDelaySeconds,
    step: 0.1,
    onInput: handlers.onIdleCaptureSettingsChange,
    onChange: handlers.onIdleCaptureSettingsChange,
  });
  refs.idleCaptureDelaySecondsInputNode = idleCaptureDelayField.input;

  const idleCaptureMaxWaitField = createSecondField({
    label: "最长等待时间",
    value: state.idleCaptureMaxWaitSeconds,
    min: ranges.minIdleCaptureMaxWaitSeconds,
    max: ranges.maxIdleCaptureMaxWaitSeconds,
    step: 0.1,
    onInput: handlers.onIdleCaptureSettingsChange,
    onChange: handlers.onIdleCaptureSettingsChange,
  });
  refs.idleCaptureMaxWaitSecondsInputNode = idleCaptureMaxWaitField.input;

  const paintingTimerField = createSecondField({
    label: "空闲暂停绘画计时",
    value: state.paintingTimerIdleTimeoutSeconds,
    min: ranges.minPaintingTimerTimeoutSeconds,
    max: ranges.maxPaintingTimerTimeoutSeconds,
    step: 0.1,
    onInput: handlers.onPaintingTimerTimeoutChange,
    onChange: handlers.onPaintingTimerTimeoutChange,
  });
  refs.paintingTimerSecondsInputNode = paintingTimerField.input;

  refs.chooseProjectOutputDirButtonNode = createButton("指定 OK-Record 保存目录", handlers.onChooseProjectOutputDir);
  refs.openFrameOutputDirButtonNode = createButton("打开序列帧目录", handlers.onOpenFrameOutputDir);
  refs.openStepOutputDirButtonNode = createButton("打开步骤图目录", handlers.onOpenStepOutputDir);
  refs.clearRecordingTimelineButtonNode = createButton(
    "清空序列帧",
    handlers.onClearRecordingTimeline,
    "ok-record-danger-button",
  );

  const saveDirectoryRow = createButtonRow([refs.chooseProjectOutputDirButtonNode], "ok-record-directory-row");
  const openDirectoryRow = createButtonRow([refs.openFrameOutputDirButtonNode, refs.openStepOutputDirButtonNode], "ok-record-directory-row");
  const clearDirectoryRow = createButtonRow([refs.clearRecordingTimelineButtonNode], "ok-record-directory-row ok-record-clear-recording-row");

  const group = createPanelGroup("OK-Record 设置", [
    intervalField.field,
    createSpacer("ok-record-recording-input-row-gap", "div"),
    idleCaptureDelayField.field,
    createSpacer("ok-record-recording-input-row-gap", "div"),
    idleCaptureMaxWaitField.field,
    createSpacer("ok-record-recording-input-row-gap", "div"),
    paintingTimerField.field,
    createSpacer("ok-record-recording-button-row-gap", "div"),
    saveDirectoryRow,
    createSpacer("ok-record-recording-button-row-gap", "div"),
    openDirectoryRow,
    createSpacer("ok-record-recording-button-row-gap", "div"),
    clearDirectoryRow,
  ]);
  group.classList.add("ok-record-recording-group");
  return group;
}

function createExportProgress() {
  const root = document.createElement("div");
  root.className = "ok-record-export-progress";
  root.style.display = "none";

  const label = document.createElement("div");
  label.className = "ok-record-export-progress-label";

  const track = document.createElement("div");
  track.className = "ok-record-export-progress-track";
  track.setAttribute("role", "progressbar");
  track.setAttribute("aria-label", "视频导出进度");
  track.setAttribute("aria-valuemin", "0");
  track.setAttribute("aria-valuemax", "100");

  const fill = document.createElement("div");
  fill.className = "ok-record-export-progress-fill";
  track.appendChild(fill);
  appendChildren(root, [label, track]);
  return { root, label, track, fill };
}

function renderExportProgress(nodes, state = {}) {
  if (!nodes) {
    return;
  }

  const visible = Boolean(state.active || state.completed);
  nodes.root.style.display = visible ? "block" : "none";
  if (!visible) {
    nodes.track.removeAttribute("aria-valuenow");
    nodes.track.removeAttribute("aria-valuetext");
    return;
  }

  const elapsedSeconds = Number.isFinite(state.elapsedSeconds) ?
    Math.max(0, Math.floor(state.elapsedSeconds)) : null;
  const elapsed = elapsedSeconds === null ? "" :
    `${Math.floor(elapsedSeconds / 60)}:${String(elapsedSeconds % 60).padStart(2, "0")}`;
  const reportedPercent = Number.isFinite(state.progressPercent) ?
    Math.max(0, Math.min(99, Math.floor(state.progressPercent))) : null;

  let phaseText;
  let percent = reportedPercent;
  if (state.completed) {
    phaseText = "视频已导出";
    percent = 100;
  } else if (state.phase === "preparing") {
    phaseText = "正在准备…";
    percent = null;
  } else if (state.phase === "finishing") {
    phaseText = "正在保存视频…";
  } else {
    phaseText = percent === null ? "正在导出…" : `正在导出 ${percent}%`;
  }

  nodes.label.textContent = state.active && elapsed ? `${phaseText}　已用时 ${elapsed}` : phaseText;
  nodes.fill.style.width = `${percent === null ? 0 : percent}%`;
  nodes.track.setAttribute("aria-valuetext", nodes.label.textContent);
  if (percent === null) {
    nodes.track.removeAttribute("aria-valuenow");
  } else {
    nodes.track.setAttribute("aria-valuenow", String(percent));
  }
}

function createExportGroup({ refs, state, ranges, presets, buttonStates, handlers }) {
  const holdSecondsField = createSecondField({
    label: "每帧停留",
    value: state.exportHoldSeconds,
    min: ranges.minExportHoldSeconds,
    max: ranges.maxExportHoldSeconds,
    step: 0.001,
    onInput: handlers.onHoldSecondsChange,
    onChange: handlers.onHoldSecondsChange,
  });
  refs.exportHoldSecondsInputNode = holdSecondsField.input;

  const durationField = createMinuteSecondField({
    label: "视频时长",
    parts: state.exportDurationParts,
    minuteMax: Math.floor(ranges.maxExportDurationSeconds / ranges.secondsPerMinute),
    secondMax: ranges.secondsPerMinute - 0.001,
    secondStep: 0.1,
    onInput: handlers.onExportProfileChange,
    onChange: handlers.onExportProfileChange,
  });
  refs.exportDurationMinutesInputNode = durationField.minutesInput;
  refs.exportDurationSecondsInputNode = durationField.secondsInput;

  const qualityPresetField = createQualityPresetField({ presets, state, handlers });
  refs.frameQualityPresetSelectNode = qualityPresetField.qualitySelect;
  refs.captureResolutionPresetSelectNode = qualityPresetField.resolutionSelect;

  refs.chooseExportSequenceDirButtonNode = createButton("选择序列帧目录", handlers.onChooseExportSequenceDir);
  refs.useCurrentRecordingTimelineButtonNode = createButton("使用当前录制时间线", handlers.onUseCurrentRecordingTimeline);
  refs.exportButtonNode = createControlButton("导出视频", handlers.onExportSession, "ok-record-export-status-button");
  renderExportStatusLabel(refs.exportButtonNode, buttonStates.export);
  refs.exportProgressNodes = createExportProgress();
  refs.openExportFolderButtonNode = createButton("打开导出目录", handlers.onOpenExportFolder);
  const exportActionRow = createButtonRow([refs.exportButtonNode]);
  const exportDirectoryRow = createButtonRow(
    [refs.chooseExportSequenceDirButtonNode, refs.openExportFolderButtonNode],
    "ok-record-directory-row",
  );
  const currentTimelineRow = createButtonRow(
    [refs.useCurrentRecordingTimelineButtonNode],
    "ok-record-directory-row ok-record-current-timeline-row",
  );

  const group = createPanelGroup("导出设置", [
    holdSecondsField.field,
    createSpacer("ok-record-export-input-row-gap", "div"),
    durationField.field,
    qualityPresetField.field,
    createSpacer("ok-record-export-action-row-gap", "div"),
    exportDirectoryRow,
    currentTimelineRow,
    createSpacer("ok-record-export-button-row-gap", "div"),
    exportActionRow,
    refs.exportProgressNodes.root,
  ]);
  group.classList.add("ok-record-export-group");
  return group;
}

function createExportNoticePanel({ refs, handlers }) {
  refs.exportNoticeNode = document.createElement("div");
  refs.exportNoticeNode.className = "ok-record-export-notice";
  refs.exportNoticeNode.setAttribute("aria-live", "polite");

  const header = document.createElement("div");
  header.className = "ok-record-export-notice-header";

  refs.exportNoticeTitleNode = document.createElement("div");
  refs.exportNoticeTitleNode.className = "ok-record-export-notice-title";

  refs.exportNoticeCloseButtonNode = createButton("X", handlers.onHideExportNotice, "ok-record-notice-close-button");
  refs.exportNoticeCloseButtonNode.setAttribute("aria-label", "关闭导出信息");
  refs.exportNoticeCloseButtonNode.title = "关闭";

  refs.exportNoticeBodyNode = document.createElement("textarea");
  refs.exportNoticeBodyNode.className = "ok-record-export-notice-body";
  refs.exportNoticeBodyNode.readOnly = true;
  refs.exportNoticeBodyNode.rows = 5;
  refs.exportNoticeBodyNode.spellcheck = false;
  refs.exportNoticeBodyNode.setAttribute("aria-label", "导出或更新详情，可选中复制");

  appendChildren(header, [refs.exportNoticeTitleNode, refs.exportNoticeCloseButtonNode]);
  appendChildren(refs.exportNoticeNode, [header, refs.exportNoticeBodyNode]);
  return refs.exportNoticeNode;
}

function renderPanel(options) {
  const refs = {};
  const body = options.body;
  // UXP settles uxpShowModal after close(); detaching its node here rejects that promise.
  for (const child of Array.from(body.children)) {
    if (child.tagName !== "DIALOG" || !child.classList.contains("ok-record-export-success-dialog")) {
      body.removeChild(child);
    }
  }

  const style = document.createElement("style");
  style.textContent = options.styles;
  body.appendChild(style);

  const panel = document.createElement("div");
  panel.className = "ok-record-panel";
  const panelSections = [
    createPrimaryActionsGroup({ ...options, refs }),
    createRecordingGroup({ ...options, refs }),
    createExportGroup({ ...options, refs }),
  ];
  const spacedPanelSections = [];
  panelSections.forEach((section, index) => {
    if (index > 0) {
      spacedPanelSections.push(createPanelSectionGap());
    }
    spacedPanelSections.push(section);
  });
  spacedPanelSections.push(createExportNoticePanel({ ...options, refs }));
  spacedPanelSections.push(createUpdateDialog({ ...options, refs }));
  appendChildren(panel, spacedPanelSections);
  body.appendChild(panel);
  return refs;
}

function showExportNotice(refs, title, lines, tone = "success") {
  if (!refs.exportNoticeNode || !refs.exportNoticeTitleNode || !refs.exportNoticeBodyNode) {
    return;
  }

  refs.exportNoticeTitleNode.textContent = title;
  const noticeText = Array.isArray(lines) ?
    lines.filter(Boolean).join("\n") :
    String(lines || "");
  refs.exportNoticeBodyNode.value = noticeText;
  refs.exportNoticeBodyNode.textContent = noticeText;
  refs.exportNoticeNode.className = [
    "ok-record-export-notice",
    "ok-record-export-notice-visible",
    tone === "error" ? "ok-record-export-notice-error" : "ok-record-export-notice-success",
  ].join(" ");
}

function hideExportNotice(refs) {
  if (!refs.exportNoticeNode) {
    return;
  }

  refs.exportNoticeNode.className = "ok-record-export-notice";
  if (refs.exportNoticeTitleNode) {
    refs.exportNoticeTitleNode.textContent = "";
  }
  if (refs.exportNoticeBodyNode) {
    refs.exportNoticeBodyNode.value = "";
    refs.exportNoticeBodyNode.textContent = "";
  }
}

function createExportSuccessDialog() {
  const dialog = document.createElement("dialog");
  dialog.className = "ok-record-export-success-dialog";
  dialog.setAttribute("aria-labelledby", "ok-record-export-success-title");

  const title = document.createElement("div");
  title.className = "ok-record-export-success-title";
  title.id = "ok-record-export-success-title";
  title.setAttribute("id", title.id);
  title.textContent = "视频已导出";

  let closed = false;
  const finish = (value) => {
    if (!closed) {
      dialog.close(value);
      closed = true;
    }
  };
  const actions = document.createElement("div");
  actions.className = "ok-record-export-success-actions";
  const openButton = createButton("打开导出目录", () => finish("open"), "ok-record-export-success-open");
  const okButton = createButton("确定", () => finish("ok"), "ok-record-export-success-ok");
  appendChildren(actions, [openButton, okButton]);
  appendChildren(dialog, [title, actions]);
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    finish("ok");
  });

  document.body.appendChild(dialog);
  const cleanup = () => {
    if (dialog.parentNode) {
      dialog.parentNode.removeChild(dialog);
    }
  };
  try {
    const result = Promise.resolve(dialog.uxpShowModal({
      title: "OK-Record",
      resize: "none",
      size: { width: 360, height: 140 },
    })).finally(() => {
      closed = true;
      cleanup();
    });
    return {
      result,
      close: () => finish("dispose"),
    };
  } catch (error) {
    cleanup();
    throw error;
  }
}

function showUpdateDialog(refs, options = {}) {
  if (!refs.updateDialogNode) {
    return;
  }

  const currentVersion = String(options.currentVersion || "").trim() || "未知";
  const latestVersion = String(options.version || "").trim() || "未知";
  const summary = String(options.summary || "").trim() || "可以下载新版 OK-Record 安装文件。";
  const githubUrl = String(options.githubUrl || "").trim();
  const netdiskUrl = String(options.netdiskUrl || "").trim();

  refs.updateDialogNode.className = "ok-record-update-dialog ok-record-update-dialog-visible";
  if (refs.updateDialogTitleNode) {
    refs.updateDialogTitleNode.textContent = `发现新版本 ${latestVersion}`;
  }
  if (refs.updateDialogVersionNode) {
    refs.updateDialogVersionNode.textContent = `当前版本：${currentVersion}　最新版本：${latestVersion}`;
  }
  if (refs.updateDialogSummaryNode) {
    refs.updateDialogSummaryNode.textContent = summary;
  }
  if (refs.updateDialogGithubButtonNode) {
    refs.updateDialogGithubButtonNode.title = githubUrl || "GitHub 下载页未配置";
    setControlDisabled(refs.updateDialogGithubButtonNode, !githubUrl);
  }
  if (refs.updateDialogNetdiskButtonNode) {
    refs.updateDialogNetdiskButtonNode.title = netdiskUrl || "网盘链接未配置";
    setControlDisabled(refs.updateDialogNetdiskButtonNode, !netdiskUrl);
  }
  if (refs.updateDialogHintNode) {
    refs.updateDialogHintNode.textContent = netdiskUrl ?
      "请选择 GitHub 或网盘下载新版 .ccx 安装文件。" :
      "网盘链接未配置，可以先使用 GitHub 下载。";
  }
}

function hideUpdateDialog(refs) {
  if (!refs.updateDialogNode) {
    return;
  }
  refs.updateDialogNode.className = "ok-record-update-dialog";
}

module.exports = {
  createExportSuccessDialog,
  renderPanel,
  renderExportProgress,
  renderExportStatusLabel,
  renderPaintingTimerStatusLabel,
  renderRecordingStatusLabel,
  renderStepCaptureButtonLabel,
  setTimerStatusButtonMetrics,
  renderUpdateBadge,
  showUpdateDialog,
  hideUpdateDialog,
  showExportNotice,
  hideExportNotice,
};
