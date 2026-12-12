"use strict";

const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const options = { "--dist-root": path.join(__dirname, "..", "dist") };
const explicitLogs = [];
for (let i = 2; i < process.argv.length; i += 2) {
  const [key, value] = process.argv.slice(i, i + 2);
  if (!value || !/^--(output-root|dist-root|out-root|verify-log|package-log|extra-log)$/.test(key)) {
    throw new Error("Expected a diagnostics option and a path.");
  }
  if (key.endsWith("-log")) {
    if (explicitLogs.length >= 16) throw new Error("Pass at most 16 log files per report.");
    explicitLogs.push({ kind: key.slice(2, -4), file: value });
  } else {
    options[key] = path.resolve(value);
  }
}

// Only numbers, predefined categories and version tokens may leave the source.
// In particular, never archive a log, a path, a Git status or command output.
function version(command, args, pattern) {
  try {
    const output = execFileSync(command, args, {
      encoding: "utf8", timeout: 5000, maxBuffer: 65536, stdio: ["ignore", "pipe", "ignore"],
    });
    return pattern.exec(output)?.[1] || null;
  } catch { return null; }
}

function children(directory) {
  try {
    if (fs.lstatSync(directory).isDirectory()) return fs.readdirSync(directory, { withFileTypes: true });
  } catch { /* Optional input may not exist. */ }
  return [];
}

function releaseVersions(dist) {
  const root = path.join(dist, "release");
  const versions = new Set();
  for (const entry of children(root).filter(item => item.isDirectory()).slice(0, 32)) {
    const file = path.join(root, entry.name, "release-manifest.json");
    try {
      const stat = fs.lstatSync(file);
      if (!stat.isFile() || stat.size > 1024 * 1024) continue;
      const manifest = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
      const value = manifest.packageVersion;
      if (manifest.pluginId === "com.badbrush.okrecord" && typeof value === "string" &&
          /^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(value)) versions.add(value);
    } catch { /* Ignore incomplete packages. */ }
  }
  return [...versions].sort();
}

function exportLogs(output) {
  if (!output) return [];
  const recording = path.join(output, "延时录制_Recordings");
  const logs = path.join(recording, "logs");
  if (!children(recording).some(entry => entry.name === "logs" && entry.isDirectory())) return [];
  const candidates = [];
  for (const entry of children(logs)) {
    if (!entry.isFile() || !/\.(log|progress)$/i.test(entry.name)) continue;
    const file = path.join(logs, entry.name);
    const stat = fs.lstatSync(file, { throwIfNoEntry: false });
    if (stat?.isFile()) candidates.push({ kind: "export", file, time: stat.mtimeMs });
  }
  return candidates.sort((a, b) => b.time - a.time).slice(0, 4);
}

function summarize({ kind, file }) {
  let fd;
  try {
    if (!/\.(log|txt|progress)$/i.test(file) || !fs.lstatSync(file).isFile()) return { kind, skipped: true };
    fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
    const size = fs.fstatSync(fd).size;
    const buffer = Buffer.alloc(Math.min(65536, size));
    const bytes = fs.readSync(fd, buffer, 0, buffer.length, size - buffer.length);
    const tail = buffer.toString("utf8", 0, bytes);
    return {
      kind, truncated: size > bytes,
      errorLines: tail.split(/\r?\n/).filter(line => /\b(error|failed|fatal)\b/i.test(line)).length,
      permissionDenied: /permission denied|operation not permitted/i.test(tail),
      missingEncoder: /unknown encoder|encoder not found/i.test(tail),
      outOfSpace: /no space left on device/i.test(tail),
      exportEnded: /^progress=end\r?$/m.test(tail),
    };
  } catch { return { kind, skipped: true }; }
  finally { if (fd !== undefined) fs.closeSync(fd); }
}

const report = {
  generatedAtUtc: new Date().toISOString(),
  arch: process.arch, node: process.versions.node,
  macOS: version("sw_vers", ["-productVersion"], /^([\d.]+)/),
  xcode: version("xcodebuild", ["-version"], /^Xcode ([\d.]+)/),
  ffmpeg: version("ffmpeg", ["-version"], /^ffmpeg version n?([\d.]+)/),
  sdkConfigured: Boolean(process.env.UXP_HYBRID_SDK),
  releaseVersions: releaseVersions(options["--dist-root"]),
  logs: [...explicitLogs, ...exportLogs(options["--output-root"])].map(summarize),
};

const out = options["--out-root"] || path.join(__dirname, "..", "dist", "diagnostics");
fs.mkdirSync(out, { recursive: true });
const stage = fs.mkdtempSync(path.join(out, "ok-record-mac-diagnostics-"));
const json = path.join(stage, "report.json");
try {
  fs.writeFileSync(json, JSON.stringify(report, null, 2) + "\n", { mode: 0o600, flag: "wx" });
  // Ustar plus fixed ownership keeps account names and extended attributes out of tar headers.
  const archive = execFileSync("tar", [
    "-czf", "-", "--format", "ustar", "--uid", "0", "--gid", "0", "--uname", "root", "--gname", "wheel",
    "-C", stage, "report.json",
  ], { env: { ...process.env, COPYFILE_DISABLE: "1" } });
  fs.writeFileSync(stage + ".tar.gz", archive, { mode: 0o600, flag: "wx" });
  console.log("Diagnostics archive: " + stage + ".tar.gz");
} finally {
  fs.rmSync(json, { force: true });
  fs.rmdirSync(stage);
}
