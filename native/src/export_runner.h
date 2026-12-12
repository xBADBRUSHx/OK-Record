#pragma once

#include "export_progress.h"
#include "export_cancel.h"
#include "storage_recovery.h"

#include <cstdint>
#include <atomic>
#include <filesystem>
#include <string>
#include <vector>

namespace ok_record {

namespace fs = std::filesystem;

struct ExportFrame {
    uint32_t frameIndex = 0;
    std::string frameName;
    fs::path framePath;
    fs::path metadataPath;
    FrameMetadata metadata;
};

struct ExportFrameSet {
    fs::path sessionRoot;
    fs::path framesDir;
    fs::path tempDir;
    fs::path exportsDir;
    fs::path logsDir;
    std::vector<ExportFrame> frames;
    FrameMetadata metadata;
    FrameStorageSpec storageSpec;
    uint32_t outputWidth = 0;
    uint32_t outputHeight = 0;
    bool padToOutput = false;
    std::string sourceType = "timeline";
    fs::path sourcePath;
    TailRecoveryResult tailRecovery;
    uint32_t aspectExcludedFrameCount = 0;
};

struct NativeFfmpegExportRequest {
    double targetDurationSeconds = 10.0;
    uint32_t outputFps = 30;
    uint32_t crf = 18;
    std::string exportIdSuffix;
};

struct NativeFfmpegExportResult {
    fs::path ffmpegPath;
    fs::path outputPath;
    fs::path logPath;
    fs::path progressPath;
    std::string filter;
    double holdSeconds = 0.0;
    double targetDurationSeconds = 0.0;
    double actualDurationSeconds = 0.0;
    uint32_t sourceFrameCount = 0;
    uint32_t aspectExcludedFrameCount = 0;
    uint32_t exportedFrameCount = 0;
    uint32_t skippedFrameCount = 0;
    bool samplingApplied = false;
    FfmpegExportProgress progress;
};

fs::path ResolveBundledFfmpegPathFromModulePath(const fs::path& modulePath);
fs::path ResolveFfmpegPath();
NativeFfmpegExportResult RunNativeFfmpegExport(
    const ExportFrameSet& frameSet,
    const NativeFfmpegExportRequest& request,
    const std::atomic_bool* cancelled = nullptr,
    const ExportProgressCallback& reportProgress = {});

}  // namespace ok_record
