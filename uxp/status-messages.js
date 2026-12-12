"use strict";

const SECONDS_PER_MINUTE = 60;
const CAPTURE_DIAGNOSTICS_DEBUG = false;

function toFiniteNumber(value, fallbackValue = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallbackValue;
}

function clampNumber(value, fallbackValue, minValue, maxValue) {
  const number = toFiniteNumber(value, fallbackValue);
  return Math.max(minValue, Math.min(maxValue, number));
}

function formatNumberValue(value, precision = 3) {
  const scale = 10 ** precision;
  const rounded = Math.round(Number(value) * scale) / scale;
  if (!Number.isFinite(rounded)) {
    return "0";
  }
  return String(rounded).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
}

function formatSecondsValue(seconds) {
  const numericSeconds = Math.abs(Number(seconds));
  return formatNumberValue(seconds, numericSeconds > 0 && numericSeconds < 0.01 ? 6 : 3);
}

function formatIntervalSeconds(totalSeconds) {
  const minutes = Math.floor(totalSeconds / SECONDS_PER_MINUTE);
  const seconds = totalSeconds % SECONDS_PER_MINUTE;
  const parts = [];
  if (minutes > 0) {
    parts.push(`${minutes} 分`);
  }
  if (seconds > 0 || parts.length === 0) {
    parts.push(`${formatNumberValue(seconds)} 秒`);
  }
  return parts.join(" ");
}

function formatPercentValue(value) {
  const percent = clampNumber(value, 0, 0, 100);
  return `${percent >= 99.95 ? "100" : percent.toFixed(1)}%`;
}

function formatFrameStorageFormat(storageFormat, frameExtension) {
  const extension = frameExtension ? ` (${frameExtension})` : "";
  switch (storageFormat) {
    case "jpeg":
      return `JPEG${extension}`;
    case "png":
      return `PNG${extension}`;
    case "raw-rgba":
      return `Raw RGBA${extension}`;
    default:
      return `${storageFormat || "未知"}${extension}`;
  }
}

function createExportProgressSnapshot(result) {
  const targetDurationSeconds = toFiniteNumber(result.progressTargetDurationSeconds, result.targetDurationSeconds || 0);
  return {
    schema: typeof result.progressSchema === "string" ? result.progressSchema : "",
    parsed: Boolean(result.progressParsed),
    status: typeof result.progressStatus === "string" ? result.progressStatus : "unknown",
    percent: clampNumber(result.progressPercent, 0, 0, 100),
    frame: Math.max(0, Math.floor(toFiniteNumber(result.progressFrame, 0))),
    fps: Math.max(0, toFiniteNumber(result.progressFps, 0)),
    outTimeSeconds: Math.max(0, toFiniteNumber(result.progressOutTimeSeconds, 0)),
    targetDurationSeconds: Math.max(0, targetDurationSeconds),
    totalSizeBytes: Math.max(0, toFiniteNumber(result.progressTotalSizeBytes, 0)),
    bitrate: typeof result.progressBitrate === "string" ? result.progressBitrate : "",
    speed: typeof result.progressSpeed === "string" ? result.progressSpeed : "",
  };
}

function formatExportProgress(progressLike) {
  const progress = Object.prototype.hasOwnProperty.call(progressLike || {}, "progressParsed") ?
    createExportProgressSnapshot(progressLike) :
    progressLike;
  if (!progress || !progress.parsed) {
    return "导出进度：未从 FFmpeg progress 文件解析到进度";
  }

  const parts = [
    `导出进度：${formatPercentValue(progress.percent)}`,
    `状态 ${formatExportProgressStatus(progress.status)}`,
  ];
  if (progress.outTimeSeconds > 0 && progress.targetDurationSeconds > 0) {
    parts.push(`时长 ${formatIntervalSeconds(progress.outTimeSeconds)} / ${formatIntervalSeconds(progress.targetDurationSeconds)}`);
  }
  if (progress.frame > 0) {
    parts.push(`帧 ${progress.frame}`);
  }
  if (progress.speed) {
    parts.push(`速度 ${progress.speed}`);
  }
  return parts.join("，");
}

function formatExportProgressStatus(status) {
  if (status === "end") {
    return "完成";
  }
  if (status === "continue") {
    return "进行中";
  }
  return status || "未知";
}

function logCaptureDiagnostics(scope, diagnostics) {
  if (!CAPTURE_DIAGNOSTICS_DEBUG) {
    return;
  }

  console.log(`[OK-Record] ${scope} diagnostics:`, diagnostics);
}

function formatError(error) {
  const message = error && error.message ? error.message : String(error);
  if (message.includes("FFmpeg was not found")) {
    return [
      "未找到 FFmpeg。请安装 FFmpeg，或下载 OK-Record 的 with-ffmpeg 免配置版。",
      "Windows 安装命令：winget install --id Gyan.FFmpeg.Essentials -e --source winget",
      "安装后请重启 Photoshop。",
    ].join("\n");
  }
  if (
    message.includes("JPEG frame storage currently requires 8-bit RGBA source pixels") ||
    message.includes("JPEG frame storage currently requires 8-bit RGB or RGBA source pixels") ||
    message.includes("PNG frame storage currently requires 8-bit RGBA source pixels") ||
    message.includes("PNG frame storage currently requires 8-bit RGB or RGBA source pixels") ||
    message.includes("Current export only supports frames captured from 8-bit RGBA source pixels") ||
    message.includes("Current export only supports frames captured from 8-bit RGB or RGBA source pixels")
  ) {
    return [
      "当前帧像素格式不符合保存或导出所需的 8 位 RGB 格式。",
      "请将错误详情与诊断包发送给开发者，检查像素转换或已有序列帧。",
    ].join("\n");
  }
  return message;
}

function buildExportSuccessMessages(options) {
  const result = options.result || {};
  const exportProfile = options.exportProfile || {};
  const sourceFrameCount = Math.max(0, Math.floor(toFiniteNumber(result.sourceFrameCount, result.frameCount || 0)));
  const exportedFrameCount = Math.max(0, Math.floor(toFiniteNumber(result.exportedFrameCount, sourceFrameCount)));
  const excluded = Math.max(0, Math.floor(Number(result.aspectExcludedFrameCount) || 0));
  const included = sourceFrameCount - excluded;
  const skippedFrameCount = Math.max(0, Math.floor(toFiniteNumber(result.skippedFrameCount, included - exportedFrameCount)));
  const samplingApplied = Boolean(result.samplingApplied) && exportedFrameCount > 0 && skippedFrameCount > 0;
  const targetDurationSeconds = toFiniteNumber(result.targetDurationSeconds, exportProfile.durationSeconds || 0);
  const duration = toFiniteNumber(result.actualDurationSeconds, targetDurationSeconds);
  const exportedFramesPerSecond = exportedFrameCount > 0 && duration > 0 ?
    exportedFrameCount / duration :
    0;
  const progressText = formatExportProgress(result);
  const frameStorageLine = result.inputFrameStorageFormat ?
    `序列格式：${formatFrameStorageFormat(result.inputFrameStorageFormat, result.inputFrameExtension)}` :
    "";
  const samplingLine = samplingApplied ?
    `均匀抽帧：${included} -> ${exportedFrameCount}，跳过 ${skippedFrameCount} 帧` :
    "";

  const noticeLines = [
    result.sourceType === "directory" ? "导出源：序列帧目录" : "导出源：录制时间线",
    `源路径：${result.sourcePath}`,
    `源帧数：${sourceFrameCount}`,
    excluded ? `按画幅排除：${excluded} 帧，保留 ${included} 帧` : "",
    samplingLine,
    `实际导出帧：${exportedFrameCount}`,
    result.encodedFrameCount ? `成片帧数：${result.encodedFrameCount}` : "",
    `目标时长：${formatIntervalSeconds(targetDurationSeconds)}`,
    `视频时长：${formatIntervalSeconds(duration)}`,
    `代表帧停留：${formatSecondsValue(result.holdSeconds)} 秒`,
    exportedFramesPerSecond > 0 ? `代表帧密度：${formatNumberValue(exportedFramesPerSecond)} 张/秒` : "",
    `输出帧率：${result.outputFps || exportProfile.outputFps} fps`,
    options.frameQualityLabel ? `录制帧质量：${options.frameQualityLabel}` : "",
    options.captureResolutionLabel ? `分辨率：${options.captureResolutionLabel}` : "",
    frameStorageLine,
    `输出尺寸：${result.outputWidth} x ${result.outputHeight}`,
    `输出文件：${options.outputFileName}`,
    `输出路径：${result.outputPath}`,
    progressText,
    result.logPath ? `日志：${result.logPath}` : "",
    result.progressPath ? `进度日志：${result.progressPath}` : "",
  ].filter(Boolean);

  return {
    noticeTitle: "导出完成",
    noticeLines,
    noticeTone: "success",
  };
}

function buildExportFailureMessages(errorText) {
  return {
    noticeTitle: "导出失败",
    noticeLines: [errorText],
    noticeTone: "error",
  };
}

module.exports = {
  buildExportFailureMessages,
  buildExportSuccessMessages,
  createExportProgressSnapshot,
  formatError,
  formatExportProgress,
  formatFrameStorageFormat,
  formatIntervalSeconds,
  formatNumberValue,
  formatSecondsValue,
  logCaptureDiagnostics,
};
