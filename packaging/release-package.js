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

if (require.main === module) {
  try {
    const [command, ...args] = process.argv.slice(2);
    if (command === "validate-target" && args.length === 3) {
      validateReleaseTarget(args[0], args[1], args[2]);
    } else if (command === "stage-version" && args.length === 2) {
      stageManifestVersion(args[0], args[1]);
    } else {
      throw new Error("Expected validate-target <output-root> <package-dir> <name> or stage-version <manifest> <version>.");
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { validatePackageName, validateReleaseTarget, stageManifestVersion };
