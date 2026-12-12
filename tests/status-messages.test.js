"use strict";

const assert = require("assert");
const path = require("path");

const repoRoot = path.resolve(__dirname, "..");
const statusMessages = require(path.join(repoRoot, "uxp", "status-messages.js"));

const exportResult = {
  sourceType: "directory",
  sourcePath: "E:\\Project\\延时录制_Recordings\\frames",
  sessionId: "",
  frameCount: 120,
  sourceFrameCount: 120,
  exportedFrameCount: 60,
  skippedFrameCount: 60,
  samplingApplied: true,
  holdSeconds: 1,
  outputFps: 30,
  outputWidth: 1920,
  outputHeight: 1080,
  outputPath: "E:\\Project\\exports\\OK-Record_timelapse_test.mp4",
  logPath: "E:\\Project\\exports\\export.log",
  progressPath: "E:\\Project\\exports\\progress.log",
  targetDurationSeconds: 60,
  inputFrameStorageFormat: "jpeg",
  inputFrameExtension: ".jpg",
  progressParsed: true,
  progressStatus: "end",
  progressPercent: 100,
  progressFrame: 1800,
  progressOutTimeSeconds: 60,
  progressTargetDurationSeconds: 60,
  progressSpeed: "1.0x",
};

const exportProfile = {
  durationSeconds: 60,
  outputFps: 30,
};

const successMessages = statusMessages.buildExportSuccessMessages({
  result: exportResult,
  exportProfile,
  frameQualityLabel: "默认",
  captureResolutionLabel: "1080p",
  outputFileName: "OK-Record_timelapse_test.mp4",
});

assert.strictEqual(successMessages.noticeTitle, "导出完成");
assert.strictEqual(successMessages.noticeTone, "success");
assert(successMessages.noticeLines.includes("导出源：序列帧目录"), "export notice must distinguish sequence-directory export");
assert(successMessages.noticeLines.includes("源帧数：120"), "export notice must include source frame count");
assert(successMessages.noticeLines.includes("实际导出帧：60"), "export notice must include representative frame count");
assert(successMessages.noticeLines.includes("代表帧密度：1 张/秒"), "export notice must derive representative frames per second");
assert(successMessages.noticeLines.includes("输出帧率：30 fps"), "export notice must include output fps");
assert(successMessages.noticeLines.includes("录制帧质量：默认"), "export notice must include quality preset label");
assert(successMessages.noticeLines.includes("分辨率：1080p"), "export notice must include resolution label");
assert(successMessages.noticeLines.includes("输出文件：OK-Record_timelapse_test.mp4"), "export notice must include output file name");
assert(successMessages.noticeLines.includes("输出路径：E:\\Project\\exports\\OK-Record_timelapse_test.mp4"), "export notice must include full output path");

const failureMessages = statusMessages.buildExportFailureMessages("未找到 FFmpeg");
assert.deepStrictEqual(failureMessages, {
  noticeTitle: "导出失败",
  noticeLines: ["未找到 FFmpeg"],
  noticeTone: "error",
});

const ffmpegError = statusMessages.formatError(new Error("FFmpeg was not found in PATH"));
assert(ffmpegError.includes("未找到 FFmpeg"), "missing-FFmpeg error must be translated for users");
assert(ffmpegError.includes("with-ffmpeg 免配置版"), "missing-FFmpeg error must mention the no-setup package");
assert(ffmpegError.includes("winget install --id Gyan.FFmpeg.Essentials -e --source winget"), "missing-FFmpeg error must include the Windows install command");
assert(ffmpegError.includes("安装后请重启 Photoshop"), "missing-FFmpeg error must tell users to restart Photoshop");

const pixelModeError = statusMessages.formatError(new Error("JPEG frame storage currently requires 8-bit RGBA source pixels"));
assert(pixelModeError.includes("8 位 RGB"), "pixel-mode error must explain the frame format requirement");
assert(pixelModeError.includes("诊断包"), "unexpected encoder input must be reported for diagnosis");
assert(!pixelModeError.includes("图像 > 模式"), "frame-format errors must not tell users to change a supported CMYK original");
assert(!pixelModeError.includes("JPEG frame storage currently requires"), "pixel-mode error must hide the native encoder wording");
const rgbOrRgbaPixelModeError = statusMessages.formatError(new Error("PNG frame storage currently requires 8-bit RGB or RGBA source pixels"));
assert(rgbOrRgbaPixelModeError.includes("像素转换"), "updated pixel-mode errors must identify the conversion boundary");
assert(!rgbOrRgbaPixelModeError.includes("RGB or RGBA source pixels"), "updated pixel-mode errors must hide native source-pixel wording");

assert.strictEqual(
  statusMessages.formatExportProgress({
    parsed: true,
    status: "continue",
    percent: 50,
    frame: 90,
    outTimeSeconds: 3,
    targetDurationSeconds: 6,
    speed: "0.8x",
  }),
  "导出进度：50.0%，状态 进行中，时长 3 秒 / 6 秒，帧 90，速度 0.8x",
);
assert.strictEqual(statusMessages.formatExportProgress({ parsed: false }), "导出进度：未从 FFmpeg progress 文件解析到进度");

assert(successMessages.noticeLines.includes("均匀抽帧：120 -> 60，跳过 60 帧"));
assert(successMessages.noticeLines.includes("序列格式：JPEG (.jpg)"));
assert(successMessages.noticeLines.some((line) => line.includes("导出进度：100%")));
const mixed = statusMessages.buildExportSuccessMessages({
  result: { ...exportResult, sourceFrameCount: 70, aspectExcludedFrameCount: 30,
    exportedFrameCount: 31, skippedFrameCount: 9, encodedFrameCount: 31,
    targetDurationSeconds: 1.02, actualDurationSeconds: 31 / 30 },
});
for (const expected of ["按画幅排除：30 帧，保留 40 帧", "均匀抽帧：40 -> 31，跳过 9 帧",
  "目标时长：1.02 秒", "视频时长：1.033 秒", "成片帧数：31"]) {
  assert(mixed.noticeLines.includes(expected), expected);
}

assert(!mixed.noticeLines.some(line => line.includes("录制帧质量") || line.includes("undefined 张/秒")));
