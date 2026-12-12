"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const {
  validatePackageName,
  validateReleaseTarget,
  stageManifestVersion,
  publishPackage,
} = require("../packaging/release-package");

const command = path.join(__dirname, "..", "packaging", "release-package.js");
const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "ok-record-release-package-"));
const outputRoot = path.join(temporaryRoot, "output");
const releaseRoot = path.join(outputRoot, "release");
const linkedPackage = path.join(releaseRoot, "OK-Record-link");

function run(...args) {
  return spawnSync(process.execPath, [command, ...args], { encoding: "utf8" });
}

try {
  fs.mkdirSync(releaseRoot, { recursive: true });

  for (const name of ["OK-Record", "OK-Record_with-ffmpeg", "OK-Record-1.0.7-reliability-test-lite"]) {
    const target = path.join(releaseRoot, name);
    assert.doesNotThrow(() => validatePackageName(name));
    assert.equal(validateReleaseTarget(outputRoot, target, name), path.resolve(target));
    assert.equal(run("validate-target", outputRoot, target, name).status, 0);
  }

  for (const name of [
    "", ".", "..", "bad..name", "OK-Record.", "CON", "con.txt", "PRN", "AUX",
    "nul", "COM1", "lpt9.log", "a/b", "a\\b", " a", "a ", "a\n", "汉字",
  ]) {
    assert.throws(() => validatePackageName(name), /Invalid release package name/);
    assert.notEqual(run("validate-target", outputRoot, path.join(releaseRoot, name), name).status, 0);
  }

  for (const target of [
    releaseRoot,
    outputRoot,
    path.join(releaseRoot, "nested", "OK-Record"),
    path.join(outputRoot, "elsewhere", "OK-Record"),
  ]) {
    assert.throws(
      () => validateReleaseTarget(outputRoot, target, "OK-Record"),
      /one named directory/,
    );
    assert.notEqual(run("validate-target", outputRoot, target, "OK-Record").status, 0);
  }

  const outside = path.join(temporaryRoot, "outside");
  fs.mkdirSync(outside);
  const marker = path.join(outside, "keep.txt");
  fs.writeFileSync(marker, "untouched");
  const linkType = process.platform === "win32" ? "junction" : "dir";
  fs.symlinkSync(outside, linkedPackage, linkType);
  try {
    assert.throws(() => validateReleaseTarget(outputRoot, linkedPackage, "OK-Record-link"), /link/);
    assert.notEqual(run("validate-target", outputRoot, linkedPackage, "OK-Record-link").status, 0);
  } finally {
    fs.unlinkSync(linkedPackage);
  }
  fs.rmdirSync(releaseRoot);
  fs.symlinkSync(outside, releaseRoot, linkType);
  try {
    const target = path.join(releaseRoot, "OK-Record");
    assert.throws(() => validateReleaseTarget(outputRoot, target, "OK-Record"), /link/);
    assert.notEqual(run("validate-target", outputRoot, target, "OK-Record").status, 0);
  } finally {
    fs.unlinkSync(releaseRoot);
  }
  assert.equal(fs.readFileSync(marker, "utf8"), "untouched");

  const sourceManifest = path.join(temporaryRoot, "source-manifest.json");
  const stagedManifest = path.join(temporaryRoot, "staged-manifest.json");
  const sourceBytes = '{"id":"com.badbrush.okrecord","version":"1.0.5","main":"main.js"}\n';
  fs.writeFileSync(sourceManifest, sourceBytes);
  fs.copyFileSync(sourceManifest, stagedManifest);
  assert.equal(run("stage-version", stagedManifest, "1.0.7").status, 0);
  assert.equal(fs.readFileSync(sourceManifest, "utf8"), sourceBytes);
  const staged = JSON.parse(fs.readFileSync(stagedManifest, "utf8"));
  assert.equal(staged.id, "com.badbrush.okrecord");
  assert.equal(staged.version, "1.0.7");
  assert.notEqual(
    crypto.createHash("sha256").update(fs.readFileSync(sourceManifest)).digest("hex"),
    crypto.createHash("sha256").update(fs.readFileSync(stagedManifest)).digest("hex"),
  );
  assert.equal(run("stage-version", stagedManifest, "").status, 1);
  assert.equal(JSON.parse(fs.readFileSync(stagedManifest, "utf8")).version, "1.0.7");
  stageManifestVersion(stagedManifest, "1.0.7");

  const pkg = "OK-Record";
  const stage = fs.mkdtempSync(path.join(outputRoot, ".ok-record-build-"));
  const outputs = [".zip", ".zip.sha256", ".ccx", ".ccx.sha256"].map(ext => pkg + ext);
  outputs.push(path.join("release", pkg, "release-manifest.json"));
  for (const dir of [stage, outputRoot]) {
    fs.mkdirSync(path.join(dir, "release", pkg), { recursive: true });
    for (const name of outputs) fs.writeFileSync(path.join(dir, name), dir === stage ? "new" : "old");
  }
  assert.throws(() => publishPackage(temporaryRoot, pkg, "release"), /staging directory/);
  assert.throws(() => publishPackage(stage, "../other", "release"), /package name/);
  const rename = fs.renameSync;
  try {
    fs.renameSync = (from, to) => {
      if (from === path.join(stage, pkg + ".ccx")) throw new Error("destination locked");
      rename(from, to);
    };
    assert.throws(() => publishPackage(stage, pkg, "release"), /destination locked/);
  } finally {
    fs.renameSync = rename;
  }
  for (const name of outputs) assert.equal(fs.readFileSync(path.join(outputRoot, name), "utf8"), "old");
  assert.equal(run("publish", stage, pkg, "release").status, 0);
  for (const name of outputs) assert.equal(fs.readFileSync(path.join(outputRoot, name), "utf8"), "new");
  assert(!fs.readdirSync(outputRoot).some(name => name.startsWith(".ok-record-previous-")));
  console.log("release package boundary tests passed");
} finally {
  assert.equal(path.dirname(path.resolve(temporaryRoot)), path.resolve(os.tmpdir()));
  for (const candidate of [releaseRoot, linkedPackage]) {
    try {
      assert.equal(fs.lstatSync(candidate).isSymbolicLink(), false, "cleanup refuses a remaining link");
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  fs.rmSync(temporaryRoot, { recursive: true, force: true });
}
