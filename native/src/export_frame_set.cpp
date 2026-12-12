#include "export_frame_set.h"
#include "export_color_frames.h"

#include <algorithm>
#include <charconv>
#include <cmath>
#include <fstream>
#include <iomanip>
#include <limits>
#include <sstream>
#include <stdexcept>
#include <utility>

#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <wincodec.h>
#include <wrl/client.h>
#endif

#ifdef __APPLE__
#include "mac_image_io.h"
#include <CoreFoundation/CoreFoundation.h>
#include <CoreGraphics/CoreGraphics.h>
#include <ImageIO/ImageIO.h>
#endif

namespace ok_record {

namespace {

bool ParseIndexedSequenceFrame(
    const fs::path& framePath,
    const std::string& prefix,
    uint32_t minimumDigits,
    SequenceFrameRecord& record) {
    const std::string extension = NormalizeExtension(framePath);
    if (extension != kJpegFrameExtension && extension != ".jpeg" && extension != kPngFrameExtension) {
        return false;
    }

    const std::string stem = PathToUtf8(framePath.stem());
    if (stem.rfind(prefix, 0) != 0) {
        return false;
    }

    const size_t digitOffset = prefix.size();
    const size_t digitCount = stem.size() - digitOffset;
    if (digitCount < minimumDigits) {
        return false;
    }

    uint32_t value = 0;
    const auto end = stem.data() + stem.size();
    const auto parsed = std::from_chars(stem.data() + digitOffset, end, value);
    if (parsed.ptr != end) return false;
    if (parsed.ec == std::errc::result_out_of_range)
        throw std::runtime_error("Sequence frame index overflow: " + stem);
    if (value == 0) return false;

    record = {
        value,
        stem,
        framePath,
        prefix,
        static_cast<uint32_t>(digitCount),
        extension,
    };
    return true;
}

bool ParseExportableSequenceFrame(const fs::path& framePath, SequenceFrameRecord& record) {
    if (ParseIndexedSequenceFrame(framePath, "frame_", 6, record)) {
        return true;
    }
    return ParseStepFrame(framePath, record);
}

void ComputeOutputDimensionsForAspectGroup(
    const AspectRatioGroup& group,
    uint32_t maxEdge,
    uint32_t& outputWidth,
    uint32_t& outputHeight) {
    outputWidth = group.maxWidth;
    outputHeight = group.maxHeight;
    const uint32_t longEdge = std::max(outputWidth, outputHeight);
    if (longEdge > maxEdge) {
        const double scale = static_cast<double>(maxEdge) / longEdge;
        outputWidth = static_cast<uint32_t>(std::llround(static_cast<double>(outputWidth) * scale));
        outputHeight = static_cast<uint32_t>(std::llround(static_cast<double>(outputHeight) * scale));
    }
    outputWidth = MakeEvenDimension(outputWidth);
    outputHeight = MakeEvenDimension(outputHeight);
}

void PrepareExportFrameSet(
    ExportFrameSet& set,
    const AspectRatioSummary& ratios,
    const std::string& mode,
    const std::string& key,
    uint32_t maxEdge,
    const std::atomic_bool* cancelled) {
    CheckExportCancelled(cancelled);
    const auto& groups = ratios.groups;
    const bool mixed = groups.size() > 1;
    if (mode == "strict" && mixed) {
        throw std::runtime_error(u8"检测到多种画幅比例，请重新扫描并选择导出方式。\n"
            "Source contains mixed aspect ratios. Choose pad or majority export.");
    }

    const auto* selected = &groups.front();
    if (mode == "majority") {
        // Checking the files again protects the confirmed choice if the
        // source has changed since the panel scanned it.
        if (!key.empty()) {
            const auto match = std::find_if(groups.begin(), groups.end(), [&](const auto& group) {
                return group.key == key && group.frameCount == ratios.majorityFrameCount;
            });
            if (match == groups.end())
                throw std::runtime_error(u8"源帧比例已变化，请重新确认要导出的比例。\n"
                    "The selected aspect ratio no longer has the most frames");
            selected = &*match;
        } else if (mixed && groups[1].frameCount == ratios.majorityFrameCount) {
            throw std::runtime_error(u8"有多个比例的帧数并列最多，请选择要导出的比例。\n"
                "Tied aspect ratios require an explicit aspectRatioKey");
        }
        if (mixed) {
            auto& frames = set.frames;
            const auto removed = std::remove_if(frames.begin(), frames.end(), [&](const ExportFrame& frame) {
                CheckExportCancelled(cancelled);
                return BuildAspectRatioKey(frame.metadata.width, frame.metadata.height) != selected->key;
            });
            set.aspectExcludedFrameCount = static_cast<uint32_t>(frames.end() - removed);
            frames.erase(removed, frames.end());
        }
    }
    set.metadata = set.frames.front().metadata;
    set.padToOutput = mixed && mode == "pad";
    ComputeOutputDimensionsForAspectGroup(*selected, maxEdge, set.outputWidth, set.outputHeight);
    set.tempDir = set.sessionRoot / "temp";
    set.exportsDir = set.sessionRoot / "exports";
    set.logsDir = set.sessionRoot / "logs";
    fs::create_directories(set.tempDir);
    fs::create_directories(set.exportsDir);
    fs::create_directories(set.logsDir);
}

#ifdef __APPLE__
void ThrowIfFalse(bool condition, const char* message) {
    if (!condition) {
        throw std::runtime_error(message);
    }
}
#endif

}  // namespace

fs::path GetRecordingsRootPath(const std::string& outputDir) {
    return PathFromUtf8(outputDir) / PathFromUtf8(kRecordingsRootDirName);
}

RecordingProjectInspection InspectRecordingProjectPath(const fs::path& selectedPath) {
    if (!fs::is_directory(selectedPath)) {
        throw std::runtime_error("Selected project path is not a directory: " + PathToUtf8(selectedPath));
    }

    fs::path selected = selectedPath.lexically_normal();
    if (selected.filename().empty() && selected.has_relative_path()) {
        selected = selected.parent_path();
    }
    const fs::path recordingFolderName = PathFromUtf8(kRecordingsRootDirName);
    fs::path outputDir;
    if (selected.filename() == "frames" && selected.parent_path().filename() == recordingFolderName) {
        outputDir = selected.parent_path().parent_path();
    } else if (selected.filename() == recordingFolderName) {
        outputDir = selected.parent_path();
    } else if (fs::is_directory(selected / recordingFolderName)) {
        outputDir = selected;
    } else if (selected.filename().string().rfind("OK-Record_", 0) == 0) {
        return {"ambiguous", selected, "Project-named folder has no recording structure"};
    } else {
        return {"ordinary", {}, ""};
    }

    const fs::path recordingsRoot = outputDir / recordingFolderName;
    if (fs::exists(recordingsRoot / "recovery" / "clear-in-progress.txt")) {
        return {"ambiguous", outputDir, "Recording clear was interrupted; retry clear_recording"};
    }
    const fs::path manifestPath = recordingsRoot / "manifest.json";
    if (fs::exists(manifestPath) && fs::is_regular_file(manifestPath)) {
        std::ifstream stream(manifestPath, std::ios::binary);
        if (!stream) {
            throw std::runtime_error("Unable to open recording manifest: " + PathToUtf8(manifestPath));
        }
        std::ostringstream text;
        text << stream.rdbuf();
        if (!stream.good() && !stream.eof()) {
            throw std::runtime_error("Unable to read recording manifest: " + PathToUtf8(manifestPath));
        }
        if (IsRecordingManifestJson(text.str())) {
            return {"managed", outputDir, ""};
        }
    }

    const fs::path framesDir = recordingsRoot / "frames";
    if (fs::is_directory(framesDir)) {
        for (const auto& entry : fs::directory_iterator(framesDir)) {
            if (!entry.is_regular_file() || NormalizeExtension(entry.path()) != kMetadataExtension) continue;
            const std::string frameName = entry.path().stem().string();
            uint32_t frameIndex = 0;
            if (!ParseFrameIndex(framesDir / (frameName + kJpegFrameExtension), frameIndex)) continue;

            std::ifstream stream(entry.path(), std::ios::binary);
            if (!stream) {
                throw std::runtime_error("Unable to open frame metadata: " + PathToUtf8(entry.path()));
            }
            std::ostringstream text;
            text << stream.rdbuf();
            if (!stream.good() && !stream.eof()) {
                throw std::runtime_error("Unable to read frame metadata: " + PathToUtf8(entry.path()));
            }
            try {
                if (ReadFrameMetadata(text.str()).frameIndex == frameIndex) {
                    return {"managed", outputDir, ""};
                }
            } catch (const std::runtime_error&) {
                // A damaged sidecar is not enough evidence to mutate this directory.
            }
        }
    }
    return {"ambiguous", outputDir, "Recording structure has no valid v1 manifest or frame sidecar"};
}

bool IsSupportedAspectRatioMode(const std::string& mode) {
    return mode == "strict" || mode == "pad" || mode == "majority";
}

std::string FormatStepFrameName(uint32_t frameIndex) {
    std::ostringstream name;
    name << kStepFrameFilenamePrefix;
    name.width(kStepFrameIndexDigits);
    name.fill('0');
    name << frameIndex;
    return name.str();
}

bool ParseStepFrame(const fs::path& framePath, SequenceFrameRecord& record) {
    return ParseIndexedSequenceFrame(framePath, kStepFrameFilenamePrefix, kStepFrameIndexDigits, record);
}

StepFrameSummary ScanStepFrames(const fs::path& framesDir) {
    StepFrameSummary summary;
    if (!fs::exists(framesDir)) return summary;
    if (!fs::is_directory(framesDir))
        throw std::runtime_error("Step output path is not a directory: " + PathToUtf8(framesDir));

    // Restoring and appending a step only need names. Gaps left by the artist
    // are allowed here; the stricter export scan checks sequence continuity.
    for (const auto& entry : fs::directory_iterator(framesDir)) {
        SequenceFrameRecord frame;
        if (!entry.is_regular_file() || !ParseStepFrame(entry.path(), frame)) continue;
        ++summary.frameCount;
        if (frame.frameIndex > summary.lastFrameIndex) {
            summary.lastFrameIndex = frame.frameIndex;
            summary.lastFramePath = std::move(frame.framePath);
        }
    }
    return summary;
}

uint32_t StepFrameSummary::NextIndex() const {
    if (lastFrameIndex == std::numeric_limits<uint32_t>::max())
        throw std::runtime_error("Step frame index overflow");
    return lastFrameIndex + 1;
}

std::vector<SequenceFrameRecord> CollectExportableSequenceFrames(
    const fs::path& framesDir,
    const std::atomic_bool* cancelled) {
    std::vector<SequenceFrameRecord> frames;
    if (!fs::exists(framesDir)) {
        return frames;
    }
    if (!fs::is_directory(framesDir)) {
        throw std::runtime_error("Sequence path is not a directory: " + PathToUtf8(framesDir));
    }

    for (const auto& entry : fs::directory_iterator(framesDir)) {
        CheckExportCancelled(cancelled);
        if (!entry.is_regular_file()) {
            continue;
        }
        SequenceFrameRecord frame;
        if (ParseExportableSequenceFrame(entry.path(), frame)) {
            frames.push_back(std::move(frame));
        }
    }

    std::sort(frames.begin(), frames.end(), [](const SequenceFrameRecord& lhs, const SequenceFrameRecord& rhs) {
        return lhs.frameIndex < rhs.frameIndex;
    });
    if (frames.empty()) {
        return frames;
    }

    const std::string prefix = frames.front().filenamePrefix;
    const std::string extension = frames.front().frameExtension;
    const size_t minimumDigits = frames.front().indexDigits;
    uint32_t expectedIndex = frames.front().frameIndex;
    for (const SequenceFrameRecord& frame : frames) {
        CheckExportCancelled(cancelled);
        // A fixed padding width is a minimum: step_999 is followed by step_1000.
        const size_t digits = std::max(minimumDigits, std::to_string(frame.frameIndex).size());
        if (frame.filenamePrefix != prefix || frame.frameExtension != extension || frame.indexDigits != digits) {
            throw std::runtime_error("Sequence directory contains mixed frame naming or image formats: " + PathToUtf8(framesDir));
        }
        if (frame.frameIndex != expectedIndex) {
            throw std::runtime_error("Sequence frame numbers are not contiguous at: " + frame.frameName);
        }
        ++expectedIndex;
    }
    return frames;
}

FrameStorageSpec GetSequenceFrameStorageSpec(const SequenceFrameRecord& frame) {
    if (frame.frameExtension == kPngFrameExtension) {
        return {kFrameStoragePng, kPngFrameExtension};
    }
    return {kFrameStorageJpeg, frame.frameExtension};
}

fs::path GetSequenceExportRoot(const fs::path& framesDir) {
    if (framesDir.filename() == "frames" && framesDir.has_parent_path()) {
        return framesDir.parent_path();
    }
    return framesDir;
}

uint32_t MakeEvenDimension(uint32_t value) {
    if (value <= 2) {
        return 2;
    }
    return (value % 2 == 0) ? value : value - 1;
}

namespace {

struct ImageDimensions {
    uint32_t width = 0;
    uint32_t height = 0;
};

class SequenceDimensionReader {
public:
    ImageDimensions Read(const fs::path& imagePath) const;
#ifdef _WIN32
    SequenceDimensionReader() {
        CheckWicResult(
            CoCreateInstance(CLSID_WICImagingFactory, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&factory)),
            "Unable to create WIC imaging factory");
    }

private:
    WicApartment com;
    Microsoft::WRL::ComPtr<IWICImagingFactory> factory;
#endif
};

#ifdef _WIN32
ImageDimensions SequenceDimensionReader::Read(const fs::path& imagePath) const {
    using Microsoft::WRL::ComPtr;
    ComPtr<IWICBitmapDecoder> decoder;
    CheckWicResult(
        factory->CreateDecoderFromFilename(
            imagePath.wstring().c_str(),
            nullptr,
            GENERIC_READ,
            WICDecodeMetadataCacheOnDemand,
            &decoder),
        "Unable to open sequence frame for dimension read");

    ComPtr<IWICBitmapFrameDecode> frame;
    CheckWicResult(decoder->GetFrame(0, &frame), "Unable to read first image frame");

    UINT width = 0;
    UINT height = 0;
    CheckWicResult(frame->GetSize(&width, &height), "Unable to read image dimensions");
    GUID container{};
    CheckWicResult(decoder->GetContainerFormat(&container), "Unable to identify image format");
    if (container == GUID_ContainerFormatJpeg && (ReadJpegOrientation(frame.Get()) & WICBitmapTransformRotate90))
        std::swap(width, height);
    return {width, height};
}
#elif defined(__APPLE__)
ImageDimensions SequenceDimensionReader::Read(const fs::path& imagePath) const {
    CfPtr<CFURLRef> url(CreateFileUrl(imagePath));
    ThrowIfFalse(static_cast<bool>(url), "Unable to create image URL for dimension read");

    CfPtr<CGImageSourceRef> source(CGImageSourceCreateWithURL(url.get(), nullptr));
    ThrowIfFalse(static_cast<bool>(source), "Unable to open sequence frame for dimension read");

    CfPtr<CGImageRef> image(CGImageSourceCreateImageAtIndex(source.get(), 0, nullptr));
    ThrowIfFalse(static_cast<bool>(image), "Unable to read first image frame");

    ImageDimensions dimensions{static_cast<uint32_t>(CGImageGetWidth(image.get())),
        static_cast<uint32_t>(CGImageGetHeight(image.get()))};
    const int orientation = ReadImageOrientation(source.get());
    if (orientation >= 5 && orientation <= 8) std::swap(dimensions.width, dimensions.height);
    return dimensions;
}
#else
ImageDimensions SequenceDimensionReader::Read(const fs::path& imagePath) const {
    (void)imagePath;
    throw std::runtime_error("Image dimension probing is not implemented on this platform");
}
#endif

}  // namespace

AspectRatioSummary AnalyzeSequenceFrames(
    const std::vector<SequenceFrameRecord>& frames,
    std::vector<ExportFrame>* exportFrames,
    const std::atomic_bool* cancelled) {
    AspectRatioSummary ratios;
    if (frames.empty()) return ratios;
    const auto storage = GetSequenceFrameStorageSpec(frames.front());
    if (exportFrames) exportFrames->reserve(frames.size());
    SequenceDimensionReader reader;
    for (const auto& frame : frames) {
        CheckExportCancelled(cancelled);
        const auto dimensions = reader.Read(frame.framePath);
        if (!dimensions.width || !dimensions.height)
            throw std::runtime_error("Unable to read sequence frame dimensions: " + PathToUtf8(frame.framePath));
        ratios.Add(dimensions.width, dimensions.height);
        if (!exportFrames) continue;
        FrameMetadata metadata;
        metadata.width = dimensions.width;
        metadata.height = dimensions.height;
        metadata.components = 4;
        metadata.componentSize = 8;
        metadata.pixelFormat = "encoded";
        metadata.frameStorageFormat = storage.storageFormat;
        metadata.frameExtension = storage.frameExtension;
        exportFrames->push_back({frame.frameIndex, frame.frameName, frame.framePath, {}, std::move(metadata)});
    }
    ratios.Finish();
    return ratios;
}

ExportFrameSet BuildTimelineExportFrameSet(
    const TimelineExportFrameSetRequest& request,
    TailRecoveryResult* recovery,
    const std::atomic_bool* cancelled) {
    CheckExportCancelled(cancelled);
    ExportFrameSet set;
    set.sessionRoot = GetRecordingsRootPath(request.outputDir);
    set.sourcePath = set.sessionRoot;
    set.framesDir = set.sessionRoot / "frames";
    if (!fs::is_directory(set.sessionRoot)) {
        throw std::runtime_error("Export recording timeline directory does not exist: " + PathToUtf8(set.sessionRoot));
    }

    // Report completed recovery even if a later check fails or the user cancels.
    auto committed = RecoverAndCollectCommittedFrames(set.framesDir, recovery ? *recovery : set.tailRecovery, cancelled);
    if (recovery) set.tailRecovery = *recovery;
    CheckExportCancelled(cancelled);
    if (committed.empty()) {
        throw std::runtime_error("Export recording timeline has no completed frames: " + PathToUtf8(set.sessionRoot));
    }

    set.frames.reserve(committed.size());
    AspectRatioSummary ratios;
    uint32_t expectedFrameIndex = 1;
    for (auto& frame : committed) {
        CheckExportCancelled(cancelled);
        if (frame.frameIndex != expectedFrameIndex) {
            throw std::runtime_error("Frame sequence is not contiguous at: " + frame.frameName);
        }
        ++expectedFrameIndex;

        FrameMetadata metadata = ReadFrameMetadata(frame.metadataJson);
        if (set.frames.empty()) {
            if (!IsEightBitRgbSourceMetadata(metadata)) {
                throw std::runtime_error("Current export only supports frames captured from 8-bit RGB or RGBA source pixels");
            }
            set.storageSpec = GetFrameStorageSpecFromMetadata(metadata);
        } else if (!IsTimelineFrameFormatCompatible(set.frames.front().metadata, metadata)) {
            throw std::runtime_error("Export frame metadata is inconsistent: " + PathToUtf8(frame.metadataPath));
        }
        ratios.Add(metadata.width, metadata.height);
        set.frames.push_back({frame.frameIndex, std::move(frame.frameName), std::move(frame.framePath),
            std::move(frame.metadataPath), std::move(metadata)});
    }
    ratios.Finish();
    PrepareExportFrameSet(set, ratios, request.aspectRatioMode, request.aspectRatioKey, request.maxWidth, cancelled);
    return set;
}

ExportFrameSet BuildSequenceExportFrameSet(
    const SequenceExportFrameSetRequest& request,
    const std::atomic_bool* cancelled) {
    CheckExportCancelled(cancelled);
    const fs::path framesDir = PathFromUtf8(request.framesDir);
    const std::vector<SequenceFrameRecord> sequenceFrames = CollectExportableSequenceFrames(framesDir, cancelled);
    if (sequenceFrames.empty()) {
        throw std::runtime_error("Sequence directory has no exportable frames: " + PathToUtf8(framesDir));
    }

    ExportFrameSet set;
    set.sourceType = "directory";
    set.sourcePath = framesDir;
    set.framesDir = framesDir;
    set.sessionRoot = GetSequenceExportRoot(framesDir);
    set.storageSpec = GetSequenceFrameStorageSpec(sequenceFrames.front());
    const auto ratios = AnalyzeSequenceFrames(sequenceFrames, &set.frames, cancelled);
    PrepareExportFrameSet(set, ratios, request.aspectRatioMode, request.aspectRatioKey, request.maxWidth, cancelled);
    return set;
}

}  // namespace ok_record
