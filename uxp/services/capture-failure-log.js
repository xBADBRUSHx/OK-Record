"use strict";

const CAPTURE_FAILURE_LOG_FILENAME = "capture-failure.json";
const CAPTURE_FAILURE_LOG_SCHEMA = "ok-record.capture-failure.v1";
const RECORD_FIELDS = [
  "occurredAt", "operation", "phase", "stage", "hostVersion", "pluginVersion",
  "documentId", "targetWidth", "documentChangeGeneration", "photoshopIdle",
];
const ERROR_FIELDS = ["name", "number", "code", "message", "stack"];

function selectDiagnosticFields(source, fields) {
  const result = {};
  for (const field of fields) {
    const value = source[field];
    if (value === undefined) {
      continue;
    }
    if (typeof value !== "string" && typeof value !== "boolean" &&
        !(typeof value === "number" && Number.isFinite(value))) {
      throw new Error(`Invalid capture failure diagnostic field: ${field}`);
    }
    result[field] = value;
  }
  return result;
}

function createCaptureFailureLog(localFileSystem) {
  return {
    async writeCaptureFailure(record) {
      if (!record || typeof record !== "object" ||
          !record.error || typeof record.error !== "object") {
        throw new Error("A structured capture failure and error are required");
      }
      // The allowlist deliberately excludes artwork names, paths and pixel data.
      // Error text/stack may contain paths; the customer collector redacts them.
      const diagnostic = {
        schema: CAPTURE_FAILURE_LOG_SCHEMA,
        ...selectDiagnosticFields(record, RECORD_FIELDS),
        error: selectDiagnosticFields(record.error, ERROR_FIELDS),
      };
      const text = JSON.stringify(diagnostic, null, 2);
      if (text.length > 16000) {
        throw new Error("Capture failure diagnostic exceeds the 16000-character limit");
      }
      const folder = await localFileSystem.getDataFolder();
      const file = await folder.createFile(CAPTURE_FAILURE_LOG_FILENAME, { overwrite: true });
      await file.write(text);
      return file.nativePath;
    },
  };
}

module.exports = {
  CAPTURE_FAILURE_LOG_FILENAME,
  CAPTURE_FAILURE_LOG_SCHEMA,
  createCaptureFailureLog,
};
