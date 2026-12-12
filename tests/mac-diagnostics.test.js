"use strict";

const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { gunzipSync } = require("node:zlib");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "okr-diagnostic-"));

try {
  const privateName = "ArtistPrivate_测试稿";
  const guide = path.join(root, privateName + ".log");
  const psd = path.join(root, privateName + ".psd");
  fs.writeFileSync(guide, "fatal before cutoff\n" + " ".repeat(65536) + "\nerror permission denied " + privateName);
  fs.writeFileSync(psd, "private fixture");
  const logs = path.join(root, "延时录制_Recordings", "logs");
  fs.mkdirSync(logs, { recursive: true });
  for (let i = 0; i < 6; i++) {
    fs.writeFileSync(path.join(logs, privateName + i + ".progress"), privateName + "\nprogress=end\n");
  }
  const pkg = path.join(root, "release", privateName);
  fs.mkdirSync(pkg, { recursive: true });
  fs.writeFileSync(path.join(pkg, "release-manifest.json"), JSON.stringify({
    packageVersion: "1.2.3", pluginId: "com.badbrush.okrecord", packageName: privateName,
  }));
  const args = [
    path.join(__dirname, "..", "tools", "mac-diagnostics.js"),
    "--out-root", root, "--dist-root", root, "--output-root", root, "--verify-log", guide, "--extra-log", psd,
  ];
  for (let i = 0; i < 2; i++) {
    execFileSync(process.execPath, args, { env: { ...process.env, UXP_HYBRID_SDK: guide } });
  }
  const archives = fs.readdirSync(root).filter(name => name.endsWith(".tar.gz"));
  assert.equal(archives.length, 2);
  for (const name of archives) {
    const file = path.join(root, name);
    const unpacked = gunzipSync(fs.readFileSync(file));
    assert(!unpacked.includes(privateName) && !unpacked.includes(root));
    assert.equal(execFileSync("tar", ["-tzf", file], { encoding: "utf8" }).trim(), "report.json");
    const report = JSON.parse(execFileSync("tar", ["-xOzf", file, "report.json"]));
    assert.deepEqual(report.releaseVersions, ["1.2.3"]);
    assert.equal(report.logs.length, 6);
    assert(report.logs[0].truncated && report.logs[0].permissionDenied);
    assert.equal(report.logs[0].errorLines, 1);
    assert(report.logs[1].skipped);
    assert(report.logs.slice(2).every(log => log.kind === "export" && log.exportEnded));
  }
  console.log("macOS diagnostics privacy tests passed");
} finally {
  assert.equal(path.dirname(root), path.resolve(os.tmpdir()));
  fs.rmSync(root, { recursive: true, force: true });
}
