#pragma once

#include "aspect_ratio.h"
#include "export_runner.h"
#include "storage_recovery.h"

#include <cstdint>
#include <filesystem>
#include <string>
#include <vector>

namespace ok_record {

namespace fs = std::filesystem;

inline constexpr const char* kStepFrameFilenamePrefix = "step_";
inline constexpr uint32_t kStepFrameIndexDigits = 3;
inline constexpr const char* kRecordingsRootDirName = u8"延时录制_Recordings";

struct TimelineExportFrameSetRequest {
    std::string outputDir;
    std::string aspectRatioMode = "strict";
    uint32_t maxWidth = 1920;
    std::string aspectRatioKey;
};

struct SequenceExportFrameSetRequest {
    std::string framesDir;
    std::string aspectRatioMode = "strict";
    uint32_t maxWidth = 1920;
    std::string aspectRatioKey;
};

struct SequenceFrameRecord {
    uint32_t frameIndex = 0;
    std::string frameName;
    fs::path framePath;
    std::string filenamePrefix;
    uint32_t indexDigits = 0;
    std::string frameExtension;
};

struct StepFrameSummary {
    uint32_t frameCount = 0;
    uint32_t lastFrameIndex = 0;
    fs::path lastFramePath;
    uint32_t NextIndex() const;
};

struct RecordingProjectInspection {
    std::string kind;
    fs::path outputDir;
    std::string reason;
};

fs::path GetRecordingsRootPath(const std::string& outputDir);
RecordingProjectInspection InspectRecordingProjectPath(const fs::path& selectedPath);
bool IsSupportedAspectRatioMode(const std::string& mode);
std::string FormatStepFrameName(uint32_t frameIndex);
bool ParseStepFrame(const fs::path& framePath, SequenceFrameRecord& record);
StepFrameSummary ScanStepFrames(const fs::path& framesDir);
std::vector<SequenceFrameRecord> CollectExportableSequenceFrames(
    const fs::path& framesDir,
    const std::atomic_bool* cancelled = nullptr);
FrameStorageSpec GetSequenceFrameStorageSpec(const SequenceFrameRecord& frame);
fs::path GetSequenceExportRoot(const fs::path& framesDir);
uint32_t MakeEvenDimension(uint32_t value);
AspectRatioSummary AnalyzeSequenceFrames(
    const std::vector<SequenceFrameRecord>& frames,
    std::vector<ExportFrame>* exportFrames = nullptr,
    const std::atomic_bool* cancelled = nullptr);
ExportFrameSet BuildTimelineExportFrameSet(
    const TimelineExportFrameSetRequest& request,
    TailRecoveryResult* recovery = nullptr,
    const std::atomic_bool* cancelled = nullptr);
ExportFrameSet BuildSequenceExportFrameSet(
    const SequenceExportFrameSetRequest& request,
    const std::atomic_bool* cancelled = nullptr);

}  // namespace ok_record
