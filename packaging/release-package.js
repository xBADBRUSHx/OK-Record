"use strict";

const fs = require("node:fs");
const path = require("node:path");

function validatePackageName(name) {
  // One rule for Windows and macOS so candidate names cannot alias a Windows path.
  const allowed = typeof name === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]*/.exec(name);
  if (!allowed || allowed[0] !== name ||
      name.includes("..") || name.endsWith(".") ||
      /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(name)) {
    throw new Error(
      `Invalid release package name: ${name}. Use ASCII letters, digits, dots, underscores or hyphens; ` +
      "start with a letter or digit, and avoid double/trailing dots and Windows reserved names.",
    );
  }
}

function rejectExistingLink(target) {
  try {
    if (fs.lstatSync(target).isSymbolicLink()) {
      throw new Error(`Release target is a link: ${target}`);
    }
  } catch (error) {
    if (error.code !== "ENOENT") {
      throw error;
    }
  }
}

function validateReleaseTarget(outputRoot, packageDir, packageName) {
  validatePackageName(packageName);
  const output = path.resolve(outputRoot);
  const release = path.resolve(output, "release");
  const target = path.resolve(packageDir);
  if (path.dirname(target) !== release || target !== path.resolve(release, packageName)) {
    throw new Error(`Release target must be one named directory under ${release}: ${target}`);
  }
  rejectExistingLink(release);
  rejectExistingLink(target);
  return target;
}

function stageManifestVersion(manifestPath, version) {
  if (typeof version !== "string" || !version.trim()) {
    throw new Error("Package version is empty.");
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  if (manifest.version !== version) {
    manifest.version = version;
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  }
}

// Both builders prepare and check a private directory on the destination volume.
// Keep replaced files until every rename succeeds, so a locked CCX also rolls
// back its manifest, checksum and inspection directory.
function publishPackage(stageDir, packageName, kind) {
  const stage = path.resolve(stageDir);
  const output = path.dirname(stage);
  if (!/^\.ok-record-build-[A-Za-z0-9]+$/.test(path.basename(stage)) ||
      !["release", "user"].includes(kind)) {
    throw new Error("Invalid package staging directory or package kind.");
  }
  rejectExistingLink(stage);
  const artifacts = [packageName + ".zip", packageName + ".zip.sha256"];
  if (kind === "release") {
    validateReleaseTarget(output, path.join(output, "release", packageName), packageName);
    rejectExistingLink(path.join(stage, "release"));
    artifacts.push(packageName + ".ccx", packageName + ".ccx.sha256", path.join("release", packageName));
  } else if (!packageName || /[<>:"/\\|?*\x00-\x1f]|[. ]$/.test(packageName)) {
    throw new Error("Invalid user package name.");
  }

  const moves = artifacts.map((relative) => {
    const from = path.join(stage, relative);
    const to = path.join(output, relative);
    const directory = path.dirname(relative) === "release";
    for (const candidate of [from, to]) {
      rejectExistingLink(candidate);
      if (candidate === to && !fs.existsSync(to)) continue;
      const stat = fs.statSync(candidate);
      if (directory ? !stat.isDirectory() : !stat.isFile()) throw new Error("Wrong artifact type: " + candidate);
      if (directory && !fs.existsSync(path.join(candidate, "release-manifest.json"))) {
        throw new Error("Refusing to replace an unidentified release directory: " + candidate);
      }
    }
    return { from, to, relative };
  });

  if (kind === "release") fs.mkdirSync(path.join(output, "release"), { recursive: true });
  const previous = fs.mkdtempSync(path.join(output, ".ok-record-previous-"));
  const undo = [];
  try {
    for (const { from, to, relative } of moves) {
      if (fs.existsSync(to)) {
        const backup = path.join(previous, path.basename(relative));
        fs.renameSync(to, backup);
        undo.push([backup, to]);
      }
      fs.renameSync(from, to);
      undo.push([to, from]);
    }
  } catch (error) {
    const failures = [];
    for (const [from, to] of undo.reverse()) {
      try { fs.renameSync(from, to); } catch (failure) { failures.push(failure.message); }
    }
    if (failures.length) {
      throw new Error(error.message + ". Restore files from " + previous + ": " + failures.join(", "));
    }
    fs.rmdirSync(previous);
    throw error;
  }
  fs.rmSync(previous, { recursive: true });
}

if (require.main === module) {
  try {
    const [command, ...args] = process.argv.slice(2);
    if (command === "validate-target" && args.length === 3) {
      validateReleaseTarget(args[0], args[1], args[2]);
    } else if (command === "stage-version" && args.length === 2) {
      stageManifestVersion(args[0], args[1]);
    } else if (command === "publish" && args.length === 3) {
      publishPackage(...args);
    } else {
      throw new Error("Expected validate-target <output-root> <package-dir> <name> or stage-version <manifest> <version> or publish <stage> <name> <release|user>.");
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { validatePackageName, validateReleaseTarget, stageManifestVersion, publishPackage };
