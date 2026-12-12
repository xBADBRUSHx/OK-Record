const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const repoRoot = path.resolve(__dirname, "..");
const sourcePath = path.join(repoRoot, "uxp", "main.js");
const source = fs.readFileSync(sourcePath, "utf8");
const contract = JSON.parse(fs.readFileSync(path.join(repoRoot, "shared", "recorder-contract.json"), "utf8"));
const { getNumericInputValue } = require("../uxp/panel-dom");

function assertStatusIndicator(button, expected) {
  const icon = button.querySelector(".ok-record-status-icon");
  if (expected === "none") {
    assert.strictEqual(icon, null);
  } else {
    assert(icon && icon.classList.contains(`ok-record-status-icon-${expected}`),
      `expected visible ${expected} status for ${button.textContent}`);
    assert.strictEqual(icon.getAttribute("slot"), "icon");
  }
}

class ClassList {
  constructor(element) {
    this.element = element;
  }

  add(...tokens) {
    const classes = new Set(this._tokens());
    tokens.filter(Boolean).forEach((token) => classes.add(String(token)));
    this.element.className = Array.from(classes).join(" ");
  }

  remove(...tokens) {
    const removeSet = new Set(tokens.map(String));
    this.element.className = this._tokens().filter((token) => !removeSet.has(token)).join(" ");
  }

  toggle(token, force) {
    const hasToken = this.contains(token);
    const shouldHave = force === undefined ? !hasToken : Boolean(force);
    if (shouldHave) {
      this.add(token);
    } else {
      this.remove(token);
    }
    return shouldHave;
  }

  contains(token) {
    return this._tokens().includes(String(token));
  }

  _tokens() {
    return String(this.element.className || "").split(/\s+/).filter(Boolean);
  }
}

class MockElement {
  constructor(tagName) {
    this.tagName = String(tagName || "").toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.attributes = new Map();
    this.style = {};
    this.eventListeners = new Map();
    this.className = "";
    this.textContent = "";
    this.value = "";
    this.disabled = false;
    this.title = "";
    this.type = "";
    this.min = "";
    this.max = "";
    this.step = "";
    this.inputMode = "";
    this.tabIndex = 0;
    this.classList = new ClassList(this);
  }

  get firstChild() {
    return this.children.length > 0 ? this.children[0] : null;
  }

  get textContent() {
    return this.children.length ? this.children.map((child) => child.textContent).join("") : this._textContent;
  }

  set textContent(value) {
    for (const child of this.children) {
      child.parentNode = null;
    }
    this.children = [];
    this._textContent = String(value == null ? "" : value);
  }

  appendChild(child) {
    if (child.parentNode) {
      child.parentNode.removeChild(child);
    }
    this.children.push(child);
    child.parentNode = this;
    return child;
  }

  removeChild(child) {
    const index = this.children.indexOf(child);
    if (index < 0) {
      throw new Error("child is not attached");
    }
    this.children.splice(index, 1);
    child.parentNode = null;
    return child;
  }

  setAttribute(name, value) {
    this.attributes.set(String(name), String(value));
  }

  getAttribute(name) {
    return this.attributes.has(String(name)) ? this.attributes.get(String(name)) : null;
  }

  removeAttribute(name) {
    this.attributes.delete(String(name));
  }

  addEventListener(type, listener) {
    const key = String(type);
    const listeners = this.eventListeners.get(key) || [];
    listeners.push(listener);
    this.eventListeners.set(key, listeners);
  }

  dispatchEvent(event) {
    const listeners = this.eventListeners.get(String(event && event.type)) || [];
    event.target = event.target || this;
    for (const listener of listeners) {
      listener(event);
    }
    return true;
  }

  focus() {}

  select() {}

  uxpShowModal() {
    assert.strictEqual(this.tagName, "DIALOG");
    return new Promise((resolve) => {
      this.resolveModal = resolve;
    });
  }

  close(value) {
    this.returnValue = value;
    if (this.resolveModal) {
      this.resolveModal(value);
    }
  }

  querySelector(selector) {
    return findFirstDescendant(this, selector);
  }

  querySelectorAll(selector) {
    const matches = [];
    collectDescendants(this, selector, matches);
    return matches;
  }
}

class MockDocument {
  constructor() {
    this.body = new MockElement("body");
  }

  createElement(tagName) {
    return new MockElement(tagName);
  }

  querySelector(selector) {
    return this.body.querySelector(selector);
  }

  querySelectorAll(selector) {
    return this.body.querySelectorAll(selector);
  }
}

class MockEvent {
  constructor(type, options = {}) {
    this.type = type;
    this.bubbles = Boolean(options.bubbles);
    this.defaultPrevented = false;
    this.target = null;
    this.key = options.key || "";
    this.altKey = Boolean(options.altKey);
    this.ctrlKey = Boolean(options.ctrlKey);
    this.shiftKey = Boolean(options.shiftKey);
  }

  preventDefault() {
    this.defaultPrevented = true;
  }
}

function findFirstDescendant(root, selector) {
  for (const child of root.children) {
    if (matchesSelector(child, selector)) {
      return child;
    }
    const nested = findFirstDescendant(child, selector);
    if (nested) {
      return nested;
    }
  }
  return null;
}

function collectDescendants(root, selector, matches) {
  for (const child of root.children) {
    if (matchesSelector(child, selector)) {
      matches.push(child);
    }
    collectDescendants(child, selector, matches);
  }
}

function matchesSelector(element, selector) {
  if (!selector) {
    return false;
  }
  if (selector.startsWith(".")) {
    return element.classList.contains(selector.slice(1));
  }
  return element.tagName.toLowerCase() === selector.toLowerCase();
}

async function flushMicrotasks() {
  for (let index = 0; index < 20; index += 1) {
    await Promise.resolve();
  }
}

async function waitForCondition(predicate, message) {
  for (let index = 0; index < 20; index += 1) {
    await flushMicrotasks();
    if (predicate()) {
      return;
    }
  }
  assert(predicate(), message);
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

async function run() {
  const document = new MockDocument();
  global.document = document;
  global.Event = MockEvent;
  const setupCalls = [];
  const timers = [];
  const intervals = [];
  const pixelSourceDocumentIds = [];
  const addonCalls = {
    clearRecording: 0,
    exportSession: 0,
    exportSequence: 0,
    exportProgress: 0,
    cancelExport: 0,
    writeStep: 0,
    scanRecordings: 0,
    scanSequence: 0,
    scanSteps: 0,
    inspections: [],
    recordingScans: [],
    sequenceScans: [],
    sessionExports: [],
    sequenceExports: [],
  };
  const idleListenerCalls = {
    add: 0,
    remove: 0,
    idleTimes: [],
  };
  const openPathCalls = [];
  const openExternalCalls = [];
  const fetchCalls = [];
  const confirmMessages = [];
  const alertMessages = [];
  const actionListeners = [];
  const folderSelections = [];
  const writeFrameOutputDirs = [];
  const openDocumentIds = new Set([1]);
  let writeFrameCount = 0;
  let writeFrameFailure = null;
  let scanOverride = null;
  let inspectionOverride = null;
  let sequenceScanOverride = null;
  let sequenceScanFailure = null;
  const captureFailureRecords = [];
  const panelSettingsWrites = [];
  let failStepWrite = false;
  let failExportSession = false;
  let exportProgress = { schema: "ok-record.export-task-progress.v1", phase: "idle", elapsedSeconds: 0, progressPercent: 0 };
  let exportCompletionGate = null;
  let stepWriteGate = null;
  let openPathFailure = null;
  let openPathResult = "";
  let folderPickerCalls = 0;
  let folderPickerFailure = null;
  let hostModalFailureCount = 0;
  let closeRecordingDocumentAfterNextContinuityCheck = false;
  let switchDocumentDuringPixelRead = null;
  const executeAsModalOptions = [];
  const confirmMock = (message) => {
    confirmMessages.push(String(message || ""));
    return true;
  };
  const alertMock = (message) => {
    alertMessages.push(String(message || ""));
  };
  async function runNextTimer(message) {
    const callback = timers.shift();
    assert(callback, message);
    callback();
    await flushMicrotasks();
  }
  const dataFolder = {
    isFolder: true,
    name: "data",
    nativePath: path.join(repoRoot, "tests", "out", "uxp-panel-smoke"),
    async getEntries() {
      return [];
    },
    async createFile(name) {
      return {
        isFile: true,
        name,
        nativePath: path.join(dataFolder.nativePath, name),
        async read() {
          return "";
        },
        async write(content) {
          if (name === "capture-failure.json") captureFailureRecords.push(JSON.parse(content));
          if (name === "panel-settings.json") panelSettingsWrites.push(JSON.parse(content));
        },
      };
    },
  };
  const uxpMock = {
    entrypoints: {
      setup(config) {
        setupCalls.push(config);
      },
    },
    versions: {
      plugin: "1.0.0",
    },
    host: {
      version: "27.6.0",
    },
    storage: {
      localFileSystem: {
        async getDataFolder() {
          return dataFolder;
        },
        async getPluginFolder() {
          return {
            isFolder: true,
            name: "plugin",
            nativePath: path.join(repoRoot, "uxp"),
          };
        },
        async getFolder() {
          folderPickerCalls += 1;
          if (folderPickerFailure) throw folderPickerFailure;
          return folderSelections.shift() || null;
        },
        getNativePath(entry) {
          return entry && entry.nativePath ? entry.nativePath : "";
        },
      },
    },
    shell: {
      async openPath(targetPath, message) {
        openPathCalls.push({ openPath: targetPath, message });
        if (openPathFailure) throw openPathFailure;
        return openPathResult;
      },
      async openExternal(url, message) {
        openExternalCalls.push({ url, message });
      },
    },
  };
  async function fetchMock(url) {
    fetchCalls.push(String(url || ""));
    return {
      ok: true,
      status: 200,
      async json() {
        return {
          schema: "ok-record.update-manifest.v1",
          version: "1.0.4",
          releasePageUrl: "https://github.com/xBADBRUSHx/OK-Record/releases/tag/v1.0.4",
          downloadUrl: "https://github.com/xBADBRUSHx/OK-Record/releases/download/v1.0.4/OK-Record_with-ffmpeg.ccx",
          netdiskUrl: "https://pan.example.com/ok-record",
          summary: "测试更新提醒",
        };
      },
    };
  }
  const photoshopMock = {
    constants: {
      DocumentMode: { RGB: "RGB" },
      ColorProfileType: { NONE: "none" },
      BitsPerChannelType: { ONE: "one", EIGHT: "eight", SIXTEEN: "sixteen", THIRTYTWO: "thirtytwo" },
    },
    action: {
      async addNotificationListener(events, listener) {
        actionListeners.push({ events, listener });
      },
      async removeNotificationListener() {},
      validateReference(ref) {
        const documentId = Number(ref && ref._id);
        const referenceOpen = Boolean(
          ref &&
          ref._ref === "document" &&
          openDocumentIds.has(documentId)
        );
        if (referenceOpen && closeRecordingDocumentAfterNextContinuityCheck) {
          closeRecordingDocumentAfterNextContinuityCheck = false;
          const closeListener = actionListeners.find((entry) => Array.isArray(entry.events) && entry.events.includes("close"));
          if (closeListener) {
            closeListener.listener("close", {});
          }
          openDocumentIds.delete(documentId);
          if (photoshopMock.app.activeDocument && Number(photoshopMock.app.activeDocument.id) === documentId) {
            photoshopMock.app.activeDocument = null;
          }
        }
        return referenceOpen;
      },
    },
    core: {
      async addNotificationListener() {
        idleListenerCalls.add += 1;
      },
      async removeNotificationListener() {
        idleListenerCalls.remove += 1;
      },
      async setUserIdleTime(seconds) {
        idleListenerCalls.idleTimes.push(Number(seconds));
      },
      async executeAsModal(callback, options = {}) {
        executeAsModalOptions.push(options);
        if (hostModalFailureCount > 0) {
          hostModalFailureCount -= 1;
          const error = new Error("host is in a modal state");
          error.number = 9;
          throw error;
        }
        return callback({}, options.descriptor || {});
      },
    },
    imaging: {
      async getPixels(options) {
        assert.strictEqual(options.colorSpace, "RGB", "automatic and manual capture must request RGB snapshots");
        assert.strictEqual(options.componentSize, -1, "read at source depth to preserve alpha on PS 25.12 layered 16-bit documents");
        pixelSourceDocumentIds.push(Number(options && options.documentID));
        if (switchDocumentDuringPixelRead) {
          const switchDocument = switchDocumentDuringPixelRead;
          switchDocumentDuringPixelRead = null;
          switchDocument();
        }
        return {
          sourceBounds: {
            left: 0,
            top: 0,
            right: 2,
            bottom: 2,
          },
          imageData: {
            width: 2,
            height: 2,
            components: 4,
            componentSize: 8,
            pixelFormat: "RGBA",
            colorSpace: "RGB",
            colorProfile: "sRGB",
            hasAlpha: true,
            async getData() {
              return new Uint8Array(16);
            },
            dispose() {},
          },
        };
      },
    },
    app: {
      documents: [],
      activeDocument: {
        id: 1,
        mode: "RGB",
        bitsPerChannel: "eight",
        colorProfileType: "working",
        path: path.join(repoRoot, "tests", "out", "mock.psd"),
        activeHistoryState: {
          id: 1,
          name: "initial",
        },
      },
    },
  };
  const addonMock = {
    write_frame(metadata, arrayBuffer) {
      if (writeFrameFailure) throw writeFrameFailure;
      writeFrameOutputDirs.push(metadata.outputDir);
      writeFrameCount += 1;
      const sessionId = metadata.sessionId || "Timeline";
      const frameIndex = writeFrameCount;
      const frameName = `frame_${String(frameIndex).padStart(6, "0")}`;
      const recordingRoot = path.join(metadata.outputDir, "延时录制_Recordings");
      return {
        sessionId,
        frameIndex,
        frameName,
        frameCount: frameIndex,
        width: metadata.width,
        height: metadata.height,
        byteLength: arrayBuffer.byteLength,
        sourceByteLength: arrayBuffer.byteLength,
        encodedByteLength: 12,
        frameStorageFormat: metadata.frameStorageFormat || "jpeg",
        frameExtension: metadata.frameExtension || ".jpg",
        frameQualityPreset: metadata.frameQualityPreset || "default",
        jpegQuality: Number(metadata.jpegQuality) || 80,
        lastCaptureAt: metadata.capturedAt,
        sessionPath: recordingRoot,
        framesPath: path.join(recordingRoot, "frames"),
        framePath: path.join(recordingRoot, "frames", `${frameName}.jpg`),
        metadataPath: path.join(recordingRoot, "frames", `${frameName}.json`),
        manifestPath: path.join(recordingRoot, "manifest.json"),
        exportFrameMetadataConsistent: true,
        aspectRatioConsistent: true,
        aspectRatioGroupsJson: "[{\"ratio\":\"1:1\",\"frameCount\":1,\"maxWidth\":2,\"maxHeight\":2}]",
        majorityAspectRatioKey: "1:1",
        majorityAspectRatioFrameCount: 1,
      };
    },
    write_step_frame(metadata, arrayBuffer) {
      addonCalls.writeStep += 1;
      if (failStepWrite) {
        throw new Error("forced step write failure");
      }
      const result = {
        frameIndex: 1,
        frameName: "step_001",
        frameCount: 1,
        width: metadata.width,
        height: metadata.height,
        byteLength: arrayBuffer.byteLength,
        sourceByteLength: arrayBuffer.byteLength,
        encodedByteLength: 12,
        capturedAt: metadata.capturedAt,
        framePath: path.join(metadata.outputDir, "step_001.png"),
      };
      return stepWriteGate ? stepWriteGate.promise.then(() => result) : result;
    },
    scan_recordings(request) {
      addonCalls.scanRecordings += 1;
      addonCalls.recordingScans.push(request);
      if (scanOverride) return { schema: contract.scan.schema, ...scanOverride };
      return {
        schema: contract.scan.schema,
        restored: false,
        sessions: [],
        invalidSessions: [],
        hasInvalidSessions: false,
        invalidSessionCount: 0,
      };
    },
    inspect_recording_project(request) {
      addonCalls.inspections.push(request);
      return { schema: "ok-record.project-inspection.v1", kind: "ordinary", outputDir: "", reason: "", ...inspectionOverride };
    },
    scan_sequence(request) {
      addonCalls.scanSequence += 1;
      addonCalls.sequenceScans.push(request);
      if (sequenceScanFailure) throw sequenceScanFailure;
      return {
        schema: contract.scan.sequenceSchema,
        exportsDir: path.join(path.basename(request.framesDir) === "frames" ? path.dirname(request.framesDir) : request.framesDir, "exports"),
        frameCount: 0,
        firstFramePath: "",
        lastFramePath: "",
        ...sequenceScanOverride,
      };
    },
    clear_recording(request) {
      addonCalls.clearRecording += 1;
      return {
        schema: contract.export.clearRecordingSchema,
        frameCount: 0,
        framesPath: path.join(request.outputDir, "延时录制_Recordings", "frames"),
      };
    },
    export_session(request) {
      addonCalls.exportSession += 1;
      addonCalls.sessionExports.push(request);
      if (failExportSession) {
        throw Object.assign(new Error("forced export failure"), {
          recoveredTailFrameCount: 1,
          recoveryDirectory: "test/recovery/export-tail-1",
          recoveryReason: "invalid-tail-sidecar",
        });
      }

      const recordingRoot = path.join(request.outputDir, "延时录制_Recordings");
      const exportsRoot = path.join(recordingRoot, "exports");
      const targetDurationSeconds = Number(request.targetDurationSeconds) || 10;
      const outputFps = Number(request.outputFps) || 30;
      const exportedFrameCount = Math.max(1, Math.min(writeFrameCount, Math.round(targetDurationSeconds * outputFps)));
      const result = {
        schema: contract.export.schema,
        sourceType: "timeline",
        sourcePath: recordingRoot,
        sessionId: request.sessionId || "Timeline",
        frameCount: writeFrameCount,
        sourceFrameCount: writeFrameCount,
        exportedFrameCount,
        skippedFrameCount: Math.max(0, writeFrameCount - exportedFrameCount),
        samplingApplied: exportedFrameCount < writeFrameCount,
        holdSeconds: targetDurationSeconds / exportedFrameCount,
        outputFps,
        outputWidth: 1920,
        outputHeight: 1080,
        outputPath: path.join(exportsRoot, "OK-Record_timelapse_test.mp4"),
        logPath: path.join(exportsRoot, "export.log"),
        progressPath: path.join(exportsRoot, "progress.log"),
        targetDurationSeconds,
        inputFrameStorageFormat: "jpeg",
        inputFrameExtension: ".jpg",
        progressParsed: true,
        progressStatus: "end",
        progressPercent: 100,
      };
      return exportCompletionGate ? exportCompletionGate.promise.then(() => result) : result;
    },
    export_sequence(request) {
      addonCalls.exportSequence += 1;
      addonCalls.sequenceExports.push(request);
      const targetDurationSeconds = Number(request.targetDurationSeconds) || 10;
      const outputFps = Number(request.outputFps) || 30;
      const result = {
        schema: contract.export.schema,
        sourceType: "directory",
        sourcePath: request.framesDir,
        sessionId: "",
        frameCount: 1,
        sourceFrameCount: 1,
        exportedFrameCount: 1,
        skippedFrameCount: 0,
        samplingApplied: false,
        holdSeconds: targetDurationSeconds,
        outputFps,
        outputWidth: 1920,
        outputHeight: 1080,
        outputPath: path.join(path.dirname(request.framesDir), "exports", "OK-Record_timelapse_test.mp4"),
        logPath: path.join(path.dirname(request.framesDir), "exports", "export.log"),
        progressPath: path.join(path.dirname(request.framesDir), "exports", "progress.log"),
        targetDurationSeconds,
        inputFrameStorageFormat: "jpeg",
        inputFrameExtension: ".jpg",
        progressParsed: true,
        progressStatus: "end",
        progressPercent: 100,
      };
      return exportCompletionGate ? exportCompletionGate.promise.then(() => result) : result;
    },
    get_export_progress() {
      addonCalls.exportProgress += 1;
      return exportProgress;
    },
    cancel_export() {
      addonCalls.cancelExport += 1;
      if (exportCompletionGate) {
        exportCompletionGate.reject(new Error("Export cancelled"));
      }
      return true;
    },
  };

  function mockRequire(request) {
    if (request === "uxp") {
      return uxpMock;
    }
    if (request === "photoshop") {
      return photoshopMock;
    }
    if (request === "./recorder-scheduler") {
      return require(path.join(repoRoot, "uxp", "recorder-scheduler.js"));
    }
    if (request === "./domain/export-profile") {
      return require(path.join(repoRoot, "uxp", "domain", "export-profile.js"));
    }
    if (request === "./domain/painting-timer") {
      return require(path.join(repoRoot, "uxp", "domain", "painting-timer.js"));
    }
    if (request === "./domain/path-policy") {
      return require(path.join(repoRoot, "uxp", "domain", "path-policy.js"));
    }
    if (request === "./domain/recording-context") {
      return require(path.join(repoRoot, "uxp", "domain", "recording-context.js"));
    }
    if (request === "./domain/recorder-state") {
      return require(path.join(repoRoot, "uxp", "domain", "recorder-state.js"));
    }
    if (request === "./domain/settings-model") {
      return require(path.join(repoRoot, "uxp", "domain", "settings-model.js"));
    }
    if (request === "./services/canvas-capture") return require("../uxp/services/canvas-capture");
    if (request === "./services/capture-failure-log") {
      return require(path.join(repoRoot, "uxp", "services", "capture-failure-log.js"));
    }
    if (request === "./services/native-bridge") {
      return {
        writeFrame(metadata, arrayBuffer) {
          return addonMock.write_frame(metadata, arrayBuffer);
        },
        writeStepFrame(metadata, arrayBuffer) {
          return addonMock.write_step_frame(metadata, arrayBuffer);
        },
        scanRecordings(payload) {
          const result = addonMock.scan_recordings(payload);
          assert.strictEqual(result.schema, "ok-record.scan-result.v1");
          return result;
        },
        inspectRecordingProject(payload) {
          const result = addonMock.inspect_recording_project(payload);
          assert.strictEqual(result.schema, "ok-record.project-inspection.v1");
          return result;
        },
        scanSteps(payload) {
          addonCalls.scanSteps += 1;
          if (sequenceScanFailure) throw sequenceScanFailure;
          return { schema: contract.scan.stepSchema, frameCount: 0 };
        },
        scanSequence(payload) {
          const result = addonMock.scan_sequence(payload);
          assert.strictEqual(result.schema, "ok-record.sequence-scan-result.v1");
          return result;
        },
        clearRecording(payload, validateTarget) {
          validateTarget();
          const result = addonMock.clear_recording(payload);
          assert.strictEqual(result.schema, "ok-record.clear-recording-result.v1");
          return result;
        },
        async exportSession(payload) {
          const result = await addonMock.export_session(payload);
          assert.strictEqual(result.schema, "ok-record.export-result.v1");
          return result;
        },
        async exportSequence(payload) {
          const result = await addonMock.export_sequence(payload);
          assert.strictEqual(result.schema, "ok-record.export-result.v1");
          return result;
        },
        getExportProgress() {
          return addonMock.get_export_progress();
        },
        cancelExport() {
          return addonMock.cancel_export();
        },
      };
    }
    if (request === "./panel-styles") {
      return require(path.join(repoRoot, "uxp", "panel-styles.js"));
    }
    if (request === "./panel-dom") {
      return require(path.join(repoRoot, "uxp", "panel-dom.js"));
    }
    if (request === "./panel-view") {
      return require(path.join(repoRoot, "uxp", "panel-view.js"));
    }
    if (request === "./status-messages") {
      return require(path.join(repoRoot, "uxp", "status-messages.js"));
    }
    if (request === "ok-record-addon.uxpaddon") {
      return addonMock;
    }
    throw new Error(`Unexpected require: ${request}`);
  }

  const sandbox = {
    require: mockRequire,
    console,
    document,
    Event: MockEvent,
    setTimeout(callback, delay) {
      callback.mockDelay = delay;
      timers.push(callback);
      return timers.length;
    },
    clearTimeout() {},
    setInterval(callback, delay) {
      const interval = { callback, delay, active: true };
      intervals.push(interval);
      return interval;
    },
    clearInterval(interval) {
      interval.active = false;
    },
    confirm: confirmMock,
    alert: alertMock,
    fetch: fetchMock,
  };

  vm.runInNewContext(source, sandbox, { filename: sourcePath });

  assert.strictEqual(setupCalls.length, 1, "UXP main must register entrypoints once");
  const entrypoints = setupCalls[0];
  assert(entrypoints.panels && entrypoints.panels.okRecordPanel, "panel entrypoint must be registered");
  assert.strictEqual(entrypoints.commands, undefined, "Photoshop menu command entrypoints must stay retired");
  assert.strictEqual(entrypoints.panels.okRecordPanel.menuItems.length, 3, "panel flyout menu must expose documentation, download-page, and clear-frame actions");
  assert.strictEqual(entrypoints.panels.okRecordPanel.menuItems[0].id, "openDocumentation", "documentation flyout menu item must use a stable id");
  assert.strictEqual(entrypoints.panels.okRecordPanel.menuItems[0].label, "文档_Documentation", "documentation flyout menu item must use the requested label");
  assert.strictEqual(entrypoints.panels.okRecordPanel.menuItems[1].id, "openUpdateDownloadPage", "download-page flyout menu item must use a stable id");
  assert.strictEqual(entrypoints.panels.okRecordPanel.menuItems[1].label, "下载页_Download Page", "download-page flyout menu item must use the requested label");
  assert.strictEqual(entrypoints.panels.okRecordPanel.menuItems[2].id, "clearRecordingTimeline", "clear-frame flyout menu item must use a stable id");
  assert.strictEqual(entrypoints.panels.okRecordPanel.menuItems[2].label, "清空序列帧_Clear Frames", "clear-frame flyout menu item must use the requested label");
  assert.strictEqual(typeof entrypoints.panels.okRecordPanel.invokeMenu, "function", "panel flyout menu must have an invoke handler");
  entrypoints.panels.okRecordPanel.invokeMenu("openDocumentation");
  await flushMicrotasks();
  assert.strictEqual(openPathCalls.length, 1, "documentation flyout menu must open one path");
  assert(
    openPathCalls[0].openPath.endsWith(path.join("uxp", "docs", "index.html")),
    "documentation flyout menu must open the packaged documentation entry",
  );
  entrypoints.panels.okRecordPanel.invokeMenu("openUpdateDownloadPage");
  await flushMicrotasks();
  assert.strictEqual(openExternalCalls.length, 1, "download-page flyout menu must open one external URL");
  assert.strictEqual(
    openExternalCalls[0].url,
    "https://github.com/xBADBRUSHx/OK-Record/releases/latest",
    "download-page flyout menu must reach the latest release even before the update manifest loads",
  );

  while (timers.length > 0) {
    const callback = timers.shift();
    callback();
    await flushMicrotasks();
  }
  await flushMicrotasks();
  const panel = document.querySelector(".ok-record-panel");
  assert(panel, "auto panel bootstrap must render the root panel");
  const recordingButton = document.querySelector(".ok-record-record-status-button");
  const manualStepButton = document.querySelector(".ok-record-step-status-button");
  const exportButton = document.querySelector(".ok-record-export-status-button");
  const useCurrentTimelineButton = Array.from(document.querySelectorAll("sp-button"))
    .find((button) => button.textContent === "使用当前录制时间线");
  const directoryRows = document.querySelectorAll(".ok-record-directory-row");
  const chooseProjectOutputDirButton = directoryRows[0] && directoryRows[0].querySelector("sp-button");
  const clearRecordingButton = document.querySelector(".ok-record-danger-button");
  const findPanelButton = (label) => {
    const currentPanel = document.querySelector(".ok-record-panel");
    const button = Array.from(currentPanel.querySelectorAll("sp-button")).find((item) => item.textContent === label);
    assert(button, `the panel must render ${label}`);
    return button;
  };
  async function expectButtonAlert(button, title, detail) {
    const before = alertMessages.length;
    button.dispatchEvent(new MockEvent("click"));
    await flushMicrotasks();
    assert.strictEqual(alertMessages.length, before + 1, `${title} must appear exactly once`);
    assert(alertMessages[before].includes(title), `alert must identify ${title}`);
    assert(alertMessages[before].includes(detail), `${title} must describe the cause`);
  }
  assert(recordingButton, "recording status button must render");
  assert(manualStepButton, "manual step button must render");
  assert(exportButton, "export status button must render");
  assert(useCurrentTimelineButton, "a source action must return explicitly to the current recording timeline");
  assert.strictEqual(useCurrentTimelineButton.parentNode.style.display, "none", "current timeline action stays hidden until another export source is selected");
  assert(chooseProjectOutputDirButton, "project save directory button must render");
  assert(clearRecordingButton, "visible clear sequence-frame button must render");
  for (const button of [recordingButton, manualStepButton, exportButton, chooseProjectOutputDirButton, clearRecordingButton]) {
    assert.strictEqual(button.tagName, "SP-BUTTON", "all actions must use built-in UXP buttons");
    assert.strictEqual(button.getAttribute("variant"), button === clearRecordingButton ? "warning" : "secondary");
  }
  const paintingTimerButton = document.querySelector(".ok-record-timer-status-button");
  assert(paintingTimerButton, "painting timer status button must render");
  assert.strictEqual(paintingTimerButton.tagName, "SP-BUTTON", "the painting timer must preserve native Alt-click modifiers");
  assert.strictEqual(paintingTimerButton.getAttribute("variant"), "secondary");
  assert.strictEqual(document.querySelectorAll("sp-button").length, document.querySelectorAll(".ok-record-control-button").length);
  assert.strictEqual(document.querySelectorAll("button").length, 0, "button appearance must use one native widget family");
  const documentationButton = document.querySelector(".ok-record-documentation-button");
  assert.strictEqual(documentationButton, null, "visible local documentation button must not render");
  assert(document.querySelector(".ok-record-export-notice"), "export notice panel must render");
  assert(document.querySelectorAll(".ok-record-group").length >= 3, "panel must render the expected control groups");
  const presetSelects = document.querySelectorAll("select");
  assert.strictEqual(presetSelects.length, 2, "quality and resolution must use native selectors");
  assert.strictEqual(presetSelects[0].value, "default");
  assert.strictEqual(presetSelects[1].value, "1080p");
  for (const select of presetSelects) {
    assert(select.children.every((option) => option.tagName === "OPTION" && option.value),
      "native preset choices must have explicit option values");
  }
  assert(addonCalls.scanRecordings >= 1, "panel show must scan recording sessions through native");
  assert(addonCalls.scanSteps >= 1 && addonCalls.scanSequence === 0, "panel restore must count steps without inspecting image data");
  assert.strictEqual(openPathCalls.length, 1, "only the panel flyout documentation action should open documentation");
  assert.strictEqual(fetchCalls.length, 1, "panel show must fetch the static update manifest once");
  assert.strictEqual(fetchCalls[0], "https://xbadbrushx.github.io/OK-Record/update.json", "panel update check must read the GitHub Pages update manifest");
  assert.strictEqual(document.querySelector(".ok-record-export-notice-title").textContent, "发现新版本 1.0.4", "newer update manifest must show an update notice");
  assert(document.querySelector(".ok-record-export-notice-body").textContent.includes("当前版本：1.0.0"), "update notice must show the installed plugin version");
  assert(document.querySelector(".ok-record-export-notice-body").textContent.includes("网盘：https://pan.example.com/ok-record"), "update notice must include the configured netdisk URL");
  assert(document.querySelector(".ok-record-export-notice-body").textContent.includes("面板菜单：下载页_Download Page"), "update notice must point users to the download-page menu action");
  const updateBadgeSlot = document.querySelector(".ok-record-update-badge-slot");
  const updateBadgeButton = document.querySelector(".ok-record-update-badge");
  assert(updateBadgeSlot.classList.contains("ok-record-update-badge-slot-visible"), "newer update manifest must show the painting-timer-row update badge");
  assert.strictEqual(document.querySelector(".ok-record-timer-control-row").children[1], updateBadgeSlot, "available-update badge must stay in the timer row right slot");
  assert.strictEqual(updateBadgeButton.textContent, "可更新", "update badge must use the requested visible label");
  assert.strictEqual(updateBadgeButton.disabled, false, "visible update badge must be clickable");

  updateBadgeButton.dispatchEvent(new MockEvent("click"));
  await flushMicrotasks();
  const updateDialog = document.querySelector(".ok-record-update-dialog");
  assert(updateDialog.classList.contains("ok-record-update-dialog-visible"), "clicking the update badge must show the download dialog");
  assert.strictEqual(document.querySelector(".ok-record-update-dialog-title").textContent, "发现新版本 1.0.4", "update dialog must show the latest version");
  assert(document.querySelector(".ok-record-update-dialog-version").textContent.includes("当前版本：1.0.0"), "update dialog must show the installed plugin version");
  assert.strictEqual(document.querySelector(".ok-record-update-dialog-summary").textContent, "测试更新提醒", "update dialog must show the update summary");
  const updateLinkButtons = document.querySelectorAll(".ok-record-update-link-button");
  assert.strictEqual(updateLinkButtons.length, 2, "update dialog must offer GitHub and netdisk download entries");
  assert.strictEqual(updateLinkButtons[0].textContent, "GitHub", "first update dialog link must be GitHub");
  assert.strictEqual(updateLinkButtons[1].textContent, "网盘", "second update dialog link must be netdisk");
  assert.strictEqual(updateLinkButtons[1].disabled, false, "netdisk link button must be enabled when update.json provides netdiskUrl");

  updateLinkButtons[0].dispatchEvent(new MockEvent("click"));
  await flushMicrotasks();
  assert.strictEqual(openExternalCalls.length, 2, "GitHub update dialog button must open one external URL");
  assert.strictEqual(openExternalCalls[1].url, "https://github.com/xBADBRUSHx/OK-Record/releases/tag/v1.0.4", "GitHub update dialog button must open the release page");
  assert(!updateDialog.classList.contains("ok-record-update-dialog-visible"), "successful external-link open must hide the update dialog");

  updateBadgeButton.dispatchEvent(new MockEvent("click"));
  await flushMicrotasks();
  updateLinkButtons[1].dispatchEvent(new MockEvent("click"));
  await flushMicrotasks();
  assert.strictEqual(openExternalCalls.length, 3, "netdisk update dialog button must open one external URL");
  assert.strictEqual(openExternalCalls[2].url, "https://pan.example.com/ok-record", "netdisk update dialog button must open the configured netdisk URL");

  const subscriptionGate = deferred();
  const subscribe = photoshopMock.action.addNotificationListener;
  const listenersBefore = actionListeners.length;
  photoshopMock.action.addNotificationListener = async (...args) => {
    await subscriptionGate.promise;
    return subscribe(...args);
  };
  const joinedStarts = [sandbox.ensureDocumentChangeListener(), sandbox.ensureDocumentChangeListener()];
  subscriptionGate.resolve();
  await Promise.all(joinedStarts);
  photoshopMock.action.addNotificationListener = subscribe;
  assert.strictEqual(actionListeners.length, listenersBefore + 1, "timer and recording must share a pending subscription");

  const numberInputs = document.querySelectorAll(".ok-record-number-input");
  assert(numberInputs.length >= 4, "panel must render recording scheduler numeric inputs");
  for (const input of numberInputs) {
    assert.strictEqual(input.tagName, "INPUT", "numeric fields must remain persistent native inputs");
    assert.strictEqual(input.type, "text", "numeric entry must preserve fractional text for domain validation");
    assert.strictEqual(input.getAttribute("inputmode"), "decimal");
  }
  assert.strictEqual(numberInputs[0].value, "2", "default sampling interval must initialize to 2 seconds");
  assert.strictEqual(numberInputs[1].value, "0", "default delayed sampling must initialize to 0 seconds");
  assert.strictEqual(numberInputs[2].value, "5", "default idle max wait must initialize to 5 seconds");
  assert.strictEqual(numberInputs[3].value, "10", "default painting timer idle pause must initialize to 10 seconds");
  assert.strictEqual(numberInputs[4].value, "0.1", "default per-frame hold must initialize to 0.1 seconds");
  const initialTimerState = sandbox.createInitialPaintingTimerState();
  for (const [patch, indicator] of [
    [{}, "none"],
    [{ enabled: true }, "waiting"],
    [{ enabled: true, active: true, accumulatedSeconds: 2, activeStartedAtMs: Date.now() }, "active"],
    [{ enabled: true, accumulatedSeconds: 2, lastStopReason: require("../uxp/domain/painting-timer").IDLE_STOP_REASON }, "idle"],
    [{ accumulatedSeconds: 2 }, "idle"],
    [{ ended: true, accumulatedSeconds: 2 }, "none"],
  ]) {
    sandbox.setPaintingTimerState({ ...initialTimerState, ...patch });
    sandbox.updateControlState();
    assertStatusIndicator(paintingTimerButton, indicator);
  }
  assert.strictEqual(paintingTimerButton.textContent, "绘画总时长 00:00:02");
  assert(paintingTimerButton.classList.contains("ok-record-timer-clock-ended"));
  sandbox.setPaintingTimerState({ ...initialTimerState, enabled: true, accumulatedSeconds: 2 });
  sandbox.updateControlState();
  paintingTimerButton.dispatchEvent(new MockEvent("keydown", { key: "Alt", altKey: true }));
  assert.strictEqual(paintingTimerButton.getAttribute("aria-pressed"), "true", "Alt alone must leave the timer enabled");
  paintingTimerButton.dispatchEvent(new MockEvent("click"));
  assert.strictEqual(paintingTimerButton.textContent, "已暂停 00:00:02", "a plain click must pause");
  paintingTimerButton.dispatchEvent(new MockEvent("click", { altKey: true }));
  assert.strictEqual(paintingTimerButton.textContent, "绘画总时长 00:00:02", "Alt-click must end the paused session");
  paintingTimerButton.dispatchEvent(new MockEvent("click"));
  await waitForCondition(() => paintingTimerButton.getAttribute("aria-pressed") === "true", "a plain click after ending must start a new session");
  assert.strictEqual(paintingTimerButton.textContent, "00:00:00", "a new session must start from zero");
  sandbox.resetPaintingTimer();
  numberInputs[0].value = "0";
  numberInputs[0].dispatchEvent(new MockEvent("change"));
  assert.strictEqual(numberInputs[0].value, "1", "zero sampling interval must clamp back to the 1 second minimum");
  numberInputs[1].value = "0.1";

  const savedDocumentPath = photoshopMock.app.activeDocument.path;
  photoshopMock.app.activeDocument.path = "";
  recordingButton.dispatchEvent(new MockEvent("click"));
  await flushMicrotasks();
  assert.strictEqual(writeFrameCount, 0, "unsaved Photoshop documents must not start recording");
  assert.strictEqual(recordingButton.textContent, "录制失败", "unsaved recording failure must update the recording button label");
  assertStatusIndicator(recordingButton, "error");
  assert.strictEqual(document.querySelector(".ok-record-export-notice-title").textContent, "开始录制失败", "unsaved recording must show a failure notice title");
  assert(
    document.querySelector(".ok-record-export-notice-body").textContent.includes("请先保存 Photoshop 文档为本地 PSD/PSB 文件"),
    "unsaved recording failure notice must tell users to save the PSD/PSB first",
  );
  assert(alertMessages[0].includes("开始录制失败"), "unsaved recording failure must show a blocking alert title");
  assert(alertMessages[0].includes("请先保存 Photoshop 文档为本地 PSD/PSB 文件"), "unsaved recording failure alert must include the saved-document guidance");
  photoshopMock.app.activeDocument.path = savedDocumentPath;

  const savedProjectDocument = photoshopMock.app.activeDocument;
  const pickerCallsBeforeInvalidDocuments = folderPickerCalls;
  const writesBeforeFolderErrors = panelSettingsWrites.length;
  const outputDirBeforeFolderErrors = sandbox.createCurrentRecordingContext().outputDir;
  for (const invalidDocument of [
    null,
    { ...savedProjectDocument, path: "" },
    { ...savedProjectDocument, path: path.join(repoRoot, "tests", "out", "reference.png") },
    { ...savedProjectDocument, cloudDocument: true },
  ]) {
    photoshopMock.app.activeDocument = invalidDocument;
    await expectButtonAlert(chooseProjectOutputDirButton, "设置 OK-Record 保存目录失败", "本地 PSD/PSB");
  }
  photoshopMock.app.activeDocument = savedProjectDocument;
  assert.strictEqual(folderPickerCalls, pickerCallsBeforeInvalidDocuments, "invalid documents must be rejected before opening a picker");
  const alertsBeforeCancel = alertMessages.length;
  chooseProjectOutputDirButton.dispatchEvent(new MockEvent("click"));
  await flushMicrotasks();
  assert.strictEqual(folderPickerCalls, pickerCallsBeforeInvalidDocuments + 1, "a valid document must open the folder picker");
  assert.strictEqual(alertMessages.length, alertsBeforeCancel, "canceling the picker must be silent");

  folderPickerFailure = new Error("folder picker unavailable");
  await expectButtonAlert(chooseProjectOutputDirButton, "设置 OK-Record 保存目录失败", "folder picker unavailable");
  folderPickerFailure = null;
  assert.strictEqual(panelSettingsWrites.length, writesBeforeFolderErrors, "canceling or failing to select a folder must not write settings");
  assert.strictEqual(sandbox.createCurrentRecordingContext().outputDir, outputDirBeforeFolderErrors, "folder selection errors must preserve the project binding");

  entrypoints.panels.okRecordPanel.invokeMenu("clearRecordingTimeline");
  await waitForCondition(() => addonCalls.clearRecording === 1, "panel flyout menu must clear sequence frames after confirmation");
  assert.strictEqual(writeFrameCount, 0, "clear menu action must not start recording");
  assert(confirmMessages[0].includes("确定要清空当前序列帧吗"), "clear menu action must require a confirmation dialog");

  clearRecordingButton.dispatchEvent(new MockEvent("click"));
  await waitForCondition(() => addonCalls.clearRecording === 2, "visible clear button must clear sequence frames after confirmation");
  assert.strictEqual(writeFrameCount, 0, "visible clear button must not start recording");
  assert(confirmMessages[1].includes("确定要清空当前序列帧吗"), "visible clear button must require a confirmation dialog");

  const manualProjectOutputDir = path.join(repoRoot, "tests", "out", "manual-project");
  folderSelections.push({
    isFolder: true,
    name: "manual-project",
    nativePath: manualProjectOutputDir,
  });
  chooseProjectOutputDirButton.dispatchEvent(new MockEvent("click"));
  await waitForCondition(() => folderSelections.length === 0, "manual OK-Record project folder picker must be consumed");

  openPathResult = "folder unavailable";
  for (const [label, relativePath] of [
    ["打开序列帧目录", "延时录制_Recordings"],
    ["打开步骤图目录", "步骤图_Steps"],
  ]) {
    const before = openPathCalls.length;
    await expectButtonAlert(findPanelButton(label), `${label}失败`, openPathResult);
    assert.strictEqual(openPathCalls.length, before + 1);
    assert.strictEqual(openPathCalls[before].openPath, path.join(manualProjectOutputDir, relativePath));
  }
  openPathResult = "";

  photoshopMock.app.activeDocument.saved = false;
  recordingButton.dispatchEvent(new MockEvent("click", { altKey: true, ctrlKey: true, shiftKey: true }));
  await waitForCondition(() => writeFrameCount === 1, "Ctrl+Shift+Alt recording click must behave as an ordinary recording click");
  await waitForCondition(
    () => recordingButton.textContent === "录制中 1 帧",
    "initial recording must settle before pause checks",
  );
  assert.strictEqual(writeFrameOutputDirs[0], manualProjectOutputDir, "the current PSD must use the manually selected OK-Record project directory");
  assertStatusIndicator(recordingButton, "active");
  const colorListener = actionListeners.find((entry) => Array.isArray(entry.events) && entry.events.includes("paint"));
  colorListener.listener("set", { _target: [{ _ref: "property", _property: "foregroundColor" }, { _ref: "application" }] });
  colorListener.listener("set", { _target: [{ _ref: "color", _property: "foregroundColor" }], source: "photoshopPicker" });
  await sandbox.runScheduledCapture("color-only regression");
  assert.strictEqual(writeFrameCount, 1, "changing foreground color must not capture an unchanged canvas");
  assert.strictEqual(addonCalls.clearRecording, 2, "Ctrl+Shift+Alt recording click must not clear sequence frames");
  assert.strictEqual(chooseProjectOutputDirButton.disabled, true, "project save directory button must stay disabled while recording");
  assert(presetSelects.every((select) => select.disabled), "native presets must be disabled while the recording timeline is active");
  recordingButton.dispatchEvent(new MockEvent("click"));
  await waitForCondition(
    () => recordingButton.textContent === "暂停录制 1 帧",
    "recording button must settle into paused state",
  );
  assert.strictEqual(chooseProjectOutputDirButton.disabled, false, "project save directory button must be available while recording is paused");
  assertStatusIndicator(recordingButton, "paused");
  assert(presetSelects.every((select) => select.disabled), "paused recording must keep capture presets locked to the current timeline");
  recordingButton.dispatchEvent(new MockEvent("click"));
  await waitForCondition(
    () => recordingButton.textContent === "录制中 1 帧",
    "recording button must settle after resume",
  );
  assert.strictEqual(chooseProjectOutputDirButton.disabled, true, "project save directory button must disable again after resume");
  assertStatusIndicator(recordingButton, "active");
  assert(idleListenerCalls.add >= 1, "recording with idle capture delay must register the idle listener");
  assert(idleListenerCalls.idleTimes.includes(0.1), "recording must configure the requested idle capture delay");

  const idleListenerRemovalsBeforeStepFailure = idleListenerCalls.remove;
  failStepWrite = true;
  manualStepButton.dispatchEvent(new MockEvent("click"));
  await waitForCondition(
    () => captureFailureRecords.length === 1,
    "manual capture failure must save its diagnostic",
  );
  assert.strictEqual(
    idleListenerCalls.remove,
    idleListenerRemovalsBeforeStepFailure,
    "manual step failure must preserve the recording idle listener",
  );
  assert.strictEqual(recordingButton.textContent, "录制中 1 帧", "manual step failure must preserve recording state and label");
  assert(alertMessages.some((message) => message.includes("手动采样失败") && message.includes("forced step write failure")), "manual step failure must show a blocking alert with the error details");
  assert.strictEqual(captureFailureRecords.length, 1, "manual capture failure must update the persistent diagnostic");
  assert.strictEqual(captureFailureRecords[0].operation, "手动采样");
  assert.strictEqual(captureFailureRecords[0].phase, "frameCommit");
  assert.strictEqual(captureFailureRecords[0].stage, "native-write");
  assert.strictEqual(captureFailureRecords[0].targetWidth, 0, "manual steps read full-size pixels");
  assert(alertMessages[alertMessages.length - 1].includes("capture-failure.json"), "manual failure alert must include the diagnostic path");
  failStepWrite = false;
  await sandbox.stopRecording();
  timers.length = 0;
  sandbox.setRecorderState({ state: "Paused" });
  sandbox.updateControlState();
  stepWriteGate = deferred();
  const stepWritesBeforeOverlap = addonCalls.writeStep;
  const pendingStep = sandbox.captureNow();
  await waitForCondition(() => addonCalls.writeStep === stepWritesBeforeOverlap + 1, "a paused step must reach the native write");
  assert.strictEqual(recordingButton.textContent, "暂停录制 1 帧", "step saving must retain the paused recording label");
  assert.strictEqual(manualStepButton.textContent, "正在采样…", "step saving must show its own active label");
  assertStatusIndicator(recordingButton, "paused");
  assertStatusIndicator(manualStepButton, "sampling");
  assert.strictEqual(manualStepButton.disabled, true, "in-flight sampling must remain natively disabled");
  await assert.rejects(sandbox.captureNow(), /忙碌/, "a second step must not clear the in-flight save");
  assert.strictEqual(manualStepButton.textContent, "正在采样…", "overlap rejection must leave the first save active");
  stepWriteGate.resolve();
  await pendingStep;
  assert.strictEqual(document.querySelector(".ok-record-export-notice-title").textContent, "",
    "a successful step retry must dismiss its stale failure");
  stepWriteGate = null;
  assert.strictEqual(recordingButton.textContent, "暂停录制 1 帧", "completed step must preserve paused state");
  assertStatusIndicator(manualStepButton, "success");
  sandbox.setRecorderState({ state: "Idle" });
  sandbox.updateControlState();

  const stepCountPoll = intervals.find(item => item.active && item.callback === sandbox.refreshStepCountIfChanged);
  assert(stepCountPoll, "the visible panel must follow changes to the current step folder");
  const previousStepScans = addonCalls.scanSteps;
  stepCountPoll.callback();
  assert.strictEqual(addonCalls.scanSteps, previousStepScans, "an unchanged folder must not be rescanned");
  const documentBeforeStepSwitch = photoshopMock.app.activeDocument;
  const stepWritesBeforeSwitch = addonCalls.writeStep;
  const switchedBeforeModal = sandbox.captureNow();
  photoshopMock.app.activeDocument = { ...documentBeforeStepSwitch, id: 2, path: path.join(repoRoot, "tests", "out", "other.psd") };
  openDocumentIds.add(2);
  await assert.rejects(switchedBeforeModal, /文档/);
  assert.strictEqual(addonCalls.writeStep, stepWritesBeforeSwitch, "switching documents before modal entry must not write a step");
  stepCountPoll.callback();
  await flushMicrotasks();
  assert.strictEqual(manualStepButton.textContent, "手动采样", "a new PSD must not show the previous step count");
  assert.strictEqual(addonCalls.scanSteps, previousStepScans + 1);
  stepCountPoll.callback();
  assert.strictEqual(addonCalls.scanSteps, previousStepScans + 1, "even empty folders must not be polled on disk");
  photoshopMock.app.activeDocument = documentBeforeStepSwitch;

  switchDocumentDuringPixelRead = () => {
    photoshopMock.app.activeDocument = { ...documentBeforeStepSwitch, id: 2, path: path.join(repoRoot, "tests", "out", "other.psd") };
  };
  await assert.rejects(sandbox.captureNow(), /文档/);
  assert.strictEqual(addonCalls.writeStep, stepWritesBeforeSwitch, "switching documents during pixel read must abort before native commit");
  assert.strictEqual(captureFailureRecords[captureFailureRecords.length - 1].phase, "documentRead");
  assert.strictEqual(captureFailureRecords[captureFailureRecords.length - 1].stage, "document-context");
  photoshopMock.app.activeDocument = documentBeforeStepSwitch;

  photoshopMock.app.activeDocument.path = savedDocumentPath;
  photoshopMock.app.activeDocument.id = 1;
  const recordingDocument = photoshopMock.app.activeDocument;
  recordingButton.dispatchEvent(new MockEvent("click"));
  await waitForCondition(() => writeFrameCount === 2, "recording can restart from an existing saved PSD with unsaved canvas edits");
  await waitForCondition(
    () => recordingButton.textContent === "录制中 2 帧",
    "recording restart must refresh the recording button before close-event checks",
  );
  const documentCloseListener = actionListeners.find((entry) => Array.isArray(entry.events) && entry.events.includes("close"));
  assert(documentCloseListener, "recording must subscribe to Photoshop document close events");
  documentCloseListener.listener("close", {});
  await flushMicrotasks();
  assert.strictEqual(
    recordingButton.textContent,
    "录制中 2 帧",
    "closing an unrelated Photoshop document must not stop the active recording document",
  );
  const unrelatedCloseRecheck = timers.pop();
  assert(unrelatedCloseRecheck, "an unrelated close notification must schedule a document lifecycle recheck");
  unrelatedCloseRecheck();
  await flushMicrotasks();

  photoshopMock.app.activeDocument.path = path.join(repoRoot, "tests", "out", "other.psd");
  photoshopMock.app.activeDocument.id = 2;
  openDocumentIds.add(2);
  documentCloseListener.listener("close", {});
  await flushMicrotasks();
  assert.strictEqual(
    recordingButton.textContent,
    "录制中 2 帧",
    "closing an unrelated Photoshop document while another document is active must not stop the locked recording document",
  );
  recordingDocument.path = savedDocumentPath;
  recordingDocument.id = 1;
  photoshopMock.app.activeDocument = recordingDocument;
  const switchedCloseRecheck = timers.pop();
  assert(switchedCloseRecheck, "a close notification while another document is active must schedule a lifecycle recheck");
  switchedCloseRecheck();
  await flushMicrotasks();

  const alertCountBeforeRecordingDocumentClose = alertMessages.length;
  closeRecordingDocumentAfterNextContinuityCheck = true;
  const scheduledCaptureAfterDocumentClose = timers.shift();
  assert(scheduledCaptureAfterDocumentClose, "the scheduled capture must remain available for the close-during-preflight regression");
  scheduledCaptureAfterDocumentClose();
  await flushMicrotasks();
  const closeAfterPreflightRecheckIndex = timers.map((timer) => timer.mockDelay).lastIndexOf(100);
  assert(closeAfterPreflightRecheckIndex >= 0, "a close reported before the host retires the document must schedule a lifecycle recheck");
  timers.splice(closeAfterPreflightRecheckIndex, 1)[0]();
  await flushMicrotasks();
  await waitForCondition(
    () => recordingButton.textContent === "开始录制",
    "a recording document closed after scheduled-capture preflight must end recording cleanly",
  );
  assert.deepStrictEqual(
    alertMessages.slice(alertCountBeforeRecordingDocumentClose),
    [],
    "closing the recording document after scheduled-capture preflight must not show a capture failure alert",
  );
  while (timers.length > 0) {
    const staleTimer = timers.shift();
    staleTimer();
    await flushMicrotasks();
  }
  assert.strictEqual(writeFrameCount, 2, "stale scheduled capture after document close must not write a new frame");

  numberInputs[1].value = "0";
  numberInputs[1].dispatchEvent(new MockEvent("change"));
  const newSavedDocumentPath = path.join(repoRoot, "tests", "out", "new.psd");
  const newSavedDocumentDefaultOutputDir = path.join(repoRoot, "tests", "out", "OK-Record_new");
  photoshopMock.app.activeDocument = {
    ...recordingDocument,
    path: newSavedDocumentPath,
    id: 3,
  };
  openDocumentIds.add(3);
  recordingButton.dispatchEvent(new MockEvent("click"));
  await waitForCondition(() => writeFrameCount === 3, "a newly saved PSD can start recording after a previous PSD close");
  assert.strictEqual(writeFrameOutputDirs[writeFrameOutputDirs.length - 1], newSavedDocumentDefaultOutputDir, "a newly saved PSD must use its own default OK-Record directory instead of the previous PSD manual directory");

  const documentChangeListener = actionListeners.find((entry) => Array.isArray(entry.events) && entry.events.includes("paint"));
  assert(documentChangeListener, "recording must subscribe to Photoshop document change events");
  documentChangeListener.listener("set", { _target: [{ _ref: "property", _property: "opacity" }, { _ref: "layer" }] });
  await flushMicrotasks();
  await waitForCondition(() => timers.length > 0, "recording restart must schedule a timed capture for host-modal deferral coverage");
  const hostModalScheduledCapture = timers.shift();
  assert(hostModalScheduledCapture, "recording restart must schedule a timed capture for host-modal deferral coverage");
  const alertCountBeforeHostModal = alertMessages.length;
  hostModalFailureCount = 1;
  hostModalScheduledCapture();
  await flushMicrotasks();
  assert.strictEqual(writeFrameCount, 3, "host-modal collision during timed capture must not write a partial frame");
  assert.strictEqual(alertMessages.length, alertCountBeforeHostModal, "host-modal collision during timed capture must not show a blocking failure alert");
  assert(timers.length > 0, "host-modal collision during timed capture must schedule a short retry");
  await runNextTimer("host-modal deferred timed capture must retry after Photoshop leaves modal state");
  await waitForCondition(() => writeFrameCount === 4, "host-modal deferred timed capture must write on retry");
  assert(
    executeAsModalOptions.some((options) => options.timeOut === 1),
    "Photoshop 25.10+ capture modal calls must pass the executeAsModal timeOut option",
  );

  await waitForCondition(() => timers.length > 0, "host-modal retry success must schedule the next timed capture");
  const resumedRecordingDocument = photoshopMock.app.activeDocument;
  photoshopMock.app.activeDocument = {
    ...resumedRecordingDocument,
    path: path.join(repoRoot, "tests", "out", "other.psd"),
    id: 2,
  };
  openDocumentIds.add(2);
  const scheduledCapture = timers.shift();
  assert(scheduledCapture, "recording restart must schedule the next timed capture");
  const alertCountBeforeDocumentSwitch = alertMessages.length;
  scheduledCapture();
  await flushMicrotasks();
  assert.strictEqual(writeFrameCount, 4, "switching Photoshop documents while recording must not write into the locked timeline");
  assert.strictEqual(alertMessages.length, alertCountBeforeDocumentSwitch, "switching to another open document must not show a capture failure alert");
  assert.strictEqual(recordingButton.textContent, "等待原文档 4 帧", "document switch must display the automatic waiting state");
  assertStatusIndicator(recordingButton, "paused");
  assert.strictEqual(manualStepButton.disabled, true, "manual capture must be unavailable while the locked document is away");
  recordingButton.dispatchEvent(new MockEvent("click"));
  await waitForCondition(() => recordingButton.textContent === "暂停录制 4 帧", "manual pause must override automatic document waiting");
  photoshopMock.app.activeDocument = resumedRecordingDocument;
  const pausedPoll = intervals.filter((interval) => interval.delay === 1000).pop();
  pausedPoll.callback();
  await flushMicrotasks();
  assert.strictEqual(recordingButton.textContent, "暂停录制 4 帧", "returning after manual pause must not auto-resume");
  recordingButton.dispatchEvent(new MockEvent("click"));
  await waitForCondition(() => recordingButton.textContent === "录制中 4 帧", "manual resume must restore recording");
  photoshopMock.app.activeDocument = {
    ...resumedRecordingDocument,
    path: path.join(repoRoot, "tests", "out", "other.psd"),
    id: 2,
  };
  const recorderPoll = intervals.filter((interval) => interval.active && interval.delay === 1000).pop();
  assert(recorderPoll, "active recording must poll the locked document identity");
  recorderPoll.callback();
  await flushMicrotasks();
  assert.strictEqual(recordingButton.textContent, "等待原文档 4 帧", "switch detection must stop the sampling timer before it fires");
  timers.length = 0;
  photoshopMock.app.activeDocument = resumedRecordingDocument;
  recorderPoll.callback();
  await flushMicrotasks();
  assert.strictEqual(recordingButton.textContent, "录制中 4 帧", "returning to the locked document must restart recording automatically");
  await runNextTimer("document return must schedule the next timed capture");
  await waitForCondition(() => writeFrameCount === 5, "recording must capture the locked document after return");
  assert.strictEqual(pixelSourceDocumentIds[pixelSourceDocumentIds.length - 1], 3, "recording pixels must be read by the locked Photoshop document id");
  assert.strictEqual(writeFrameOutputDirs[writeFrameOutputDirs.length - 1], newSavedDocumentDefaultOutputDir, "the resumed frame must stay in the locked document project");
  photoshopMock.app.activeDocument = {
    ...resumedRecordingDocument,
    path: path.join(repoRoot, "tests", "out", "other.psd"),
    id: 2,
  };
  recorderPoll.callback();
  await flushMicrotasks();
  documentChangeListener.listener("paint", {});
  timers.length = 0;
  photoshopMock.app.activeDocument = resumedRecordingDocument;
  recorderPoll.callback();
  await flushMicrotasks();
  await runNextTimer("returning after editing another document must still check the original document's dirty state");
  assert.strictEqual(writeFrameCount, 5, "editing another document must not create a duplicate frame in the locked timeline");
  recordingButton.dispatchEvent(new MockEvent("click"));
  await waitForCondition(() => recordingButton.textContent === "暂停录制 5 帧", "recording must pause before export");
  timers.length = 0;
  await waitForCondition(() => exportButton.disabled === false, "export button must re-enable after recording pauses");
  const holdBeforeFractionalEdit = numberInputs[4].value;
  assert.strictEqual(holdBeforeFractionalEdit, "2", "new recording frames must refresh the derived hold time");
  const holdField = numberInputs[4];
  const complaintsBeforeHold = alertMessages.length;
  holdField.dispatchEvent(new MockEvent("focus"));
  holdField.value = "0.1";
  for (const event of ["input", "change", "blur"]) holdField.dispatchEvent(new MockEvent(event));
  assert.strictEqual(holdField.value, "2", "invalid 0.5-second video must restore the true hold time");
  assert.strictEqual(sandbox.readExportDurationSecondsFromPanel(), 10);
  assert.strictEqual(alertMessages.length, complaintsBeforeHold + 1);
  assert(alertMessages[complaintsBeforeHold].includes("时长"));
  const durationBeforeFractionalEdit = sandbox.readExportDurationSecondsFromPanel();
  for (const draft of ["2.", "2.5"]) {
    numberInputs[4].value = draft;
    numberInputs[4].dispatchEvent(new MockEvent("input"));
    const now = Date.now();
    sandbox.setPaintingTimerState({
      ...initialTimerState,
      enabled: true,
      active: true,
      activeStartedAtMs: now - 1000,
      idleDeadlineAtMs: now,
      idleDeadlineAt: new Date(now).toISOString(),
    });
    sandbox.schedulePaintingTimerIdleTimeout();
    const idleTimeout = timers.pop();
    assert(idleTimeout, "an active painting timer must schedule its idle transition");
    idleTimeout();
    assertStatusIndicator(paintingTimerButton, "idle");
    assert.strictEqual(numberInputs[4].disabled, false, "timer idling must keep the paused timeline editable");
    assert.strictEqual(numberInputs[4].value, draft, "timer status updates must preserve uncommitted fractional text");
    assert.strictEqual(sandbox.readExportDurationSecondsFromPanel(), durationBeforeFractionalEdit,
      "a draft hold value must not commit the export duration");
  }
  sandbox.setPaintingTimerState(initialTimerState);
  sandbox.updateControlState();
  assert.strictEqual(numberInputs[4].value, "2.5", "unrelated control refreshes must preserve the pending edit");
  numberInputs[4].dispatchEvent(new MockEvent("change"));
  assert.strictEqual(numberInputs[4].value, "2.5", "native change must validate and preserve the committed fractional hold");
  assert.strictEqual(sandbox.readExportDurationSecondsFromPanel(), 12.5,
    "committing a 2.5-second hold across five frames must update the export duration");
  numberInputs[4].dispatchEvent(new MockEvent("focus"));
  numberInputs[4].value = "0.909";
  numberInputs[4].dispatchEvent(new MockEvent("input"));
  numberInputs[4].dispatchEvent(new MockEvent("change"));
  numberInputs[4].dispatchEvent(new MockEvent("blur"));
  assert.strictEqual(numberInputs[4].value, "0.91", "committed hold display must use at most two decimal places");
  assert.strictEqual(getNumericInputValue(numberInputs[4]), "0.909");
  assert.strictEqual(sandbox.readExportDurationSecondsFromPanel(), 5 * 0.909,
    "the rounded duration display must retain the exact hold-to-duration calculation");
  assert((exportButton.eventListeners.get("click") || []).length > 0, "export button must retain its click listener");
  const alertCountBeforeExportSuccess = alertMessages.length;
  exportButton.dispatchEvent(new MockEvent("click"));
  await runNextTimer("export success must wait for the render-delay timer");
  await waitForCondition(() => addonCalls.exportSession + addonCalls.exportSequence === 1, "export button must call a native exporter");
  const firstExportRequest = addonCalls.sessionExports[0] || addonCalls.sequenceExports[0];
  assert.strictEqual(firstExportRequest.targetDurationSeconds, 5 * 0.909,
    "native export must receive the exact duration without focusing the rounded input");
  assert.strictEqual(alertMessages.length, alertCountBeforeExportSuccess, "export success must use the compact dialog instead of a blocking alert");
  assert(document.querySelector(".ok-record-export-success-dialog"), "export success must show the compact dialog");
  assert.strictEqual(document.querySelector(".ok-record-export-notice-title").textContent, "导出完成");
  assert(document.querySelector(".ok-record-export-notice-body").textContent.includes("输出路径："), "export details must remain copyable in the notice");
  document.querySelector(".ok-record-export-success-ok").dispatchEvent(new MockEvent("click"));
  await flushMicrotasks();

  numberInputs[4].value = holdBeforeFractionalEdit;
  numberInputs[4].dispatchEvent(new MockEvent("change"));
  failExportSession = true;
  exportButton.dispatchEvent(new MockEvent("click"));
  await runNextTimer("export failure must wait for the render-delay timer");
  await waitForCondition(() => addonCalls.exportSession + addonCalls.exportSequence === 2, "export button must call a native exporter again for failure coverage");
  assert(alertMessages[alertMessages.length - 1].includes("导出失败"), "export failure must show a blocking alert title");
  assert(alertMessages[alertMessages.length - 1].includes("forced export failure"), "export failure alert must include the native error details");
  assert(alertMessages[alertMessages.length - 1].includes("test/recovery/export-tail-1"), "export failure after native tail isolation must show the preserved originals path");

  failExportSession = false;
  recordingButton.dispatchEvent(new MockEvent("click"));
  await waitForCondition(() => writeFrameCount === 6, "recording can restart after export failure");
  await waitForCondition(
    () => recordingButton.textContent === "录制中 6 帧",
    "recording after export failure must settle before paused directory selection",
  );
  recordingButton.dispatchEvent(new MockEvent("click"));
  await waitForCondition(
    () => recordingButton.textContent === "暂停录制 6 帧",
    "recording must pause before choosing a new project directory",
  );
  assert.strictEqual(chooseProjectOutputDirButton.disabled, false, "paused recording must allow choosing a new OK-Record project directory");
  folderSelections.push({
    isFolder: true,
    name: "paused-project",
    nativePath: path.join(repoRoot, "tests", "out", "paused-project"),
  });
  chooseProjectOutputDirButton.dispatchEvent(new MockEvent("click"));
  await waitForCondition(() => folderSelections.length === 0, "paused directory selection must consume the folder picker");
  assert.strictEqual(
    recordingButton.textContent,
    "开始录制",
    "choosing a project directory while paused must end the paused recording state",
  );

  timers.length = 0;
  recordingButton.dispatchEvent(new MockEvent("click"));
  await waitForCondition(() => writeFrameCount === 7, "recording must start in the newly selected project");
  await waitForCondition(() => timers.some((timer) => timer.mockDelay === 1000), "recording must schedule capture after the initial frame");
  const lockedDocumentBeforeInFlightSwitch = photoshopMock.app.activeDocument;
  const alertCountBeforeInFlightSwitch = alertMessages.length;
  switchDocumentDuringPixelRead = () => {
    photoshopMock.app.activeDocument = {
      ...lockedDocumentBeforeInFlightSwitch,
      path: path.join(repoRoot, "tests", "out", "other.psd"),
      id: 2,
    };
  };
  documentChangeListener.listener("paint", {});
  const inFlightCaptureTimerIndex = timers.findIndex((timer) => timer.mockDelay === 1000);
  const inFlightCaptureTimer = timers.splice(inFlightCaptureTimerIndex, 1)[0];
  inFlightCaptureTimer();
  await waitForCondition(() => writeFrameCount === 8, "the in-flight locked frame must finish committing");
  await waitForCondition(() => recordingButton.textContent === "等待原文档 8 帧", "a switch during pixel read must suspend the next capture");
  assert.strictEqual(pixelSourceDocumentIds[pixelSourceDocumentIds.length - 1], 3, "in-flight pixel reads must target the locked document id");
  assert.strictEqual(alertMessages.length, alertCountBeforeInFlightSwitch, "a switch during pixel read must not report a recording failure");
  photoshopMock.app.activeDocument = lockedDocumentBeforeInFlightSwitch;
  const inFlightRecorderPoll = intervals.filter((interval) => interval.active && interval.delay === 1000).pop();
  inFlightRecorderPoll.callback();
  await flushMicrotasks();
  assert.strictEqual(recordingButton.textContent, "录制中 8 帧", "the in-flight recording must resume after returning to its document");
  photoshopMock.app.activeDocument = {
    ...lockedDocumentBeforeInFlightSwitch,
    path: path.join(repoRoot, "tests", "out", "other.psd"),
    id: 2,
  };
  inFlightRecorderPoll.callback();
  await flushMicrotasks();
  const alertCountBeforeAwayClose = alertMessages.length;
  openDocumentIds.delete(3);
  documentCloseListener.listener("close", {});
  await waitForCondition(() => recordingButton.textContent === "开始录制", "closing the locked document while another document is active must end recording");
  assert.strictEqual(alertMessages.length, alertCountBeforeAwayClose, "closing the locked document while away must not show a failure alert");

  const selectedProjectRoot = path.join(repoRoot, "tests", "out", "selected-recording");
  const selectedRecordingsRoot = path.join(selectedProjectRoot, "延时录制_Recordings");
  inspectionOverride = { kind: "managed", outputDir: selectedProjectRoot };
  scanOverride = { activeSession: {
    sessionId: "Timeline", frameCount: 3, sessionPath: selectedRecordingsRoot,
    framesPath: path.join(selectedRecordingsRoot, "frames"),
    aspectRatioConsistent: true, exportFrameMetadataConsistent: true,
  } };
  for (const selectedPath of [selectedProjectRoot, selectedRecordingsRoot, path.join(selectedRecordingsRoot, "frames")]) {
    const beforeRecordingScans = addonCalls.scanRecordings;
    const beforeSequenceScans = addonCalls.scanSequence;
    folderSelections.push({ isFolder: true, name: path.basename(selectedPath), nativePath: selectedPath });
    assert.strictEqual(await sandbox.chooseExportSequenceDir(), selectedPath);
    assert.strictEqual(addonCalls.inspections[addonCalls.inspections.length - 1].selectedPath, selectedPath);
    assert.strictEqual(addonCalls.scanRecordings, beforeRecordingScans + 1, "each managed root form must use native timeline recovery");
    assert.strictEqual(addonCalls.recordingScans[addonCalls.recordingScans.length - 1].outputDir, selectedProjectRoot);
    assert.strictEqual(addonCalls.scanSequence, beforeSequenceScans, "a managed project must not bypass metadata through sequence scanning");
  }
  assert.strictEqual(useCurrentTimelineButton.parentNode.style.display, "", "selected external source must expose the current timeline action");
  assert.strictEqual(sandbox.getExportFolderPath(), path.join(selectedRecordingsRoot, "exports"));
  timers.length = 0;
  const selectedTimelineExport = sandbox.exportSession();
  await runNextTimer("managed timeline export must wait for panel paint");
  await selectedTimelineExport;
  assert.strictEqual(addonCalls.sessionExports[addonCalls.sessionExports.length - 1].outputDir, selectedProjectRoot);
  assert.strictEqual(addonCalls.sessionExports[addonCalls.sessionExports.length - 1].sessionId, "Timeline");
  document.querySelector(".ok-record-export-success-ok").dispatchEvent(new MockEvent("click"));
  await flushMicrotasks();

  inspectionOverride = null;
  scanOverride = null;
  const ordinarySequence = path.join(repoRoot, "tests", "out", "ordinary-images");
  sequenceScanOverride = { frameCount: 2, firstFramePath: path.join(ordinarySequence, "frame_1.png"), lastFramePath: path.join(ordinarySequence, "frame_2.png") };
  const beforeOrdinaryRecordingScans = addonCalls.scanRecordings;
  folderSelections.push({ isFolder: true, name: "ordinary-images", nativePath: ordinarySequence });
  await sandbox.chooseExportSequenceDir();
  assert.strictEqual(addonCalls.scanRecordings, beforeOrdinaryRecordingScans, "ordinary images must not enter the timeline recovery path");
  assert.strictEqual(addonCalls.sequenceScans[addonCalls.sequenceScans.length - 1].framesDir, ordinarySequence);
  assert.strictEqual(sandbox.getExportFolderPath(), path.join(ordinarySequence, "exports"));
  timers.length = 0;
  const ordinaryExport = sandbox.exportSession();
  await runNextTimer("ordinary image export must wait for panel paint");
  await ordinaryExport;
  assert.strictEqual(addonCalls.sequenceExports[addonCalls.sequenceExports.length - 1].framesDir, ordinarySequence);
  document.querySelector(".ok-record-export-success-ok").dispatchEvent(new MockEvent("click"));
  await flushMicrotasks();

  inspectionOverride = { kind: "ambiguous", reason: "invalid sidecar" };
  const beforeAmbiguousScans = addonCalls.scanRecordings + addonCalls.scanSequence;
  folderSelections.push({ isFolder: true, name: "damaged-project", nativePath: path.join(repoRoot, "tests", "out", "damaged-project") });
  await expectButtonAlert(findPanelButton("选择序列帧目录"), "选择导出源失败", "元数据无法确认");
  assert.strictEqual(addonCalls.scanRecordings + addonCalls.scanSequence, beforeAmbiguousScans, "ambiguous project data must not be scanned or recovered");
  assert.strictEqual(sandbox.getExportFolderPath(), path.join(ordinarySequence, "exports"), "failed selection must keep the previous valid source");

  inspectionOverride = null;
  sequenceScanOverride = null;
  await sandbox.restoreExportSourceState();
  assert.strictEqual(exportButton.disabled, true, "stale external source must not silently export the current recording");
  assert.strictEqual(useCurrentTimelineButton.parentNode.style.display, "", "stale source must keep the explicit return action available");
  assert(document.querySelector(".ok-record-export-notice-body").textContent.includes("保存的导出源没有可导出的完整帧"));
  assert.throws(sandbox.getExportFolderPath, /无法使用/, "a stale external source has no local output fallback");
  sandbox.useCurrentRecordingTimeline();
  assert.strictEqual(useCurrentTimelineButton.parentNode.style.display, "none");
  assert.strictEqual(exportButton.disabled, false, "explicit return must restore export from the current recording");
  assert.strictEqual(sandbox.getExportFolderPath(), path.join(writeFrameOutputDirs[writeFrameOutputDirs.length - 1], "延时录制_Recordings", "exports"));

  // An unsupported host response must be rejected before getData, not after
  // handing CMYK/HDR data to the native writer. Verify disposal on both paths.
  const originalGetPixels = photoshopMock.imaging.getPixels;
  const profileDocument = { id: 37, mode: "RGB", bitsPerChannel: "eight", colorProfileType: "working", width: 256, height: 192 };
  photoshopMock.app.documents.push(profileDocument);
  const canvasCapture = require("../uxp/services/canvas-capture");
  const targetFor = (width, height, targetWidth = 3840) =>
    canvasCapture.createFrameCapturePixelOptions({ documentID: 37, targetWidth }, { width, height }).targetSize;
  assert.strictEqual(targetFor(2000, 3000), undefined);
  assert.strictEqual(targetFor(3000, 2000), undefined);
  assert.strictEqual(targetFor(4000, 6000).height, 3840);
  assert.strictEqual(targetFor(6000, 4000).width, 3840);
  assert.strictEqual(targetFor(4000, 6000, 0), undefined);

  for (const imageSpec of [
    { colorSpace: { code: "1000", number: 1000 }, pixelFormat: { code: "1000", number: 1000 }, components: 0, componentSize: 8 },
    { colorSpace: "CMYK", pixelFormat: "CMYK", components: 4, componentSize: 8 },
    { colorSpace: "RGB", pixelFormat: "RGB", components: 3, componentSize: 32 },
    { colorSpace: "RGB", pixelFormat: "RGBA", components: 3, componentSize: 8 },
    { colorSpace: "RGB", pixelFormat: "RGB", components: 3, componentSize: 8 },
    { colorSpace: "RGB", pixelFormat: "RGBA", components: 4, componentSize: 8 },
    { colorSpace: "RGB", pixelFormat: "RGBA", components: 4, componentSize: 16 },
    { colorSpace: "RGB", pixelFormat: "RGBA", components: 4, componentSize: 16, manualStep: true },
    { colorSpace: "RGB", pixelFormat: "RGB", components: 3, componentSize: 32, manualStep: true },
  ]) {
    let dataRead = false;
    let disposed = false;
    const source8 = new Uint8Array(4 * imageSpec.components);
    const manualStep = Boolean(imageSpec.manualStep);
    const valid = imageSpec.colorSpace === "RGB" && (imageSpec.componentSize === 8 || (manualStep && imageSpec.componentSize === 16)) &&
      (imageSpec.pixelFormat === "RGB" || imageSpec.components === 4);
    photoshopMock.imaging.getPixels = async (options) => {
      assert.strictEqual(options.documentID, 37, "snapshot conversion must retain the locked source id");
      assert.strictEqual(options.colorSpace, "RGB");
      assert.strictEqual(options.componentSize, -1);
      if (!manualStep) {
        assert.strictEqual(options.targetSize.width, 128, "recording retains the requested scaling");
      } else {
        assert.strictEqual(options.targetSize, undefined, "full-size manual sampling remains unscaled");
      }
      return { sourceBounds: {}, imageData: {
        ...imageSpec, width: 2, height: 2, colorProfile: "test-profile",
        async getData(options) {
          dataRead = true;
          assert.strictEqual(options.fullRange, false, "16-bit normalization must use the documented 0..32768 range");
          return imageSpec.componentSize === 16 ? new Uint16Array(4 * imageSpec.components).fill(16384) : source8;
        },
        dispose() { disposed = true; source8.fill(200); },
      } };
    };
    const capture = canvasCapture.captureCompositeForFrameRead(photoshopMock, {}, { documentID: 37, documentPath: "saved.psd", targetWidth: manualStep ? 0 : 128, manualStep });
    if (valid) {
      const result = await capture;
      assert.strictEqual(result.metadata.colorProfile, "test-profile", "preserve the profile reported by Photoshop");
      assert.strictEqual(result.metadata.sourceDocumentPath, "saved.psd", "the saved RGB document can supply its embedded ICC");
      assert.strictEqual(result.metadata.byteLength, 4 * imageSpec.components);
      assert.strictEqual(result.metadata.componentSize, 8, "native writer always receives 8-bit pixels");
      if (imageSpec.componentSize === 16) {
        assert.strictEqual(new Uint8Array(result.arrayBuffer)[3], 128, "alpha must be quantized along with color, not removed");
      } else {
        assert.strictEqual(new Uint8Array(result.arrayBuffer)[0], 0, "8-bit snapshots must own their bytes before host disposal");
      }
      assert(dataRead, "valid RGB/RGBA data must be read");
    } else {
      await assert.rejects(capture, manualStep ? /8\/16 位 RGB/ : /8 位 RGB/);
      assert.strictEqual(dataRead, false, "invalid image data must not reach the potentially unsafe getData call");
    }
    assert(disposed, "all image data handles must be disposed, including rejected formats");
  }
  for (const [mode, profileType, returnedProfile] of [
    ["RGB", "none", "sRGB IEC61966-2.1"], ["CMYK", "working", "sRGB IEC61966-2.1"],
    ["Grayscale", "working", "sRGB IEC61966-2.1"], ["CMYK", "working", "custom working RGB"],
  ]) {
    Object.assign(profileDocument, { mode, colorProfileType: profileType });
    let reads = 0;
    photoshopMock.imaging.getPixels = async (options) => {
      ++reads;
      assert.strictEqual(options.colorProfile, "sRGB IEC61966-2.1");
      const response = await originalGetPixels(options);
      response.imageData.colorProfile = returnedProfile;
      return response;
    };
    const capture = canvasCapture.captureCompositeForFrameRead(photoshopMock, {}, { documentID: 37, documentPath: "saved.psd" });
    if (returnedProfile === "sRGB IEC61966-2.1") {
      const result = await capture;
      assert.strictEqual(result.metadata.sourceDocumentPath, "", "a converted read uses Photoshop's target profile");
    } else {
      await assert.rejects(capture, /RGB 色彩配置/);
    }
    assert.strictEqual(reads, 1);
  }
  Object.assign(profileDocument, { mode: "RGB", colorProfileType: "working" });
  photoshopMock.imaging.getPixels = originalGetPixels;
  for (const stage of ["getPixels", "getData"]) {
    const failure = Object.assign(new Error("无法使用画笔工具，^0。"), { number: 1000 });
    let disposed = false;
    photoshopMock.imaging.getPixels = async () => {
      if (stage === "getPixels") throw failure;
      return { imageData: { colorSpace: "RGB", colorProfile: "sRGB", pixelFormat: "RGB", components: 3, componentSize: 8,
        async getData() { throw failure; }, dispose() { disposed = true; } } };
    };
    await assert.rejects(canvasCapture.captureCompositeForFrameRead(photoshopMock, {}, { documentID: 37 }), (error) =>
      error === failure && error.okRecordCaptureStage === stage && error.number === 1000);
    assert.strictEqual(disposed, stage === "getData");
  }
  photoshopMock.imaging.getPixels = originalGetPixels;
  const source16 = Uint16Array.from({ length: 65536 }, (_, value) => value);
  const stepPixels = canvasCapture.quantizeStepPixels(source16);
  assert(stepPixels.every((pixel, value) => pixel === Math.min(255, Math.round(value * 255 / 32768))),
    "manual steps must retain the original rounding and clamping for every 16-bit value");
  assert(source16.every((pixel, value) => pixel === value), "quantization must not rewrite the source buffer");

  // Exercise the scheduled owner, not just the read helper: fatal reads and
  // disk failures must stop, preserve the original error, and persist a report.
  photoshopMock.app.activeDocument = recordingDocument;
  openDocumentIds.add(recordingDocument.id);
  for (const stage of ["getPixels", "native-write"]) {
    const failure = Object.assign(new Error(stage === "getPixels" ? "无法使用画笔工具，^0。" : "disk write failure"), { number: stage === "getPixels" ? 1000 : 9 });
    const beforeWrites = writeFrameCount;
    const beforeLogs = captureFailureRecords.length;
    const beforeAlerts = alertMessages.length;
    if (stage === "getPixels") photoshopMock.imaging.getPixels = async () => { throw failure; };
    else writeFrameFailure = failure;
    await assert.rejects(sandbox.startRecording(), (error) => error === failure);
    assert.strictEqual(writeFrameCount, beforeWrites, "failed captures cannot commit a frame");
    assert.strictEqual(captureFailureRecords.length, beforeLogs + 1, "scheduled fatal failures must persist a diagnostic");
    const diagnostic = captureFailureRecords[captureFailureRecords.length - 1];
    assert.strictEqual(diagnostic.stage, stage);
    assert.strictEqual(diagnostic.targetWidth, 1920, "scheduled capture diagnostics must retain the actual panel resolution");
    assert.strictEqual(diagnostic.error.number, failure.number);
    assert(diagnostic.error.message.includes(failure.message));
    assert.strictEqual(alertMessages.length, beforeAlerts + 1, "initial capture failure must have one blocking alert owner");
    assert(alertMessages[alertMessages.length - 1].includes("capture-failure.json"), "the only failure alert must include the diagnostic path");
    assert(document.querySelector(".ok-record-export-notice-body").textContent.includes("capture-failure.json"), "copyable failure details must retain the diagnostic path");
    assert.strictEqual(sandbox.isRecordingActiveOrPendingPause(), false, "fatal failures must stop recording instead of being deferred");
    writeFrameFailure = null;
    photoshopMock.imaging.getPixels = originalGetPixels;
  }

  async function expectDepthRejection(action) {
    const beforeAlerts = alertMessages.length;
    const beforeReads = pixelSourceDocumentIds.length;
    const beforeWrites = writeFrameCount;
    await assert.rejects(action(), /8 位\/通道/);
    assert.strictEqual(pixelSourceDocumentIds.length, beforeReads, "unsupported recording depth must be rejected before getPixels");
    assert.strictEqual(writeFrameCount, beforeWrites, "unsupported depth cannot commit a frame");
    assert.strictEqual(alertMessages.length, beforeAlerts + 1);
    assert(alertMessages[beforeAlerts].includes("8 位/通道"));
    assert(document.querySelector(".ok-record-export-notice-body").textContent.includes("8 位/通道"));
  }
  for (const bitsPerChannel of ["one", "sixteen", "thirtytwo", undefined]) {
    photoshopMock.app.activeDocument = { ...recordingDocument, bitsPerChannel };
    await expectDepthRejection(sandbox.startRecording);
  }
  photoshopMock.app.activeDocument = { ...recordingDocument, bitsPerChannel: "sixteen" };
  const stepsBefore16 = addonCalls.writeStep;
  photoshopMock.imaging.getPixels = async (options) => {
    const response = await originalGetPixels(options);
    response.imageData.componentSize = 16;
    response.imageData.getData = async () => new Uint16Array(16).fill(16384);
    return response;
  };
  await sandbox.captureNow();
  assert.strictEqual(addonCalls.writeStep, stepsBefore16 + 1, "16-bit documents still support manual PNG steps");
  assert.strictEqual(photoshopMock.app.activeDocument.bitsPerChannel, "sixteen");
  assert.strictEqual(document.querySelector(".ok-record-export-notice-title").textContent, "开始录制失败",
    "taking a manual step must not dismiss an unrelated recording failure");
  photoshopMock.imaging.getPixels = originalGetPixels;
  photoshopMock.app.activeDocument = recordingDocument;
  await sandbox.startRecording();
  assert.strictEqual(document.querySelector(".ok-record-export-notice-title").textContent, "",
    "successful recording must dismiss the previous start failure");
  await sandbox.pauseRecording();
  photoshopMock.app.activeDocument = { ...recordingDocument, bitsPerChannel: "sixteen" };
  await expectDepthRejection(sandbox.resumeRecording);
  assert(sandbox.isRecordingPaused(), "refusing a new depth must keep the paused timeline available");
  photoshopMock.app.activeDocument = recordingDocument;
  await sandbox.resumeRecording();
  assert.strictEqual(document.querySelector(".ok-record-export-notice-title").textContent, "",
    "successful resume must dismiss the previous resume failure");
  photoshopMock.app.activeDocument = { ...recordingDocument, bitsPerChannel: "sixteen" };
  await expectDepthRejection(() => sandbox.runScheduledCapture("定时采样", { force: true }));
  assert.strictEqual(sandbox.isRecordingActiveOrPendingPause(), false);
  assert.strictEqual(captureFailureRecords[captureFailureRecords.length - 1].stage, "document-depth");
  photoshopMock.app.activeDocument = recordingDocument;

  photoshopMock.app.activeDocument = { ...recordingDocument, bitsPerChannel: "thirtytwo" };
  const beforeHdrStep = pixelSourceDocumentIds.length;
  await assert.rejects(sandbox.captureNow(), /手动采样仅支持 8 位或 16 位/);
  assert.strictEqual(pixelSourceDocumentIds.length, beforeHdrStep, "skip HDR pixels before manual sampling");
  photoshopMock.app.activeDocument = recordingDocument;

  // A busy first read can be paused before frame 1. No session exists yet.
  await sandbox.stopRecording();
  sandbox.setRecorderState({ activeSession: null, frameCount: 0, frameOutputDir: "", frameOutputDocumentKey: "" });
  const startCount = writeFrameCount;
  hostModalFailureCount = 1;
  await sandbox.startRecording();
  await sandbox.pauseRecording();
  assert(sandbox.isRecordingPaused());
  assert.strictEqual(writeFrameCount, startCount);
  await sandbox.resumeRecording();
  assert.strictEqual(writeFrameCount, startCount + 1, "resume must retry the deferred first capture");
  const otherDoc = { ...recordingDocument, id: 241, path: path.join(repoRoot, "tests", "out", "new-document.psd") };
  openDocumentIds.add(otherDoc.id);
  const activePoll = () => intervals.filter(interval => interval.active && interval.delay === 1000).pop().callback();
  const clearCount = addonCalls.clearRecording;
  const noticesBeforeSwitch = confirmMessages.length;
  photoshopMock.imaging.getPixels = async () => {
    photoshopMock.app.activeDocument = otherDoc;
    activePoll();
    throw new Error("interrupted read during switch");
  };
  await sandbox.runScheduledCapture("test", { force: true });
  assert.strictEqual(sandbox.isRecorderBusy(), false, "read failure must settle while the document is away");
  assert(document.querySelector(".ok-record-danger-button").disabled);
  entrypoints.panels.okRecordPanel.invokeMenu("clearRecordingTimeline");
  await flushMicrotasks();
  assert.strictEqual(confirmMessages.length, noticesBeforeSwitch);
  assert.strictEqual(addonCalls.clearRecording, clearCount, "neither document can be cleared while away");
  photoshopMock.imaging.getPixels = originalGetPixels;
  photoshopMock.app.activeDocument = recordingDocument;
  timers.length = 0;
  activePoll();
  assert(timers.some(timer => timer.mockDelay === 1000), "return must restart a full interval");
  await sandbox.pauseRecording();
  const scansAtPause = addonCalls.scanRecordings;
  entrypoints.panels.okRecordPanel.hide();
  entrypoints.panels.okRecordPanel.show();
  await flushMicrotasks();
  assert(sandbox.isRecordingPaused(), "showing the panel cannot cancel a manual pause");
  assert.strictEqual(addonCalls.scanRecordings, scansAtPause);
  const sameNamePsb = { ...recordingDocument, id: 242, path: recordingDocument.path.replace(/\.psd$/i, ".psb") };
  openDocumentIds.add(sameNamePsb.id);
  photoshopMock.app.activeDocument = sameNamePsb;
  sandbox.confirm = () => false;
  const picksBeforeCollision = folderPickerCalls;
  await sandbox.resumeRecording();
  assert.strictEqual(folderPickerCalls, picksBeforeCollision + 1, "declining a joint timeline opens the separate folder picker");
  assert(sandbox.isRecordingPaused(), "cancelling both choices must preserve the original pause");
  sandbox.confirm = confirmMock;
  timers.length = 0;
  await sandbox.resumeRecording();
  assert(confirmMessages.at(-1).includes("同名 PSD 和 PSB"));
  assert.strictEqual(writeFrameCount, startCount + 1, "a normal resume waits a full interval");
  await sandbox.runScheduledCapture("test", { force: true });
  assert.strictEqual(writeFrameCount, startCount + 2);
  assert.strictEqual(pixelSourceDocumentIds.at(-1), sameNamePsb.id);
  await sandbox.ensureIdleCaptureListener(1);
  const originalRemove = photoshopMock.core.removeNotificationListener;
  const cleanupGate = deferred();
  photoshopMock.core.removeNotificationListener = () => cleanupGate.promise;
  const clear = sandbox.clearRecordingTimeline();
  await flushMicrotasks();
  assert(sandbox.isRecorderBusy(), "clear must lock the timeline while the idle listener stops");
  assert(confirmMessages.at(-1).includes("共用"));
  assert(confirmMessages.at(-1).includes(sameNamePsb.path));
  assert(confirmMessages.at(-1).includes(writeFrameOutputDirs.at(-1)));
  photoshopMock.app.activeDocument = otherDoc;
  cleanupGate.resolve();
  await clear;
  photoshopMock.core.removeNotificationListener = originalRemove;
  assert.strictEqual(addonCalls.clearRecording, clearCount, "switching after confirmation must abort the clear");
  photoshopMock.app.activeDocument = recordingDocument;
  await sandbox.stopRecording();
  const restoreGate = deferred();
  const previousEntries = dataFolder.getEntries;
  dataFolder.getEntries = () => restoreGate.promise;
  entrypoints.panels.okRecordPanel.show();
  const startAfterRestore = sandbox.startRecording();
  photoshopMock.app.activeDocument = otherDoc;
  restoreGate.resolve([]);
  await assert.rejects(startAfterRestore, /文档已切换/);
  assert.strictEqual(writeFrameCount, startCount + 2, "an async restore must not transfer Start to a different document");
  photoshopMock.app.activeDocument = recordingDocument;
  dataFolder.getEntries = previousEntries;
  const readAttempts = pixelSourceDocumentIds.length;
  scanOverride = { restored: true, activeSession: {
    sessionId: "Timeline", frameCount: 2, firstMissingFrameIndex: 2, exportable: false, contiguousFrames: false,
  } };
  await assert.rejects(sandbox.restoreRecorderState(), /缺少第 2 帧/);
  await assert.rejects(sandbox.startRecording(), /缺少第 2 帧/);
  assert.strictEqual(pixelSourceDocumentIds.length, readAttempts, "a gap must block a new read, not just export");
  assert(document.querySelector(".ok-record-export-status-button").disabled);
  assert.strictEqual(addonCalls.clearRecording, clearCount);
  scanOverride = null;
  await sandbox.restoreRecorderState();
  const tiedGroups = JSON.stringify([{ratio: "16:9", frameCount: 2}, {ratio: "9:16", frameCount: 2}]);
  const answers = [false, false, true];
  sandbox.confirm = message => { confirmMessages.push(message); return answers.shift(); };
  const selection = sandbox.chooseExportAspectRatio(false, tiedGroups);
  assert.strictEqual(selection.aspectRatioKey, "9:16");
  assert(confirmMessages.at(-1).includes("9:16") && confirmMessages.at(-1).includes("排除其他比例的 2 帧"));
  sandbox.confirm = () => false;
  assert.strictEqual(sandbox.chooseExportAspectRatio(false, tiedGroups), null);
  sandbox.confirm = confirmMock;
  assert.strictEqual(sandbox.chooseExportAspectRatio(false, tiedGroups).aspectRatioMode, "pad");

  scanOverride = { recoveredTailFrameCount: 1, recoveryDirectory: "test/recovery/tail-1" };
  await sandbox.scanRecordingSessionsForOutputRoot("test");
  assert(document.querySelector(".ok-record-export-notice-body").textContent.includes("test/recovery/tail-1"), "recovery must visibly disclose preserved originals");
  scanOverride = { hasInvalidSessions: true, invalidSessions: [{ error: "middle frame damaged" }] };
  await assert.rejects(sandbox.scanRecordingSessionsForOutputRoot("test"), /middle frame damaged/);
  scanOverride = null;

  entrypoints.panels.okRecordPanel.show();
  await flushMicrotasks();
  assert.strictEqual(document.querySelectorAll(".ok-record-panel").length, 1, "panel show must rerender one root panel");
  assert.strictEqual(fetchCalls.length, 1, "panel show must not refetch after a newer update was already found");

  sandbox.setRecorderState({
    state: "Idle",
    exportSourceDir: path.join(repoRoot, "tests", "out", "ordinary-images"),
    exportSourceKind: "directory",
    exportSourceFrameCount: 2,
    lastExportStatus: "Idle",
  });
  sandbox.updateControlState();
  const scansBeforeLiveExport = addonCalls.scanRecordings + addonCalls.scanSequence;
  exportCompletionGate = deferred();
  exportProgress = { schema: "ok-record.export-task-progress.v1", phase: "preparing", elapsedSeconds: 3, progressPercent: 0 };
  timers.length = 0;
  const exportCallsBeforeLiveExport = addonCalls.exportSession + addonCalls.exportSequence;
  const liveExport = sandbox.exportSession();
  await runNextTimer("live export must wait for panel paint");
  await waitForCondition(() => addonCalls.exportSession + addonCalls.exportSequence === exportCallsBeforeLiveExport + 1, "live export must start native work");
  const exportPoll = intervals.find((interval) => interval.active && interval.delay === 250);
  assert(exportPoll, "progress polling must exist only for the active export");
  exportPoll.callback();
  await flushMicrotasks();
  assert(document.querySelector(".ok-record-export-progress-label").textContent.includes("正在准备"));
  assert(document.querySelector(".ok-record-export-progress-label").textContent.includes("0:03"), "preparation must show native elapsed time");
  assert.strictEqual(document.querySelector(".ok-record-export-progress-track").getAttribute("aria-valuenow"), null, "preparation cannot invent a numeric percentage");

  exportProgress = { schema: "ok-record.export-task-progress.v1", phase: "encoding", elapsedSeconds: 9, progressPercent: 42, progressParsed: true };
  exportPoll.callback();
  await flushMicrotasks();
  assert(document.querySelector(".ok-record-export-progress-label").textContent.includes("42%"), "encoding must show native progress");
  entrypoints.panels.okRecordPanel.hide();
  entrypoints.panels.okRecordPanel.show();
  await flushMicrotasks();
  assert.strictEqual(addonCalls.scanRecordings + addonCalls.scanSequence, scansBeforeLiveExport, "showing an active export must not rescan or restore storage");
  assert(document.querySelector(".ok-record-export-progress-label").textContent.includes("42%"), "showing the panel must restore the active job view");
  entrypoints.panels.okRecordPanel.invokeMenu("clearRecordingTimeline");
  await flushMicrotasks();
  assert.strictEqual(addonCalls.clearRecording, clearCount);
  assert(sandbox.isRecorderBusy() && document.querySelector(".ok-record-record-status-button").disabled,
    "a rejected menu clear must not re-enable recording during export");
  await assert.rejects(sandbox.exportSession(), /导出已在运行/, "duplicate export must not replace the active job");
  assert.strictEqual(document.querySelector(".ok-record-export-progress-track").getAttribute("aria-valuenow"), "42");

  exportProgress = { schema: "ok-record.export-task-progress.v1", phase: "finishing", elapsedSeconds: 12, progressPercent: 99, progressParsed: true };
  exportPoll.callback();
  await flushMicrotasks();
  assert(document.querySelector(".ok-record-export-progress-label").textContent.includes("正在保存视频"));
  assert.strictEqual(document.querySelector(".ok-record-export-progress-track").getAttribute("aria-valuenow"), "99", "published completion is the only 100% state");
  exportCompletionGate.resolve();
  const completedLiveExport = await liveExport;
  exportCompletionGate = null;
  assert.strictEqual(exportPoll.active, false, "export progress polling must stop after publication");
  assert.strictEqual(document.querySelector(".ok-record-export-progress-track").getAttribute("aria-valuenow"), "100");
  assert.strictEqual(document.querySelector(".ok-record-export-notice-title").textContent, "导出完成", "completion details remain visible after panel remount");

  openPathResult = "export folder unavailable";
  await expectButtonAlert(findPanelButton("打开导出目录"), "打开导出目录失败", openPathResult);
  assert.strictEqual(document.querySelector(".ok-record-export-notice-title").textContent, "导出完成", "panel directory errors must keep completion details visible");
  openPathResult = "";

  sandbox.setRecorderState({ exportSourceDir: path.join(repoRoot, "tests", "out", "different-images") });
  openPathFailure = new Error("folder open failed");
  await expectButtonAlert(document.querySelector(".ok-record-export-success-open"), "打开导出目录失败", openPathFailure.message);
  assert.strictEqual(openPathCalls[openPathCalls.length - 1].openPath, path.dirname(completedLiveExport.outputPath), "dialog Open must use the published output path even after source selection changes");
  assert.strictEqual(sandbox.getExportButtonViewState().labelText, "导出视频（成功）", "folder errors must not reclassify the completed export");
  assert.strictEqual(document.querySelector(".ok-record-export-notice-title").textContent, "导出完成", "folder errors must keep the completion details visible");
  openPathFailure = null;
  sandbox.setRecorderState({ exportSourceDir: "", exportSourceKind: "", exportSourceFrameCount: 0 });

  // A successful step scan must not erase a failed recording restore at panel startup.
  const recordingScansBeforeRestore = addonCalls.scanRecordings;
  const stepScansBeforeRestore = addonCalls.scanSteps;
  scanOverride = { hasInvalidSessions: true, invalidSessions: [{ error: "middle frame damaged at frame_000002" }] };
  entrypoints.panels.okRecordPanel.show();
  entrypoints.panels.okRecordPanel.show();
  await waitForCondition(() => addonCalls.scanRecordings > recordingScansBeforeRestore, "panel remount must check the recording timeline");
  await flushMicrotasks();
  assert.strictEqual(addonCalls.scanSteps, stepScansBeforeRestore + 1, "overlapping panel show calls must share one step restore");
  assert.strictEqual(addonCalls.scanRecordings, recordingScansBeforeRestore + 1, "overlapping panel show calls must share one timeline restore");
  const restoredRecordingButton = document.querySelector(".ok-record-record-status-button");
  assert.strictEqual(restoredRecordingButton.textContent, "录制失败", "a later successful step restore must preserve the recording error state");
  assertStatusIndicator(restoredRecordingButton, "error");
  assert.strictEqual(document.querySelector(".ok-record-export-notice-title").textContent, "录制时间线恢复失败");
  assert(document.querySelector(".ok-record-export-notice-body").value.includes("middle frame damaged at frame_000002"), "damaged timeline details must remain copyable after startup restore");
  scanOverride = null;

  const pendingUpdate = deferred();
  sandbox.fetch = () => pendingUpdate.promise;
  const lateUpdate = sandbox.checkForUpdates();
  pendingUpdate.resolve(await fetchMock("late"));
  await lateUpdate;
  assert(document.querySelector(".ok-record-export-notice-body").value.includes("middle frame damaged at frame_000002"),
    "a late update cannot replace recovery details");

  sequenceScanFailure = new Error("step directory unreadable");
  const recordingScansBeforeStepFailure = addonCalls.scanRecordings;
  entrypoints.panels.okRecordPanel.show();
  await waitForCondition(() => addonCalls.scanRecordings > recordingScansBeforeStepFailure, "timeline restore must finish after the failed step restore");
  await flushMicrotasks();
  assert.strictEqual(document.querySelector(".ok-record-export-notice-title").textContent, "步骤图恢复失败");
  assert(document.querySelector(".ok-record-export-notice-body").value.includes("step directory unreadable"), "step restore details must remain copyable after a successful timeline restore");
  sequenceScanFailure = null;

  sandbox.setRecorderState({ exportSourceDir: path.join(repoRoot, "tests", "out", "ordinary-images") });
  const recordingScansBeforeSourceFailure = addonCalls.scanRecordings;
  entrypoints.panels.okRecordPanel.show();
  await waitForCondition(() => addonCalls.scanRecordings > recordingScansBeforeSourceFailure, "timeline restore must finish after the failed export-source restore");
  await flushMicrotasks();
  assert.strictEqual(document.querySelector(".ok-record-export-notice-title").textContent, "导出源无法使用");
  assert(document.querySelector(".ok-record-export-notice-body").value.includes("保存的导出源没有可导出的完整帧"), "source restore details must remain copyable after a successful timeline restore");

  const restoredHoldInput = document.querySelectorAll(".ok-record-number-input")[4];
  const recordingContext = sandbox.requireCurrentRecordingContext();
  const recoveredMetadata = JSON.stringify({
    schema: contract.frame.schema,
    capturedAt: new Date().toISOString(), width: 2, height: 2, components: 4,
    componentSize: 8, pixelFormat: "RGBA", frameStorageFormat: "jpeg", frameExtension: ".jpg",
  });
  sandbox.setRecorderState({
    state: "Idle", activeSession: null, frameCount: 0,
    exportSourceDir: "", exportSourceFrameCount: 0, exportDurationSeconds: 10,
  });
  sandbox.updateExportDurationInputs(10);
  scanOverride = {
    restored: true,
    activeSession: {
      sessionId: "Timeline", frameCount: 3, sessionPath: recordingContext.recordingsRootDir,
      lastFrameMetadataJson: recoveredMetadata,
    },
  };
  await sandbox.restoreRecorderState();
  assert.strictEqual(restoredHoldInput.value, "3.33",
    "recovering frames must refresh the derived hold time");
  assert.strictEqual(Number(getNumericInputValue(restoredHoldInput)), 10 / 3);
  restoredHoldInput.value = "0.909";
  restoredHoldInput.dispatchEvent(new MockEvent("input"));
  await sandbox.restoreRecorderState();
  assert.strictEqual(restoredHoldInput.value, "0.909", "recovering the same frame count must preserve an uncommitted edit");

  sandbox.setRecorderState({
    exportSourceDir: path.join(repoRoot, "tests", "out", "ordinary-images"),
    exportSourceKind: "directory", exportSourceFrameCount: 2,
  });
  sequenceScanOverride = { frameCount: 2, lastFramePath: path.join(repoRoot, "tests", "out", "ordinary-images", "frame_2.png") };
  await sandbox.restoreExportSourceState();
  assert.strictEqual(restoredHoldInput.value, "0.909", "restoring an unchanged external source must preserve an uncommitted edit");
  scanOverride.activeSession.frameCount = 4;
  await sandbox.restoreRecorderState();
  assert.strictEqual(restoredHoldInput.value, "0.909", "local timeline changes must not rewrite the selected external source's hold time");
  sequenceScanOverride.frameCount = 4;
  await sandbox.restoreExportSourceState();
  assert.strictEqual(restoredHoldInput.value, "2.5", "a changed external source count must refresh the hold time");
  scanOverride = null;
  sequenceScanOverride = null;

  const durationSecondsInput = document.querySelectorAll(".ok-record-number-input")[6];
  for (const durationSeconds of [10 / 3, 59.999999, 3599.999999, 3600]) {
    sandbox.setRecorderState({
      state: "Idle", lastError: "", exportSourceDir: path.join(repoRoot, "tests", "out", "ordinary-images"),
      exportSourceKind: "directory", exportSourceFrameCount: 1000, exportDurationSeconds: durationSeconds,
    });
    sandbox.updateExportDurationInputs(durationSeconds);
    sandbox.updateHoldSecondsInput(durationSeconds);
    assert.strictEqual(sandbox.readExportProfileFromPanel().durationSeconds, durationSeconds,
      "unfocused profile reads must ignore the two-decimal presentation");
    durationSecondsInput.dispatchEvent(new MockEvent("focus"));
    durationSecondsInput.dispatchEvent(new MockEvent("blur"));
    durationSecondsInput.dispatchEvent(new MockEvent("change"));
    assert.strictEqual(sandbox.readExportDurationSecondsFromPanel(), durationSeconds,
      "focus/blur/change without editing must preserve the duration, including seconds displayed as 60");
    await waitForCondition(() => panelSettingsWrites.some((saved) => saved.settings.exportDurationSeconds === durationSeconds),
      "settings persistence must keep the exact duration rather than its rounded display");
  }
  sandbox.setRecorderState({ exportSourceFrameCount: 1000000, exportDurationSeconds: 1 });
  sandbox.updateExportDurationInputs(1);
  sandbox.updateHoldSecondsInput(1);
  assert.strictEqual(restoredHoldInput.value, "0", "very small holds may round to zero only in presentation");
  assert.strictEqual(Number(getNumericInputValue(restoredHoldInput)), 0.000001);
  restoredHoldInput.dispatchEvent(new MockEvent("focus"));
  assert.strictEqual(restoredHoldInput.value, "0.000001", "native editing must reveal the exact small hold");
  restoredHoldInput.dispatchEvent(new MockEvent("blur"));
  restoredHoldInput.dispatchEvent(new MockEvent("change"));
  assert.strictEqual(sandbox.readExportProfileFromPanel().sourceHoldSeconds, 0.000001,
    "a rounded-zero display must not become an invalid zero hold");

  sandbox.setRecorderState({
    state: "Idle", lastError: "", exportSourceDir: path.join(repoRoot, "tests", "out", "ordinary-images"),
    exportSourceKind: "directory", exportSourceFrameCount: 2,
  });
  sandbox.updateControlState();

  // The timer runs independently of recording depth and keeps one writer.
  const timerWrites = [];
  let timerWriteGate = null;
  let timerWriteError = null;
  const staleTimerRead = deferred();
  const timerFile = {
    isFile: true,
    name: contract.activityTimer.stateFilename,
    read() { return staleTimerRead.promise; },
    async write(content) {
      if (timerWriteError) throw timerWriteError;
      timerWrites.push(JSON.parse(content).state);
      if (timerWriteGate) await timerWriteGate.promise;
    },
  };
  dataFolder.getEntries = async () => [timerFile];
  photoshopMock.app.activeDocument = { ...recordingDocument, bitsPerChannel: "sixteen" };
  const timerRestore = sandbox.restorePaintingTimerState();
  await flushMicrotasks();
  await sandbox.startPaintingTimer();
  await waitForCondition(() => timerWrites.length === 1, "arming must persist the waiting state immediately");
  staleTimerRead.resolve(JSON.stringify({ schema: contract.activityTimer.schema, state: initialTimerState }));
  assert.strictEqual(await timerRestore, null, "a delayed restore must not overwrite a user's new timer");
  const timerTick = intervals.find(entry => entry.active && entry.delay === 1000 && entry.callback !== sandbox.refreshStepCountIfChanged);
  assert(timerTick);
  const notify = documentChangeListener.listener;
  for (const color of ["foregroundColor", "backgroundColor"]) {
    notify("set", { _target: [{ _ref: "color", _property: color }] });
    notify("set", { _target: [{ _ref: "property", _property: color }, { _ref: "application" }] });
  }
  notify("open", {});
  photoshopMock.app.activeDocument = { ...recordingDocument, id: 82 };
  timerTick.callback();
  notify("close", {});
  photoshopMock.app.activeDocument = { ...recordingDocument, bitsPerChannel: "sixteen" };
  timerTick.callback();
  photoshopMock.app.activeDocument.activeHistoryState = null;
  timerTick.callback();
  photoshopMock.app.activeDocument.activeHistoryState = recordingDocument.activeHistoryState;
  timerTick.callback();
  await flushMicrotasks();
  assert.strictEqual(timerWrites.length, 1, "color picks and document switches must not start painting");
  const timersBeforeStrokes = timers.length;
  for (let count = 0; count < 100; count++) notify("paint", {});
  await flushMicrotasks();
  assert.strictEqual(timerWrites.length, 1, "per-stroke writes must wait for the next tick");
  assert.strictEqual(timers.length, timersBeforeStrokes + 1, "a burst must arm just one idle timeout");
  const idleWakeup = timers[timers.length - 1];
  idleWakeup();
  assert.strictEqual(timers.length, timersBeforeStrokes + 2, "an early idle callback must keep the new deadline");
  timerTick.callback();
  await waitForCondition(() => timerWrites.length === 2, "a burst must produce one snapshot");
  assert.strictEqual(timerWrites[1].eventCount, 100);
  assert(timerWrites[1].active);
  timerTick.callback();
  await flushMicrotasks();
  assert.strictEqual(timerWrites.length, 2, "unchanged ticks must not write");
  timerWriteGate = deferred();
  photoshopMock.app.activeDocument.activeHistoryState = { id: 2, name: "stroke" };
  timerTick.callback();
  await waitForCondition(() => timerWrites.length === 3, "history-only changes still count");
  assert.strictEqual(timerWrites[2].eventCount, 101);
  for (let count = 0; count < 10; count++) {
    notify("draw", {});
    timerTick.callback();
  }
  sandbox.stopPaintingTimer();
  await flushMicrotasks();
  assert.strictEqual(timerWrites.length, 3, "a slow write must never overlap a second write");
  timerWriteGate.resolve();
  timerWriteGate = null;
  await flushMicrotasks();
  assert.strictEqual(timerWrites.length, 4, "only the most recent pending snapshot must be written");
  assert.strictEqual(timerWrites[3].eventCount, 111);
  assert.strictEqual(timerWrites[3].enabled, false, "pause must include every event before it");
  await sandbox.startPaintingTimer();
  await waitForCondition(() => timerWrites.length === 5, "restart must persist immediately");
  timerWriteError = new Error("timer data unavailable");
  sandbox.queuePersistPaintingTimerState();
  await flushMicrotasks();
  assert(document.querySelector(".ok-record-export-notice-body").textContent.includes("timer data unavailable"));
  sandbox.showExportNotice("Test", ["other details"]);
  sandbox.queuePersistPaintingTimerState();
  await flushMicrotasks();
  assert.strictEqual(document.querySelector(".ok-record-export-notice-body").textContent, "other details",
    "repeated storage errors must not replace subsequent notices on every tick");
  timerWriteError = null;

  exportCompletionGate = deferred();
  timers.length = 0;
  const cancelledExport = sandbox.exportSession();
  await runNextTimer("disposable export must wait for panel paint");
  await waitForCondition(() => addonCalls.exportSession + addonCalls.exportSequence === exportCallsBeforeLiveExport + 2, "disposable export must reach native");
  const progressReadsBeforeDisposal = addonCalls.exportProgress;
  timerWriteGate = deferred();
  notify("paint", {});
  let disposed = false;
  const disposal = entrypoints.panels.okRecordPanel.destroy().then(() => { disposed = true; });
  await waitForCondition(() => timerWrites.length === 6, "disposal must flush the final stroke before the next tick");
  assert.strictEqual(timerWrites[5].eventCount, 112);
  await flushMicrotasks();
  assert.strictEqual(disposed, false, "disposal must await the timer writer");
  timerWriteGate.resolve();
  await disposal;
  notify("paint", {});
  await flushMicrotasks();
  assert.strictEqual(timerWrites.length, 6, "late notifications must not change the final timer snapshot");
  await cancelledExport;
  assert.strictEqual(addonCalls.cancelExport, 1, "disposal must request native cancellation");
  assert.strictEqual(exportPoll.active, false);
  exportPoll.callback();
  await flushMicrotasks();
  assert.strictEqual(addonCalls.exportProgress, progressReadsBeforeDisposal, "late progress callbacks must not read disposed native state");
  assert.strictEqual(document.querySelector(".ok-record-export-success-dialog"), null, "cancelled export must not show a completion dialog after disposal");
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
