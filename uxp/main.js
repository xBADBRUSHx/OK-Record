const uxp = require("uxp");
const photoshop = require("photoshop");
const recorderScheduler = require("./recorder-scheduler");
const exportProfileModel = require("./domain/export-profile");
const paintingTimerModel = require("./domain/painting-timer");
const pathPolicy = require("./domain/path-policy");
const recordingContext = require("./domain/recording-context");
const recorderDomain = require("./domain/recorder-state");
const settingsModel = require("./domain/settings-model");
const nativeBridge = require("./services/native-bridge");
const canvasCapture = require("./services/canvas-capture");
const { nowMs, elapsedMsSince, roundMilliseconds } = canvasCapture;
const captureCompositeForFrameRead = canvasCapture.captureCompositeForFrameRead.bind(null, photoshop);
const captureFailureLog = require("./services/capture-failure-log").createCaptureFailureLog(uxp.storage.localFileSystem);
const statusMessages = require("./status-messages");
const PANEL_STYLES = require("./panel-styles");
const panelView = require("./panel-view");
const {
  setButtonClassName,
  setControlDisabled,
  getNumericInputValue,
  setNumericInputValue,
} = require("./panel-dom");
const {
  buildExportFailureMessages,
  buildExportSuccessMessages,
  createExportProgressSnapshot,
  formatError,
  formatIntervalSeconds,
  formatSecondsValue,
  logCaptureDiagnostics,
} = statusMessages;

const SECONDS_PER_MINUTE = 60;
const DEFAULT_INTERVAL_MINUTES = settingsModel.DEFAULT_INTERVAL_MINUTES;
const MIN_INTERVAL_MINUTES = settingsModel.MIN_INTERVAL_MINUTES;
const MIN_INTERVAL_SECONDS = MIN_INTERVAL_MINUTES * SECONDS_PER_MINUTE;
const MAX_INTERVAL_MINUTES = settingsModel.MAX_INTERVAL_MINUTES;
const MAX_INTERVAL_SECONDS = MAX_INTERVAL_MINUTES * SECONDS_PER_MINUTE;
const DOCUMENT_HISTORY_POLL_INTERVAL_MS = 1000;
const DEFAULT_IDLE_CAPTURE_DELAY_SECONDS = settingsModel.DEFAULT_IDLE_CAPTURE_DELAY_SECONDS;
const MIN_IDLE_CAPTURE_DELAY_SECONDS = settingsModel.MIN_IDLE_CAPTURE_DELAY_SECONDS;
const MAX_IDLE_CAPTURE_DELAY_SECONDS = settingsModel.MAX_IDLE_CAPTURE_DELAY_SECONDS;
const DEFAULT_IDLE_CAPTURE_MAX_WAIT_SECONDS = settingsModel.DEFAULT_IDLE_CAPTURE_MAX_WAIT_SECONDS;
const MIN_IDLE_CAPTURE_MAX_WAIT_SECONDS = settingsModel.MIN_IDLE_CAPTURE_MAX_WAIT_SECONDS;
const MAX_IDLE_CAPTURE_MAX_WAIT_SECONDS = settingsModel.MAX_IDLE_CAPTURE_MAX_WAIT_SECONDS;
const DEFAULT_EXPORT_DURATION_SECONDS = exportProfileModel.DEFAULT_EXPORT_DURATION_SECONDS;
const DEFAULT_EXPORT_HOLD_SECONDS = exportProfileModel.DEFAULT_EXPORT_HOLD_SECONDS;
const DEFAULT_EXPORT_OUTPUT_FPS = exportProfileModel.DEFAULT_EXPORT_OUTPUT_FPS;
const DEFAULT_EXPORT_MAX_WIDTH = exportProfileModel.DEFAULT_EXPORT_MAX_WIDTH;
const EXPORT_STATUS_PAINT_DELAY_MS = 80;
const EXPORT_PROGRESS_POLL_INTERVAL_MS = 250;
const EXECUTE_AS_MODAL_TIMEOUT_MIN_PHOTOSHOP_VERSION = "25.10";
const EXECUTE_AS_MODAL_COLLISION_TIMEOUT_SECONDS = 1;
const HOST_MODAL_CAPTURE_RETRY_DELAY_MS = 2000;
const DOCUMENT_CONTEXT_RECHECK_DELAY_MS = 100;
const DOCUMENT_CONTEXT_RECHECK_MAX_ATTEMPTS = 10;
const DEFAULT_CAPTURE_RESOLUTION_PRESET_ID = settingsModel.DEFAULT_CAPTURE_RESOLUTION_PRESET_ID;
const CAPTURE_RESOLUTION_PRESET_LABELS = Object.freeze({
  [DEFAULT_CAPTURE_RESOLUTION_PRESET_ID]: "1080p",
  "2k": "2K",
  "4k": "4K",
});
const CAPTURE_RESOLUTION_PRESETS = Object.freeze(settingsModel.CAPTURE_RESOLUTION_PRESETS.map((preset) => ({
  ...preset,
  label: CAPTURE_RESOLUTION_PRESET_LABELS[preset.id] || preset.id,
})));
const DEFAULT_FRAME_QUALITY_PRESET_ID = settingsModel.DEFAULT_FRAME_QUALITY_PRESET_ID;
const FRAME_QUALITY_PRESET_LABELS = Object.freeze({
  low: "低",
  [DEFAULT_FRAME_QUALITY_PRESET_ID]: "默认",
  high: "高",
  lossless: "无损",
});
const FRAME_QUALITY_PRESETS = Object.freeze(settingsModel.FRAME_QUALITY_PRESETS.map((preset) => ({
  ...preset,
  label: FRAME_QUALITY_PRESET_LABELS[preset.id] || preset.id,
})));
const DEFAULT_EXPORT_CRF = exportProfileModel.DEFAULT_EXPORT_CRF;
const MIN_EXPORT_DURATION_SECONDS = exportProfileModel.MIN_EXPORT_DURATION_SECONDS;
const MAX_EXPORT_DURATION_SECONDS = exportProfileModel.MAX_EXPORT_DURATION_SECONDS;
const MIN_EXPORT_HOLD_SECONDS = exportProfileModel.MIN_EXPORT_HOLD_SECONDS;
const MAX_EXPORT_HOLD_SECONDS = exportProfileModel.MAX_EXPORT_HOLD_SECONDS;
const DEFAULT_PAINTING_TIMER_TIMEOUT_SECONDS = paintingTimerModel.DEFAULT_IDLE_TIMEOUT_SECONDS;
const MIN_PAINTING_TIMER_TIMEOUT_SECONDS = paintingTimerModel.MIN_IDLE_TIMEOUT_SECONDS;
const MAX_PAINTING_TIMER_TIMEOUT_SECONDS = paintingTimerModel.MAX_IDLE_TIMEOUT_SECONDS;
const PAINTING_TIMER_IDLE_STOP_REASON = paintingTimerModel.IDLE_STOP_REASON;
const PAINTING_TIMER_END_REASON = paintingTimerModel.MANUAL_END_REASON;
const PAINTING_TIMER_STATE_FILENAME = paintingTimerModel.PAINTING_TIMER_STATE_FILENAME;
const PANEL_SETTINGS_FILENAME = settingsModel.PANEL_SETTINGS_FILENAME;
const RECORDINGS_ROOT_DIR_NAME = pathPolicy.RECORDINGS_ROOT_DIR_NAME;
const DEFAULT_STEP_OUTPUT_DIR_NAME = pathPolicy.DEFAULT_STEP_OUTPUT_DIR_NAME;
const LOCAL_DOCUMENTATION_DIR_NAME = "docs";
const LOCAL_DOCUMENTATION_FILENAME = "index.html";
const DOCUMENTATION_PANEL_MENU_ID = "openDocumentation";
const UPDATE_PANEL_MENU_ID = "openUpdateDownloadPage";
const CLEAR_RECORDING_PANEL_MENU_ID = "clearRecordingTimeline";
const UPDATE_MANIFEST_SCHEMA = "ok-record.update-manifest.v1";
const UPDATE_MANIFEST_URL = "https://xbadbrushx.github.io/OK-Record/update.json";
const UPDATE_RELEASES_URL_PREFIX = "https://github.com/xBADBRUSHx/OK-Record/releases/";
const DEFAULT_UPDATE_RELEASE_PAGE_URL = `${UPDATE_RELEASES_URL_PREFIX}latest`;
const RECORDING_TIMELINE_ID = "Timeline";
const STEP_FRAME_FILENAME_PREFIX = "step_";
const STEP_FRAME_INDEX_DIGITS = 3;
const DEFAULT_CAPTURE_ONLY_WHEN_CHANGED = settingsModel.DEFAULT_CAPTURE_ONLY_WHEN_CHANGED;
const DOCUMENT_CONTEXT_CHANGED_MESSAGE = recordingContext.DOCUMENT_CONTEXT_CHANGED_MESSAGE;
const DOCUMENT_CONTEXT_UNAVAILABLE_MESSAGE = recordingContext.DOCUMENT_CONTEXT_UNAVAILABLE_MESSAGE;
const RECORDING_CONTINUITY_STATES = recordingContext.RECORDING_CONTINUITY_STATES;
const FRAME_CAPTURE_FAILURE_PHASES = Object.freeze({
  documentRead: "documentRead",
  frameCommit: "frameCommit",
});
const DOCUMENT_CLOSE_EVENT = "close";
const DOCUMENT_CHANGE_EVENTS = recorderScheduler.DOCUMENT_CHANGE_EVENTS;
const RECORDER_STATES = recorderDomain.RECORDER_STATES;
const EXPORT_STATUSES = recorderDomain.EXPORT_STATUSES;

let exportNoticeNode = null;
let exportNoticeTitleNode = null;
let exportNoticeBodyNode = null;
let exportNoticeCloseButtonNode = null;
let exportProgressNodes = null;
let updateBadgeSlotNode = null;
let updateBadgeButtonNode = null;
let updateDialogNode = null;
let updateDialogTitleNode = null;
let updateDialogVersionNode = null;
let updateDialogSummaryNode = null;
let updateDialogGithubButtonNode = null;
let updateDialogNetdiskButtonNode = null;
let updateDialogHintNode = null;
let updateDialogCloseButtonNode = null;
let intervalSecondsInputNode = null;
let idleCaptureDelaySecondsInputNode = null;
let idleCaptureMaxWaitSecondsInputNode = null;
let chooseProjectOutputDirButtonNode = null;
let openFrameOutputDirButtonNode = null;
let openStepOutputDirButtonNode = null;
let clearRecordingTimelineButtonNode = null;
let startRecordingButtonNode = null;
let captureNowButtonNode = null;
let chooseExportSequenceDirButtonNode = null;
let useCurrentRecordingTimelineButtonNode = null;
let exportButtonNode = null;
let openExportFolderButtonNode = null;
let exportDurationMinutesInputNode = null;
let exportDurationSecondsInputNode = null;
let exportHoldSecondsInputNode = null;
let frameQualityPresetSelectNode = null;
let captureResolutionPresetSelectNode = null;
let paintingTimerSecondsInputNode = null;
let paintingTimerDisplayButtonNode = null;
let recorderState = createInitialRecorderState();
let paintingTimerState = createInitialPaintingTimerState();
let recordingLoopActive = false;
let recordingDocumentAway = false;
let recordingPauseRequested = false;
let captureTimerId = null;
let idleCaptureDeadlineTimerId = null;
let documentCloseRecheckTimerId = null;
let documentCloseRecheckGeneration = 0;
let documentCloseFinalizationPromise = null;
let recordingDocumentCloseRequested = false;
let recordingDocumentCloseCaptureSettled = false;
let recorderHistoryPollId = null;
let paintingTimerIdleTimeoutId = null;
let paintingTimerTickId = null;
let recorderDocumentSignature = "";
let paintingTimerDocumentSignature = "";
let panelSettingsPersistPromise = Promise.resolve();
let paintingTimerRestoreStarted = false;
let paintingTimerActivityPending = false;
let pendingPaintingTimerSnapshot = null;
let paintingTimerPersistPromise = null;
let paintingTimerSaveFailed = false;
let documentChangeRegistration = null;
let stepRefreshTimer = null;
let displayedStepsDir = "";
let idleCaptureListenerRegistered = false;
let idleCaptureListenerDelaySeconds = 0;
let photoshopUserIdle = false;
let idleCaptureWaiting = false;
let documentChangeGeneration = 0;
let stepCaptureActive = false;
let activeStepCapturePromise = null;
let activeFrameCapturePromise = null;
let activeExportOperation = null;
let exportProgressPollId = null;
let exportSuccessDialog = null;
let lastExportNotice = null;
let panelRestorePromise = null;
let disposed = false;
let disposalPromise = null;
let updateCheckPromise = null;
let latestAvailableUpdate = null;
let activeRecordingContext = null;
let clearingTimeline = false;
let preparingRecording = false;

uxp.entrypoints.setup({
  panels: {
    okRecordPanel: {
      menuItems: [
        { id: DOCUMENTATION_PANEL_MENU_ID, label: "文档_Documentation" },
        { id: UPDATE_PANEL_MENU_ID, label: "下载页_Download Page" },
        { id: CLEAR_RECORDING_PANEL_MENU_ID, label: "清空序列帧_Clear Frames" },
      ],
      show() {
        showPanel();
      },
      hide() {
        resetPanelNodeReferences();
      },
      destroy() {
        return dispose();
      },
      invokeMenu(id) {
        if (id === DOCUMENTATION_PANEL_MENU_ID) {
          openLocalDocumentation().catch((error) => {
            console.log("[OK-Record] panel menu documentation action failed:", error);
          });
          return;
        }
        if (id === UPDATE_PANEL_MENU_ID) {
          openUpdateDownloadPage().catch((error) => {
            console.log("[OK-Record] panel menu download-page action failed:", error);
          });
          return;
        }
        if (id === CLEAR_RECORDING_PANEL_MENU_ID) {
          clearRecordingTimeline().catch((error) => {
            console.log("[OK-Record] panel menu clear-recording action failed:", error);
          });
        }
      },
    },
  },
});

setTimeout(() => {
  if (typeof document !== "undefined" && document.body) {
    showPanel();
  }
}, 0);

function showPanel() {
  if (disposed) {
    return;
  }
  if (exportSuccessDialog) {
    try {
      exportSuccessDialog.close();
    } catch (error) {
      console.log("[OK-Record] close export dialog during panel remount failed:", error);
    }
    exportSuccessDialog = null;
  }
  renderPanel();
  // A host modal operation can switch documents without an action notification.
  stepRefreshTimer = setInterval(refreshStepCountIfChanged, DOCUMENT_HISTORY_POLL_INTERVAL_MS);
  if (!lastExportNotice) {
    showCachedUpdateNotice();
  }
  queueUpdateCheck();
  if (isRecordingActiveOrPendingPause() || isRecorderBusy() || preparingRecording) {
    return;
  }
  if (!panelRestorePromise) {
    const restoring = restorePanelState();
    panelRestorePromise = restoring;
    restoring.then(() => {
      if (panelRestorePromise === restoring) {
        panelRestorePromise = null;
      }
    }, (error) => {
      if (panelRestorePromise === restoring) {
        panelRestorePromise = null;
      }
      if (!disposed) {
        showExportNotice("面板恢复失败", [formatError(error)], "error");
      }
      console.log("[OK-Record] panel restore failed:", error);
    });
  }
  // Hiding the panel leaves the timer running. Never reload stale disk state
  // over events received since the last tick when the panel is shown again.
  if (!paintingTimerRestoreStarted) {
    paintingTimerRestoreStarted = true;
    restorePaintingTimerState().catch((error) => {
      if (disposed) return;
      setPaintingTimerState({ lastError: `绘画计时恢复失败：${formatError(error)}` });
      showExportNotice("绘画计时恢复失败", [formatError(error)], "error");
      updatePaintingTimerStatus();
    });
  }
}

async function restorePanelState() {
  try {
    await restorePanelSettings();
  } catch (error) {
    setRecorderState({ lastError: `设置恢复失败：${formatError(error)}` });
    updateControlState();
    showExportNotice("设置恢复失败", [formatError(error)], "error");
  }
  if (disposed || recordingLoopActive || isRecorderBusy()) {
    return;
  }
  await restoreStepFrameState();
  await restoreExportSourceState();
  if (disposed || recordingLoopActive || isRecorderBusy()) {
    return;
  }
  try {
    await restoreRecorderState();
  } catch (error) {
    if (!disposed) {
      showExportNotice("录制时间线恢复失败", [formatError(error)], "error");
    }
  }
}

async function dispose() {
  if (disposalPromise) {
    return disposalPromise;
  }
  disposed = true;
  stopStepCountRefresh();
  recordingLoopActive = false;
  recordingPauseRequested = false;
  stopExportProgressPolling();
  stopRecorderHistoryPoll();
  clearScheduledCapture();
  clearDocumentCloseRecheck();
  clearIdleCaptureDeadline();
  stopPaintingTimerTick();
  clearPaintingTimerTimeout();
  if (paintingTimerActivityPending || paintingTimerSaveFailed) queuePersistPaintingTimerState();
  if (exportSuccessDialog) {
    try {
      exportSuccessDialog.close();
    } catch (error) {
      console.log("[OK-Record] close export dialog during panel disposal failed:", error);
    }
    exportSuccessDialog = null;
  }
  const nativeExport = activeExportOperation && activeExportOperation.nativePromise;
  disposalPromise = (async () => {
    if (activeExportOperation && nativeExport) {
      try {
        await nativeBridge.cancelExport();
      } catch (error) {
        console.log("[OK-Record] cancel export during panel disposal failed:", error);
      }
    }
    const pendingOperations = [nativeExport, activeStepCapturePromise, activeFrameCapturePromise, paintingTimerPersistPromise, panelSettingsPersistPromise].filter(Boolean);
    const cleanupOperations = [releaseIdleCaptureListener()];
    if (documentChangeRegistration) {
      cleanupOperations.push(documentChangeRegistration.then((unsubscribe) => unsubscribe()));
    }
    const [, results] = await Promise.all([
      Promise.allSettled(pendingOperations),
      Promise.allSettled(cleanupOperations),
    ]);
    results.filter((result) => result.status === "rejected").forEach((result) => {
      console.log("[OK-Record] panel disposal cleanup failed:", result.reason);
    });
    resetPanelNodeReferences();
  })();
  return disposalPromise;
}

function waitForTimeout(ms) {
  if (!ms || ms <= 0 || typeof setTimeout !== "function") {
    return Promise.resolve();
  }
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForPanelRender(options = {}) {
  const minDelayMs = Number.isFinite(options.minDelayMs) ? options.minDelayMs : 0;
  if (typeof requestAnimationFrame === "function") {
    await new Promise((resolve) => requestAnimationFrame(() => resolve()));
    await new Promise((resolve) => requestAnimationFrame(() => resolve()));
  }
  await waitForTimeout(minDelayMs);
}

function ensureDocumentChangeListener() {
  if (!documentChangeRegistration && !disposed) {
    const action = photoshop.action;
    documentChangeRegistration = Promise.resolve()
      .then(() => action.addNotificationListener(DOCUMENT_CHANGE_EVENTS, handleDocumentChangeEvent))
      .then(() => () => action.removeNotificationListener(DOCUMENT_CHANGE_EVENTS, handleDocumentChangeEvent))
      .catch((error) => {
        documentChangeRegistration = null;
        throw error;
      });
  }
  return documentChangeRegistration;
}

async function ensureIdleCaptureListener(delaySeconds) {
  if (delaySeconds <= 0) {
    await releaseIdleCaptureListener();
    return;
  }

  if (idleCaptureListenerRegistered && idleCaptureListenerDelaySeconds === delaySeconds) {
    return;
  }
  if (idleCaptureListenerRegistered) {
    await releaseIdleCaptureListener();
  }

  await photoshop.core.setUserIdleTime(delaySeconds);
  await photoshop.core.addNotificationListener("UI", ["userIdle"], handlePhotoshopUserIdle);
  idleCaptureListenerRegistered = true;
  idleCaptureListenerDelaySeconds = delaySeconds;
  photoshopUserIdle = false;
}

async function releaseIdleCaptureListener() {
  clearIdleCaptureDeadline();
  idleCaptureWaiting = false;
  photoshopUserIdle = false;
  if (!idleCaptureListenerRegistered) {
    return;
  }

  await photoshop.core.removeNotificationListener("UI", ["userIdle"], handlePhotoshopUserIdle);
  await photoshop.core.setUserIdleTime(0);
  idleCaptureListenerRegistered = false;
  idleCaptureListenerDelaySeconds = 0;
}

async function stopRecordingRuntimeSchedulers(options = {}) {
  stopRecorderHistoryPoll();
  clearScheduledCapture();
  clearDocumentCloseRecheck();
  recordingDocumentAway = false;
  await releaseIdleCaptureListener();
  if (options.resetDocumentSignature) {
    recorderDocumentSignature = "";
    activeRecordingContext = null;
  }
}

function handleDocumentChangeEvent(eventName, descriptor) {
  if (disposed) return;
  if (eventName === DOCUMENT_CLOSE_EVENT) {
    queueDocumentCloseRecordingCheck();
    return;
  }

  if (!recorderScheduler.isCanvasChangeEvent(eventName, descriptor)) return;
  markDocumentDirty(eventName);
  if (eventName !== "open" && paintingTimerState.enabled) {
    paintingTimerDocumentSignature = getActiveDocumentHistorySignature();
    recordPaintingActivity(eventName);
  }
}

function queueDocumentCloseRecordingCheck() {
  clearDocumentCloseRecheck();
  const generation = documentCloseRecheckGeneration;
  let attemptCount = 0;

  const runCloseCheck = async () => {
    if (generation !== documentCloseRecheckGeneration || !isRecordingActiveOrPendingPause()) {
      return;
    }

    try {
      const continuity = await reconcileActiveRecordingDocument();
      if (
        generation !== documentCloseRecheckGeneration ||
        continuity.state === RECORDING_CONTINUITY_STATES.closed ||
        !isRecordingActiveOrPendingPause()
      ) {
        return;
      }
    } catch (error) {
      console.log("[OK-Record] reconcile recording document after close notification failed:", error);
      return;
    }

    attemptCount += 1;
    if (attemptCount >= DOCUMENT_CONTEXT_RECHECK_MAX_ATTEMPTS) {
      return;
    }
    documentCloseRecheckTimerId = setTimeout(() => {
      documentCloseRecheckTimerId = null;
      runCloseCheck();
    }, DOCUMENT_CONTEXT_RECHECK_DELAY_MS);
  };

  runCloseCheck();
}

function handlePhotoshopUserIdle(eventName, descriptor) {
  const idleEnd = Boolean(descriptor && descriptor.idleEnd);
  photoshopUserIdle = !idleEnd;
  if (idleEnd || !idleCaptureWaiting || !recordingLoopActive) {
    return;
  }

  clearIdleCaptureDeadline();
  idleCaptureWaiting = false;
  runScheduledCapture("空闲采样").catch(() => {});
}

function markDocumentDirty(eventName, options) {
  const force = options && options.force;
  if (!force && !recordingLoopActive) {
    return;
  }
  if (recordingLoopActive && activeRecordingContext &&
      getActiveDocumentDescriptor().documentId !== activeRecordingContext.documentId) {
    return;
  }

  documentChangeGeneration += 1;
  setRecorderState({
    documentDirty: true,
    lastDirtyAt: new Date().toISOString(),
    lastChangeEvent: eventName || "unknown",
  });
}

async function captureNow() {
  if (disposed) {
    return null;
  }
  if (preparingRecording || isRecorderBusy()) {
    throw new Error(`录制器忙碌：${formatRecorderState(recorderState.state)}`);
  }
  const wasRecording = recordingLoopActive;
  const wasPaused = isRecordingPaused();
  let stepPromise = null;

  try {
    const documentContext = wasRecording ?
      assertActiveRecordingContextStillCurrent() : requireCurrentRecordingContext();
    if (wasRecording) {
      if (inspectActiveRecordingContinuity().state === RECORDING_CONTINUITY_STATES.away) {
        suspendRecordingForDocumentSwitch();
        return null;
      }
      clearScheduledCapture();
    }

    stepPromise = captureStepFrame({
      commandName: "OK-Record 手动采样",
      documentContext,
    });
    activeStepCapturePromise = stepPromise;
    const result = await stepPromise;
    if (disposed) {
      return result;
    }

    if (recordingPauseRequested) {
      recordingPauseRequested = false;
      setRecorderState({ state: RECORDER_STATES.paused });
      updateControlState();
    } else if (recordingLoopActive) {
      const continuity = await reconcileActiveRecordingDocument();
      if (continuity.state === RECORDING_CONTINUITY_STATES.away) {
        suspendRecordingForDocumentSwitch();
      } else if (continuity.state === RECORDING_CONTINUITY_STATES.current) {
        scheduleNextCapture();
      } else if (continuity.state === RECORDING_CONTINUITY_STATES.unavailable) {
        deferScheduledCaptureForDocumentContext("录制：手动采样完成", {}, 1);
      } else if (continuity.state === RECORDING_CONTINUITY_STATES.changed) {
        throw new Error(DOCUMENT_CONTEXT_CHANGED_MESSAGE);
      }
    } else if (wasRecording && !wasPaused) {
      setRecorderState({ state: RECORDER_STATES.idle });
      updateControlState();
    }

    return result;
  } catch (error) {
    if (disposed) {
      return null;
    }
    if (recordingPauseRequested) {
      recordingPauseRequested = false;
      setRecorderState({ state: RECORDER_STATES.paused });
    } else if (recordingLoopActive) {
      const continuity = inspectActiveRecordingContinuity();
      if (continuity.state === RECORDING_CONTINUITY_STATES.current) {
        scheduleNextCapture();
      } else if (continuity.state === RECORDING_CONTINUITY_STATES.away) {
        suspendRecordingForDocumentSwitch();
      } else if (continuity.state === RECORDING_CONTINUITY_STATES.unavailable) {
        deferScheduledCaptureForDocumentContext("录制：手动采样失败后继续", {}, 1);
      } else if (continuity.state === RECORDING_CONTINUITY_STATES.closed) {
        await stopRecordingAfterDocumentClose({ captureSettled: true });
      }
    } else if (!wasPaused && wasRecording) {
      setRecorderState({ state: RECORDER_STATES.idle });
    }
    setRecorderState({
      lastError: formatError(error),
    });
    updateControlState();
    const diagnosticPath = await reportCaptureFailure(error, "手动采样");
    if (disposed) {
      return null;
    }
    showCaptureFailureNotice("手动采样", error, diagnosticPath, "step");
    console.log("[OK-Record] capture step frame failed:", error);
    throw error;
  } finally {
    if (activeStepCapturePromise === stepPromise) {
      activeStepCapturePromise = null;
    }
  }
}

async function startRecording() {
  return prepareRecording(false);
}

async function resumeRecording() {
  return prepareRecording(true);
}

async function prepareRecording(resuming) {
  if (disposed || preparingRecording || isRecorderBusy() || recordingLoopActive ||
      recordingPauseRequested || isRecordingPaused() !== resuming) {
    return;
  }
  preparingRecording = true;
  updateControlState();
  const action = resuming ? "继续录制" : "开始录制";
  let firstCapture;
  try {
    // Settings can change the output folder on initial mount. The document
    // chosen by the click must survive that wait, even when two files share a root.
    const clicked = recordingContext.createDocumentIdentity(getActiveDocumentDescriptor());
    if (!clicked.ok) throw new Error(clicked.message);
    if (panelRestorePromise) await panelRestorePromise;
    if (disposed) return;
    const documentContext = resuming ? requireCurrentRecordingContextForSession(action) : assertSavedDocumentForRecording();
    if (clicked.documentId !== documentContext.documentId || clicked.documentKey !== documentContext.documentKey) {
      throw new Error("文档已切换，请回到刚才的文档后重试。");
    }
    if (resuming) {
      canvasCapture.assertEightBitCaptureDocument(photoshop, photoshop.app.activeDocument);
      if (!recorderState.activeSession && activeRecordingContext) assertSameCurrentDocument(activeRecordingContext);
    } else if (!recordingContext.isSessionForRecordingContext(recorderState.activeSession, documentContext)) {
      await restoreRecorderState();
      assertSameCurrentDocument(documentContext);
    }

    const session = recorderState.activeSession;
    recordingContext.assertTimelineUsable(session);
    if (recordingContext.needsTimelineChoice(session, documentContext)) {
      if (typeof confirm !== "function") throw new Error("同名 PSD/PSB 共用默认目录，请先指定保存目录。");
      const join = await confirm(`同名 PSD 和 PSB 会共用录制目录。\n当前文档：${documentContext.documentPath}\n目录：${documentContext.outputDir}\n\n确定：续写已有时间线。\n取消：另选独立目录，取消选目录将保持原状。`);
      assertSameCurrentDocument(documentContext);
      if (!join) {
        await chooseProjectOutputDir();
        return;
      }
    }
    const intervalMinutes = readIntervalMinutesFromPanel();
    const idleCaptureSettings = readIdleCaptureSettingsFromPanel();
    const settings = { intervalMinutes, ...idleCaptureSettings, captureOnlyWhenChanged: DEFAULT_CAPTURE_ONLY_WHEN_CHANGED };
    await ensureDocumentChangeListener();
    if (disposed) return;
    await ensureIdleCaptureListener(getIdleCaptureListenerDelaySeconds(idleCaptureSettings));
    assertSameCurrentDocument(documentContext);
    firstCapture = !resuming || !session || getRecordingFrameCount() === 0;
    resetRecordingDocumentCloseRequest();
    recordingLoopActive = true;
    recordingDocumentAway = false;
    activeRecordingContext = documentContext;
    recorderDocumentSignature = getActiveDocumentHistorySignature();
    startRecorderHistoryPoll();
    const next = firstCapture ?
      recorderDomain.startRecordingState(recorderState, settings) :
      recorderDomain.resumeRecordingState(recorderState, settings);
    if (session) {
      next.activeSession = recordingContext.applyRecordingContextToSession(session, documentContext);
      next.activeSession.documentExtension = recordingContext.getNativeExtension(documentContext.documentPath);
    }
    setRecorderState(next);
    if (lastExportNotice?.retryAction === "record") hideExportNotice();
    markDocumentDirty(resuming ? "recordingResume" : "recordingStart", { force: true });
    queuePersistPanelSettings();
  } catch (error) {
    recordingLoopActive = false;
    recordingPauseRequested = false;
    await stopRecordingRuntimeSchedulers({ resetDocumentSignature: !resuming });
    setRecorderState({
      state: resuming ? RECORDER_STATES.paused : RECORDER_STATES.error,
      nextCaptureAt: "",
      lastError: formatError(error),
    });
    showBlockingNotice(`${action}失败`, [formatError(error)], "error", "record");
    throw error;
  } finally {
    preparingRecording = false;
    updateControlState();
  }
  if (firstCapture) {
    await runScheduledCapture("录制", { force: true });
  } else {
    scheduleNextCapture();
  }
  refreshStepCountIfChanged();
}

async function pauseRecording() {
  try {
    if (isRecorderBusy()) {
      if (!recordingLoopActive) {
        throw new Error(`录制器忙碌：${formatRecorderState(recorderState.state)}`);
      }

      recordingPauseRequested = true;
      recordingLoopActive = false;
      await stopRecordingRuntimeSchedulers();
      setRecorderState({
        nextCaptureAt: "",
        lastError: "",
      });
      updateControlState();
      return;
    }
    if (!recordingLoopActive || recorderState.state !== RECORDER_STATES.recording) {
      throw new Error("录制未在运行");
    }

    recordingLoopActive = false;
    recordingPauseRequested = false;
    await stopRecordingRuntimeSchedulers();
    setRecorderState(recorderDomain.pauseRecordingState(recorderState));
    updateControlState();
  } catch (error) {
    setRecorderState({ lastError: formatError(error) });
    updateControlState();
    showAlertNotice("暂停录制失败", [formatError(error)]);
    console.log("[OK-Record] pause recording failed:", error);
    throw error;
  }
}

async function stopRecording() {
  recordingLoopActive = false;
  recordingPauseRequested = false;
  await stopRecordingRuntimeSchedulers({ resetDocumentSignature: true });

  if (isRecorderBusy()) {
    setRecorderState({
      nextCaptureAt: "",
      documentDirty: false,
      lastError: "",
    });
    updateControlState();
    return;
  }

  setRecorderState(recorderDomain.stopRecordingState(recorderState));
  updateControlState();
}

async function stopRecordingAfterDocumentClose(options = {}) {
  recordingDocumentCloseRequested = true;
  if (options.captureSettled) {
    recordingDocumentCloseCaptureSettled = true;
  }
  if (documentCloseFinalizationPromise) {
    return documentCloseFinalizationPromise;
  }

  const finalization = (async () => {
    const captureWasBusy = isRecorderBusy();
    recordingLoopActive = false;
    recordingPauseRequested = false;
    await stopRecordingRuntimeSchedulers();

    if (captureWasBusy && !recordingDocumentCloseCaptureSettled) {
      setRecorderState({
        nextCaptureAt: "",
        documentDirty: false,
        lastError: "",
      });
      updateControlState();
      return;
    }

    await stopRecordingRuntimeSchedulers({ resetDocumentSignature: true });
    setRecorderState(recorderDomain.stopRecordingState(recorderState));
    resetRecordingDocumentCloseRequest();
    updateControlState();
    refreshStepCountIfChanged();
  })();
  documentCloseFinalizationPromise = finalization;
  try {
    return await finalization;
  } finally {
    if (documentCloseFinalizationPromise === finalization) {
      documentCloseFinalizationPromise = null;
    }
  }
}

function assertSameCurrentDocument(context) {
  if (disposed || !recordingContext.isSameRecordingContext(context, createCurrentRecordingContext())) {
    throw new Error("文档或保存目录已变化，操作已取消。请切回原文档后重试。");
  }
}

function getClearTarget() {
  const current = requireCurrentRecordingContextForSession("清空序列帧");
  if (activeRecordingContext && isRecordingActiveOrPendingPause()) {
    assertSameCurrentDocument(activeRecordingContext);
  }
  if (recorderState.activeSession && !recordingContext.isSameRecordingContext(recorderState.activeSession, current)) {
    throw new Error("请先切回这条录制时间线对应的文档，再清空序列帧。");
  }
  return current;
}

async function clearRecordingTimeline() {
  if (disposed) return null;
  if (isRecorderBusy() || preparingRecording || panelRestorePromise || recordingPauseRequested || activeExportOperation) {
    showAlertNotice("暂时无法清空序列帧", ["请等待当前操作完成后重试。"]);
    return null;
  }
  let target;
  try {
    target = getClearTarget();
    if (typeof confirm !== "function") {
      throw new Error("无法显示清空确认弹窗，已取消清空序列帧");
    }
    const framesPath = pathPolicy.joinNativePath(target.recordingsRootDir, "frames");
    const warning = target.manualProjectOutputDir ?
      "手动绑定此目录的其他文档也会受影响。\n" :
      "同名 PSD 和 PSB 可能共用此目录，清空会影响共用的文档。\n";
    if (!await confirm(`确定要清空当前序列帧吗？\n文档：${target.documentPath}\n删除目录中的录制帧：${framesPath}\n${warning}已导出的视频和手动步骤图会保留。`)) {
      return null;
    }
    assertSameCurrentDocument(target);
    if (isRecorderBusy() || preparingRecording || recordingPauseRequested || panelRestorePromise) {
      throw new Error("录制状态已变化，请等待当前操作完成后重试。");
    }
  } catch (error) {
    showAlertNotice("未清空序列帧", [formatError(error)]);
    return null;
  }

  clearingTimeline = true;
  recordingLoopActive = false;
  updateControlState();
  try {
    await stopRecordingRuntimeSchedulers({ resetDocumentSignature: true });
    assertSameCurrentDocument(target);
    const result = await nativeBridge.clearRecording({ outputDir: target.outputDir }, () => assertSameCurrentDocument(target));
    setRecorderState(createClearedRecordingTimelineStatePatch({ state: RECORDER_STATES.idle }));
    if (recorderState.exportSourceKind === "timeline" &&
        recordingContext.normalizePathKey(recorderState.exportSourceOutputDir) === target.outputDirKey) {
      setRecorderState({ exportSourceFrameCount: 0, exportSourceSession: null, exportSourceLastFramePath: "" });
    }
    updateHoldSecondsInput(recorderState.exportDurationSeconds);
    hideExportNotice();
    return result;
  } catch (error) {
    setRecorderState({ state: RECORDER_STATES.error, nextCaptureAt: "", lastError: formatError(error) });
    showBlockingNotice("清空序列帧失败", [formatError(error)], "error");
    return null;
  } finally {
    clearingTimeline = false;
    updateControlState();
  }
}

async function startPaintingTimer() {
  try {
    if (paintingTimerState.enabled) {
      throw new Error("绘画计时已开启");
    }

    await ensureDocumentChangeListener();
    if (disposed) return;
    const idleTimeoutSeconds = readPaintingTimerTimeoutSecondsFromPanel();
    paintingTimerDocumentSignature = getActiveDocumentHistorySignature();
    clearPaintingTimerTimeout();
    startPaintingTimerTick();
    setPaintingTimerState(paintingTimerModel.armPaintingTimerState(paintingTimerState, Date.now(), {
      idleTimeoutSeconds,
      waitingReason: "等待画布变化",
    }));
    updateControlState();
    updatePaintingTimerStatus();
    queuePersistPaintingTimerState();
  } catch (error) {
    setPaintingTimerState({ lastError: formatError(error) });
    updatePaintingTimerStatus();
    showAlertNotice("绘画计时开启失败", [formatError(error)]);
    throw error;
  }
}

function stopPaintingTimer() {
  if (!paintingTimerState.enabled) {
    setPaintingTimerState({ lastStopReason: "绘画计时未开启", lastError: "" });
    updatePaintingTimerStatus();
    return;
  }

  const stoppedAtMs = Date.now();
  const stoppedState = paintingTimerModel.finishActiveSegment(paintingTimerState, stoppedAtMs, "手动暂停");
  clearPaintingTimerTimeout();
  stopPaintingTimerTick();
  paintingTimerDocumentSignature = "";
  setPaintingTimerState({
    ...stoppedState,
    enabled: false,
    active: false,
    ended: false,
    stoppedAt: new Date(stoppedAtMs).toISOString(),
    idleDeadlineAt: "",
    idleDeadlineAtMs: 0,
    activeStartedAtMs: 0,
    lastStopReason: "手动暂停",
    lastError: "",
  });
  updateControlState();
  updatePaintingTimerStatus();
  queuePersistPaintingTimerState();
}

function endPaintingTimer() {
  const endedAtMs = Date.now();
  clearPaintingTimerTimeout();
  stopPaintingTimerTick();
  paintingTimerDocumentSignature = "";
  setPaintingTimerState({
    ...paintingTimerModel.endPaintingTimerState(paintingTimerState, endedAtMs),
    lastError: "",
  });
  updateControlState();
  updatePaintingTimerStatus();
  queuePersistPaintingTimerState();
}

function resetPaintingTimer() {
  const idleTimeoutSeconds = paintingTimerState.idleTimeoutSeconds;
  clearPaintingTimerTimeout();
  stopPaintingTimerTick();
  paintingTimerDocumentSignature = "";
  paintingTimerState = createInitialPaintingTimerState();
  setPaintingTimerState({ idleTimeoutSeconds });
  updatePaintingTimerInputs();
  updateControlState();
  updatePaintingTimerStatus();
  queuePersistPaintingTimerState();
}

function chooseExportAspectRatio(consistent, groupsJson) {
  if (consistent !== false) return { aspectRatioMode: "strict" };
  const { groups, candidates, total } = exportProfileModel.getAspectRatioChoices(groupsJson);
  const summary = groups.map((group) => `${group.ratio}  共 ${group.frameCount} 帧`).join("\n");
  if (typeof confirm !== "function") throw new Error("检测到多种画幅比例，无法显示确认窗口。");
  if (confirm(`检测到多种画幅比例。\n${summary}\n\n确定：自动补边，保留全部比例。\n取消：选择只导出一种比例。`)) {
    return { aspectRatioMode: "pad" };
  }
  for (let index = 0; index < candidates.length; index += 1) {
    const { ratio, frameCount } = candidates[index];
    const next = candidates[index + 1];
    const cancel = next ? `查看下一组 ${next.ratio}` : "放弃本次导出";
    if (confirm(`仅导出 ${ratio} 的 ${frameCount} 帧？\n将排除其他比例的 ${total - frameCount} 帧，原图会保留。\n\n确定：导出这一组。\n取消：${cancel}。`)) {
      return { aspectRatioMode: "majority", aspectRatioKey: ratio };
    }
  }
  return null;
}

async function exportSession() {
  if (activeExportOperation) throw new Error("导出已在运行");
  if (preparingRecording || isRecorderBusy() || recordingLoopActive || recordingPauseRequested) {
    throw new Error("请先暂停录制并等待当前任务完成");
  }
  let operation = null;
  let result;
  let exportProfile;
  try {
    if (disposed) {
      return null;
    }
    const hasSelectedSource = Boolean(recorderState.exportSourceDir);
    const exportingDirectorySequence = hasSelectedSource && recorderState.exportSourceKind === "directory";
    const exportingSelectedTimeline = hasSelectedSource && recorderState.exportSourceKind === "timeline";
    if (hasSelectedSource && !exportingDirectorySequence && !exportingSelectedTimeline) {
      throw new Error("所选导出源尚未通过验证，请重新选择或使用当前录制时间线");
    }
    const timelineSession = exportingSelectedTimeline ? recorderState.exportSourceSession : recorderState.activeSession;
    if (!exportingDirectorySequence && (!timelineSession || !timelineSession.sessionId)) {
      throw new Error("没有可导出的录制时间线或导出序列帧目录");
    }
    if (hasSelectedSource && recorderState.exportSourceFrameCount <= 0) {
      throw new Error("所选导出源没有可导出的完整帧，请重新选择或使用当前录制时间线");
    }
    const exportContext = hasSelectedSource ? null : requireCurrentRecordingContextForSession("导出");
    if (!exportingDirectorySequence) recordingContext.assertTimelineUsable(timelineSession);
    exportProfile = readExportProfileFromPanel();
    const aspectChoice = exportingDirectorySequence ?
      chooseExportAspectRatio(recorderState.exportSourceAspectRatioConsistent, recorderState.exportSourceAspectRatioGroupsJson) :
      chooseExportAspectRatio(timelineSession.aspectRatioConsistent, timelineSession.aspectRatioGroupsJson);
    if (!aspectChoice) return null;

    operation = { nativePromise: null };
    activeExportOperation = operation;
    setRecorderState({
      state: RECORDER_STATES.exporting,
      nextCaptureAt: "",
      lastExportProgress: null,
      lastExportStatus: EXPORT_STATUSES.exporting,
      lastError: "",
    });
    hideExportNotice();
    updateControlState();
    renderExportProgress();
    await waitForPanelRender({ minDelayMs: EXPORT_STATUS_PAINT_DELAY_MS });
    if (disposed) {
      return null;
    }

    const options = {
      ...aspectChoice,
      targetDurationSeconds: exportProfile.durationSeconds,
      outputFps: exportProfile.outputFps,
      maxWidth: exportProfile.maxWidth,
      crf: exportProfile.crf,
    };
    operation.nativePromise = exportingDirectorySequence ?
      nativeBridge.exportSequence({ ...options, framesDir: recorderState.exportSourceDir }) :
      nativeBridge.exportSession({
        ...options,
        outputDir: exportingSelectedTimeline ? recorderState.exportSourceOutputDir : exportContext.outputDir,
        sessionId: timelineSession.sessionId,
      });
    startExportProgressPolling(operation);
    result = await operation.nativePromise;
    if (disposed) {
      return result;
    }

    setRecorderState({
      state: RECORDER_STATES.idle,
      lastExportPath: result.outputPath,
      lastExportLogPath: result.logPath,
      lastExportProgress: {
        ...createExportProgressSnapshot(result),
        phase: "completed",
        elapsedSeconds: recorderState.lastExportProgress && recorderState.lastExportProgress.elapsedSeconds || 0,
      },
      lastExportStatus: EXPORT_STATUSES.success,
      lastError: "",
    });
    updateControlState();
    renderExportProgress();

    try {
      const exportMessages = buildExportSuccessMessages({
        result,
        exportProfile,
        frameQualityLabel: result.inputFrameQualityPreset ? formatFrameQualityPreset(result.inputFrameQualityPreset) : "",
        captureResolutionLabel: formatCaptureResolutionPreset(exportProfile.maxWidth),
        outputFileName: getNativeBasename(result.outputPath),
      });
      showExportNotice(exportMessages.noticeTitle, [...exportMessages.noticeLines, ...getRecoveryNoticeLines(result)], exportMessages.noticeTone);
      showExportSuccessDialog(result.outputPath);
    } catch (presentationError) {
      console.log("[OK-Record] export completed but result presentation failed:", presentationError);
    }
    console.log("[OK-Record] export session:", result);
    return result;
  } catch (error) {
    if (disposed) {
      return null;
    }
    if (result) {
      console.log("[OK-Record] export completed but completion state could not be rendered:", error);
      return result;
    }
    const errorText = formatError(error);
    setRecorderState({
      state: RECORDER_STATES.error,
      nextCaptureAt: "",
      lastExportStatus: EXPORT_STATUSES.failure,
      lastError: errorText,
    });
    updateControlState();
    const exportMessages = buildExportFailureMessages(errorText);
    showBlockingNotice(exportMessages.noticeTitle, [
      ...exportMessages.noticeLines,
      ...getRecoveryNoticeLines(error),
    ], exportMessages.noticeTone);
    console.log("[OK-Record] export session failed:", error);
    throw error;
  } finally {
    if (activeExportOperation === operation) {
      stopExportProgressPolling();
      activeExportOperation = null;
    }
  }
}

function startExportProgressPolling(operation) {
  stopExportProgressPolling();
  exportProgressPollId = setInterval(() => {
    pollExportProgress(operation).catch((error) => {
      if (activeExportOperation !== operation || disposed) {
        return;
      }
      stopExportProgressPolling();
      const errorText = formatError(error);
      setRecorderState({ lastError: `读取导出进度失败：${errorText}` });
      showExportNotice("读取导出进度失败", [errorText], "error");
      console.log("[OK-Record] get export progress failed:", error);
    });
  }, EXPORT_PROGRESS_POLL_INTERVAL_MS);
}

function stopExportProgressPolling() {
  if (exportProgressPollId !== null) {
    clearInterval(exportProgressPollId);
    exportProgressPollId = null;
  }
}

async function pollExportProgress(operation) {
  if (disposed || activeExportOperation !== operation) {
    return;
  }
  const progress = await nativeBridge.getExportProgress();
  if (disposed || activeExportOperation !== operation || progress.phase === "idle") {
    return;
  }
  setRecorderState({
    lastExportProgress: {
      ...createExportProgressSnapshot(progress),
      phase: progress.phase,
      elapsedSeconds: progress.elapsedSeconds,
    },
  });
  renderExportProgress();
}

function showExportSuccessDialog(outputPath) {
  try {
    const dialog = panelView.createExportSuccessDialog();
    exportSuccessDialog = dialog;
    dialog.result.then((action) => {
      if (disposed || action !== "open") {
        return;
      }
      return openOutputFolder("导出目录", () => getNativeDirname(outputPath));
    }).catch((error) => {
      if (!disposed) {
        showAlertNotice("视频已导出，但完成提示无法打开", [formatError(error)]);
        console.log("[OK-Record] export completion dialog failed:", error);
      }
    }).finally(() => {
      if (exportSuccessDialog === dialog) {
        exportSuccessDialog = null;
      }
    });
  } catch (error) {
    showAlertNotice("视频已导出，但完成提示无法打开", [formatError(error)]);
    console.log("[OK-Record] export completion dialog failed:", error);
  }
}

async function openOutputFolder(label, resolveFolderPath) {
  try {
    if (isRecorderBusy()) {
      throw new Error(`录制器忙碌：${formatRecorderState(recorderState.state)}`);
    }
    const targetFolderPath = await resolveFolderPath();
    const shell = uxp.shell;
    if (!shell || typeof shell.openPath !== "function") {
      throw new Error("UXP shell.openPath 不可用");
    }

    const result = await shell.openPath(targetFolderPath, `打开 OK-Record ${label}。`);
    if (result) {
      throw new Error(result);
    }

    setRecorderState({ lastError: "" });
  } catch (error) {
    const errorText = formatError(error);
    setRecorderState({ lastError: errorText });
    updateControlState();
    showAlertNotice(`打开${label}失败`, [errorText]);
    console.log(`[OK-Record] open output folder failed (${label}):`, error);
  }
}

async function getLocalDocumentationPath() {
  const localFileSystem = uxp.storage && uxp.storage.localFileSystem;
  if (
    !localFileSystem ||
    typeof localFileSystem.getPluginFolder !== "function" ||
    typeof localFileSystem.getNativePath !== "function"
  ) {
    throw new Error("UXP localFileSystem.getPluginFolder 不可用");
  }

  const pluginFolder = await localFileSystem.getPluginFolder();
  const pluginRootPath = localFileSystem.getNativePath(pluginFolder);
  if (!pluginRootPath) {
    throw new Error("无法解析 OK-Record 使用说明路径");
  }

  return pathPolicy.joinNativePath(
    pathPolicy.joinNativePath(pluginRootPath, LOCAL_DOCUMENTATION_DIR_NAME),
    LOCAL_DOCUMENTATION_FILENAME,
  );
}

async function openLocalDocumentation() {
  try {
    const documentationPath = await getLocalDocumentationPath();
    const shell = uxp.shell;
    if (!shell || typeof shell.openPath !== "function") {
      throw new Error("UXP shell.openPath 不可用");
    }

    const result = await shell.openPath(documentationPath, "打开 OK-Record 使用说明。");
    if (result) {
      throw new Error(result);
    }

    setRecorderState({ lastError: "" });
  } catch (error) {
    setRecorderState({ lastError: formatError(error) });
    showExportNotice("打开使用说明失败", [formatError(error)], "error");
    console.log("[OK-Record] open local documentation failed:", error);
    throw error;
  }
}

function getCurrentPluginVersion() {
  return uxp.versions && uxp.versions.plugin ? String(uxp.versions.plugin).trim() : "";
}

function parseVersionParts(version) {
  return String(version || "")
    .split(".")
    .map((part) => {
      const match = String(part || "").match(/^\d+/);
      return match ? Number(match[0]) : 0;
    });
}

function compareVersionStrings(candidateVersion, currentVersion) {
  const candidateParts = parseVersionParts(candidateVersion);
  const currentParts = parseVersionParts(currentVersion);
  const partCount = Math.max(candidateParts.length, currentParts.length, 3);
  for (let index = 0; index < partCount; index += 1) {
    const candidatePart = candidateParts[index] || 0;
    const currentPart = currentParts[index] || 0;
    if (candidatePart > currentPart) {
      return 1;
    }
    if (candidatePart < currentPart) {
      return -1;
    }
  }
  return 0;
}

function getPhotoshopHostVersion() {
  return uxp.host && uxp.host.version ? String(uxp.host.version).trim() : "";
}

function supportsExecuteAsModalTimeout() {
  const hostVersion = getPhotoshopHostVersion();
  return hostVersion &&
    compareVersionStrings(hostVersion, EXECUTE_AS_MODAL_TIMEOUT_MIN_PHOTOSHOP_VERSION) >= 0;
}

function createCaptureExecuteAsModalOptions(commandName, descriptor) {
  const options = {
    commandName,
    interactive: true,
  };
  if (descriptor) {
    options.descriptor = descriptor;
  }
  if (supportsExecuteAsModalTimeout()) {
    options.timeOut = EXECUTE_AS_MODAL_COLLISION_TIMEOUT_SECONDS;
  }
  return options;
}

function normalizeUpdateUrl(url, fieldName) {
  const value = String(url || "").trim();
  if (!value) {
    return "";
  }
  if (!value.startsWith(UPDATE_RELEASES_URL_PREFIX)) {
    throw new Error(`更新清单中的 ${fieldName} 不是 OK-Record GitHub Release 地址`);
  }
  return value;
}

function normalizeExternalUpdateUrl(url, fieldName) {
  const value = String(url || "").trim();
  if (!value) {
    return "";
  }
  if (!value.startsWith("https://")) {
    throw new Error(`更新清单中的 ${fieldName} 必须是 https 地址`);
  }
  return value;
}

function normalizeUpdateManifest(payload) {
  if (!payload || typeof payload !== "object") {
    throw new Error("更新清单格式无效");
  }
  if (payload.schema && payload.schema !== UPDATE_MANIFEST_SCHEMA) {
    throw new Error(`更新清单 schema 不匹配：${payload.schema}`);
  }

  const version = String(payload.version || "").trim();
  if (!version) {
    throw new Error("更新清单缺少 version");
  }

  return {
    version,
    releasePageUrl: normalizeUpdateUrl(payload.releasePageUrl, "releasePageUrl"),
    downloadUrl: normalizeUpdateUrl(payload.downloadUrl, "downloadUrl"),
    netdiskUrl: normalizeExternalUpdateUrl(payload.netdiskUrl, "netdiskUrl"),
    summary: String(payload.summary || "").trim(),
  };
}

function getUpdateDownloadPageUrl() {
  return (latestAvailableUpdate && latestAvailableUpdate.releasePageUrl) || DEFAULT_UPDATE_RELEASE_PAGE_URL;
}

function getUpdateDownloadTargets() {
  return {
    githubUrl: getUpdateDownloadPageUrl(),
    netdiskUrl: (latestAvailableUpdate && latestAvailableUpdate.netdiskUrl) || "",
  };
}

function getUpdateBadgeViewState() {
  return {
    updateAvailable: Boolean(latestAvailableUpdate),
    updateVersion: latestAvailableUpdate ? latestAvailableUpdate.version : "",
  };
}

function syncUpdateBadge() {
  panelView.renderUpdateBadge({
    updateBadgeSlotNode,
    updateBadgeButtonNode,
  }, getUpdateBadgeViewState());
}

function showUpdateNotice(updateInfo, currentVersion) {
  if (lastExportNotice || activeExportOperation || disposed) {
    syncUpdateBadge();
    return;
  }
  const releasePageUrl = updateInfo.releasePageUrl || DEFAULT_UPDATE_RELEASE_PAGE_URL;
  const lines = [
    `当前版本：${currentVersion || "未知"}`,
    `最新版本：${updateInfo.version}`,
    updateInfo.summary,
    updateInfo.netdiskUrl ? `网盘：${updateInfo.netdiskUrl}` : "网盘：未配置",
    "面板菜单：下载页_Download Page",
    `下载页：${releasePageUrl}`,
  ].filter(Boolean);

  showExportNotice(`发现新版本 ${updateInfo.version}`, lines, "success");
  syncUpdateBadge();
}

function showCachedUpdateNotice() {
  if (!latestAvailableUpdate) {
    return;
  }
  showUpdateNotice(latestAvailableUpdate, getCurrentPluginVersion());
}

async function checkForUpdates() {
  const currentVersion = getCurrentPluginVersion();
  if (!currentVersion || typeof fetch !== "function") {
    return null;
  }

  const response = await fetch(UPDATE_MANIFEST_URL);
  if (!response || response.ok === false) {
    throw new Error(`更新检查请求失败：${response && response.status ? response.status : "unknown"}`);
  }
  if (typeof response.json !== "function") {
    throw new Error("更新检查响应不能解析为 JSON");
  }

  const updateInfo = normalizeUpdateManifest(await response.json());
  if (compareVersionStrings(updateInfo.version, currentVersion) <= 0) {
    return null;
  }

  latestAvailableUpdate = updateInfo;
  showUpdateNotice(updateInfo, currentVersion);
  return updateInfo;
}

function queueUpdateCheck() {
  if (latestAvailableUpdate) {
    return updateCheckPromise || Promise.resolve(latestAvailableUpdate);
  }
  if (updateCheckPromise) {
    return updateCheckPromise;
  }

  updateCheckPromise = checkForUpdates()
    .catch((error) => {
      console.log("[OK-Record] update check failed:", error);
      return null;
    })
    .then((result) => {
      if (!latestAvailableUpdate) {
        updateCheckPromise = null;
      }
      return result;
    });
  return updateCheckPromise;
}

function showUpdateDownloadDialog() {
  if (!latestAvailableUpdate) {
    return;
  }
  const targets = getUpdateDownloadTargets();
  panelView.showUpdateDialog({
    updateDialogNode,
    updateDialogTitleNode,
    updateDialogVersionNode,
    updateDialogSummaryNode,
    updateDialogGithubButtonNode,
    updateDialogNetdiskButtonNode,
    updateDialogHintNode,
  }, {
    currentVersion: getCurrentPluginVersion(),
    version: latestAvailableUpdate.version,
    summary: latestAvailableUpdate.summary,
    githubUrl: targets.githubUrl,
    netdiskUrl: targets.netdiskUrl,
  });
}

function hideUpdateDialog() {
  panelView.hideUpdateDialog({ updateDialogNode });
}

async function openExternalUpdateUrl(url, label) {
  try {
    const targetUrl = String(url || "").trim();
    if (!targetUrl) {
      throw new Error(`${label}链接未配置`);
    }
    const shell = uxp.shell;
    if (!shell || typeof shell.openExternal !== "function") {
      throw new Error("UXP shell.openExternal 不可用");
    }

    const result = await shell.openExternal(targetUrl, `打开 OK-Record ${label}。`);
    if (result) {
      throw new Error(result);
    }

    setRecorderState({ lastError: "" });
    hideUpdateDialog();
  } catch (error) {
    setRecorderState({ lastError: formatError(error) });
    showExportNotice(`打开${label}失败`, [formatError(error)], "error");
    console.log(`[OK-Record] open update ${label} failed:`, error);
    throw error;
  }
}

async function openUpdateDownloadPage() {
  await openExternalUpdateUrl(getUpdateDownloadPageUrl(), "下载页");
}

async function openUpdateNetdiskPage() {
  const targets = getUpdateDownloadTargets();
  await openExternalUpdateUrl(targets.netdiskUrl, "网盘下载页");
}

async function chooseProjectOutputDir() {
  try {
    if (recordingLoopActive || recorderState.state === RECORDER_STATES.recording || recordingPauseRequested || isRecorderBusy()) {
      throw new Error("请先停止录制并等待当前任务完成");
    }

    const wasPaused = isRecordingPaused();
    const documentContext = requireCurrentRecordingContext();
    const localFileSystem = uxp.storage.localFileSystem;
    const folder = await localFileSystem.getFolder();
    if (!folder) {
      return null;
    }

    assertSameCurrentDocument(documentContext);
    const nativePath = localFileSystem.getNativePath(folder);
    if (!nativePath) {
      throw new Error("无法解析所选 OK-Record 保存目录 native 路径");
    }
    const manualBinding = recordingContext.createManualProjectOutputBinding({
      ...documentContext,
      outputDir: nativePath,
    });

    recordingLoopActive = false;
    recordingPauseRequested = false;
    if (wasPaused) {
      await stopRecordingRuntimeSchedulers({ resetDocumentSignature: true });
    }

    const previousExportFrameCount = getExportFrameCountForProfile();
    setRecorderState({
      state: RECORDER_STATES.idle,
      frameOutputDir: manualBinding.frameOutputDir,
      frameOutputDocumentKey: manualBinding.frameOutputDocumentKey,
      activeSession: null,
      frameCount: 0,
      lastCaptureAt: "",
      stepFrameCount: 0,
      lastStepCaptureAt: "",
      lastStepFramePath: "",
      lastExportPath: "",
      lastExportLogPath: "",
      lastExportProgress: null,
      lastExportStatus: EXPORT_STATUSES.idle,
      nextCaptureAt: "",
      documentDirty: false,
      lastDirtyAt: "",
      lastChangeEvent: "",
      lastSkipAt: "",
      skippedCaptureCount: 0,
      lastError: "",
    });
    updateHoldSecondsForFrameCountChange(previousExportFrameCount);
    queuePersistPanelSettings();
    updateControlState();
    await restoreRecorderState();
    await restoreStepFrameState();
    return nativePath;
  } catch (error) {
    const errorText = formatError(error);
    setRecorderState({ lastError: errorText });
    updateControlState();
    showAlertNotice("设置 OK-Record 保存目录失败", [errorText]);
    console.log("[OK-Record] choose project output dir failed:", error);
    throw error;
  }
}

async function chooseExportSequenceDir() {
  try {
    if (recordingLoopActive || recordingPauseRequested || isRecorderBusy()) {
      throw new Error("请先暂停录制并等待当前任务完成");
    }

    const localFileSystem = uxp.storage.localFileSystem;
    const folder = await localFileSystem.getFolder();
    if (!folder) {
      return null;
    }

    const nativePath = localFileSystem.getNativePath(folder);
    if (!nativePath) {
      throw new Error("无法解析所选导出序列帧目录 native 路径");
    }

    const resolvedSource = await resolveExportSequenceSelection(nativePath);
    const scan = resolvedSource.scan;
    if (!scan.frameCount) {
      throw new Error("所选目录没有可导出的完整序列帧");
    }

    setRecorderState({
      ...createExportSourceStatePatch(resolvedSource),
      lastExportStatus: EXPORT_STATUSES.idle,
      lastError: "",
    });
    queuePersistPanelSettings();
    updateHoldSecondsInput(recorderState.exportDurationSeconds);
    updateControlState();
    return resolvedSource.selectedPath;
  } catch (error) {
    const errorText = formatError(error);
    setRecorderState({ lastError: errorText });
    updateControlState();
    showBlockingNotice("选择导出源失败", [errorText], "error");
    console.log("[OK-Record] choose export sequence dir failed:", error);
    throw error;
  }
}

function useCurrentRecordingTimeline() {
  if (recordingLoopActive || recordingPauseRequested || isRecorderBusy()) {
    throw new Error("请先暂停录制并等待当前任务完成");
  }
  if (!recorderState.exportSourceDir) {
    return;
  }
  setRecorderState({
    exportSourceDir: "",
    exportSourceKind: "",
    exportSourceOutputDir: "",
    exportSourceSession: null,
    exportSourceFrameCount: 0,
    exportSourceLastFramePath: "",
    exportSourceAspectRatioConsistent: true,
    exportSourceAspectRatioGroupsJson: "",
    lastExportStatus: EXPORT_STATUSES.idle,
    lastError: "",
  });
  queuePersistPanelSettings();
  updateHoldSecondsInput(recorderState.exportDurationSeconds);
  updateControlState();
  hideExportNotice();
}

async function runScheduledCapture(label, options) {
  if (!recordingLoopActive) {
    return;
  }

  clearScheduledCapture();

  try {
    const continuity = await reconcileActiveRecordingDocument();
    if (continuity.state === RECORDING_CONTINUITY_STATES.closed || !recordingLoopActive) {
      return null;
    }
    if (stepCaptureActive) {
      return null;
    }
    if (continuity.state === RECORDING_CONTINUITY_STATES.away) {
      suspendRecordingForDocumentSwitch();
      return null;
    }
    if (continuity.state === RECORDING_CONTINUITY_STATES.unavailable) {
      const retryCount = Math.max(0, Math.floor(Number(options && options.documentContextRetryCount) || 0));
      if (retryCount < DOCUMENT_CONTEXT_RECHECK_MAX_ATTEMPTS) {
        deferScheduledCaptureForDocumentContext(label, options, retryCount + 1);
        return null;
      }
      throw new Error(DOCUMENT_CONTEXT_UNAVAILABLE_MESSAGE);
    }
    if (continuity.state === RECORDING_CONTINUITY_STATES.changed) {
      throw new Error(DOCUMENT_CONTEXT_CHANGED_MESSAGE);
    }
    if (shouldSkipScheduledCapture(options)) {
      skipScheduledCapture();
      if (recordingLoopActive) {
        scheduleNextCapture();
      }
      return null;
    }

    if (shouldDeferScheduledCaptureForIdle(options)) {
      deferScheduledCaptureUntilIdle(label);
      return null;
    }

    const framePromise = captureFrame({
      commandName: "OK-Record 定时采样",
      finalState: getRecordingFinalStateAfterCapture,
      deferHostModalCollision: true,
    });
    activeFrameCapturePromise = framePromise;
    try {
      await framePromise;
    } finally {
      if (activeFrameCapturePromise === framePromise) {
        activeFrameCapturePromise = null;
      }
    }

    if (disposed) {
      return null;
    }

    if (recordingDocumentCloseRequested) {
      await stopRecordingAfterDocumentClose({ captureSettled: true });
      return null;
    }

    if (recordingPauseRequested) {
      recordingPauseRequested = false;
      updateControlState();
    }

    if (recordingLoopActive) {
      const nextContinuity = await reconcileActiveRecordingDocument();
      if (disposed) {
        return null;
      }
      if (nextContinuity.state === RECORDING_CONTINUITY_STATES.away) {
        suspendRecordingForDocumentSwitch();
      } else if (nextContinuity.state === RECORDING_CONTINUITY_STATES.current) {
        if (recordingDocumentAway) {
          resumeRecordingAfterDocumentReturn();
        } else {
          scheduleNextCapture();
        }
      } else if (nextContinuity.state === RECORDING_CONTINUITY_STATES.unavailable) {
        deferScheduledCaptureForDocumentContext(label, options, 1);
      } else if (nextContinuity.state === RECORDING_CONTINUITY_STATES.changed) {
        throw new Error(DOCUMENT_CONTEXT_CHANGED_MESSAGE);
      }
    } else if (recorderState.state === RECORDER_STATES.recording) {
      setRecorderState(recorderDomain.pauseRecordingState(recorderState));
      updateControlState();
    }
  } catch (error) {
    if (disposed) {
      return null;
    }
    if (isDocumentReadCaptureFailure(error)) {
      const continuity = recordingDocumentCloseRequested ?
        { state: RECORDING_CONTINUITY_STATES.closed } :
        inspectActiveRecordingContinuity();
      if (continuity.state === RECORDING_CONTINUITY_STATES.closed) {
        await stopRecordingAfterDocumentClose({ captureSettled: true });
        return null;
      }
      const away = continuity.state === RECORDING_CONTINUITY_STATES.away;
      if (recordingPauseRequested && (away || recorderScheduler.isHostModalCollisionError(error))) {
        recordingPauseRequested = false;
        setRecorderState({ state: RECORDER_STATES.paused, nextCaptureAt: "" });
        updateControlState();
        return null;
      }
      if (away && recordingLoopActive) {
        // The failed modal read has settled. A previous poll may already have marked us away.
        setRecorderState({ state: RECORDER_STATES.recording, nextCaptureAt: "", lastError: "" });
        suspendRecordingForDocumentSwitch();
        updateControlState();
        return null;
      }
    }

    if (recordingLoopActive && isDocumentReadCaptureFailure(error) && recorderScheduler.isHostModalCollisionError(error)) {
      deferScheduledCaptureForHostModal(label, options);
      return null;
    }

    const diagnosticPath = await reportCaptureFailure(error, label);
    resetRecordingDocumentCloseRequest();
    recordingLoopActive = false;
    recordingPauseRequested = false;
    await stopRecordingRuntimeSchedulers({ resetDocumentSignature: true });
    setRecorderState({
      state: RECORDER_STATES.error,
      nextCaptureAt: "",
      lastError: formatError(error),
    });
    updateControlState();
    showCaptureFailureNotice(label, error, diagnosticPath, "record");
    throw error;
  }
}

async function reportCaptureFailure(error, operation) {
  const record = {
    occurredAt: new Date().toISOString(), operation,
    phase: error && error.okRecordFrameCaptureFailurePhase,
    stage: error && error.okRecordCaptureStage,
    targetWidth: error && error.okRecordCaptureTargetWidth,
    hostVersion: uxp.host && uxp.host.version,
    pluginVersion: getCurrentPluginVersion(),
    documentId: activeRecordingContext ? activeRecordingContext.documentId : undefined,
    documentChangeGeneration, photoshopIdle: photoshopUserIdle,
    error: { name: error && error.name, number: error && error.number, code: error && error.code,
      message: formatError(error), stack: error && error.stack },
  };
  console.log("[OK-Record] capture failure:", record);
  try {
    return await captureFailureLog.writeCaptureFailure(record);
  } catch (logError) {
    console.log("[OK-Record] capture failure log could not be saved:", formatError(logError));
    return "";
  }
}

function showCaptureFailureNotice(label, error, diagnosticPath, retryAction) {
  showBlockingNotice(`${label}失败`, [
    formatError(error),
    diagnosticPath ? `诊断日志：${diagnosticPath}` : "诊断日志保存失败，请保留此错误截图",
  ], "error", retryAction);
}

function shouldDeferScheduledCaptureForIdle(options) {
  if (options && options.idleDeadlineExpired) {
    return false;
  }
  return recorderScheduler.shouldDeferCaptureForIdle(recorderState, {
    force: options && options.force,
    photoshopIdle: photoshopUserIdle,
    idleAwareEnabled: idleCaptureListenerRegistered,
    idleCaptureDelaySeconds: recorderState.idleCaptureDelaySeconds,
    idleCaptureMaxWaitSeconds: recorderState.idleCaptureMaxWaitSeconds,
  });
}

function deferScheduledCaptureUntilIdle(label) {
  clearIdleCaptureDeadline();
  idleCaptureWaiting = true;
  const maxWaitSeconds = clampNumber(
    recorderState.idleCaptureMaxWaitSeconds,
    DEFAULT_IDLE_CAPTURE_MAX_WAIT_SECONDS,
    MIN_IDLE_CAPTURE_MAX_WAIT_SECONDS,
    MAX_IDLE_CAPTURE_MAX_WAIT_SECONDS,
  );
  const deadlineAt = new Date(Date.now() + (maxWaitSeconds * 1000)).toISOString();
  setRecorderState({
    state: RECORDER_STATES.recording,
    nextCaptureAt: deadlineAt,
    lastError: "",
  });
  idleCaptureDeadlineTimerId = setTimeout(() => {
    idleCaptureDeadlineTimerId = null;
    if (!idleCaptureWaiting || !recordingLoopActive) {
      return;
    }
    idleCaptureWaiting = false;
    runScheduledCapture(`${label}（等待空闲超时）`, { idleDeadlineExpired: true }).catch(() => {});
  }, maxWaitSeconds * 1000);
  updateControlState();
}

function deferScheduledCaptureForHostModal(label, options) {
  clearScheduledCapture();
  const nextCaptureAt = new Date(Date.now() + HOST_MODAL_CAPTURE_RETRY_DELAY_MS).toISOString();
  setRecorderState({
    state: RECORDER_STATES.recording,
    nextCaptureAt,
    lastError: "",
  });
  captureTimerId = setTimeout(() => {
    runScheduledCapture(label, options).catch(() => {});
  }, HOST_MODAL_CAPTURE_RETRY_DELAY_MS);
  updateControlState();
}

function deferScheduledCaptureForDocumentContext(label, options, retryCount) {
  clearScheduledCapture();
  const nextCaptureAt = new Date(Date.now() + DOCUMENT_CONTEXT_RECHECK_DELAY_MS).toISOString();
  setRecorderState({
    state: RECORDER_STATES.recording,
    nextCaptureAt,
    lastError: "",
  });
  captureTimerId = setTimeout(() => {
    runScheduledCapture(label, {
      ...options,
      documentContextRetryCount: retryCount,
    }).catch(() => {});
  }, DOCUMENT_CONTEXT_RECHECK_DELAY_MS);
  updateControlState();
}

function suspendRecordingForDocumentSwitch() {
  if (!recordingLoopActive || recordingDocumentAway) {
    return;
  }
  recordingDocumentAway = true;
  clearScheduledCapture();
  if (!isRecorderBusy()) {
    setRecorderState({ state: RECORDER_STATES.recording, nextCaptureAt: "", lastError: "" });
  }
  updateControlState();
}

function resumeRecordingAfterDocumentReturn() {
  if (!recordingLoopActive || !recordingDocumentAway || isRecorderBusy()) {
    return;
  }
  recordingDocumentAway = false;
  detectRecorderDocumentChange("documentReturn");
  scheduleNextCapture();
}

async function captureStepFrame(options) {
  const core = photoshop.core;
  const commandName = options.commandName;
  let modalReadCompleted = false;
  let captureStage = "preflight";
  let documentContext;

  if (isRecorderBusy()) {
    throw new Error(`录制器忙碌：${formatRecorderState(recorderState.state)}`);
  }

  try {
    documentContext = options.documentContext;
    const requireCaptureContext = () => {
      if (disposed) {
        throw new Error("面板已关闭，步骤图采样已取消");
      }
      if (!recordingContext.isSameRecordingContext(documentContext, createCurrentRecordingContext())) {
        throw new Error(DOCUMENT_CONTEXT_CHANGED_MESSAGE);
      }
    };
    requireCaptureContext();
    stepCaptureActive = true;
    updateControlState();
    await waitForPanelRender();
    captureStage = "document-context";
    requireCaptureContext();
    const outputDir = documentContext.stepOutputDir;
    const documentID = Number(documentContext.documentId);
    const modalStartedAtMs = nowMs();
    captureStage = "modal-entry";
    const capture = await core.executeAsModal(
      async (executionContext, descriptor) => {
        captureStage = "document-read";
        requireCaptureContext();
        return captureCompositeForFrameRead(executionContext, descriptor);
      },
      createCaptureExecuteAsModalOptions(commandName, {
        targetWidth: 0,
        manualStep: true,
        documentID,
        documentPath: documentContext.documentPath,
      }),
    );
    modalReadCompleted = true;
    captureStage = "document-context";
    requireCaptureContext();
    const modalMs = elapsedMsSince(modalStartedAtMs);
    capture.metadata.outputDir = outputDir;
    capture.metadata.requestId = buildCaptureRequestId();

    const captureDiagnostics = createCaptureDiagnostics(capture.timings, {
      targetWidth: 0,
      modalMs,
    });

    updateControlState();
    const nativeWriteStartedAtMs = nowMs();
    captureStage = "document-context";
    requireCaptureContext();
    captureStage = "native-write";
    const result = await nativeBridge.writeStepFrame(capture.metadata, capture.arrayBuffer);
    captureDiagnostics.nativeWriteMs = elapsedMsSince(nativeWriteStartedAtMs);
    if (disposed) {
      return result;
    }
    displayedStepsDir = outputDir;
    setRecorderState({
      stepFrameCount: Number(result.frameCount) || 0,
      lastStepCaptureAt: result.capturedAt || capture.metadata.capturedAt,
      lastStepFramePath: result.framePath || "",
      lastCaptureDiagnostics: captureDiagnostics,
      lastError: "",
    });
    if (lastExportNotice?.retryAction === "step") hideExportNotice();
    updateControlState();

    console.log("[OK-Record] capture step frame:", result);
    logCaptureDiagnostics("capture step frame", captureDiagnostics);
    return result;
  } catch (error) {
    const captureError = markFrameCaptureFailurePhase(
      error,
      captureStage === "document-context" || !modalReadCompleted ?
        FRAME_CAPTURE_FAILURE_PHASES.documentRead : FRAME_CAPTURE_FAILURE_PHASES.frameCommit,
    );
    captureError.okRecordCaptureStage = captureError.okRecordCaptureStage || captureStage;
    captureError.okRecordCaptureTargetWidth = 0;
    throw captureError;
  } finally {
    stepCaptureActive = false;
    if (!disposed) {
      updateControlState();
    }
  }
}

async function captureFrame(options) {
  const core = photoshop.core;
  const commandName = options.commandName;
  let modalReadCompleted = false;
  let captureStage = "preflight";
  let captureTargetWidth;

  try {
    if (disposed) {
      return null;
    }
    if (isRecorderBusy()) {
      throw new Error(`录制器忙碌：${formatRecorderState(recorderState.state)}`);
    }

    setRecorderState({ state: RECORDER_STATES.capturePending, nextCaptureAt: "", lastError: "" });
    updateControlState();

    const captureStartedAtChangeGeneration = documentChangeGeneration;
    const documentContext = assertActiveRecordingContextStillCurrent();
    const outputDir = documentContext.outputDir;
    captureTargetWidth = readFrameCaptureTargetWidthFromPanel();
    const modalStartedAtMs = nowMs();
    captureStage = "modal-entry";
    const capture = await core.executeAsModal(
      captureCompositeForFrameRead,
      createCaptureExecuteAsModalOptions(commandName, {
        targetWidth: captureTargetWidth,
        documentID: Number(documentContext.documentId),
        documentPath: documentContext.documentPath,
      }),
    );
    modalReadCompleted = true;
    if (disposed) {
      return null;
    }
    const modalMs = elapsedMsSince(modalStartedAtMs);
    const frameQualityPresetId = readFrameQualityPresetFromPanel();
    const frameQualityPreset = getFrameQualityPresetById(frameQualityPresetId);
    Object.assign(capture.metadata, createFrameStorageMetadata(frameQualityPreset));
    const captureDiagnostics = createCaptureDiagnostics(capture.timings, {
      targetWidth: captureTargetWidth,
      modalMs,
    });
    const session = ensureActiveSessionForCapture(capture.metadata, documentContext);

    capture.metadata.outputDir = outputDir;
    capture.metadata.sessionId = session.sessionId;
    capture.metadata.documentExtension = recordingContext.getNativeExtension(documentContext.documentPath);
    capture.metadata.requestId = buildCaptureRequestId();

    setRecorderState({ state: RECORDER_STATES.writing });
    updateControlState();
    const nativeWriteStartedAtMs = nowMs();
    if (disposed) {
      return null;
    }
    captureStage = "native-write";
    const result = await nativeBridge.writeFrame(capture.metadata, capture.arrayBuffer);
    captureDiagnostics.nativeWriteMs = elapsedMsSince(nativeWriteStartedAtMs);

    const previousExportFrameCount = getExportFrameCountForProfile();
    session.documentExtension = capture.metadata.documentExtension;
    session.frameCount = result.frameCount;
    session.lastCaptureAt = result.lastCaptureAt;
    session.sessionPath = result.sessionPath;
    session.framesPath = result.framesPath || pathPolicy.joinNativePath(result.sessionPath || "", "frames");
    session.manifestPath = result.manifestPath;
    if (!session.captureGeometry) {
      session.captureGeometry = createCaptureGeometry(capture.metadata);
    }
    session.frameStorageFormat = result.frameStorageFormat || session.frameStorageFormat || "";
    session.frameExtension = result.frameExtension || session.frameExtension || "";
    session.frameQualityPreset = result.frameQualityPreset || session.frameQualityPreset || "";
    session.jpegQuality = Number(result.jpegQuality) || session.jpegQuality || 0;
    session.exportFrameMetadataConsistent = result.exportFrameMetadataConsistent !== false;
    session.aspectRatioConsistent = result.aspectRatioConsistent !== false;
    session.aspectRatioGroupsJson = result.aspectRatioGroupsJson || session.aspectRatioGroupsJson || "";
    session.majorityAspectRatioKey = result.majorityAspectRatioKey || session.majorityAspectRatioKey || "";
    session.majorityAspectRatioFrameCount = Number(result.majorityAspectRatioFrameCount) || session.majorityAspectRatioFrameCount || 0;
    session.inconsistentFrameName = result.inconsistentFrameName || "";
    session.inconsistentMetadataPath = result.inconsistentMetadataPath || "";
    refreshRecorderDocumentSignature();
    const finalState = typeof options.finalState === "function" ? options.finalState() : options.finalState;
    setRecorderState({
      state: finalState || RECORDER_STATES.idle,
      activeSession: session,
      frameCount: session.frameCount,
      lastCaptureAt: session.lastCaptureAt,
      lastCaptureDiagnostics: captureDiagnostics,
      documentDirty: recorderScheduler.didDocumentChangeDuringCapture(captureStartedAtChangeGeneration, documentChangeGeneration),
      lastError: "",
    });
    updateHoldSecondsForFrameCountChange(previousExportFrameCount);
    updateControlState();

    console.log("[OK-Record] capture frame:", result);
    showRecoveryNotice(result);
    logCaptureDiagnostics("capture frame", captureDiagnostics);
    return result;
  } catch (error) {
    const captureError = markFrameCaptureFailurePhase(
      error,
      modalReadCompleted ? FRAME_CAPTURE_FAILURE_PHASES.frameCommit : FRAME_CAPTURE_FAILURE_PHASES.documentRead,
    );
    captureError.okRecordCaptureStage = captureError.okRecordCaptureStage || captureStage;
    captureError.okRecordCaptureTargetWidth = captureTargetWidth;
    if (
      options &&
      options.deferHostModalCollision &&
      !modalReadCompleted &&
      recorderScheduler.isHostModalCollisionError(captureError)
    ) {
      console.log("[OK-Record] capture frame deferred because Photoshop is modal:", formatError(captureError));
      throw captureError;
    }

    console.log("[OK-Record] capture frame failed:", captureError);
    throw captureError;
  }
}

function markFrameCaptureFailurePhase(error, phase) {
  const captureError = error && typeof error === "object" ?
    error :
    new Error(formatError(error));
  captureError.okRecordFrameCaptureFailurePhase = phase;
  return captureError;
}

function isDocumentReadCaptureFailure(error) {
  return Boolean(
    error &&
    error.okRecordFrameCaptureFailurePhase === FRAME_CAPTURE_FAILURE_PHASES.documentRead
  );
}

async function restoreRecorderState() {
  try {
    if (disposed || isRecordingActiveOrPendingPause() || isRecorderBusy()) {
      updateControlState();
      return null;
    }

    const documentContext = createCurrentRecordingContext();
    if (!documentContext.ok) {
      const previousExportFrameCount = getExportFrameCountForProfile();
      setRecorderState(createClearedRecordingTimelineStatePatch({ state: RECORDER_STATES.idle }));
      updateHoldSecondsForFrameCountChange(previousExportFrameCount);
      updateControlState();
      return null;
    }

    const outputDir = documentContext.outputDir;
    const scan = await scanRecordingSessionsForOutputRoot(outputDir,
      documentContext.manualProjectOutputDir ? "" : documentContext.documentPath);
    assertSameCurrentDocument(documentContext);
    if (disposed || recordingLoopActive || isRecorderBusy()) {
      return null;
    }

    if (!scan.restored) {
      const previousExportFrameCount = getExportFrameCountForProfile();
      setRecorderState(createClearedRecordingTimelineStatePatch({
        state: RECORDER_STATES.idle,
      }));
      updateHoldSecondsForFrameCountChange(previousExportFrameCount);
      updateControlState();
      return scan;
    }

    const activeSessionScan = scan.activeSession;
    if (!activeSessionScan || !activeSessionScan.sessionId) {
      throw new Error("Native scan 结果缺少 activeSession");
    }

    const lastFrameMetadata = parseRecoveredFrameMetadata(activeSessionScan.lastFrameMetadataJson);
    if (!lastFrameMetadata.capturedAt) {
      throw new Error("恢复的帧元数据缺少 capturedAt");
    }
    const firstFrameMetadataJson = activeSessionScan.firstFrameMetadataJson || activeSessionScan.lastFrameMetadataJson;
    const firstFrameMetadata = parseRecoveredFrameMetadata(firstFrameMetadataJson);

    const session = recordingContext.applyRecordingContextToSession({
      sessionId: activeSessionScan.sessionId,
      documentExtension: lastFrameMetadata.documentExtension || "",
      hasDocumentSibling: Boolean(scan.hasDocumentSibling),
      createdAt: "",
      frameCount: Number(activeSessionScan.frameCount),
      lastCaptureAt: lastFrameMetadata.capturedAt,
      sessionPath: activeSessionScan.sessionPath,
      framesPath: activeSessionScan.framesPath || pathPolicy.joinNativePath(activeSessionScan.sessionPath || "", "frames"),
      manifestPath: activeSessionScan.manifestPath,
      captureGeometry: createCaptureGeometry(firstFrameMetadata),
      frameStorageFormat: firstFrameMetadata.frameStorageFormat || "raw-rgba",
      frameExtension: firstFrameMetadata.frameExtension || ".rgba",
      frameQualityPreset: firstFrameMetadata.frameQualityPreset || getFrameQualityPresetIdForStorage(firstFrameMetadata.frameStorageFormat),
      jpegQuality: Number(firstFrameMetadata.jpegQuality) || 0,
      exportFrameMetadataConsistent: activeSessionScan.exportFrameMetadataConsistent !== false,
      aspectRatioConsistent: activeSessionScan.aspectRatioConsistent !== false,
      aspectRatioGroupsJson: activeSessionScan.aspectRatioGroupsJson || "",
      majorityAspectRatioKey: activeSessionScan.majorityAspectRatioKey || "",
      majorityAspectRatioFrameCount: Number(activeSessionScan.majorityAspectRatioFrameCount) || 0,
      inconsistentFrameName: activeSessionScan.inconsistentFrameName || "",
      inconsistentMetadataPath: activeSessionScan.inconsistentMetadataPath || "",
    }, documentContext);

    const previousExportFrameCount = getExportFrameCountForProfile();
    setRecorderState({
      state: RECORDER_STATES.idle,
      activeSession: session,
      frameCount: session.frameCount,
      lastCaptureAt: session.lastCaptureAt,
      nextCaptureAt: "",
      documentDirty: false,
      lastDirtyAt: "",
      lastChangeEvent: "",
      lastSkipAt: "",
      skippedCaptureCount: 0,
      lastError: "",
    });
    updateHoldSecondsForFrameCountChange(previousExportFrameCount);
    updateControlState();
    console.log("[OK-Record] recovered session:", scan);
    return scan;
  } catch (error) {
    if (disposed || recordingLoopActive || isRecorderBusy()) {
      return null;
    }
    const previousExportFrameCount = getExportFrameCountForProfile();
    setRecorderState(createClearedRecordingTimelineStatePatch({
      state: RECORDER_STATES.error,
      lastError: formatError(error),
    }));
    updateHoldSecondsForFrameCountChange(previousExportFrameCount);
    updateControlState();
    console.log("[OK-Record] session restore failed:", error);
    throw error;
  }
}

async function scanSequenceFrames(framesDir) {
  if (!framesDir) {
    return null;
  }
  return await nativeBridge.scanSequence({ framesDir });
}

async function scanRecordingSessionsForOutputRoot(outputDir, documentPath = "") {
  if (!outputDir) {
    return null;
  }
  const result = await nativeBridge.scanRecordings(documentPath ? { outputDir, documentPath } : { outputDir });
  if (!disposed && !isRecorderBusy()) {
    showRecoveryNotice(result);
  }
  if (result && result.hasInvalidSessions) {
    const errors = (result.invalidSessions || []).map((session) => session.error).filter(Boolean);
    throw new Error(`录制数据无法自动恢复，原文件已保留：${errors.join("；")}`);
  }
  recordingContext.assertTimelineUsable(result.activeSession);
  return result;
}

function getRecoveryNoticeLines(result) {
  const lines = [];
  if (Number(result && result.recoveredTailFrameCount) > 0) {
    lines.push(`已隔离 ${result.recoveredTailFrameCount} 个损坏尾帧，可继续使用此前的完整帧。`, `原文件保存在：${result.recoveryDirectory}`);
  }
  if (Number(result && result.preservedUncommittedFileCount) > 0) {
    lines.push(`上次中断的临时文件已保存在：${result.preservedUncommittedDirectory}`);
  }
  return lines;
}

function showRecoveryNotice(result) {
  const lines = getRecoveryNoticeLines(result);
  if (lines.length > 0) {
    showExportNotice("录制已恢复", lines, "success");
  }
}

async function resolveExportSequenceSelection(nativePath) {
  const inspection = await nativeBridge.inspectRecordingProject({ selectedPath: nativePath });
  if (inspection.kind === "managed") {
    if (!inspection.outputDir) {
      throw new Error("Native 录制项目识别结果缺少项目目录");
    }
    const recordingsScan = await scanRecordingSessionsForOutputRoot(inspection.outputDir);
    const session = recordingsScan && recordingsScan.activeSession;
    if (!session || !session.sessionId || Number(session.frameCount) <= 0) {
      throw new Error("所选 OK-Record 录制时间线没有可导出的完整帧");
    }
    return { kind: "timeline", selectedPath: nativePath, outputDir: inspection.outputDir, scan: session };
  }
  if (inspection.kind === "ambiguous") {
    throw new Error(`所选目录疑似 OK-Record 录制项目，但元数据无法确认；原文件未改动。请先检查录制数据。 ${inspection.reason || ""}`.trim());
  }
  if (inspection.kind !== "ordinary") {
    throw new Error("Native 返回了未知的录制项目识别结果");
  }

  const directScan = await scanSequenceFrames(nativePath);
  if (directScan && Number(directScan.frameCount) > 0) {
    return { kind: "directory", selectedPath: nativePath, scan: directScan };
  }

  const selectedBasename = getNativeBasename(nativePath);
  if (selectedBasename !== "frames") {
    const framesDir = pathPolicy.joinNativePath(nativePath, "frames");
    const scan = await scanSequenceFrames(framesDir);
    if (scan && Number(scan.frameCount) > 0) {
      return { kind: "directory", selectedPath: framesDir, scan };
    }
  }

  return { kind: "directory", selectedPath: nativePath, scan: directScan };
}

function createExportSourceStatePatch(source) {
  const scan = source.scan;
  return {
    exportSourceDir: source.selectedPath,
    exportSourceKind: source.kind,
    exportSourceExportsDir: scan.exportsDir || "",
    exportSourceOutputDir: source.outputDir || "",
    exportSourceSession: source.kind === "timeline" ? scan : null,
    exportSourceFrameCount: Number(scan.frameCount) || 0,
    exportSourceLastFramePath: scan.lastFramePath || "",
    exportSourceAspectRatioConsistent: scan.aspectRatioConsistent !== false,
    exportSourceAspectRatioGroupsJson: scan.aspectRatioGroupsJson || "",
  };
}

function currentStepsDir() {
  if (recordingLoopActive && activeRecordingContext) return activeRecordingContext.stepOutputDir;
  const context = createCurrentRecordingContext();
  return context.ok ? context.stepOutputDir : "";
}

function refreshStepCountIfChanged() {
  if (disposed || !captureNowButtonNode || panelRestorePromise || isRecorderBusy()) return;
  if (currentStepsDir() !== displayedStepsDir) restoreStepFrameState();
}

function stopStepCountRefresh() {
  if (stepRefreshTimer !== null) clearInterval(stepRefreshTimer);
  stepRefreshTimer = null;
}

async function restoreStepFrameState() {
  if (disposed || isRecorderBusy()) return null;
  const stepsDir = currentStepsDir();
  if (stepsDir !== displayedStepsDir || !stepsDir) {
    displayedStepsDir = stepsDir;
    setRecorderState({ stepFrameCount: 0, lastStepFramePath: "" });
    updateControlState();
  }
  if (!stepsDir) return null;

  // Only the active destination owns the count. A late scan must not overwrite a new capture.
  const previousPath = recorderState.lastStepFramePath;
  const stale = () => disposed || isRecorderBusy() || stepsDir !== currentStepsDir() ||
    stepsDir !== displayedStepsDir || recorderState.lastStepFramePath !== previousPath;
  try {
    const scan = await nativeBridge.scanSteps({ framesDir: stepsDir });
    if (!scan || stale()) return null;
    setRecorderState({
      stepFrameCount: Number(scan.frameCount) || 0,
      lastStepFramePath: scan.lastFramePath || "",
    });
    updateControlState();
    return scan;
  } catch (error) {
    if (stale()) return null;
    setRecorderState({ lastError: `步骤图恢复失败：${formatError(error)}` });
    updateControlState();
    showExportNotice("步骤图恢复失败", [formatError(error)], "error");
    console.log("[OK-Record] step frame restore failed:", error);
    return null;
  }
}

async function restoreExportSourceState() {
  if (disposed || isRecorderBusy() || !recorderState.exportSourceDir) {
    return null;
  }
  try {
    const source = await resolveExportSequenceSelection(recorderState.exportSourceDir);
    if (disposed || isRecorderBusy()) {
      return null;
    }
    const scan = source.scan;
    if (!scan || Number(scan.frameCount) <= 0) {
      throw new Error("保存的导出源没有可导出的完整帧");
    }
    const previousExportFrameCount = getExportFrameCountForProfile();
    setRecorderState({
      ...createExportSourceStatePatch(source),
      lastError: "",
    });
    updateHoldSecondsForFrameCountChange(previousExportFrameCount);
    updateControlState();
    return scan;
  } catch (error) {
    if (disposed || isRecorderBusy()) {
      return null;
    }
    const previousExportFrameCount = getExportFrameCountForProfile();
    setRecorderState({
      exportSourceKind: "",
      exportSourceOutputDir: "",
      exportSourceSession: null,
      exportSourceFrameCount: 0,
      exportSourceLastFramePath: "",
      exportSourceAspectRatioConsistent: true,
      exportSourceAspectRatioGroupsJson: "",
      lastError: `导出源恢复失败：${formatError(error)}`,
    });
    updateHoldSecondsForFrameCountChange(previousExportFrameCount);
    updateControlState();
    console.log("[OK-Record] export source restore failed:", error);
    showExportNotice("导出源无法使用", [formatError(error), "可点击“使用当前录制时间线”切回当前文档"], "error");
    return null;
  }
}

async function getRecorderOutputDirNativePath() {
  return requireCurrentRecordingContext().outputDir;
}

async function getRecordingsRootDirNativePath() {
  return recordingLoopActive && activeRecordingContext ?
    activeRecordingContext.recordingsRootDir : requireCurrentRecordingContext().recordingsRootDir;
}

function getActiveDocumentDescriptor() {
  try {
    const activeDocument = photoshop.app && photoshop.app.activeDocument;
    if (!activeDocument) {
      return {
        documentAvailable: false,
        documentPath: "",
        documentId: "",
        cloudDocument: false,
      };
    }
    return {
      documentAvailable: true,
      documentPath: activeDocument.path || "",
      documentId: activeDocument.id === undefined || activeDocument.id === null ? "" : String(activeDocument.id),
      cloudDocument: Boolean(activeDocument.cloudDocument),
    };
  } catch (error) {
    return {
      documentAvailable: false,
      documentPath: "",
      documentId: "",
      cloudDocument: false,
    };
  }
}

function createCurrentRecordingContext() {
  return recordingContext.createRecordingContext({
    ...getActiveDocumentDescriptor(),
    manualProjectOutputDir: recorderState.frameOutputDir,
    manualProjectOutputDocumentKey: recorderState.frameOutputDocumentKey,
  });
}

function requireCurrentRecordingContext() {
  return recordingContext.requireRecordingContext({
    ...getActiveDocumentDescriptor(),
    manualProjectOutputDir: recorderState.frameOutputDir,
    manualProjectOutputDocumentKey: recorderState.frameOutputDocumentKey,
  });
}

function assertSavedDocumentForRecording() {
  const context = requireCurrentRecordingContext();
  canvasCapture.assertEightBitCaptureDocument(photoshop, photoshop.app.activeDocument);
  return context;
}

function requireCurrentRecordingContextForSession(actionLabel) {
  const context = requireCurrentRecordingContext();
  if (recorderState.activeSession && !recordingContext.isSessionForRecordingContext(recorderState.activeSession, context)) {
    throw new Error(`${actionLabel}前请先切回这条录制时间线对应的本地 PSD/PSB 文档。`);
  }
  return context;
}

function assertActiveRecordingContextStillCurrent() {
  const continuity = inspectActiveRecordingContinuity();
  if (continuity.state === RECORDING_CONTINUITY_STATES.current) {
    return continuity.context;
  }
  if (continuity.state === RECORDING_CONTINUITY_STATES.closed) {
    throw new Error("当前录制文档已经关闭");
  }
  if (continuity.state === RECORDING_CONTINUITY_STATES.unavailable) {
    throw new Error(DOCUMENT_CONTEXT_UNAVAILABLE_MESSAGE);
  }
  throw new Error(DOCUMENT_CONTEXT_CHANGED_MESSAGE);
}

function inspectActiveRecordingContinuity() {
  const currentContext = createCurrentRecordingContext();
  return recordingContext.classifyRecordingContinuity({
    activeContext: activeRecordingContext,
    currentContext,
    activeDocumentReferenceOpen: isActiveRecordingDocumentReferenceOpen(activeRecordingContext),
  });
}

async function reconcileActiveRecordingDocument() {
  const continuity = inspectActiveRecordingContinuity();
  if (continuity.state === RECORDING_CONTINUITY_STATES.closed) {
    await stopRecordingAfterDocumentClose();
  }
  return continuity;
}

function isActiveRecordingDocumentReferenceOpen(context = activeRecordingContext) {
  if (!context || !context.documentId) {
    return null;
  }

  const documentId = Number(context.documentId);
  if (!Number.isFinite(documentId) || documentId <= 0) {
    return null;
  }

  try {
    return Boolean(photoshop.action.validateReference({
      _ref: "document",
      _id: documentId,
    }));
  } catch (error) {
    console.log("[OK-Record] validate recording document reference failed:", error);
    return null;
  }
}

function resetRecordingDocumentCloseRequest() {
  recordingDocumentCloseRequested = false;
  recordingDocumentCloseCaptureSettled = false;
}

async function getStepOutputDirNativePath() {
  if (recordingLoopActive && activeRecordingContext) {
    return activeRecordingContext.stepOutputDir;
  }
  return pathPolicy.resolveStepOutputDir({ recorderOutputDir: await getRecorderOutputDirNativePath() });
}

function createInitialRecorderState() {
  return recorderDomain.createInitialRecorderState({
    intervalMinutes: DEFAULT_INTERVAL_MINUTES,
    idleCaptureDelaySeconds: DEFAULT_IDLE_CAPTURE_DELAY_SECONDS,
    idleCaptureMaxWaitSeconds: DEFAULT_IDLE_CAPTURE_MAX_WAIT_SECONDS,
    captureOnlyWhenChanged: DEFAULT_CAPTURE_ONLY_WHEN_CHANGED,
    exportDurationSeconds: DEFAULT_EXPORT_DURATION_SECONDS,
    exportHoldSeconds: DEFAULT_EXPORT_HOLD_SECONDS,
    exportOutputFps: DEFAULT_EXPORT_OUTPUT_FPS,
    exportMaxWidth: DEFAULT_EXPORT_MAX_WIDTH,
    frameQualityPreset: DEFAULT_FRAME_QUALITY_PRESET_ID,
  });
}

function createInitialPaintingTimerState() {
  return paintingTimerModel.createInitialPaintingTimerState({
    idleTimeoutSeconds: DEFAULT_PAINTING_TIMER_TIMEOUT_SECONDS,
  });
}

function setRecorderState(patch) {
  if (disposed) {
    return;
  }
  recorderState = {
    ...recorderState,
    ...patch,
  };
}

function createClearedRecordingTimelineStatePatch(extra = {}) {
  return {
    activeSession: null,
    frameCount: 0,
    lastCaptureAt: "",
    lastExportPath: "",
    lastExportLogPath: "",
    lastExportProgress: null,
    lastExportStatus: EXPORT_STATUSES.idle,
    nextCaptureAt: "",
    documentDirty: false,
    lastDirtyAt: "",
    lastChangeEvent: "",
    lastSkipAt: "",
    skippedCaptureCount: 0,
    lastError: "",
    ...extra,
  };
}

function setPaintingTimerState(patch) {
  paintingTimerState = {
    ...paintingTimerState,
    ...patch,
  };
}

function isRecorderBusy() {
  return clearingTimeline || stepCaptureActive || recorderDomain.isRecorderBusy(recorderState);
}

function isRecordingPaused() {
  return recorderDomain.isRecordingPaused(recorderState);
}

function isRecordingActiveOrPendingPause() {
  return recorderDomain.isRecordingActiveOrPendingPause(recorderState, {
    recordingLoopActive,
    recordingPauseRequested,
  });
}

function getRecordingFrameCount() {
  return recorderDomain.getRecordingFrameCount(recorderState);
}

function getRecordingFrameCountText() {
  return `${getRecordingFrameCount()} 帧`;
}

function getRecordingFinalStateAfterCapture() {
  return recorderDomain.getRecordingFinalStateAfterCapture({
    recordingPauseRequested,
    recordingLoopActive,
  });
}

function readIntervalMinutesFromPanel() {
  const currentSeconds = getIntervalTotalSeconds(recorderState.intervalMinutes);
  const rawValue = intervalSecondsInputNode ? getNumericInputValue(intervalSecondsInputNode) : String(currentSeconds);
  const value = Number(rawValue);
  if (!Number.isFinite(value)) {
    if (intervalSecondsInputNode) {
      setNumericInputValue(intervalSecondsInputNode, currentSeconds);
    }
    throw new Error(`采样间隔（秒）必须在 ${MIN_INTERVAL_SECONDS} 到 ${MAX_INTERVAL_SECONDS} 之间`);
  }
  const seconds = Math.min(MAX_INTERVAL_SECONDS, Math.max(MIN_INTERVAL_SECONDS, Math.round(value)));
  if (intervalSecondsInputNode) {
    setNumericInputValue(intervalSecondsInputNode, seconds);
  }
  return seconds / SECONDS_PER_MINUTE;
}

function readIdleCaptureSettingsFromPanel() {
  const idleCaptureDelaySeconds = readBoundedNumber(
    idleCaptureDelaySecondsInputNode,
    recorderState.idleCaptureDelaySeconds,
    MIN_IDLE_CAPTURE_DELAY_SECONDS,
    MAX_IDLE_CAPTURE_DELAY_SECONDS,
    "延迟采样（秒）",
  );
  const idleCaptureMaxWaitSeconds = readBoundedNumber(
    idleCaptureMaxWaitSecondsInputNode,
    recorderState.idleCaptureMaxWaitSeconds,
    MIN_IDLE_CAPTURE_MAX_WAIT_SECONDS,
    MAX_IDLE_CAPTURE_MAX_WAIT_SECONDS,
    "最长等待时间（秒）",
  );
  if (
    idleCaptureDelaySeconds > 0 &&
    idleCaptureMaxWaitSeconds > 0 &&
    idleCaptureMaxWaitSeconds < idleCaptureDelaySeconds
  ) {
    throw new Error("最长等待时间不能小于延迟采样时间；输入 0 表示不等待，立刻采样");
  }
  return {
    idleCaptureDelaySeconds,
    idleCaptureMaxWaitSeconds,
  };
}

function getIdleCaptureListenerDelaySeconds(settings) {
  if (!settings || settings.idleCaptureDelaySeconds <= 0 || settings.idleCaptureMaxWaitSeconds <= 0) {
    return 0;
  }
  return settings.idleCaptureDelaySeconds;
}

function readPaintingTimerTimeoutSecondsFromPanel() {
  return readBoundedNumber(
    paintingTimerSecondsInputNode,
    paintingTimerState.idleTimeoutSeconds,
    MIN_PAINTING_TIMER_TIMEOUT_SECONDS,
    MAX_PAINTING_TIMER_TIMEOUT_SECONDS,
    "空闲暂停绘画计时（秒）",
  );
}

function readExportDurationSecondsFromPanel() {
  const currentParts = exportProfileModel.getDurationParts(recorderState.exportDurationSeconds);
  const minutes = readBoundedInteger(
    exportDurationMinutesInputNode,
    currentParts.minutes,
    0,
    Math.floor(MAX_EXPORT_DURATION_SECONDS / SECONDS_PER_MINUTE),
    "视频时长（分）",
  );
  const seconds = readBoundedNumber(
    exportDurationSecondsInputNode,
    currentParts.seconds,
    0,
    SECONDS_PER_MINUTE,
    "视频时长（秒）",
  );
  if (seconds >= SECONDS_PER_MINUTE) {
    throw new Error(`视频时长（秒）必须小于 ${SECONDS_PER_MINUTE}`);
  }
  const durationSeconds = (minutes * SECONDS_PER_MINUTE) + seconds;
  if (durationSeconds < MIN_EXPORT_DURATION_SECONDS || durationSeconds > MAX_EXPORT_DURATION_SECONDS) {
    throw new Error(`视频时长必须在 ${formatIntervalSeconds(MIN_EXPORT_DURATION_SECONDS)} 到 ${formatIntervalSeconds(MAX_EXPORT_DURATION_SECONDS)} 之间`);
  }
  return durationSeconds;
}

function readFrameQualityPresetFromPanel() {
  const presetId = frameQualityPresetSelectNode ? frameQualityPresetSelectNode.value : recorderState.frameQualityPreset;
  const preset = getFrameQualityPresetById(presetId);
  if (!preset) {
    throw new Error("压缩质量预设无效");
  }
  if (preset.id !== recorderState.frameQualityPreset) {
    setRecorderState({
      frameQualityPreset: preset.id,
      lastError: "",
    });
    queuePersistPanelSettings();
  }
  return preset.id;
}

function readCaptureResolutionPresetFromPanel() {
  const presetId = captureResolutionPresetSelectNode ?
    captureResolutionPresetSelectNode.value :
    getCaptureResolutionPresetIdForMaxWidth(recorderState.exportMaxWidth);
  const preset = getCaptureResolutionPresetById(presetId);
  if (!preset) {
    throw new Error("分辨率预设无效");
  }
  return preset;
}

function shouldSkipScheduledCapture(options) {
  const force = options && options.force;
  if (!force) {
    detectRecorderDocumentChange("historyStateChanged");
  }
  return recorderScheduler.shouldSkipScheduledCaptureState(recorderState, { force });
}

function skipScheduledCapture() {
  setRecorderState(recorderScheduler.createSkippedCapturePatch(
    recorderState,
    new Date().toISOString(),
    RECORDER_STATES.recording,
  ));
  updateControlState();
}

function readExportProfileFromPanel() {
  const outputFps = DEFAULT_EXPORT_OUTPUT_FPS;
  const durationSeconds = readExportDurationSecondsFromPanel();
  const resolutionPreset = readCaptureResolutionPresetFromPanel();
  const maxWidth = resolutionPreset.maxWidth;
  const frameCount = getExportFrameCountForProfile();
  const frameQualityPreset = readFrameQualityPresetFromPanel();
  const exportProfile = exportProfileModel.createExportProfile({
    durationSeconds,
    frameCount,
    outputFps,
    maxWidth,
    crf: DEFAULT_EXPORT_CRF,
  });

  const nextState = {
    exportDurationSeconds: exportProfile.durationSeconds,
    exportOutputFps: exportProfile.outputFps,
    exportMaxWidth: exportProfile.maxWidth,
    frameQualityPreset,
    lastError: "",
  };
  if (frameCount > 0) {
    nextState.exportHoldSeconds = exportProfile.sourceHoldSeconds;
  }
  setRecorderState(nextState);
  updateHoldSecondsInput(exportProfile.durationSeconds);
  queuePersistPanelSettings();

  return {
    ...exportProfile,
    frameQualityPreset,
  };
}

function readFrameCaptureTargetWidthFromPanel() {
  const maxWidth = readCaptureResolutionPresetFromPanel().maxWidth;
  if (maxWidth !== recorderState.exportMaxWidth) {
    setRecorderState({
      exportMaxWidth: maxWidth,
      lastError: "",
    });
    queuePersistPanelSettings();
  }
  return maxWidth;
}

function readBoundedNumber(inputNode, fallbackValue, minValue, maxValue, label) {
  const rawValue = inputNode ? getNumericInputValue(inputNode) : String(fallbackValue);
  const value = Number(rawValue);
  if (!Number.isFinite(value) || value < minValue || value > maxValue) {
    throw new Error(`${label}必须在 ${minValue} 到 ${maxValue} 之间`);
  }
  return value;
}

function readBoundedInteger(inputNode, fallbackValue, minValue, maxValue, label) {
  const value = readBoundedNumber(inputNode, fallbackValue, minValue, maxValue, label);
  if (!Number.isInteger(value)) {
    throw new Error(`${label}必须是整数`);
  }
  return value;
}

function getIntervalTotalSeconds(intervalMinutes) {
  const totalSeconds = Math.round(Number(intervalMinutes) * SECONDS_PER_MINUTE);
  if (!Number.isFinite(totalSeconds)) {
    return DEFAULT_INTERVAL_MINUTES * SECONDS_PER_MINUTE;
  }
  return totalSeconds;
}

function getExportFrameCountForProfile() {
  if (recorderState.exportSourceDir) {
    const sourceFrameCount = Number(recorderState.exportSourceFrameCount);
    return Number.isInteger(sourceFrameCount) && sourceFrameCount > 0 ? sourceFrameCount : 0;
  }
  const stateFrameCount = Number(recorderState.frameCount);
  if (Number.isInteger(stateFrameCount) && stateFrameCount > 0) {
    return stateFrameCount;
  }
  const sessionFrameCount = recorderState.activeSession ? Number(recorderState.activeSession.frameCount) : 0;
  if (Number.isInteger(sessionFrameCount) && sessionFrameCount > 0) {
    return sessionFrameCount;
  }
  return 0;
}

function updateExportDurationInputs(durationSeconds) {
  const durationParts = exportProfileModel.getDurationParts(durationSeconds);
  if (exportDurationMinutesInputNode) {
    setNumericInputValue(exportDurationMinutesInputNode, durationParts.minutes);
  }
  if (exportDurationSecondsInputNode) {
    setNumericInputValue(exportDurationSecondsInputNode, durationParts.seconds);
  }
}

function updateHoldSecondsInput(durationSeconds) {
  if (!exportHoldSecondsInputNode) {
    return;
  }

  const outputFps = DEFAULT_EXPORT_OUTPUT_FPS;
  exportHoldSecondsInputNode.min = formatSecondsValue(MIN_EXPORT_HOLD_SECONDS);
  exportHoldSecondsInputNode.max = String(MAX_EXPORT_HOLD_SECONDS);

  const frameCount = getExportFrameCountForProfile();
  if (frameCount <= 0 || !Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    setNumericInputValue(exportHoldSecondsInputNode, recorderState.exportHoldSeconds || DEFAULT_EXPORT_HOLD_SECONDS);
    return;
  }
  setNumericInputValue(exportHoldSecondsInputNode,
    exportProfileModel.calculateExportTiming(durationSeconds, frameCount, outputFps).sourceHoldSeconds,
  );
}

function updateHoldSecondsForFrameCountChange(previousFrameCount) {
  if (getExportFrameCountForProfile() !== previousFrameCount) {
    updateHoldSecondsInput(recorderState.exportDurationSeconds);
  }
}

function updateIntervalInputs() {
  if (intervalSecondsInputNode) {
    setNumericInputValue(intervalSecondsInputNode, getIntervalTotalSeconds(recorderState.intervalMinutes));
  }
}

function updateIdleCaptureInputs() {
  if (idleCaptureDelaySecondsInputNode) {
    setNumericInputValue(idleCaptureDelaySecondsInputNode, recorderState.idleCaptureDelaySeconds);
  }
  if (idleCaptureMaxWaitSecondsInputNode) {
    setNumericInputValue(idleCaptureMaxWaitSecondsInputNode, recorderState.idleCaptureMaxWaitSeconds);
  }
}

function updatePanelSettingsInputs() {
  updateIntervalInputs();
  updateIdleCaptureInputs();
  updateExportDurationInputs(recorderState.exportDurationSeconds);
  updateHoldSecondsInput(recorderState.exportDurationSeconds);
  updateFrameQualityPresetInput();
  updateCaptureResolutionPresetInput();
}

function clearScheduledCapture() {
  if (captureTimerId !== null) {
    clearTimeout(captureTimerId);
    captureTimerId = null;
  }
  clearIdleCaptureDeadline();
  idleCaptureWaiting = false;
}

function clearDocumentCloseRecheck() {
  documentCloseRecheckGeneration += 1;
  if (documentCloseRecheckTimerId !== null) {
    clearTimeout(documentCloseRecheckTimerId);
    documentCloseRecheckTimerId = null;
  }
}

function clearIdleCaptureDeadline() {
  if (idleCaptureDeadlineTimerId !== null) {
    clearTimeout(idleCaptureDeadlineTimerId);
    idleCaptureDeadlineTimerId = null;
  }
}

function startRecorderHistoryPoll() {
  if (recorderHistoryPollId !== null) {
    return;
  }

  recorderHistoryPollId = setInterval(() => {
    if (!recordingLoopActive) {
      stopRecorderHistoryPoll();
      return;
    }
    const continuity = inspectActiveRecordingContinuity();
    if (continuity.state === RECORDING_CONTINUITY_STATES.away) {
      suspendRecordingForDocumentSwitch();
      return;
    }
    if (recordingDocumentAway) {
      if (continuity.state === RECORDING_CONTINUITY_STATES.current) {
        resumeRecordingAfterDocumentReturn();
      }
      return;
    }
    if (continuity.state !== RECORDING_CONTINUITY_STATES.current) {
      return;
    }
    detectRecorderDocumentChange("historyStateChanged");
  }, DOCUMENT_HISTORY_POLL_INTERVAL_MS);
}

function stopRecorderHistoryPoll() {
  if (recorderHistoryPollId !== null) {
    clearInterval(recorderHistoryPollId);
    recorderHistoryPollId = null;
  }
}

function scheduleNextCapture() {
  if (disposed) {
    return;
  }
  clearScheduledCapture();
  const delayMs = Math.max(1000, getIntervalTotalSeconds(recorderState.intervalMinutes) * 1000);
  const nextCaptureAt = new Date(Date.now() + delayMs).toISOString();
  setRecorderState({
    state: RECORDER_STATES.recording,
    nextCaptureAt,
    lastError: "",
  });
  captureTimerId = setTimeout(() => {
    runScheduledCapture("定时采样").catch(() => {});
  }, delayMs);
  updateControlState();
}

function refreshRecorderDocumentSignature() {
  if (!recordingLoopActive) {
    recorderDocumentSignature = "";
    return "";
  }

  recorderDocumentSignature = getActiveDocumentHistorySignature();
  return recorderDocumentSignature;
}

function detectRecorderDocumentChange(eventName) {
  if (!recordingLoopActive) {
    recorderDocumentSignature = "";
    return false;
  }

  const currentSignature = getActiveDocumentHistorySignature();
  if (!currentSignature) {
    return false;
  }
  if (!recorderDocumentSignature) {
    recorderDocumentSignature = currentSignature;
    return false;
  }
  if (currentSignature === recorderDocumentSignature) {
    return false;
  }

  recorderDocumentSignature = currentSignature;
  markDocumentDirty(eventName || "historyStateChanged", { force: true });
  return true;
}

function recordPaintingActivity(eventName) {
  const wasActive = paintingTimerState.active;
  paintingTimerState = paintingTimerModel.recordPaintingActivityState(paintingTimerState, Date.now(), eventName);
  paintingTimerActivityPending = true;
  if (!wasActive) {
    schedulePaintingTimerIdleTimeout();
    updatePaintingTimerStatus();
  }
}

function detectPaintingTimerDocumentChange() {
  const previous = paintingTimerDocumentSignature;
  const current = getActiveDocumentHistorySignature();
  paintingTimerDocumentSignature = current;
  // A document switch establishes a new baseline. Only history changes in
  // the same document count when Photoshop sends no canvas notification.
  if (previous === current || !previous.includes(":") || !current.includes(":")) return;
  if (previous.split(":", 1)[0] === current.split(":", 1)[0]) {
    recordPaintingActivity("historyStateChanged");
  }
}

function getActiveDocumentHistorySignature() {
  try {
    const app = photoshop.app;
    const activeDocument = app && app.activeDocument;
    if (!activeDocument) {
      return "";
    }

    const documentId = activeDocument.id !== undefined ? activeDocument.id : "";
    const historyState = activeDocument.activeHistoryState;
    if (!historyState) {
      return String(documentId);
    }

    const historyId = historyState.id !== undefined ? historyState.id : "";
    const historyName = historyState.name || "";
    return `${documentId}:${historyId}:${historyName}`;
  } catch (error) {
    return "";
  }
}

function schedulePaintingTimerIdleTimeout() {
  clearPaintingTimerTimeout();
  if (!paintingTimerState.enabled || !paintingTimerState.active || !paintingTimerState.idleDeadlineAtMs) {
    return;
  }

  const delayMs = Math.max(0, paintingTimerState.idleDeadlineAtMs - Date.now());
  paintingTimerIdleTimeoutId = setTimeout(() => {
    if (disposed || !paintingTimerState.active) return;
    // A burst of strokes extends one deadline without rebuilding a timer for
    // every notification. Wake again only if the latest stroke moved it.
    if (Date.now() < paintingTimerState.idleDeadlineAtMs) {
      schedulePaintingTimerIdleTimeout();
      return;
    }
    finishPaintingTimerActiveSegment(paintingTimerState.idleDeadlineAtMs || Date.now(), PAINTING_TIMER_IDLE_STOP_REASON);
    clearPaintingTimerTimeout();
    updateControlState();
    updatePaintingTimerStatus();
    queuePersistPaintingTimerState();
  }, delayMs);
}

function clearPaintingTimerTimeout() {
  if (paintingTimerIdleTimeoutId !== null) {
    clearTimeout(paintingTimerIdleTimeoutId);
    paintingTimerIdleTimeoutId = null;
  }
}

function startPaintingTimerTick() {
  if (paintingTimerTickId !== null) {
    return;
  }
  paintingTimerTickId = setInterval(() => {
    if (disposed || !paintingTimerState.enabled) return;
    detectPaintingTimerDocumentChange();
    updatePaintingTimerStatus();
    if (paintingTimerActivityPending) queuePersistPaintingTimerState();
  }, 1000);
}

function stopPaintingTimerTick() {
  if (paintingTimerTickId !== null) {
    clearInterval(paintingTimerTickId);
    paintingTimerTickId = null;
  }
}

function finishPaintingTimerActiveSegment(stopAtMs, reason) {
  setPaintingTimerState(paintingTimerModel.finishActiveSegment(paintingTimerState, stopAtMs, reason || ""));
}

function getPaintingTimerElapsedSeconds() {
  return paintingTimerModel.getElapsedSeconds(paintingTimerState, Date.now());
}

function updatePaintingTimerInputs() {
  if (paintingTimerSecondsInputNode) {
    setNumericInputValue(paintingTimerSecondsInputNode, paintingTimerState.idleTimeoutSeconds);
  }
}

function updatePaintingTimerStatus() {
  if (paintingTimerDisplayButtonNode) {
    panelView.renderPaintingTimerStatusLabel(paintingTimerDisplayButtonNode, getPaintingTimerButtonViewState());
  }
}

async function restorePanelSettings() {
  const file = await getPluginDataFile(PANEL_SETTINGS_FILENAME, false);
  if (disposed || isRecorderBusy() || recordingLoopActive) {
    return null;
  }
  if (!file) {
    updatePanelSettingsInputs();
    return null;
  }

  const text = await file.read();
  if (disposed || isRecorderBusy() || recordingLoopActive) {
    return null;
  }
  if (!text || !text.trim()) {
    updatePanelSettingsInputs();
    return null;
  }

  const settings = settingsModel.parsePersistedPanelSettings(text);
  setRecorderState({
    ...settings,
    lastError: "",
  });
  updatePanelSettingsInputs();
  updateControlState();
  queuePersistPanelSettings();
  return settings;
}

function queuePersistPanelSettings() {
  const snapshot = settingsModel.createPersistedPanelSettings(recorderState);
  panelSettingsPersistPromise = panelSettingsPersistPromise
    .catch(() => {})
    .then(() => writePersistedPanelSettings(snapshot))
    .catch((error) => {
      setRecorderState({ lastError: `设置保存失败：${formatError(error)}` });
      showExportNotice("设置保存失败", [formatError(error)], "error");
    });
}

async function writePersistedPanelSettings(snapshot) {
  const file = await getPluginDataFile(PANEL_SETTINGS_FILENAME, true);
  await file.write(JSON.stringify(snapshot, null, 2));
}

async function restorePaintingTimerState() {
  const initialState = paintingTimerState;
  const file = await getPluginDataFile(PAINTING_TIMER_STATE_FILENAME, false);
  if (disposed || paintingTimerState !== initialState) return null;
  if (!file) {
    updatePaintingTimerStatus();
    return null;
  }

  const text = await file.read();
  if (disposed || paintingTimerState !== initialState) return null;
  if (!text || !text.trim()) {
    updatePaintingTimerStatus();
    return null;
  }

  const persistedState = paintingTimerModel.parsePersistedPaintingTimerState(text);
  if (persistedState.enabled) {
    await ensureDocumentChangeListener();
    if (disposed || paintingTimerState !== initialState) return null;
  }
  paintingTimerState = paintingTimerModel.settleRestoredState(persistedState, Date.now());
  updatePaintingTimerInputs();
  if (paintingTimerState.enabled) {
    paintingTimerDocumentSignature = getActiveDocumentHistorySignature();
    if (paintingTimerState.active) {
      schedulePaintingTimerIdleTimeout();
    }
    startPaintingTimerTick();
  }
  updateControlState();
  updatePaintingTimerStatus();
  queuePersistPaintingTimerState();
  return paintingTimerState;
}

function queuePersistPaintingTimerState() {
  paintingTimerActivityPending = false;
  pendingPaintingTimerSnapshot = paintingTimerModel.createPersistedPaintingTimerState(paintingTimerState);
  if (!paintingTimerPersistPromise) {
    paintingTimerPersistPromise = writePendingPaintingTimerState();
  }
}

async function writePendingPaintingTimerState() {
  // One write in flight and at most one replacement, even on slow storage.
  try {
    while (pendingPaintingTimerSnapshot) {
      const snapshot = pendingPaintingTimerSnapshot;
      pendingPaintingTimerSnapshot = null;
      try {
        await writePersistedPaintingTimerState(snapshot);
        paintingTimerSaveFailed = false;
      } catch (error) {
        if (!paintingTimerSaveFailed) {
          console.log("[OK-Record] painting timer save failed:", error);
          showExportNotice("绘画计时保存失败", [formatError(error)], "error");
        }
        paintingTimerSaveFailed = true;
      }
    }
  } finally {
    paintingTimerPersistPromise = null;
  }
}

async function writePersistedPaintingTimerState(snapshot) {
  const file = await getPluginDataFile(PAINTING_TIMER_STATE_FILENAME, true);
  await file.write(JSON.stringify(snapshot, null, 2));
}

async function getPluginDataFile(filename, createIfMissing) {
  const dataFolder = await uxp.storage.localFileSystem.getDataFolder();
  const entries = await dataFolder.getEntries();
  const existingFile = entries.find((entry) => entry.isFile && entry.name === filename);
  if (existingFile) {
    return existingFile;
  }
  if (!createIfMissing) {
    return null;
  }
  return dataFolder.createFile(filename, { overwrite: true });
}

function toFiniteNumber(value, fallbackValue) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallbackValue;
}

function clampNumber(value, fallbackValue, minValue, maxValue) {
  const number = toFiniteNumber(value, fallbackValue);
  return Math.min(maxValue, Math.max(minValue, number));
}

function ensureActiveSessionForCapture(captureMetadata, documentContext) {
  const activeSession = recorderState.activeSession;
  if (recordingContext.isSessionForRecordingContext(activeSession, documentContext)) {
    return activeSession;
  }

  return createActiveSession(captureMetadata, documentContext);
}

function createActiveSession(captureMetadata, documentContext) {
  const now = new Date();
  const session = recordingContext.applyRecordingContextToSession({
    sessionId: RECORDING_TIMELINE_ID,
    createdAt: now.toISOString(),
    frameCount: 0,
    lastCaptureAt: "",
    sessionPath: "",
    framesPath: "",
    manifestPath: "",
    captureGeometry: createCaptureGeometry(captureMetadata),
    frameStorageFormat: "",
    frameExtension: "",
    frameQualityPreset: "",
    jpegQuality: 0,
    exportFrameMetadataConsistent: true,
    aspectRatioConsistent: true,
    aspectRatioGroupsJson: "",
    majorityAspectRatioKey: "",
    majorityAspectRatioFrameCount: 0,
    inconsistentFrameName: "",
    inconsistentMetadataPath: "",
  }, documentContext);
  setRecorderState({ activeSession: session });
  return session;
}

function createCaptureGeometry(metadata) {
  if (!metadata) {
    return null;
  }
  return {
    width: Number(metadata.width),
    height: Number(metadata.height),
    components: Number(metadata.components),
    componentSize: Number(metadata.componentSize),
    pixelFormat: metadata.pixelFormat || "",
    frameStorageFormat: metadata.frameStorageFormat || "",
    frameExtension: metadata.frameExtension || "",
    frameQualityPreset: metadata.frameQualityPreset || "",
    jpegQuality: Number(metadata.jpegQuality) || 0,
  };
}

function buildCaptureRequestId() {
  return `capture_${formatTimestampForId(new Date())}_${Date.now()}`;
}

function formatTimestampForId(date) {
  return date
    .toISOString()
    .replace(/[-:.TZ]/g, "")
    .slice(0, 14);
}

function getExportFolderPath() {
  if (recorderState.exportSourceKind === "timeline" && recorderState.exportSourceOutputDir) {
    return pathPolicy.joinNativePath(
      pathPolicy.joinNativePath(recorderState.exportSourceOutputDir, RECORDINGS_ROOT_DIR_NAME),
      "exports",
    );
  }
  if (recorderState.exportSourceKind === "directory" && recorderState.exportSourceDir) {
    if (!recorderState.exportSourceExportsDir) throw new Error("无法定位所选序列的导出目录，请重新选择序列帧目录。");
    return recorderState.exportSourceExportsDir;
  }
  if (recorderState.exportSourceDir) throw new Error("所选导出源无法使用，请重新选择。");
  if (recorderState.activeSession && recorderState.activeSession.sessionPath) {
    return pathPolicy.joinNativePath(recorderState.activeSession.sessionPath, "exports");
  }
  if (recorderState.lastExportPath) {
    return getNativeDirname(recorderState.lastExportPath);
  }
  throw new Error("没有录制时间线的导出目录");
}

function getNativeDirname(nativePath) {
  const dirname = pathPolicy.getNativeDirname(nativePath);
  if (!dirname) {
    throw new Error(`无法从路径解析导出目录：${nativePath}`);
  }
  return dirname;
}

function getNativeBasename(nativePath) {
  const normalized = String(nativePath || "").replace(/[\\\/]+$/, "");
  const backslashIndex = normalized.lastIndexOf("\\");
  const slashIndex = normalized.lastIndexOf("/");
  const separatorIndex = Math.max(backslashIndex, slashIndex);
  return separatorIndex >= 0 ? normalized.slice(separatorIndex + 1) : normalized;
}

function formatPaintingTimerControlLabel() {
  const elapsedSeconds = getPaintingTimerElapsedSeconds();
  if (paintingTimerState.ended) {
    return `绘画总时长 ${formatDurationClock(elapsedSeconds)}`;
  }
  if (!paintingTimerState.enabled) {
    if (elapsedSeconds <= 0) {
      return `绘画计时 ${formatDurationClock(elapsedSeconds)}`;
    }
    return `已暂停 ${formatDurationClock(elapsedSeconds)}`;
  }
  if (isPaintingTimerIdleStopped() && elapsedSeconds > 0) {
    return `空闲状态 ${formatDurationClock(elapsedSeconds)}`;
  }
  return formatDurationClock(elapsedSeconds);
}

function isPaintingTimerIdleStopped() {
  return !paintingTimerState.active && paintingTimerState.lastStopReason === PAINTING_TIMER_IDLE_STOP_REASON;
}

function formatDurationClock(totalSeconds) {
  const safeSeconds = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / SECONDS_PER_MINUTE);
  const seconds = safeSeconds % SECONDS_PER_MINUTE;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function createCaptureDiagnostics(modalTimings, overrides) {
  const timings = modalTimings || {};
  const values = overrides || {};
  return {
    targetWidth: Math.max(0, Math.round(toFiniteNumber(values.targetWidth, 0))),
    modalMs: roundMilliseconds(values.modalMs),
    getPixelsMs: roundMilliseconds(timings.getPixelsMs),
    getDataMs: roundMilliseconds(timings.getDataMs),
    copyMs: roundMilliseconds(timings.copyMs),
    nativeWriteMs: roundMilliseconds(values.nativeWriteMs),
  };
}

function getFrameQualityPresetById(id) {
  return FRAME_QUALITY_PRESETS.find((preset) => preset.id === id) || null;
}

function getFrameQualityPresetIdForStorage(storageFormat) {
  if (storageFormat === "png") {
    return "lossless";
  }
  if (storageFormat === "jpeg") {
    return "high";
  }
  return "";
}

function createFrameStorageMetadata(preset) {
  if (!preset) {
    throw new Error("压缩质量预设无效");
  }
  return {
    frameStorageFormat: preset.storageFormat,
    frameExtension: preset.frameExtension,
    frameQualityPreset: preset.id,
    jpegQuality: preset.jpegQuality,
  };
}

function formatFrameQualityPreset(presetId) {
  const preset = getFrameQualityPresetById(presetId);
  if (!preset) {
    return presetId || "未知";
  }
  return preset.label;
}

function formatCaptureResolutionPreset(maxWidth) {
  const preset = getCaptureResolutionPresetById(getCaptureResolutionPresetIdForMaxWidth(maxWidth));
  return preset.label;
}

function updateFrameQualityPresetInput() {
  if (!frameQualityPresetSelectNode) {
    return;
  }
  frameQualityPresetSelectNode.value = getFrameQualityPresetById(recorderState.frameQualityPreset) ?
    recorderState.frameQualityPreset :
    DEFAULT_FRAME_QUALITY_PRESET_ID;
}

function getCaptureResolutionPresetById(id) {
  return CAPTURE_RESOLUTION_PRESETS.find((preset) => preset.id === id) || null;
}

function getCaptureResolutionPresetIdForMaxWidth(maxWidth) {
  const width = Math.round(Number(maxWidth));
  const preset = CAPTURE_RESOLUTION_PRESETS.find((entry) =>
    entry.maxWidth === width
  );
  return preset ? preset.id : DEFAULT_CAPTURE_RESOLUTION_PRESET_ID;
}

function updateCaptureResolutionPresetInput() {
  if (!captureResolutionPresetSelectNode) {
    return;
  }
  captureResolutionPresetSelectNode.value = getCaptureResolutionPresetIdForMaxWidth(recorderState.exportMaxWidth);
}

function formatRecorderState(state) {
  switch (state) {
    case RECORDER_STATES.idle:
      return "空闲";
    case RECORDER_STATES.armed:
      return "已准备";
    case RECORDER_STATES.recording:
      return "录制中";
    case RECORDER_STATES.paused:
      return "已暂停";
    case RECORDER_STATES.capturePending:
      return "等待采样";
    case RECORDER_STATES.writing:
      return "写入中";
    case RECORDER_STATES.exporting:
      return "导出中";
    case RECORDER_STATES.error:
      return "错误";
    default:
      return state || "未知";
  }
}

function parseRecoveredFrameMetadata(metadataJson) {
  if (!metadataJson || typeof metadataJson !== "string") {
    throw new Error("Recovered frame metadata is empty");
  }

  const metadata = JSON.parse(metadataJson);
  if (!metadata || metadata.schema !== "ok-record.frame.v1") {
    throw new Error("恢复的帧元数据 schema 非预期");
  }
  return metadata;
}

function handleExportProfileChange() {
  try {
    readExportProfileFromPanel();
    updateCaptureResolutionPresetInput();
  } catch (error) {
    updateExportDurationInputs(recorderState.exportDurationSeconds);
    updateHoldSecondsInput(recorderState.exportDurationSeconds);
    showAlertNotice("导出设置无效，已恢复上次的值", [formatError(error)]);
  }
}

function handleFrameQualityPresetChange() {
  try {
    readFrameQualityPresetFromPanel();
  } catch (error) {
    updateFrameQualityPresetInput();
    showAlertNotice("压缩质量无效", [formatError(error)]);
  }
}

function handleCaptureResolutionPresetChange() {
  try {
    const preset = readCaptureResolutionPresetFromPanel();
    setRecorderState({
      exportMaxWidth: preset.maxWidth,
      lastError: "",
    });
    queuePersistPanelSettings();
    updateCaptureResolutionPresetInput();
  } catch (error) {
    updateCaptureResolutionPresetInput();
    showAlertNotice("分辨率预设无效", [formatError(error)]);
  }
}

function handleIntervalChange() {
  try {
    const intervalMinutes = readIntervalMinutesFromPanel();
    setRecorderState({ intervalMinutes, lastError: "" });
    queuePersistPanelSettings();
  } catch (error) {
    updateIntervalInputs();
    showAlertNotice("采样间隔无效", [formatError(error)]);
  }
}

function handleHoldSecondsChange() {
  try {
    const frameCount = getExportFrameCountForProfile();
    const outputFps = DEFAULT_EXPORT_OUTPUT_FPS;
    if (exportHoldSecondsInputNode) {
      exportHoldSecondsInputNode.min = formatSecondsValue(MIN_EXPORT_HOLD_SECONDS);
      exportHoldSecondsInputNode.max = String(MAX_EXPORT_HOLD_SECONDS);
    }
    const holdSeconds = readBoundedNumber(
      exportHoldSecondsInputNode,
      frameCount > 0 ? recorderState.exportDurationSeconds / frameCount : recorderState.exportHoldSeconds,
      MIN_EXPORT_HOLD_SECONDS,
      MAX_EXPORT_HOLD_SECONDS,
      "每帧停留（秒）",
    );
    if (frameCount <= 0) {
      setRecorderState({
        exportHoldSeconds: holdSeconds,
        exportOutputFps: outputFps,
        lastError: "",
      });
      queuePersistPanelSettings();
      return;
    }

    const durationSeconds = frameCount * holdSeconds;
    if (durationSeconds < MIN_EXPORT_DURATION_SECONDS || durationSeconds > MAX_EXPORT_DURATION_SECONDS) {
      throw new Error(`反推的视频时长必须在 ${formatIntervalSeconds(MIN_EXPORT_DURATION_SECONDS)} 到 ${formatIntervalSeconds(MAX_EXPORT_DURATION_SECONDS)} 之间`);
    }

    updateExportDurationInputs(durationSeconds);
    readExportProfileFromPanel();
  } catch (error) {
    updateExportDurationInputs(recorderState.exportDurationSeconds);
    updateHoldSecondsInput(recorderState.exportDurationSeconds);
    showAlertNotice("导出设置无效，已恢复上次的值", [formatError(error)]);
  }
}

function handleIdleCaptureSettingsChange() {
  try {
    const idleCaptureSettings = readIdleCaptureSettingsFromPanel();
    setRecorderState({
      ...idleCaptureSettings,
      lastError: "",
    });
    queuePersistPanelSettings();
  } catch (error) {
    updateIdleCaptureInputs();
    showAlertNotice("延迟采样设置无效", [formatError(error)]);
  }
}

function handlePaintingTimerTimeoutChange() {
  try {
    const idleTimeoutSeconds = readPaintingTimerTimeoutSecondsFromPanel();
    setPaintingTimerState({
      idleTimeoutSeconds,
      lastError: "",
    });
    if (paintingTimerState.active) {
      const nowMs = Date.now();
      setPaintingTimerState({
        idleDeadlineAtMs: nowMs + (idleTimeoutSeconds * 1000),
        idleDeadlineAt: new Date(nowMs + (idleTimeoutSeconds * 1000)).toISOString(),
      });
      schedulePaintingTimerIdleTimeout();
    }
    updatePaintingTimerStatus();
    queuePersistPaintingTimerState();
  } catch (error) {
    setPaintingTimerState({ lastError: formatError(error) });
    updatePaintingTimerStatus();
    updatePaintingTimerInputs();
    showAlertNotice("绘画计时设置无效", [formatError(error)]);
  }
}

function resetPanelNodeReferences() {
  stopStepCountRefresh();
  exportNoticeNode = null;
  exportNoticeTitleNode = null;
  exportNoticeBodyNode = null;
  exportNoticeCloseButtonNode = null;
  updateBadgeSlotNode = null;
  updateBadgeButtonNode = null;
  updateDialogNode = null;
  updateDialogTitleNode = null;
  updateDialogVersionNode = null;
  updateDialogSummaryNode = null;
  updateDialogGithubButtonNode = null;
  updateDialogNetdiskButtonNode = null;
  updateDialogHintNode = null;
  updateDialogCloseButtonNode = null;
  intervalSecondsInputNode = null;
  idleCaptureDelaySecondsInputNode = null;
  idleCaptureMaxWaitSecondsInputNode = null;
  chooseProjectOutputDirButtonNode = null;
  openFrameOutputDirButtonNode = null;
  openStepOutputDirButtonNode = null;
  clearRecordingTimelineButtonNode = null;
  startRecordingButtonNode = null;
  captureNowButtonNode = null;
  chooseExportSequenceDirButtonNode = null;
  useCurrentRecordingTimelineButtonNode = null;
  exportButtonNode = null;
  openExportFolderButtonNode = null;
  exportProgressNodes = null;
  exportDurationMinutesInputNode = null;
  exportDurationSecondsInputNode = null;
  exportHoldSecondsInputNode = null;
  frameQualityPresetSelectNode = null;
  captureResolutionPresetSelectNode = null;
  paintingTimerSecondsInputNode = null;
  paintingTimerDisplayButtonNode = null;
}

function assignPanelNodeReferences(refs) {
  resetPanelNodeReferences();
  exportNoticeNode = refs.exportNoticeNode || null;
  exportNoticeTitleNode = refs.exportNoticeTitleNode || null;
  exportNoticeBodyNode = refs.exportNoticeBodyNode || null;
  exportNoticeCloseButtonNode = refs.exportNoticeCloseButtonNode || null;
  updateBadgeSlotNode = refs.updateBadgeSlotNode || null;
  updateBadgeButtonNode = refs.updateBadgeButtonNode || null;
  updateDialogNode = refs.updateDialogNode || null;
  updateDialogTitleNode = refs.updateDialogTitleNode || null;
  updateDialogVersionNode = refs.updateDialogVersionNode || null;
  updateDialogSummaryNode = refs.updateDialogSummaryNode || null;
  updateDialogGithubButtonNode = refs.updateDialogGithubButtonNode || null;
  updateDialogNetdiskButtonNode = refs.updateDialogNetdiskButtonNode || null;
  updateDialogHintNode = refs.updateDialogHintNode || null;
  updateDialogCloseButtonNode = refs.updateDialogCloseButtonNode || null;
  intervalSecondsInputNode = refs.intervalSecondsInputNode || null;
  idleCaptureDelaySecondsInputNode = refs.idleCaptureDelaySecondsInputNode || null;
  idleCaptureMaxWaitSecondsInputNode = refs.idleCaptureMaxWaitSecondsInputNode || null;
  chooseProjectOutputDirButtonNode = refs.chooseProjectOutputDirButtonNode || null;
  openFrameOutputDirButtonNode = refs.openFrameOutputDirButtonNode || null;
  openStepOutputDirButtonNode = refs.openStepOutputDirButtonNode || null;
  clearRecordingTimelineButtonNode = refs.clearRecordingTimelineButtonNode || null;
  startRecordingButtonNode = refs.startRecordingButtonNode || null;
  captureNowButtonNode = refs.captureNowButtonNode || null;
  chooseExportSequenceDirButtonNode = refs.chooseExportSequenceDirButtonNode || null;
  useCurrentRecordingTimelineButtonNode = refs.useCurrentRecordingTimelineButtonNode || null;
  exportButtonNode = refs.exportButtonNode || null;
  openExportFolderButtonNode = refs.openExportFolderButtonNode || null;
  exportProgressNodes = refs.exportProgressNodes || null;
  exportDurationMinutesInputNode = refs.exportDurationMinutesInputNode || null;
  exportDurationSecondsInputNode = refs.exportDurationSecondsInputNode || null;
  exportHoldSecondsInputNode = refs.exportHoldSecondsInputNode || null;
  frameQualityPresetSelectNode = refs.frameQualityPresetSelectNode || null;
  captureResolutionPresetSelectNode = refs.captureResolutionPresetSelectNode || null;
  paintingTimerSecondsInputNode = refs.paintingTimerSecondsInputNode || null;
  paintingTimerDisplayButtonNode = refs.paintingTimerDisplayButtonNode || null;
}

function getRecordingButtonViewState() {
  if (recorderState.state === RECORDER_STATES.error && recorderState.lastError) {
    return { indicator: "error", labelText: "录制失败" };
  }
  if (isRecordingPaused() || recordingPauseRequested) {
    return { indicator: "paused", labelText: `暂停录制 ${getRecordingFrameCountText()}` };
  }
  if (recordingDocumentAway) {
    return { indicator: "paused", labelText: `等待原文档 ${getRecordingFrameCountText()}` };
  }
  if (recordingLoopActive || recorderState.state === RECORDER_STATES.recording) {
    return { indicator: "active", labelText: `录制中 ${getRecordingFrameCountText()}` };
  }
  return { indicator: "none", labelText: "开始录制" };
}

function getStepCaptureButtonViewState() {
  const frameCount = Number(recorderState.stepFrameCount) || 0;
  return {
    frameCount,
    active: stepCaptureActive,
  };
}

function getPaintingTimerButtonViewState() {
  let indicator = "none";
  if (paintingTimerState.active) {
    indicator = "active";
  } else if (!paintingTimerState.ended &&
    (paintingTimerState.enabled || getPaintingTimerElapsedSeconds() > 0)) {
    indicator = paintingTimerState.enabled && !isPaintingTimerIdleStopped() ? "waiting" : "idle";
  }
  return {
    indicator,
    labelText: formatPaintingTimerControlLabel(),
  };
}

function getExportButtonViewState() {
  if (recorderState.state === RECORDER_STATES.exporting ||
    recorderState.lastExportStatus === EXPORT_STATUSES.exporting) {
    return {
      labelText: "导出视频（正在导出）",
    };
  }
  if (recorderState.lastExportStatus === EXPORT_STATUSES.success) {
    return {
      labelText: "导出视频（成功）",
    };
  }
  if (recorderState.lastExportStatus === EXPORT_STATUSES.failure) {
    return {
      labelText: "导出视频（失败）",
    };
  }
  return {
    labelText: "导出视频",
  };
}

function getPaintingTimerActionLabel() {
  const hasPaintingTimerValue = paintingTimerState.enabled || getPaintingTimerElapsedSeconds() > 0;
  const timerToggleLabel = paintingTimerState.ended ?
    "重新开始绘画计时" :
    (paintingTimerState.enabled ? "暂停绘画计时" : (hasPaintingTimerValue ? "继续绘画计时" : "开始绘画计时"));
  return `${timerToggleLabel}；Alt+点击结束并显示绘画总时长`;
}

async function toggleRecording() {
  if (preparingRecording || clearingTimeline || (recordingPauseRequested && isRecorderBusy())) {
    return;
  }
  if (isRecordingPaused()) {
    await resumeRecording();
    return;
  }
  if (recordingLoopActive || recorderState.state === RECORDER_STATES.recording) {
    await pauseRecording();
    return;
  }
  await startRecording();
}

async function togglePaintingTimer() {
  if (paintingTimerState.ended) {
    resetPaintingTimer();
  }
  if (paintingTimerState.enabled) {
    stopPaintingTimer();
    return;
  }
  await startPaintingTimer();
}

async function handlePaintingTimerControl(event) {
  if (event && event.type === "click" && event.altKey) {
    endPaintingTimer();
    return;
  }
  await togglePaintingTimer();
}

function renderPanel() {
  const refs = panelView.renderPanel({
    body: document.body,
    styles: PANEL_STYLES,
    state: {
      intervalSeconds: getIntervalTotalSeconds(recorderState.intervalMinutes),
      idleCaptureDelaySeconds: recorderState.idleCaptureDelaySeconds,
      idleCaptureMaxWaitSeconds: recorderState.idleCaptureMaxWaitSeconds,
      paintingTimerIdleTimeoutSeconds: paintingTimerState.idleTimeoutSeconds,
      exportHoldSeconds: recorderState.exportHoldSeconds,
      exportDurationParts: exportProfileModel.getDurationParts(recorderState.exportDurationSeconds),
      frameQualityPresetId: getFrameQualityPresetById(recorderState.frameQualityPreset) ?
        recorderState.frameQualityPreset :
        DEFAULT_FRAME_QUALITY_PRESET_ID,
      captureResolutionPresetId: getCaptureResolutionPresetIdForMaxWidth(recorderState.exportMaxWidth),
      ...getUpdateBadgeViewState(),
    },
    ranges: {
      minIntervalSeconds: MIN_INTERVAL_SECONDS,
      maxIntervalSeconds: MAX_INTERVAL_SECONDS,
      minIdleCaptureDelaySeconds: MIN_IDLE_CAPTURE_DELAY_SECONDS,
      maxIdleCaptureDelaySeconds: MAX_IDLE_CAPTURE_DELAY_SECONDS,
      minIdleCaptureMaxWaitSeconds: MIN_IDLE_CAPTURE_MAX_WAIT_SECONDS,
      maxIdleCaptureMaxWaitSeconds: MAX_IDLE_CAPTURE_MAX_WAIT_SECONDS,
      minPaintingTimerTimeoutSeconds: MIN_PAINTING_TIMER_TIMEOUT_SECONDS,
      maxPaintingTimerTimeoutSeconds: MAX_PAINTING_TIMER_TIMEOUT_SECONDS,
      minExportHoldSeconds: MIN_EXPORT_HOLD_SECONDS,
      maxExportHoldSeconds: MAX_EXPORT_HOLD_SECONDS,
      maxExportDurationSeconds: MAX_EXPORT_DURATION_SECONDS,
      secondsPerMinute: SECONDS_PER_MINUTE,
    },
    presets: {
      frameQualityPresets: FRAME_QUALITY_PRESETS,
      captureResolutionPresets: CAPTURE_RESOLUTION_PRESETS,
    },
    buttonStates: {
      recording: getRecordingButtonViewState(),
      stepCapture: getStepCaptureButtonViewState(),
      paintingTimer: getPaintingTimerButtonViewState(),
      export: getExportButtonViewState(),
    },
    handlers: {
      onIntervalChange: handleIntervalChange,
      onIdleCaptureSettingsChange: handleIdleCaptureSettingsChange,
      onFrameQualityPresetChange: handleFrameQualityPresetChange,
      onCaptureResolutionPresetChange: handleCaptureResolutionPresetChange,
      onHoldSecondsChange: handleHoldSecondsChange,
      onExportProfileChange: handleExportProfileChange,
      onPaintingTimerTimeoutChange: handlePaintingTimerTimeoutChange,
      onChooseProjectOutputDir: () => chooseProjectOutputDir(),
      onOpenFrameOutputDir: () => openOutputFolder("序列帧目录", getRecordingsRootDirNativePath),
      onOpenStepOutputDir: () => openOutputFolder("步骤图目录", getStepOutputDirNativePath),
      onClearRecordingTimeline: () => clearRecordingTimeline(),
      onToggleRecording: toggleRecording,
      onCaptureNow: () => captureNow(),
      onPaintingTimerControl: (event) => handlePaintingTimerControl(event),
      onChooseExportSequenceDir: () => chooseExportSequenceDir(),
      onUseCurrentRecordingTimeline: () => useCurrentRecordingTimeline(),
      onExportSession: () => exportSession(),
      onOpenExportFolder: () => openOutputFolder("导出目录", getExportFolderPath),
      onOpenLocalDocumentation: () => openLocalDocumentation(),
      onHideExportNotice: () => hideExportNotice(),
      onShowUpdateDialog: () => showUpdateDownloadDialog(),
      onHideUpdateDialog: () => hideUpdateDialog(),
      onOpenUpdateGithub: () => openUpdateDownloadPage(),
      onOpenUpdateNetdisk: () => openUpdateNetdiskPage(),
    },
  });
  assignPanelNodeReferences(refs);
  updateHoldSecondsInput(recorderState.exportDurationSeconds);
  updateControlState();
  renderExportProgress();
  if (lastExportNotice) {
    showExportNotice(lastExportNotice.title, lastExportNotice.lines, lastExportNotice.tone, lastExportNotice.retryAction);
  }
}

function showExportNotice(title, lines, tone = "success", retryAction = "") {
  if (disposed) {
    return;
  }
  lastExportNotice = { title, lines, tone, retryAction };
  panelView.showExportNotice({
    exportNoticeNode,
    exportNoticeTitleNode,
    exportNoticeBodyNode,
  }, title, lines, tone);
}

function showBlockingNotice(title, lines, tone = "success", retryAction = "") {
  showExportNotice(title, lines, tone, retryAction);
  showAlertNotice(title, lines);
}

function showAlertNotice(title, lines) {
  if (disposed || typeof alert !== "function") {
    return;
  }

  const detailText = Array.isArray(lines) ?
    lines.filter(Boolean).join("\n") :
    String(lines || "");
  const titleText = String(title || "");
  const message = detailText ? `${titleText}\n\n${detailText}` : titleText;
  alert(message);
}

function hideExportNotice() {
  if (disposed) {
    return;
  }
  lastExportNotice = null;
  panelView.hideExportNotice({
    exportNoticeNode,
    exportNoticeTitleNode,
    exportNoticeBodyNode,
  });
}

function renderExportProgress() {
  if (disposed || !exportProgressNodes) {
    return;
  }
  const progress = recorderState.lastExportProgress;
  panelView.renderExportProgress(exportProgressNodes, {
    active: recorderState.lastExportStatus === EXPORT_STATUSES.exporting,
    completed: recorderState.lastExportStatus === EXPORT_STATUSES.success && Boolean(recorderState.lastExportPath),
    phase: progress ? progress.phase : "preparing",
    progressPercent: progress ? progress.percent : 0,
    elapsedSeconds: progress ? progress.elapsedSeconds : 0,
  });
}

function updateControlState() {
  if (disposed) {
    return;
  }
  const busy = isRecorderBusy() || preparingRecording;
  const paused = isRecordingPaused();
  const activeRecordingSession = isRecordingActiveOrPendingPause();
  const recordingWriteActive = recordingLoopActive ||
    recordingPauseRequested ||
    recorderState.state === RECORDER_STATES.recording;
  // Status-only refreshes must not overwrite an uncommitted numeric edit.
  updatePaintingTimerStatus();
  if (intervalSecondsInputNode) {
    intervalSecondsInputNode.disabled = recordingLoopActive || busy;
  }
  if (idleCaptureDelaySecondsInputNode) {
    idleCaptureDelaySecondsInputNode.disabled = recordingLoopActive || busy;
  }
  if (idleCaptureMaxWaitSecondsInputNode) {
    idleCaptureMaxWaitSecondsInputNode.disabled = recordingLoopActive || busy;
  }
  if (chooseProjectOutputDirButtonNode) {
    chooseProjectOutputDirButtonNode.disabled = recordingLoopActive ||
      recordingPauseRequested ||
      recorderState.state === RECORDER_STATES.recording ||
      busy;
  }
  if (openFrameOutputDirButtonNode) {
    openFrameOutputDirButtonNode.disabled = busy;
  }
  if (openStepOutputDirButtonNode) {
    openStepOutputDirButtonNode.disabled = busy;
  }
  if (clearRecordingTimelineButtonNode) {
    clearRecordingTimelineButtonNode.disabled = busy || recordingDocumentAway || recordingPauseRequested;
  }
  if (startRecordingButtonNode) {
    setButtonClassName(
      startRecordingButtonNode,
      "ok-record-record-status-button",
      activeRecordingSession ? "ok-record-state-active" : "",
    );
    panelView.renderRecordingStatusLabel(startRecordingButtonNode, getRecordingButtonViewState());
    const recordingActionLabel = paused || recordingPauseRequested ?
      "继续录制" :
      (recordingDocumentAway ? "暂停等待中的录制" :
        (activeRecordingSession ? "暂停录制" : "开始录制"));
    startRecordingButtonNode.title = recordingActionLabel;
    startRecordingButtonNode.setAttribute("aria-label", recordingActionLabel);
    setControlDisabled(startRecordingButtonNode, clearingTimeline || preparingRecording || busy && (!activeRecordingSession || (stepCaptureActive && !recordingLoopActive)));
  }
  if (captureNowButtonNode) {
    setButtonClassName(
      captureNowButtonNode,
      "ok-record-step-status-button",
    );
    panelView.renderStepCaptureButtonLabel(captureNowButtonNode, getStepCaptureButtonViewState());
    setControlDisabled(captureNowButtonNode, busy || recordingDocumentAway);
  }
  if (paintingTimerDisplayButtonNode) {
    const timerActionLabel = getPaintingTimerActionLabel();
    setControlDisabled(paintingTimerDisplayButtonNode, false);
    panelView.renderPaintingTimerStatusLabel(paintingTimerDisplayButtonNode, getPaintingTimerButtonViewState());
    paintingTimerDisplayButtonNode.title = timerActionLabel;
    paintingTimerDisplayButtonNode.setAttribute("aria-label", timerActionLabel);
    paintingTimerDisplayButtonNode.setAttribute("aria-pressed", String(paintingTimerState.enabled));
    setButtonClassName(
      paintingTimerDisplayButtonNode,
      "ok-record-timer-status-button",
      "ok-record-timer-status-action",
      paintingTimerState.active ? "ok-record-timer-clock-active" : "",
      paintingTimerState.ended ? "ok-record-timer-clock-ended" : "",
    );
  }
  if (exportDurationMinutesInputNode) {
    exportDurationMinutesInputNode.disabled = busy || recordingWriteActive;
  }
  if (exportDurationSecondsInputNode) {
    exportDurationSecondsInputNode.disabled = busy || recordingWriteActive;
  }
  if (exportHoldSecondsInputNode) {
    exportHoldSecondsInputNode.disabled = busy || recordingWriteActive;
  }
  if (frameQualityPresetSelectNode) {
    frameQualityPresetSelectNode.disabled = busy || activeRecordingSession;
  }
  if (captureResolutionPresetSelectNode) {
    captureResolutionPresetSelectNode.disabled = busy || activeRecordingSession;
  }
  if (chooseExportSequenceDirButtonNode) {
    chooseExportSequenceDirButtonNode.disabled = busy || recordingWriteActive;
  }
  if (useCurrentRecordingTimelineButtonNode) {
    useCurrentRecordingTimelineButtonNode.parentNode.style.display = recorderState.exportSourceDir ? "" : "none";
    useCurrentRecordingTimelineButtonNode.disabled = busy || recordingWriteActive || !recorderState.exportSourceDir;
  }
  if (exportButtonNode) {
    const hasExportSource = recorderState.exportSourceDir ?
      recorderState.exportSourceFrameCount > 0 :
      Boolean(recorderState.activeSession);
    const exportButtonViewState = getExportButtonViewState();
    const exportInProgress = recorderState.state === RECORDER_STATES.exporting;
    setButtonClassName(
      exportButtonNode,
      "ok-record-export-status-button",
      recorderState.state === RECORDER_STATES.exporting ? "ok-record-state-active" : "",
    );
    setControlDisabled(exportButtonNode, busy || recordingWriteActive || !hasExportSource);
    panelView.renderExportStatusLabel(exportButtonNode, exportButtonViewState);
    exportButtonNode.setAttribute("aria-label", exportButtonViewState.labelText);
    exportButtonNode.setAttribute("aria-busy", String(exportInProgress));
  }
  if (openExportFolderButtonNode) {
    openExportFolderButtonNode.disabled = busy || (Boolean(recorderState.exportSourceDir) && !recorderState.exportSourceKind) ||
      (!recorderState.exportSourceDir && !recorderState.activeSession && !recorderState.lastExportPath);
    setButtonClassName(openExportFolderButtonNode);
  }
}
