#include "export_frame_set.h"
#include "export_runner.h"
#include "rgb_icc_profile.h"

#include <array>
#include <cassert>
#include <cstdlib>
#include <chrono>
#include <exception>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <sstream>
#include <string>
#include <vector>

namespace fs = std::filesystem;

#ifdef _WIN32
void AssertCapturedFrameColors(const fs::path& root);
#endif

namespace {

std::string UniqueSuffix() {
    return std::to_string(std::chrono::high_resolution_clock::now().time_since_epoch().count());
}

void WriteBytes(const fs::path& path, const std::vector<uint8_t>& bytes) {
    std::ofstream stream(path, std::ios::binary);
    assert(stream);
    stream.write(reinterpret_cast<const char*>(bytes.data()), static_cast<std::streamsize>(bytes.size()));
    assert(stream);
}

void WriteText(const fs::path& path, const std::string& text) {
    std::ofstream stream(path, std::ios::binary);
    assert(stream);
    stream << text;
    assert(stream);
}

std::string ReadText(const fs::path& path) {
    std::ifstream stream(path, std::ios::binary);
    assert(stream);
    return std::string(std::istreambuf_iterator<char>(stream), std::istreambuf_iterator<char>());
}

template <typename Callback>
void ExpectThrowsContaining(Callback callback, const std::string& needle) {
    try {
        callback();
    } catch (const std::exception& exception) {
        const std::string message = exception.what();
        if (message.find(needle) == std::string::npos) {
            throw std::runtime_error("Expected exception containing '" + needle + "', got: " + message);
        }
        return;
    }

    throw std::runtime_error("Expected exception containing '" + needle + "'");
}

std::vector<uint8_t> MakeTinyPng() {
    return {
        137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82,
        0, 0, 0, 2, 0, 0, 0, 2, 8, 6, 0, 0, 0, 114, 182, 13,
        36, 0, 0, 0, 1, 115, 82, 71, 66, 0, 174, 206, 28, 233, 0,
        0, 0, 4, 103, 65, 77, 65, 0, 0, 177, 143, 11, 252, 97, 5,
        0, 0, 0, 9, 112, 72, 89, 115, 0, 0, 14, 195, 0, 0, 14,
        195, 1, 199, 111, 168, 100, 0, 0, 0, 19, 73, 68, 65, 84,
        24, 87, 99, 248, 207, 0, 68, 32, 8, 164, 129, 224, 255, 127,
        0, 73, 200, 9, 247, 139, 53, 44, 127, 0, 0, 0, 0, 73, 69,
        78, 68, 174, 66, 96, 130,
    };
}

std::vector<uint8_t> MakeTinyJpeg() {
    return {
        255, 216, 255, 224, 0, 16, 74, 70, 73, 70, 0, 1, 1, 1, 0, 96,
        0, 96, 0, 0, 255, 219, 0, 67, 0, 8, 6, 6, 7, 6, 5, 8,
        7, 7, 7, 9, 9, 8, 10, 12, 20, 13, 12, 11, 11, 12, 25, 18,
        19, 15, 20, 29, 26, 31, 30, 29, 26, 28, 28, 32, 36, 46, 39, 32,
        34, 44, 35, 28, 28, 40, 55, 41, 44, 48, 49, 52, 52, 52, 31, 39,
        57, 61, 56, 50, 60, 46, 51, 52, 50, 255, 219, 0, 67, 1, 9, 9,
        9, 12, 11, 12, 24, 13, 13, 24, 50, 33, 28, 33, 50, 50, 50, 50,
        50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50,
        50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50,
        50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 255, 192,
        0, 17, 8, 0, 2, 0, 2, 3, 1, 34, 0, 2, 17, 1, 3, 17,
        1, 255, 196, 0, 31, 0, 0, 1, 5, 1, 1, 1, 1, 1, 1, 0,
        0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9,
        10, 11, 255, 196, 0, 181, 16, 0, 2, 1, 3, 3, 2, 4, 3, 5,
        5, 4, 4, 0, 0, 1, 125, 1, 2, 3, 0, 4, 17, 5, 18, 33,
        49, 65, 6, 19, 81, 97, 7, 34, 113, 20, 50, 129, 145, 161, 8, 35,
        66, 177, 193, 21, 82, 209, 240, 36, 51, 98, 114, 130, 9, 10, 22, 23,
        24, 25, 26, 37, 38, 39, 40, 41, 42, 52, 53, 54, 55, 56, 57, 58,
        67, 68, 69, 70, 71, 72, 73, 74, 83, 84, 85, 86, 87, 88, 89, 90,
        99, 100, 101, 102, 103, 104, 105, 106, 115, 116, 117, 118, 119, 120, 121, 122,
        131, 132, 133, 134, 135, 136, 137, 138, 146, 147, 148, 149, 150, 151, 152, 153,
        154, 162, 163, 164, 165, 166, 167, 168, 169, 170, 178, 179, 180, 181, 182, 183,
        184, 185, 186, 194, 195, 196, 197, 198, 199, 200, 201, 202, 210, 211, 212, 213,
        214, 215, 216, 217, 218, 225, 226, 227, 228, 229, 230, 231, 232, 233, 234, 241,
        242, 243, 244, 245, 246, 247, 248, 249, 250, 255, 196, 0, 31, 1, 0, 3,
        1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 1,
        2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 255, 196, 0, 181, 17, 0,
        2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 119, 0,
        1, 2, 3, 17, 4, 5, 33, 49, 6, 18, 65, 81, 7, 97, 113, 19,
        34, 50, 129, 8, 20, 66, 145, 161, 177, 193, 9, 35, 51, 82, 240, 21,
        98, 114, 209, 10, 22, 36, 52, 225, 37, 241, 23, 24, 25, 26, 38, 39,
        40, 41, 42, 53, 54, 55, 56, 57, 58, 67, 68, 69, 70, 71, 72, 73,
        74, 83, 84, 85, 86, 87, 88, 89, 90, 99, 100, 101, 102, 103, 104, 105,
        106, 115, 116, 117, 118, 119, 120, 121, 122, 130, 131, 132, 133, 134, 135, 136,
        137, 138, 146, 147, 148, 149, 150, 151, 152, 153, 154, 162, 163, 164, 165, 166,
        167, 168, 169, 170, 178, 179, 180, 181, 182, 183, 184, 185, 186, 194, 195, 196,
        197, 198, 199, 200, 201, 202, 210, 211, 212, 213, 214, 215, 216, 217, 218, 226,
        227, 228, 229, 230, 231, 232, 233, 234, 242, 243, 244, 245, 246, 247, 248, 249,
        250, 255, 218, 0, 12, 3, 1, 0, 2, 17, 3, 17, 0, 63, 0, 245,
        143, 7, 233, 122, 124, 222, 9, 208, 101, 150, 198, 213, 228, 125, 58, 221,
        153, 218, 21, 37, 137, 141, 114, 73, 199, 38, 138, 40, 175, 158, 173, 252,
        89, 122, 179, 229, 113, 31, 198, 159, 171, 252, 207, 255, 217,
    };
}

std::string ExportFrameMetadataJson(
    uint32_t frameIndex,
    uint32_t width,
    uint32_t height,
    size_t encodedByteLength,
    const std::string& extension = ".jpg") {
    const uint64_t sourceByteLength = static_cast<uint64_t>(width) * height * 4;
    const std::string storageFormat = extension == ".png" ? ok_record::kFrameStoragePng : ok_record::kFrameStorageJpeg;
    const std::string frameQualityPreset = extension == ".png" ? ok_record::kFrameQualityLossless : ok_record::kFrameQualityDefault;
    const uint32_t jpegQuality = extension == ".png" ? 0 : 80;

    std::ostringstream json;
    json << "{\n";
    json << "  \"schema\": \"ok-record.frame.v1\",\n";
    json << "  \"sessionId\": \"" << ok_record::kRecordingTimelineId << "\",\n";
    json << "  \"frameIndex\": " << frameIndex << ",\n";
    json << "  \"capturedAt\": \"2026-06-04T00:00:00.000Z\",\n";
    json << "  \"frameStorageFormat\": \"" << storageFormat << "\",\n";
    json << "  \"frameExtension\": \"" << extension << "\",\n";
    json << "  \"frameQualityPreset\": \"" << frameQualityPreset << "\",\n";
    json << "  \"jpegQuality\": " << jpegQuality << ",\n";
    json << "  \"width\": " << width << ",\n";
    json << "  \"height\": " << height << ",\n";
    json << "  \"components\": 4,\n";
    json << "  \"componentSize\": 8,\n";
    json << "  \"pixelFormat\": \"RGBA\",\n";
    json << "  \"colorSpace\": \"RGB\",\n";
    json << "  \"colorProfile\": \"sRGB\",\n";
    json << "  \"byteLength\": " << sourceByteLength << ",\n";
    json << "  \"sourceByteLength\": " << sourceByteLength << ",\n";
    json << "  \"encodedByteLength\": " << encodedByteLength << "\n";
    json << "}\n";
    return json.str();
}

void WriteCommittedExportFrame(
    const fs::path& framesDir,
    uint32_t frameIndex,
    uint32_t width,
    uint32_t height,
    const std::vector<uint8_t>& bytes) {
    fs::create_directories(framesDir);
    const std::string frameName = ok_record::FormatFrameName(frameIndex);
    WriteBytes(framesDir / (frameName + ".jpg"), bytes);
    WriteText(framesDir / (frameName + ".json"), ExportFrameMetadataJson(frameIndex, width, height, bytes.size()));
}

void AssertTimelinePresetDimensions(const fs::path& root) {
    using namespace ok_record;
    const auto project = root / "4k-timeline";
    const auto frames = GetRecordingsRootPath(PathToUtf8(project)) / "frames";
    const auto check = [&](uint32_t width, uint32_t height, uint32_t expectedWidth, uint32_t expectedHeight) {
        WriteCommittedExportFrame(frames, 1, width, height, MakeTinyJpeg());
        const auto set = BuildTimelineExportFrameSet({PathToUtf8(project), "strict", 3840});
        assert(set.outputWidth == expectedWidth && set.outputHeight == expectedHeight);
    };
    check(2000, 3000, 2000, 3000);
    check(3000, 2000, 3000, 2000);
    check(4000, 6000, 2560, 3840);
    check(6000, 4000, 3840, 2560);
    check(3840, 5760, 2560, 3840);
}

void AssertTimelineFrameSetDiscovery(const fs::path& root) {
    using namespace ok_record;

    const fs::path outputDir = root / "timeline-frame-set";
    const fs::path framesDir = GetRecordingsRootPath(PathToUtf8(outputDir)) / "frames";
    const std::vector<uint8_t> encodedBytes = {1, 2, 3, 4, 5, 6};
    WriteCommittedExportFrame(framesDir, 1, 4, 2, encodedBytes);
    WriteCommittedExportFrame(framesDir, 2, 2, 2, encodedBytes);
    WriteCommittedExportFrame(framesDir, 3, 4, 2, encodedBytes);

    TimelineExportFrameSetRequest strictRequest;
    strictRequest.outputDir = PathToUtf8(outputDir);
    strictRequest.aspectRatioMode = "strict";
    strictRequest.maxWidth = 1920;
    ExpectThrowsContaining([&]() {
        (void)BuildTimelineExportFrameSet(strictRequest);
    }, "mixed aspect ratios");

    TimelineExportFrameSetRequest padRequest = strictRequest;
    padRequest.aspectRatioMode = "pad";
    const ExportFrameSet padFrameSet = BuildTimelineExportFrameSet(padRequest);
    assert(padFrameSet.frames.size() == 3);
    assert(padFrameSet.outputWidth == 4);
    assert(padFrameSet.outputHeight == 2);
    assert(padFrameSet.padToOutput);

    TimelineExportFrameSetRequest majorityRequest = strictRequest;
    majorityRequest.aspectRatioMode = "majority";
    const ExportFrameSet majorityFrameSet = BuildTimelineExportFrameSet(majorityRequest);
    assert(majorityFrameSet.frames.size() == 2);
    assert(majorityFrameSet.frames[0].frameIndex == 1);
    assert(majorityFrameSet.frames[1].frameIndex == 3);
    assert(!majorityFrameSet.padToOutput);
    assert(majorityFrameSet.aspectExcludedFrameCount == 1);

    majorityRequest.aspectRatioKey = "1:1";
    ExpectThrowsContaining([&] { BuildTimelineExportFrameSet(majorityRequest); }, "no longer has the most frames");
    WriteCommittedExportFrame(framesDir, 4, 8, 8, encodedBytes);
    const auto squares = BuildTimelineExportFrameSet(majorityRequest);
    assert(squares.outputWidth == 8 && squares.outputHeight == 8);
    assert(squares.frames.front().frameIndex == 2 && squares.frames.back().frameIndex == 4);
    majorityRequest.aspectRatioKey = "2:1";
    const auto landscape = BuildTimelineExportFrameSet(majorityRequest);
    assert(landscape.outputWidth == 4 && landscape.outputHeight == 2);
    assert(landscape.frames.front().frameIndex == 1 && landscape.frames.back().frameIndex == 3);
    majorityRequest.aspectRatioKey.clear();
    ExpectThrowsContaining([&] { BuildTimelineExportFrameSet(majorityRequest); }, "explicit aspectRatioKey");
    const auto padded = BuildTimelineExportFrameSet(padRequest);
    assert(padded.padToOutput && padded.frames.size() == 4 && padded.aspectExcludedFrameCount == 0);
}

void AssertTimelineTailRecoveryForExport(const fs::path& root) {
    using namespace ok_record;
    const fs::path outputDir = root / "timeline-tail-recovery-export";
    const fs::path framesDir = GetRecordingsRootPath(PathToUtf8(outputDir)) / "frames";
    const std::vector<uint8_t> frameBytes = {1, 2, 3, 4, 5, 6};
    WriteCommittedExportFrame(framesDir, 1, 4, 2, frameBytes);
    WriteCommittedExportFrame(framesDir, 2, 4, 2, frameBytes);
    WriteBytes(framesDir / "frame_000002.jpg", {1, 2, 3});

    TimelineExportFrameSetRequest request;
    request.outputDir = PathToUtf8(outputDir);
    const ExportFrameSet frameSet = BuildTimelineExportFrameSet(request);
    assert(frameSet.frames.size() == 1);
    assert(frameSet.frames.front().frameIndex == 1);
    assert(frameSet.tailRecovery.frames.size() == 1);
    assert(frameSet.tailRecovery.frames.front().reason == "frame-size-mismatch");
    assert(fs::exists(frameSet.tailRecovery.quarantineDir / "frames" / "frame_000002.jpg"));
    assert(BuildTimelineExportFrameSet(request).tailRecovery.frames.empty());

    // A later export failure must still report any quarantine already completed.
    WriteCommittedExportFrame(framesDir, 2, 2, 2, frameBytes);
    WriteCommittedExportFrame(framesDir, 3, 2, 2, frameBytes);
    WriteBytes(framesDir / "frame_000003.jpg", {4, 5, 6});
    TailRecoveryResult recovery;
    std::atomic_bool cancelled{true};
    ExpectThrowsContaining([&] { BuildTimelineExportFrameSet(request, &recovery, &cancelled); }, "Export cancelled");
    assert(recovery.frames.empty() && fs::exists(framesDir / "frame_000003.jpg"));
    cancelled = false;
    ExpectThrowsContaining([&] { BuildTimelineExportFrameSet(request, &recovery, &cancelled); }, "mixed aspect ratios");
    assert(recovery.frames.size() == 1 && recovery.frames.front().frameIndex == 3);
    assert(fs::exists(recovery.quarantineDir / "frames" / "frame_000003.jpg"));
}

void AssertTimelineMissingInitialFrameRejected(const fs::path& root) {
    using namespace ok_record;
    const fs::path outputDir = root / "timeline-missing-initial";
    const fs::path recordingsRoot = GetRecordingsRootPath(PathToUtf8(outputDir));
    const fs::path framesDir = recordingsRoot / "frames";
    const std::vector<uint8_t> frameBytes = {1, 2, 3, 4, 5, 6};
    WriteCommittedExportFrame(framesDir, 2, 4, 2, frameBytes);
    WriteCommittedExportFrame(framesDir, 3, 4, 2, frameBytes);
    const fs::path retainedImage = framesDir / "frame_000002.jpg";
    const fs::path retainedMetadata = framesDir / "frame_000002.json";
    const std::string retainedMetadataJson = ReadText(retainedMetadata);
    const std::string retainedLastMetadataJson = ReadText(framesDir / "frame_000003.json");

    TimelineExportFrameSetRequest request;
    request.outputDir = PathToUtf8(outputDir);
    request.aspectRatioMode = "strict";
    request.maxWidth = 1920;
    ExpectThrowsContaining([&] {
        (void)BuildTimelineExportFrameSet(request);
    }, "not contiguous at: frame_000002");
    assert(ReadText(retainedImage) == std::string(frameBytes.begin(), frameBytes.end()));
    assert(ReadText(retainedMetadata) == retainedMetadataJson);
    assert(ReadText(framesDir / "frame_000003.jpg") == std::string(frameBytes.begin(), frameBytes.end()));
    assert(ReadText(framesDir / "frame_000003.json") == retainedLastMetadataJson);
    assert(!fs::exists(recordingsRoot / "recovery"));
}

void AssertRecordingProjectInspection(const fs::path& root) {
    using namespace ok_record;
    const fs::path outputDir = root / "custom-project-name";
    const fs::path recordingsRoot = GetRecordingsRootPath(PathToUtf8(outputDir));
    const fs::path framesDir = recordingsRoot / "frames";
    WriteCommittedExportFrame(framesDir, 1, 4, 2, {1, 2, 3, 4, 5, 6});
    for (const fs::path& selected : {outputDir, recordingsRoot, framesDir}) {
        const RecordingProjectInspection inspection = InspectRecordingProjectPath(selected);
        assert(inspection.kind == "managed");
        assert(inspection.outputDir == outputDir);
        const RecordingProjectInspection trailingSeparator = InspectRecordingProjectPath(selected / "");
        assert(trailingSeparator.kind == "managed");
        assert(trailingSeparator.outputDir == outputDir);
        assert(!fs::exists(recordingsRoot / "recovery"));
    }

    const fs::path manifestOnlyRoot = root / "manifest-only-project";
    const fs::path manifestOnlyRecording = GetRecordingsRootPath(PathToUtf8(manifestOnlyRoot));
    fs::create_directories(manifestOnlyRecording);
    WriteText(manifestOnlyRecording / "manifest.json",
        "{\"schema\":\"ok-record.manifest.v1\",\"sessionId\":\"Timeline\","
        "\"frames\":[{\"metadata\":{\"future\":[1,{\"ok\":true}]}}]}");
    assert(InspectRecordingProjectPath(manifestOnlyRoot).kind == "managed");

    const fs::path ordinaryDir = root / "ordinary-images";
    fs::create_directories(ordinaryDir);
    WriteBytes(ordinaryDir / "frame_000001.jpg", {1, 2, 3});
    assert(InspectRecordingProjectPath(ordinaryDir).kind == "ordinary");

    const fs::path ambiguousRoot = root / "ambiguous-project";
    const fs::path ambiguousRecording = GetRecordingsRootPath(PathToUtf8(ambiguousRoot));
    fs::create_directories(ambiguousRecording / "frames");
    WriteBytes(ambiguousRecording / "frames" / "frame_000001.jpg", {1, 2, 3});
    WriteText(ambiguousRecording / "frames" / "frame_000001.json", "{\"schema\":\"ok-record.frame.v1\",}");
    assert(InspectRecordingProjectPath(ambiguousRoot).kind == "ambiguous");
    assert(!fs::exists(ambiguousRecording / "recovery"));

    fs::create_directories(recordingsRoot / "recovery");
    WriteText(recordingsRoot / "recovery" / "clear-in-progress.txt", "ok-record.clear-in-progress.v1\n");
    const RecordingProjectInspection clearing = InspectRecordingProjectPath(framesDir);
    assert(clearing.kind == "ambiguous");
    assert(clearing.reason.find("retry clear_recording") != std::string::npos);
}

void AssertStepFrameScan(const fs::path& root) {
    using namespace ok_record;
    const auto directory = root / "manual steps";
    const auto empty = ScanStepFrames(directory);
    assert(empty.frameCount == 0 && empty.NextIndex() == 1 && empty.lastFramePath.empty());
    assert(!fs::exists(directory));
    fs::create_directories(directory);
    WriteBytes(directory / "step_999.png", MakeTinyPng());
    const auto next = FormatStepFrameName(ScanStepFrames(directory).NextIndex());
    assert(next == "step_1000");
    WriteBytes(directory / (next + ".png"), MakeTinyPng());
    const auto set = BuildSequenceExportFrameSet({PathToUtf8(directory)});
    assert(set.frames.size() == 2 && set.frames.back().frameIndex == 1000);
    WriteText(directory / "step_1002.png", "names only");
    WriteText(directory / "step_1003.png.tmp", "in progress");
    WriteText(directory / "notes.txt", "not an image");
    const auto steps = ScanStepFrames(directory);
    assert(steps.frameCount == 3 && steps.NextIndex() == 1003);
    assert(steps.lastFramePath == directory / "step_1002.png");
    ExpectThrowsContaining([&] { CollectExportableSequenceFrames(directory); }, "not contiguous");
    WriteText(directory / "frame_000005.png", "other sequence");
    assert(ScanStepFrames(directory).frameCount == 3);

    const auto invalid = root / "inconsistent padding";
    fs::create_directories(invalid);
    WriteText(invalid / "step_001.png", "");
    WriteText(invalid / "step_0002.png", "");
    ExpectThrowsContaining([&] { CollectExportableSequenceFrames(invalid); }, "mixed frame naming");
    WriteText(invalid / "step_4294967295.png", "");
    ExpectThrowsContaining([&] { ScanStepFrames(invalid).NextIndex(); }, "index overflow");
    WriteText(invalid / "step_4294967296.png", "");
    ExpectThrowsContaining([&] { ScanStepFrames(invalid); }, "index overflow");
}

void AssertSequenceFrameSetDiscovery(const fs::path& root) {
    using namespace ok_record;

    const fs::path sequenceDir = root / "sequence-frame-set";
    fs::create_directories(sequenceDir);
    WriteBytes(sequenceDir / "step_001.png", MakeTinyPng());
    WriteBytes(sequenceDir / "step_002.png", MakeTinyPng());
    WriteText(sequenceDir / "notes.txt", "ignored\n");

    SequenceExportFrameSetRequest request;
    request.framesDir = PathToUtf8(sequenceDir);
    request.aspectRatioMode = "strict";
    request.maxWidth = 1920;
    const ExportFrameSet frameSet = BuildSequenceExportFrameSet(request);
    assert(frameSet.frames.size() == 2);
    assert(frameSet.frames.front().frameName == "step_001");
    assert(frameSet.storageSpec.storageFormat == kFrameStoragePng);
    assert(frameSet.outputWidth == 2);
    assert(frameSet.outputHeight == 2);
    assert(frameSet.sourceType == "directory");

    const fs::path mixedNamingDir = root / "mixed-sequence-names";
    fs::create_directories(mixedNamingDir);
    WriteBytes(mixedNamingDir / "step_001.png", MakeTinyPng());
    WriteBytes(mixedNamingDir / "frame_000002.png", MakeTinyPng());
    ExpectThrowsContaining([&]() {
        (void)CollectExportableSequenceFrames(mixedNamingDir);
    }, "mixed frame naming");
}

ok_record::NativeFfmpegExportResult RunExportSmoke(
    const fs::path& root,
    const std::string& sessionName,
    const std::string& storageFormat,
    const std::string& frameExtension,
    const std::vector<uint8_t>& firstFrameBytes,
    const std::vector<uint8_t>& secondFrameBytes) {
    using namespace ok_record;

    const fs::path sessionRoot = root / sessionName;
    const fs::path framesDir = sessionRoot / "frames";
    const fs::path tempDir = sessionRoot / "temp";
    const fs::path exportsDir = sessionRoot / "exports";
    const fs::path logsDir = sessionRoot / "logs";
    fs::create_directories(framesDir);
    fs::create_directories(tempDir);
    fs::create_directories(exportsDir);
    fs::create_directories(logsDir);

    const fs::path firstFramePath = framesDir / ("frame_000001" + frameExtension);
    const fs::path secondFramePath = framesDir / ("frame_000002" + frameExtension);
    WriteBytes(firstFramePath, firstFrameBytes);
    WriteBytes(secondFramePath, secondFrameBytes);

    FrameMetadata metadata;
    metadata.width = 2;
    metadata.height = 2;
    metadata.components = 4;
    metadata.componentSize = 8;
    metadata.pixelFormat = storageFormat == kFrameStorageRawRgba ? "RGBA" : "encoded";
    metadata.frameStorageFormat = storageFormat;
    metadata.frameExtension = frameExtension;

    ExportFrameSet frameSet;
    frameSet.sessionRoot = sessionRoot;
    frameSet.framesDir = framesDir;
    frameSet.tempDir = tempDir;
    frameSet.exportsDir = exportsDir;
    frameSet.logsDir = logsDir;
    frameSet.frames = {
        {1, "frame_000001", firstFramePath, {}, metadata},
        {2, "frame_000002", secondFramePath, {}, metadata},
    };
    frameSet.metadata = metadata;
    frameSet.storageSpec = {storageFormat, frameExtension};
    frameSet.outputWidth = 2;
    frameSet.outputHeight = 2;
    frameSet.sourceType = "test";
    frameSet.sourcePath = framesDir;

    NativeFfmpegExportRequest request;
    request.targetDurationSeconds = 1.0;
    request.outputFps = 2;
    request.crf = 23;
    request.exportIdSuffix = sessionName;

    return RunNativeFfmpegExport(frameSet, request);
}

void AssertExportResult(const ok_record::NativeFfmpegExportResult& result) {
    assert(fs::exists(result.outputPath));
    assert(fs::file_size(result.outputPath) > 0);
    assert(fs::exists(result.logPath));
    assert(fs::exists(result.progressPath));
    assert(result.filter.find("out_color_matrix=bt709") != std::string::npos);
    assert(result.holdSeconds == 0.5);
    assert(result.targetDurationSeconds == 1.0);
    assert(result.sourceFrameCount == 2);
    assert(result.exportedFrameCount == 2);
    assert(result.skippedFrameCount == 0);
    assert(!result.samplingApplied);
    assert(result.progress.parsed);
    assert(result.progress.status == "end");
    assert(result.progress.percent == 100.0);
    assert(result.progress.targetDurationSeconds == 1.0);
    assert(result.progress.frame == 2);

    const std::string progressText = ReadText(result.progressPath);
    assert(progressText.find("progress=end") != std::string::npos);
}

void AssertSrgbJpegSnapshot(const fs::path& root) {
    using namespace ok_record;
    const auto project = root / "JPEG 50% complete";
    const auto frames = GetRecordingsRootPath(PathToUtf8(project)) / "frames";
    fs::create_directories(frames);
    const auto jpeg = MakeTinyJpeg();
    for (unsigned i = 1; i <= 2; ++i) {
        const auto stem = FormatFrameName(i);
        WriteBytes(frames / (stem + ".jpeg"), jpeg);
        WriteText(frames / (stem + ".json"), ExportFrameMetadataJson(i, 2, 2, jpeg.size(), ".jpeg"));
    }
    const auto set = BuildTimelineExportFrameSet({PathToUtf8(project), "strict", 1920});
    WriteBytes(frames / "frame_000003.jpeg", jpeg);
    bool encodedOriginals = false;
    const auto video = RunNativeFfmpegExport(set, {1, 30, 18, "snapshot"}, nullptr, [&](const ExportProgress& progress) {
        if (progress.phase == ExportPhase::Encoding) {
            for (const auto& file : fs::recursive_directory_iterator(set.tempDir))
                assert(!file.is_regular_file() || file.path().extension() == ".tmp");
            encodedOriginals = true;
        }
    });
    assert(encodedOriginals);
    assert(video.sourceFrameCount == 2 && video.progress.frame == 30);
    assert(video.filter.find("trc=srgb") != std::string::npos);
}

// Use the source RGB swatches as the oracle for the decoded video. A matching
// transfer label alone cannot catch a second curve applied to the actual samples.
void AssertArtworkPlayback(const fs::path& root) {
    using namespace ok_record;
    const auto previousDirectory = fs::current_path();
    fs::current_path(root);
    const std::array<std::array<uint8_t, 3>, 4> swatches{{
        {32, 32, 32}, {60, 70, 79}, {128, 128, 128}, {180, 128, 85}
    }};
    constexpr int width = 64, height = 16;
    {
        std::ofstream image("swatches.ppm", std::ios::binary);
        image << "P6\n64 16\n255\n";
        for (int y = 0; y < height; ++y)
            for (int x = 0; x < width; ++x)
                image.write(reinterpret_cast<const char*>(swatches[x / 16].data()), 3);
    }
    if (std::system("ffmpeg -v error -nostdin -i swatches.ppm -frames:v 1 swatches.png "
                    "-frames:v 1 -q:v 1 swatches.jpg") != 0)
        throw std::runtime_error("Unable to generate sRGB playback fixtures");
    for (const std::string ext : {".png", ".jpg"}) {
        const auto project = root / ("swatches" + ext + "-timeline");
        const auto frames = GetRecordingsRootPath(PathToUtf8(project)) / "frames";
        fs::create_directories(frames);
        const auto file = frames / ("frame_000001" + ext);
        fs::copy_file("swatches" + ext, file);
        WriteText(frames / "frame_000001.json", ExportFrameMetadataJson(1, width, height, fs::file_size(file), ext));
        const auto set = BuildTimelineExportFrameSet({PathToUtf8(project), "strict", 1920});
        const auto video = RunNativeFfmpegExport(set, {1, 1, 16, "playback"});
        const auto encoded = ReadText(video.outputPath);
        // nclx: BT.709 primaries, sRGB transfer, BT.709 matrix, limited range.
        assert(encoded.find(std::string("nclx\0\1\0\15\0\1\0", 11)) != std::string::npos);
        fs::copy_file(video.outputPath, "playback.mp4", fs::copy_options::overwrite_existing);
        if (std::system("ffmpeg -v error -nostdin -y -i playback.mp4 -frames:v 1 -pix_fmt rgb24 -f rawvideo playback.rgb") != 0)
            throw std::runtime_error("Unable to decode the published sRGB test video");
        const auto pixels = ReadText("playback.rgb");
        assert(pixels.size() == width * height * 3);
        for (size_t i = 0; i < swatches.size(); ++i) {
            const size_t center = (width * (height / 2) + i * 16 + 8) * 3;
            for (size_t c = 0; c < 3; ++c)
                assert(std::abs(static_cast<uint8_t>(pixels[center + c]) - swatches[i][c]) <= 4);
        }
    }
    fs::current_path(previousDirectory);
}

void AssertResizedStepsKeepDuration(const fs::path& root) {
    using namespace ok_record;
    const auto steps = root / "resized steps";
    fs::create_directories(steps);
    WriteBytes(steps / "step_001.png", MakeTinyPng());
    // A 4x4 RGB PNG follows the 2x2 RGBA step.
    WriteBytes(steps / "step_002.png", {
        137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82,
        0, 0, 0, 4, 0, 0, 0, 4, 8, 2, 0, 0, 0, 38, 147, 9, 41, 0,
        0, 0, 15, 73, 68, 65, 84, 120, 156, 99, 96, 248, 207, 128, 64, 196,
        113, 0, 158, 163, 15, 241, 101, 183, 100, 8, 0, 0, 0, 0, 73, 69, 78,
        68, 174, 66, 96, 130,
    });
    const auto set = BuildSequenceExportFrameSet({PathToUtf8(steps), "strict", 1920});
    const auto video = RunNativeFfmpegExport(set, {1, 30, 18, "resized"});
    assert(set.outputWidth == 4 && set.outputHeight == 4);
    assert(video.exportedFrameCount == 2 && video.progress.frame == 30);
}

void AssertMixedSequenceCounts(const fs::path& root) {
    using namespace ok_record;
    const auto steps = root / "mixed sequence" / "frames";
    fs::create_directories(steps);
    const std::vector<uint8_t> wide = { // 4x2 RGB PNG
        137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82,
        0, 0, 0, 4, 0, 0, 0, 2, 8, 2, 0, 0, 0, 240, 202, 234,
        52, 0, 0, 0, 16, 73, 68, 65, 84, 120, 156, 99, 80, 72, 216, 0,
        71, 12, 200, 28, 0, 119, 26, 9, 129, 89, 15, 75, 166, 0, 0, 0,
        0, 73, 69, 78, 68, 174, 66, 96, 130,
    };
    for (uint32_t i = 1; i <= 6; ++i)
        WriteBytes(steps / (FormatStepFrameName(i) + ".png"), i % 2 ? MakeTinyPng() : wide);

    const auto scan = AnalyzeSequenceFrames(CollectExportableSequenceFrames(steps));
    assert(scan.groups.size() == 2 && scan.majorityFrameCount == 3);
    assert(BuildAspectRatioGroupsJson(scan) ==
        R"([{"ratio":"1:1","frameCount":3,"maxWidth":2,"maxHeight":2},{"ratio":"2:1","frameCount":3,"maxWidth":4,"maxHeight":2}])");
    SequenceExportFrameSetRequest request{PathToUtf8(steps), "majority", 1920};
    ExpectThrowsContaining([&] { BuildSequenceExportFrameSet(request); }, "explicit aspectRatioKey");
    assert(!fs::exists(steps.parent_path() / "exports"));
    request.aspectRatioKey = "2:1";
    const auto set = BuildSequenceExportFrameSet(request);
    assert(set.exportsDir == steps.parent_path() / "exports");
    assert(set.outputWidth == 4 && set.outputHeight == 2 && !set.padToOutput);
    assert(set.frames.size() == 3 && set.frames.front().frameIndex == 2 && set.frames.back().frameIndex == 6);
    // 2.5 output frames round up to three. No representative is lost.
    const auto complete = RunNativeFfmpegExport(set, {1.25, 2, 18, "ratio-only"});
    assert(complete.sourceFrameCount == 6 && complete.aspectExcludedFrameCount == 3);
    assert(!complete.samplingApplied && complete.skippedFrameCount == 0 && complete.exportedFrameCount == 3);
    assert(complete.progress.frame == 3 && complete.actualDurationSeconds == 1.5);
    assert(complete.targetDurationSeconds == 1.25 && complete.holdSeconds == 0.5);

    const auto sampled = RunNativeFfmpegExport(set, {1, 2, 18, "ratio-and-sampling"});
    assert(sampled.sourceFrameCount == 6 && sampled.aspectExcludedFrameCount == 3);
    assert(sampled.samplingApplied && sampled.skippedFrameCount == 1 && sampled.exportedFrameCount == 2);
    assert(sampled.progress.frame == 2 && sampled.actualDurationSeconds == 1.0);
    WriteBytes(steps / "step_007.png", MakeTinyPng());
    ExpectThrowsContaining([&] { BuildSequenceExportFrameSet(request); }, "no longer has the most frames");
    assert(fs::exists(complete.outputPath) && fs::exists(sampled.outputPath));
}

// Check decoded content as well as counts: duplicating one picture while
// dropping the middle picture also produces an apparently valid 31-frame MP4.
void AssertRoundedFrameBudget(const fs::path& root) {
    using namespace ok_record;
    const auto previousDirectory = fs::current_path();
    const auto steps = root / "rounded budget";
    fs::create_directories(steps);
    fs::current_path(steps);
    constexpr int bytesPerFrame = 16 * 16 * 3;
    {
        std::ofstream input("gray.rgb", std::ios::binary);
        for (int index = 0; index < 31; ++index)
            input << std::string(bytesPerFrame, static_cast<char>(10 + index * 7));
    }
    if (std::system("ffmpeg -v error -nostdin -f rawvideo -pixel_format rgb24 -video_size 16x16 "
                    "-i gray.rgb -frames:v 31 step_%03d.png") != 0)
        throw std::runtime_error("Unable to generate frame timing fixtures");
    const auto set = BuildSequenceExportFrameSet({PathToUtf8(steps)});
    const auto video = RunNativeFfmpegExport(set, {1.02, 30, 0, "rounded"});
    assert(video.sourceFrameCount == 31 && video.exportedFrameCount == 31 && !video.samplingApplied);
    assert(video.progress.frame == 31 && video.actualDurationSeconds == 31.0 / 30);
    assert(video.targetDurationSeconds == 1.02 && video.skippedFrameCount == 0);
    fs::copy_file(video.outputPath, "rounded.mp4");
    if (std::system("ffmpeg -v error -nostdin -i rounded.mp4 -pix_fmt rgb24 -f rawvideo output.rgb") != 0)
        throw std::runtime_error("Unable to decode rounded timing fixture");
    const auto output = ReadText("output.rgb");
    assert(output.size() == 31 * bytesPerFrame);
    for (int i = 0; i < 31; ++i) {
        const auto value = static_cast<uint8_t>(output[i * bytesPerFrame]);
        assert(std::abs(value - (10 + i * 7)) <= 3);
    }
    fs::current_path(previousDirectory);
}

void AssertRecordedIccConflict(const fs::path& root) {
    using namespace ok_record;
    const auto project = root / "profile-conflict";
    const auto frames = GetRecordingsRootPath(PathToUtf8(project)) / "frames";
    auto jpeg = MakeTinyJpeg();
    // Add one standard JPEG APP2 ICC segment immediately after the JFIF header.
    const auto& profile = StandardP3IccProfile(StandardP3::Display);
    const size_t length = profile.size() + 16;
    std::vector<uint8_t> app2{0xff, 0xe2, static_cast<uint8_t>(length >> 8), static_cast<uint8_t>(length),
        'I', 'C', 'C', '_', 'P', 'R', 'O', 'F', 'I', 'L', 'E', 0, 1, 1};
    app2.insert(app2.end(), profile.begin(), profile.end());
    jpeg.insert(jpeg.begin() + 20, app2.begin(), app2.end());
    WriteCommittedExportFrame(frames, 1, 2, 2, jpeg); // Sidecar says sRGB.
    auto set = BuildTimelineExportFrameSet({PathToUtf8(project)});
    const auto original = ReadText(set.frames.front().framePath);
    ExpectThrowsContaining([&] { RunNativeFfmpegExport(set, {1, 1, 18, "mismatch"}); }, "ICC profile conflicts");
    assert(fs::is_empty(set.tempDir) && fs::is_empty(set.exportsDir));
    assert(ReadText(set.frames.front().framePath) == original);
    set.frames.front().metadata.colorProfile = "Display P3";
    const auto valid = RunNativeFfmpegExport(set, {1, 1, 18, "matching"});
    assert(valid.progress.frame == 1 && fs::exists(valid.outputPath));
}

ok_record::NativeFfmpegExportResult RunSamplingExportSmoke(const fs::path& root) {
    using namespace ok_record;
    const auto frames = root / "sampled-png-session" / "frames";
    fs::create_directories(frames);
    for (uint32_t index = 1; index <= 5; ++index)
        WriteBytes(frames / (FormatFrameName(index) + ".png"), MakeTinyPng());
    const auto set = BuildSequenceExportFrameSet({PathToUtf8(frames)});
    const auto longVideo = RunNativeFfmpegExport(set, {4.545, 30, 23, "round-down"});
    assert(longVideo.progress.frame == 136 && longVideo.actualDurationSeconds == 136.0 / 30);
    assert(longVideo.targetDurationSeconds == 4.545 && longVideo.exportedFrameCount == 5);
    return RunNativeFfmpegExport(set, {1, 2, 23, "sampled-png-session"});
}

void AssertSamplingExportResult(const ok_record::NativeFfmpegExportResult& result) {
    assert(fs::exists(result.outputPath));
    assert(fs::file_size(result.outputPath) > 0);
    assert(result.filter.find("out_color_matrix=bt709") != std::string::npos);
    assert(result.holdSeconds == 0.5);
    assert(result.targetDurationSeconds == 1.0);
    assert(result.sourceFrameCount == 5);
    assert(result.exportedFrameCount == 2);
    assert(result.skippedFrameCount == 3);
    assert(result.samplingApplied);
    assert(result.progress.parsed);
    assert(result.progress.status == "end");
    assert(result.progress.targetDurationSeconds == 1.0);
}

}  // namespace

int main() {
    using namespace ok_record;

    const fs::path root = fs::temp_directory_path() / ("ok-record-native-export-runner-" + UniqueSuffix());
    fs::remove_all(root);
    fs::create_directories(root);

    try {
#ifdef _WIN32
        AssertCapturedFrameColors(root);
#endif
        const fs::path packageRoot = root / "package";
        const fs::path modulePath = packageRoot / "win" / "x64" / "ok-record-addon.uxpaddon";
        const fs::path bundledFfmpegPath = packageRoot / "vendor" / "ffmpeg" / "win" / "x64" / "ffmpeg.exe";
        fs::create_directories(modulePath.parent_path());
        fs::create_directories(bundledFfmpegPath.parent_path());
        WriteText(modulePath, "addon");
        WriteText(bundledFfmpegPath, "ffmpeg");
        assert(ResolveBundledFfmpegPathFromModulePath(modulePath) == fs::absolute(bundledFfmpegPath));
        assert(ResolveBundledFfmpegPathFromModulePath(root / "missing" / "win" / "x64" / "ok-record-addon.uxpaddon").empty());

        AssertTimelinePresetDimensions(root);
        AssertTimelineFrameSetDiscovery(root);
        AssertTimelineTailRecoveryForExport(root);
        AssertTimelineMissingInitialFrameRejected(root);
        AssertRecordingProjectInspection(root);
        AssertStepFrameScan(root);
        AssertSequenceFrameSetDiscovery(root);

        const fs::path ffmpegPath = ResolveFfmpegPath();
        assert(!ffmpegPath.empty());
        assert(fs::exists(ffmpegPath));

        AssertExportResult(RunExportSmoke(
            root,
            "raw-rgba-session",
            kFrameStorageRawRgba,
            kRawFrameExtension,
            {
            255, 0, 0, 255, 0, 255, 0, 255,
            0, 0, 255, 255, 255, 255, 255, 255,
            },
            {
            255, 255, 255, 255, 0, 0, 255, 255,
            0, 255, 0, 255, 255, 0, 0, 255,
            }));
        AssertExportResult(RunExportSmoke(root, "jpeg-session", kFrameStorageJpeg, kJpegFrameExtension, MakeTinyJpeg(), MakeTinyJpeg()));
        AssertExportResult(RunExportSmoke(root, "png-session", kFrameStoragePng, kPngFrameExtension, MakeTinyPng(), MakeTinyPng()));
        AssertSamplingExportResult(RunSamplingExportSmoke(root));
        AssertSrgbJpegSnapshot(root);
        AssertArtworkPlayback(root);
        AssertResizedStepsKeepDuration(root);
        AssertMixedSequenceCounts(root);
        AssertRoundedFrameBudget(root);
        AssertRecordedIccConflict(root);

        fs::remove_all(root);
        std::cout << "native export runner tests passed\n";
        return 0;
    } catch (const std::exception& error) {
        std::cerr << "native export runner test failed: " << error.what() << "\n";
        std::cerr << "temporary test root preserved: " << root << "\n";
        return 1;
    } catch (...) {
        std::cerr << "native export runner test failed with an unknown error\n";
        std::cerr << "temporary test root preserved: " << root << "\n";
        return 1;
    }
}
