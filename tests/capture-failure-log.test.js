"use strict";

const assert = require("node:assert/strict");
const { createCaptureFailureLog, CAPTURE_FAILURE_LOG_FILENAME } = require("../uxp/services/capture-failure-log");

async function main() {
  const writes = [];
  const service = createCaptureFailureLog({
    async getDataFolder() {
      return {
        async createFile(name, options) {
          assert.equal(name, CAPTURE_FAILURE_LOG_FILENAME);
          assert.deepEqual(options, { overwrite: true });
          return { nativePath: "C:\\plugin-data\\capture-failure.json", async write(text) { writes.push(text); } };
        },
      };
    },
  });
  const error = new Error("无法使用画笔工具，^0。");
  error.number = 1000;
  const record = {
    occurredAt: "2026-10-09T08:00:00.000Z", operation: "scheduled-capture",
    phase: "document-read", stage: "getPixels", hostVersion: "25.12.0",
    pluginVersion: "1.0.6", documentId: 17, targetWidth: 1920,
    documentChangeGeneration: 12, photoshopIdle: false, error,
    artworkPath: "private.psd", pixelData: new Uint8Array([1, 2, 3]),
  };
  assert.equal(await service.writeCaptureFailure(record), "C:\\plugin-data\\capture-failure.json");
  const diagnostic = JSON.parse(writes[0]);
  assert.equal(diagnostic.schema, "ok-record.capture-failure.v1");
  assert.equal(diagnostic.error.message, error.message);
  assert.equal(diagnostic.error.stack, error.stack);
  assert.equal(diagnostic.error.number, 1000);
  assert.equal(diagnostic.stage, "getPixels");
  assert.equal(diagnostic.photoshopIdle, false);
  assert.equal(diagnostic.artworkPath, undefined);
  assert.equal(diagnostic.pixelData, undefined);
  await service.writeCaptureFailure({ ...record, stage: "getData" });
  assert.equal(writes.length, 2);
  assert.equal(JSON.parse(writes[1]).stage, "getData");
  assert.equal(record.stage, "getPixels");
  await assert.rejects(service.writeCaptureFailure({}), /structured/);
  await assert.rejects(service.writeCaptureFailure({ ...record, documentId: {} }), /documentId/);
  await assert.rejects(service.writeCaptureFailure({ ...record, error: { message: "x".repeat(16001) } }), /limit/);
  assert.equal(writes.length, 2, "invalid records must not overwrite the previous failure");
  for (const failureAt of ["getDataFolder", "createFile", "write"]) {
    const failure = new Error(`disk failure at ${failureAt}`);
    const failingService = createCaptureFailureLog({
      async getDataFolder() {
        if (failureAt === "getDataFolder") throw failure;
        return { async createFile() {
          if (failureAt === "createFile") throw failure;
          return { async write() { throw failure; } };
        } };
      },
    });
    await assert.rejects(failingService.writeCaptureFailure(record), (actual) => actual === failure);
  }
  console.log("capture-failure-log tests passed");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
