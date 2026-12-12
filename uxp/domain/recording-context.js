"use strict";

const pathPolicy = require("./path-policy");

const LOCAL_PROJECT_DOCUMENT_REQUIRED_MESSAGE = "请先保存 Photoshop 文档为本地 PSD/PSB 文件，或打开已有的本地 PSD/PSB 文件，然后重试。";
const DOCUMENT_CONTEXT_CHANGED_MESSAGE = "当前 Photoshop 文档已经变化，录制已停止。请切回开始录制时的本地 PSD/PSB 文档后再继续。";
const DOCUMENT_CONTEXT_UNAVAILABLE_MESSAGE = "当前 Photoshop 文档暂时不可用，录制已停止。请确认录制文档仍然打开并处于活动状态后再继续。";
const SUPPORTED_DOCUMENT_EXTENSIONS = Object.freeze([".psd", ".psb"]);
const RECORDING_CONTINUITY_STATES = Object.freeze({
  current: "current",
  away: "away",
  closed: "closed",
  changed: "changed",
  unavailable: "unavailable",
});

function normalizeNativePath(value) {
  return String(value || "").trim().replace(/[\\/]+$/, "");
}

function normalizePathKey(value) {
  const normalizedPath = normalizeNativePath(value);
  if (!normalizedPath) {
    return "";
  }
  if (/^[A-Za-z]:[\\/]/.test(normalizedPath) || /^\\\\/.test(normalizedPath)) {
    return normalizedPath.replace(/\//g, "\\").toLowerCase();
  }
  return normalizedPath.replace(/\\/g, "/");
}

function getNativeExtension(nativePath) {
  const basename = pathPolicy.getNativeBasename(nativePath);
  const extensionIndex = basename.lastIndexOf(".");
  if (extensionIndex <= 0) {
    return "";
  }
  return basename.slice(extensionIndex).toLowerCase();
}

function isSupportedLocalDocumentPath(documentPath) {
  const nativePath = normalizeNativePath(documentPath);
  return pathPolicy.isLocalDocumentNativePath(nativePath) &&
    SUPPORTED_DOCUMENT_EXTENSIONS.includes(getNativeExtension(nativePath));
}

function createDocumentIdentity(input = {}) {
  const documentPath = normalizeNativePath(input.documentPath);
  const documentId = input.documentId === undefined || input.documentId === null ? "" : String(input.documentId);
  const cloudDocument = Boolean(input.cloudDocument);
  const documentAvailable = input.documentAvailable === undefined ?
    Boolean(documentId || documentPath || cloudDocument) :
    Boolean(input.documentAvailable);
  if (!documentAvailable) {
    return {
      ok: false,
      reason: "no-active-document",
      message: LOCAL_PROJECT_DOCUMENT_REQUIRED_MESSAGE,
      documentPath: "",
      documentKey: "",
      documentId: "",
    };
  }
  if (cloudDocument || !isSupportedLocalDocumentPath(documentPath)) {
    return {
      ok: false,
      reason: "local-psd-psb-required",
      message: LOCAL_PROJECT_DOCUMENT_REQUIRED_MESSAGE,
      documentPath,
      documentKey: "",
      documentId,
    };
  }

  return {
    ok: true,
    reason: "",
    message: "",
    documentPath,
    documentKey: normalizePathKey(documentPath),
    documentId,
  };
}

function createRecordingContext(input = {}) {
  const identity = createDocumentIdentity(input);
  if (!identity.ok) {
    return identity;
  }

  const automaticProjectOutputDir = pathPolicy.getLocalDocumentProjectRootNativePath(identity.documentPath);
  const manualProjectOutputDir = normalizeNativePath(input.manualProjectOutputDir);
  const manualProjectOutputDocumentKey = normalizePathKey(input.manualProjectOutputDocumentKey);
  const hasManualProjectOutputDir = Boolean(manualProjectOutputDir) &&
    manualProjectOutputDocumentKey &&
    manualProjectOutputDocumentKey === identity.documentKey &&
    normalizePathKey(manualProjectOutputDir) !== normalizePathKey(automaticProjectOutputDir);
  const outputDir = hasManualProjectOutputDir ? manualProjectOutputDir : automaticProjectOutputDir;

  if (!outputDir) {
    return {
      ...identity,
      ok: false,
      reason: "recording-output-dir-unresolved",
      message: LOCAL_PROJECT_DOCUMENT_REQUIRED_MESSAGE,
    };
  }

  return {
    ...identity,
    outputDir,
    outputDirKey: normalizePathKey(outputDir),
    recordingsRootDir: pathPolicy.joinNativePath(outputDir, pathPolicy.RECORDINGS_ROOT_DIR_NAME),
    stepOutputDir: pathPolicy.joinNativePath(outputDir, pathPolicy.DEFAULT_STEP_OUTPUT_DIR_NAME),
    automaticProjectOutputDir,
    manualProjectOutputDir: hasManualProjectOutputDir ? manualProjectOutputDir : "",
    manualProjectOutputDocumentKey: hasManualProjectOutputDir ? manualProjectOutputDocumentKey : "",
  };
}

function requireRecordingContext(input = {}) {
  const context = createRecordingContext(input);
  if (!context.ok) {
    throw new Error(context.message);
  }
  return context;
}

function createManualProjectOutputBinding(input = {}) {
  const context = requireRecordingContext(input);
  const outputDir = normalizeNativePath(input.outputDir);
  if (!outputDir) {
    throw new Error("无法解析所选 OK-Record 保存目录 native 路径");
  }
  const selectedIsAutomatic = normalizePathKey(outputDir) === normalizePathKey(context.automaticProjectOutputDir);
  return {
    frameOutputDir: selectedIsAutomatic ? "" : outputDir,
    frameOutputDocumentKey: selectedIsAutomatic ? "" : context.documentKey,
    restoredAutomaticProjectOutputDir: selectedIsAutomatic,
  };
}

function isSameRecordingContext(left, right) {
  return Boolean(
    left &&
    right &&
    left.documentKey &&
    right.documentKey &&
    left.documentKey === right.documentKey &&
    left.documentId === right.documentId &&
    normalizePathKey(left.outputDir) === normalizePathKey(right.outputDir),
  );
}

function classifyRecordingContinuity(input = {}) {
  const activeContext = input.activeContext;
  const currentContext = input.currentContext;
  if (!activeContext || !activeContext.documentKey) {
    return {
      state: RECORDING_CONTINUITY_STATES.unavailable,
      reason: "active-recording-context-missing",
      context: null,
    };
  }
  if (input.activeDocumentReferenceOpen === false) {
    return {
      state: RECORDING_CONTINUITY_STATES.closed,
      reason: "active-recording-document-closed",
      context: null,
    };
  }
  if (input.activeDocumentReferenceOpen !== true) {
    return {
      state: RECORDING_CONTINUITY_STATES.unavailable,
      reason: "active-recording-document-reference-unavailable",
      context: null,
    };
  }
  if (currentContext && currentContext.documentId && currentContext.documentId !== activeContext.documentId) {
    return {
      state: RECORDING_CONTINUITY_STATES.away,
      reason: "active-recording-document-not-active",
      context: activeContext,
    };
  }
  if (currentContext && currentContext.ok) {
    if (isSameRecordingContext(activeContext, currentContext)) {
      return {
        state: RECORDING_CONTINUITY_STATES.current,
        reason: "",
        context: activeContext,
      };
    }
    return {
      state: RECORDING_CONTINUITY_STATES.changed,
      reason: "active-recording-context-changed",
      context: null,
    };
  }
  if (currentContext && currentContext.reason === "no-active-document") {
    return {
      state: RECORDING_CONTINUITY_STATES.unavailable,
      reason: currentContext.reason,
      context: null,
    };
  }
  return {
    state: RECORDING_CONTINUITY_STATES.changed,
    reason: currentContext && currentContext.reason ? currentContext.reason : "active-recording-context-changed",
    context: null,
  };
}

function isSessionForRecordingContext(session, context) {
  return Boolean(
    session &&
    context &&
    session.outputDir &&
    context.outputDir &&
    normalizePathKey(session.outputDir) === normalizePathKey(context.outputDir),
  );
}

// A manual binding already represents an explicit project choice. The default
// project drops the extension, so a PSD and PSB can otherwise join silently.
function needsTimelineChoice(session, context) {
  if (!isSessionForRecordingContext(session, context) || context.manualProjectOutputDir) {
    return false;
  }
  if (session.documentKey && session.documentKey !== context.documentKey) {
    return true;
  }
  const extension = session.documentExtension;
  return extension ? extension !== getNativeExtension(context.documentPath) : Boolean(session.hasDocumentSibling);
}

function assertTimelineUsable(session) {
  if (!session) return;
  const missing = Number(session.firstMissingFrameIndex);
  if (missing > 0 || session.contiguousFrames === false) {
    const detail = missing > 0 ? `缺少第 ${missing} 帧或其元数据` : "帧编号不连续";
    throw new Error(`录制时间线${detail}，无法续写或导出。请在副本中检查并补回原始文件，或指定新的保存目录。`);
  }
  if (session.exportable === false || session.exportFrameMetadataConsistent === false) {
    throw new Error(session.exportBlockReason || `录制时间线帧格式不一致，请检查 ${session.inconsistentFrameName || "帧元数据"}。`);
  }
}

function applyRecordingContextToSession(session, context) {
  return {
    ...session,
    documentPath: context.documentPath,
    documentKey: context.documentKey,
    documentId: context.documentId,
    outputDir: context.outputDir,
  };
}

module.exports = {
  DOCUMENT_CONTEXT_CHANGED_MESSAGE,
  DOCUMENT_CONTEXT_UNAVAILABLE_MESSAGE,
  RECORDING_CONTINUITY_STATES,
  SUPPORTED_DOCUMENT_EXTENSIONS,
  LOCAL_PROJECT_DOCUMENT_REQUIRED_MESSAGE,
  applyRecordingContextToSession,
  assertTimelineUsable,
  getNativeExtension,
  needsTimelineChoice,
  classifyRecordingContinuity,
  createDocumentIdentity,
  createManualProjectOutputBinding,
  createRecordingContext,
  isSameRecordingContext,
  isSessionForRecordingContext,
  isSupportedLocalDocumentPath,
  normalizePathKey,
  requireRecordingContext,
};
