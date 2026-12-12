#include "storage_recovery.h"

#include <cassert>
#include <chrono>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <limits>
#include <sstream>
#include <stdexcept>
#include <string>

namespace fs = std::filesystem;

namespace {

void WriteText(const fs::path& path, const std::string& text) {
    fs::create_directories(path.parent_path());
    std::ofstream stream(path, std::ios::binary);
    if (!stream) {
        throw std::runtime_error("Unable to open test text path");
    }
    stream.write(text.data(), static_cast<std::streamsize>(text.size()));
}

std::string ReadText(const fs::path& path) {
    std::ifstream stream(path, std::ios::binary);
    if (!stream) {
        throw std::runtime_error("Unable to open test text path for read");
    }

    std::ostringstream text;
    text << stream.rdbuf();
    return text.str();
}

void WriteBytes(const fs::path& path, size_t byteLength) {
    fs::create_directories(path.parent_path());
    std::ofstream stream(path, std::ios::binary);
    if (!stream) {
        throw std::runtime_error("Unable to open test binary path");
    }
    for (size_t offset = 0; offset < byteLength; ++offset) {
        const char value = static_cast<char>(offset % 251);
        stream.write(&value, 1);
    }
}

struct MetadataOptions {
    uint64_t byteLength = 32;
    uint64_t encodedByteLength = std::numeric_limits<uint64_t>::max();
    std::string sessionId = ok_record::kRecordingTimelineId;
    std::string capturedAt = "2026-05-22T00:00:00.000Z";
    uint32_t components = 4;
    uint32_t componentSize = 8;
    std::string pixelFormat = "RGBA";
};

std::string MetadataJson(uint32_t frameIndex, const std::string& extension = ".jpg", MetadataOptions options = {}) {
    const std::string storageFormat = extension == ".rgba" ? "raw-rgba" : (extension == ".png" ? "png" : "jpeg");
    const uint64_t encodedByteLength = options.encodedByteLength == std::numeric_limits<uint64_t>::max()
        ? (extension == ".rgba" ? options.byteLength : 12)
        : options.encodedByteLength;
    const std::string frameQualityPreset = extension == ".png" ? "lossless" : (extension == ".rgba" ? "" : "default");
    const uint32_t jpegQuality = extension == ".jpg" ? 80 : 0;

    std::ostringstream json;
    json << "{\n";
    json << "  \"schema\": \"ok-record.frame.v1\",\n";
    if (!options.sessionId.empty()) {
        json << "  \"sessionId\": \"" << options.sessionId << "\",\n";
    }
    json << "  \"frameIndex\": " << frameIndex << ",\n";
    json << "  \"capturedAt\": \"" << options.capturedAt << "\",\n";
    json << "  \"frameStorageFormat\": \"" << storageFormat << "\",\n";
    json << "  \"frameExtension\": \"" << extension << "\",\n";
    json << "  \"frameQualityPreset\": \"" << frameQualityPreset << "\",\n";
    json << "  \"jpegQuality\": " << jpegQuality << ",\n";
    json << "  \"width\": 4,\n";
    json << "  \"height\": 2,\n";
    json << "  \"components\": " << options.components << ",\n";
    json << "  \"componentSize\": " << options.componentSize << ",\n";
    json << "  \"pixelFormat\": \"" << options.pixelFormat << "\",\n";
    json << "  \"colorSpace\": \"RGB\",\n";
    json << "  \"colorProfile\": \"sRGB\",\n";
    json << "  \"byteLength\": " << options.byteLength << ",\n";
    json << "  \"sourceByteLength\": " << options.byteLength << ",\n";
    json << "  \"encodedByteLength\": " << encodedByteLength << "\n";
    json << "}\n";
    return json.str();
}

void WriteCommittedFrame(
    const fs::path& framesDir,
    uint32_t frameIndex,
    const std::string& extension = ".jpg",
    size_t fileByteLength = std::numeric_limits<size_t>::max(),
    MetadataOptions metadataOptions = {}) {
    const std::string frameName = ok_record::FormatFrameName(frameIndex);
    const size_t byteLength = fileByteLength == std::numeric_limits<size_t>::max()
        ? (extension == ".rgba" ? 32 : 12)
        : fileByteLength;
    if (metadataOptions.sessionId.empty()) {
        metadataOptions.sessionId = ok_record::kRecordingTimelineId;
    }
    WriteBytes(framesDir / (frameName + extension), byteLength);
    WriteText(framesDir / (frameName + ".json"), MetadataJson(frameIndex, extension, metadataOptions));
}

void ExpectThrowsContaining(void (*callback)(const fs::path&), const fs::path& path, const std::string& needle) {
    try {
        callback(path);
    } catch (const std::exception& exception) {
        const std::string message = exception.what();
        if (message.find(needle) == std::string::npos) {
            throw std::runtime_error("Expected exception containing '" + needle + "', got: " + message);
        }
        return;
    }

    throw std::runtime_error("Expected exception containing '" + needle + "'");
}

void CollectFramesCallback(const fs::path& framesDir) {
    (void)ok_record::CollectCommittedFrames(framesDir);
}

void RecoverTailCallback(const fs::path& framesDir) {
    (void)ok_record::RecoverDamagedCommittedTail(framesDir);
}

void ExpectInvalidMetadata(const std::string& json, const std::string& reason) {
    try {
        (void)ok_record::ReadFrameMetadata(json);
        throw std::runtime_error("Invalid frame metadata was accepted");
    } catch (const std::runtime_error& error) {
        assert(std::string(error.what()).find(reason) != std::string::npos);
    }
}

const ok_record::RecordingSessionScanResult& FindSession(
    const std::vector<ok_record::RecordingSessionScanResult>& sessions,
    const std::string& sessionId) {
    for (const ok_record::RecordingSessionScanResult& session : sessions) {
        if (session.sessionId == sessionId) {
            return session;
        }
    }
    throw std::runtime_error("Expected session was not found: " + sessionId);
}

fs::path MakeTempRoot() {
    const auto stamp = std::chrono::high_resolution_clock::now().time_since_epoch().count();
    return fs::temp_directory_path() / ("ok-record-native-recovery-scan-test-" + std::to_string(stamp));
}

}  // namespace

int main() {
    const fs::path root = MakeTempRoot();
    try {
        const fs::path recordingsRoot = root / u8"延时录制_Recordings";
        const fs::path sessionRoot = recordingsRoot;
        const fs::path framesDir = sessionRoot / "frames";
        const fs::path tempDir = sessionRoot / "temp";

        WriteCommittedFrame(framesDir, 1);
        WriteCommittedFrame(framesDir, 2);
        WriteText(sessionRoot / "manifest.json", "{ \"schema\": \"ok-record.manifest.v1\", \"frameCount\": 999 }\n");
        WriteBytes(tempDir / "frame_000003.jpg.tmp", 7);
        WriteText(tempDir / "frame_000003.json.tmp", "{ \"partial\": true }\n");
        WriteBytes(framesDir / "frame_000003.jpg", 12);
        WriteBytes(framesDir / "frame_000003.jpg.tmp", 7);
        WriteText(framesDir / "frame_000009.json", "{ \"sidecarOnly\": true }\n");
        WriteText(framesDir / "notes.txt", "ignored\n");
        const std::vector<ok_record::CommittedFrameRecord> frames = ok_record::CollectCommittedFrames(framesDir);
        assert(frames.size() == 2);
        assert(frames[0].frameIndex == 1);
        assert(frames[1].frameIndex == 2);
        assert(ok_record::FindNextFrameIndex(framesDir) == 3);
        const std::vector<fs::path> orphanFramePaths = ok_record::CollectOrphanFramePaths(framesDir);
        assert(orphanFramePaths.size() == 1);
        assert(orphanFramePaths.front().filename().string() == "frame_000003.jpg");
        const ok_record::PreservedWriteArtifacts preservedIndex3 =
            ok_record::PreserveUncommittedWriteArtifacts(framesDir, 3);
        assert(preservedIndex3.paths.size() == 4);
        assert(!fs::exists(framesDir / "frame_000003.jpg"));
        assert(fs::exists(preservedIndex3.quarantineDir / "frames" / "frame_000003.jpg"));
        assert(fs::exists(preservedIndex3.quarantineDir / "frames" / "frame_000003.jpg.tmp"));
        assert(fs::exists(preservedIndex3.quarantineDir / "temp" / "frame_000003.jpg.tmp"));
        assert(fs::exists(preservedIndex3.quarantineDir / "temp" / "frame_000003.json.tmp"));
        assert(fs::exists(framesDir / "frame_000009.json"));

        const ok_record::RecordingSessionScanSummary scan = ok_record::ScanRecordingSessions(recordingsRoot);
        const std::vector<ok_record::RecordingSessionScanResult>& sessions = scan.sessions;
        assert(sessions.size() == 1);
        const ok_record::RecordingSessionScanResult& recoveredSession = FindSession(sessions, ok_record::kRecordingTimelineId);
        assert(recoveredSession.frameCount == 2);
        assert(recoveredSession.lastFrameIndex == 2);
        assert(recoveredSession.lastFrameName == "frame_000002");
        assert(recoveredSession.exportFrameMetadataConsistent);
        assert(recoveredSession.aspectRatioConsistent);
        assert(recoveredSession.majorityAspectRatioKey == "2:1");
        assert(recoveredSession.majorityAspectRatioFrameCount == 2);
        assert(recoveredSession.contiguousFrames);
        assert(recoveredSession.exportable);
        assert(recoveredSession.firstMissingFrameIndex == 0);
        assert(recoveredSession.orphanFrameCount == 0);
        assert(fs::exists(sessionRoot / "manifest.json"));
        const std::string rebuiltManifest = ReadText(sessionRoot / "manifest.json");
        assert(rebuiltManifest.find("\"frameCount\": 2") != std::string::npos);
        assert(rebuiltManifest.find("\"lastFrameIndex\": 2") != std::string::npos);
        assert(rebuiltManifest.find("\"lastFrameName\": \"frame_000002\"") != std::string::npos);
        assert(rebuiltManifest.find("\"metadataSidecarsAreAuthority\": true") != std::string::npos);
        assert(rebuiltManifest.find("\"frameFilesAreAuthority\"") == std::string::npos);
        assert(rebuiltManifest.find("\"frameCount\": 999") == std::string::npos);

        const fs::path orphanTimelineRoot = root / "orphan-recordings";
        const fs::path orphanTimelineFramesDir = orphanTimelineRoot / "frames";
        WriteCommittedFrame(orphanTimelineFramesDir, 1);
        WriteBytes(orphanTimelineFramesDir / "frame_000002.jpg", 12);
        const ok_record::RecordingSessionScanSummary orphanScan = ok_record::ScanRecordingSessions(orphanTimelineRoot);
        const ok_record::RecordingSessionScanResult& orphanTimeline = orphanScan.sessions.front();
        assert(orphanTimeline.frameCount == 1);
        assert(orphanTimeline.orphanFrameCount == 1);
        assert(orphanTimeline.firstOrphanFramePath.filename().string() == "frame_000002.jpg");
        assert(orphanTimeline.contiguousFrames);
        assert(orphanTimeline.exportable);

        const fs::path gappedTimelineRoot = root / "gapped-recordings";
        const fs::path gappedTimelineFramesDir = gappedTimelineRoot / "frames";
        WriteCommittedFrame(gappedTimelineFramesDir, 1);
        WriteCommittedFrame(gappedTimelineFramesDir, 3);
        WriteText(gappedTimelineRoot / "manifest.json", "retained manifest");
        const ok_record::RecordingSessionScanSummary gappedScan = ok_record::ScanRecordingSessions(gappedTimelineRoot);
        const ok_record::RecordingSessionScanResult& gappedTimeline = gappedScan.sessions.front();
        assert(gappedTimeline.frameCount == 2);
        assert(gappedTimeline.lastFrameIndex == 3);
        assert(!gappedTimeline.contiguousFrames);
        assert(!gappedTimeline.exportable);
        assert(gappedTimeline.firstMissingFrameIndex == 2);
        assert(gappedTimeline.exportBlockReason.find("not contiguous") != std::string::npos);

        ExpectThrowsContaining([](const fs::path& path) {
            ok_record::TailRecoveryResult recovery;
            (void)ok_record::FindNextFrameIndex(ok_record::RecoverAndCollectCommittedFrames(path, recovery));
        }, gappedTimelineFramesDir, "missing committed frame 2");
        assert(ReadText(gappedTimelineRoot / "manifest.json") == "retained manifest");
        assert(fs::exists(gappedTimelineFramesDir / "frame_000003.jpg"));
        assert(!fs::exists(gappedTimelineRoot / "recovery"));
        WriteCommittedFrame(gappedTimelineFramesDir, 2);
        ok_record::TailRecoveryResult gapRecovery;
        const auto restored = ok_record::RecoverAndCollectCommittedFrames(gappedTimelineFramesDir, gapRecovery);
        assert(ok_record::FindNextFrameIndex(restored) == 4);
        assert(restored.size() == 3 && gapRecovery.frames.empty());
        WriteBytes(gappedTimelineFramesDir / "frame_000003.jpg", 1);
        const auto afterExternalDamage = ok_record::RecoverAndCollectCommittedFrames(gappedTimelineFramesDir, gapRecovery);
        assert(afterExternalDamage.size() == 2 && gapRecovery.frames.size() == 1);
        assert(fs::exists(gapRecovery.quarantineDir / "frames" / "frame_000003.jpg"));

        const fs::path missingInitialRoot = root / "missing-initial-recordings";
        const fs::path missingInitialFramesDir = missingInitialRoot / "frames";
        WriteCommittedFrame(missingInitialFramesDir, 2);
        WriteCommittedFrame(missingInitialFramesDir, 3);
        const fs::path retainedImage = missingInitialFramesDir / "frame_000002.jpg";
        const fs::path retainedMetadata = missingInitialFramesDir / "frame_000002.json";
        const std::string retainedImageBytes = ReadText(retainedImage);
        const std::string retainedMetadataJson = ReadText(retainedMetadata);
        const ok_record::RecordingSessionScanSummary missingInitialScan =
            ok_record::ScanRecordingSessions(missingInitialRoot);
        assert(missingInitialScan.sessions.size() == 1);
        const ok_record::RecordingSessionScanResult& missingInitialTimeline = missingInitialScan.sessions.front();
        assert(missingInitialTimeline.frameCount == 2);
        assert(!missingInitialTimeline.contiguousFrames);
        assert(!missingInitialTimeline.exportable);
        assert(missingInitialTimeline.firstMissingFrameIndex == 1);
        ExpectThrowsContaining([](const fs::path& path) {
            (void)ok_record::FindNextFrameIndex(ok_record::CollectCommittedFrames(path));
        }, missingInitialFramesDir, "missing committed frame 1");
        assert(ReadText(retainedImage) == retainedImageBytes);
        assert(ReadText(retainedMetadata) == retainedMetadataJson);
        assert(fs::exists(missingInitialFramesDir / "frame_000003.jpg"));
        assert(!fs::exists(missingInitialRoot / "recovery"));

        const fs::path invalidTimelineRoot = root / "invalid-recordings";
        WriteCommittedFrame(invalidTimelineRoot / "frames", 1, ".jpg", 10);
        const ok_record::RecordingSessionScanSummary invalidScan = ok_record::ScanRecordingSessions(invalidTimelineRoot);
        assert(invalidScan.invalidSessions.size() == 1);
        bool sawEncodedSizeMismatch = false;
        for (const ok_record::InvalidRecordingSessionScanResult& invalidSession : invalidScan.invalidSessions) {
            if (invalidSession.error.find("Encoded frame file size does not match metadata") != std::string::npos) {
                sawEncodedSizeMismatch = true;
            }
        }
        assert(sawEncodedSizeMismatch);

        const ok_record::FrameMetadata metadata = ok_record::ReadFrameMetadata(frames.front().metadataJson);
        assert(metadata.frameIndex == 1);
        assert(metadata.width == 4);
        assert(metadata.height == 2);
        assert(metadata.byteLength == 32);
        assert(metadata.encodedByteLength == 12);
        assert(metadata.frameStorageFormat == "jpeg");
        assert(metadata.frameExtension == ".jpg");
        assert(metadata.frameQualityPreset == "default");
        assert(metadata.jpegQuality == 80);
        assert(ok_record::ExpectedFrameByteLength(metadata) == 32);

        const fs::path pngFramesDir = root / "png-session" / "frames";
        WriteCommittedFrame(pngFramesDir, 1, ".png");
        const std::vector<ok_record::CommittedFrameRecord> pngFrames = ok_record::CollectCommittedFrames(pngFramesDir);
        assert(pngFrames.size() == 1);
        const ok_record::FrameMetadata pngMetadata = ok_record::ReadFrameMetadata(pngFrames.front().metadataJson);
        assert(pngMetadata.frameStorageFormat == "png");
        assert(pngMetadata.frameExtension == ".png");
        assert(pngMetadata.frameQualityPreset == "lossless");
        assert(pngMetadata.jpegQuality == 0);

        const fs::path mixedRgbRgbaTimelineRoot = root / "mixed-rgb-rgba-recordings";
        const fs::path mixedRgbRgbaFramesDir = mixedRgbRgbaTimelineRoot / "frames";
        WriteCommittedFrame(mixedRgbRgbaFramesDir, 1, ".png");
        MetadataOptions rgbMetadataOptions;
        rgbMetadataOptions.byteLength = 24;
        rgbMetadataOptions.components = 3;
        rgbMetadataOptions.pixelFormat = "RGB";
        WriteCommittedFrame(mixedRgbRgbaFramesDir, 2, ".png", std::numeric_limits<size_t>::max(), rgbMetadataOptions);
        const ok_record::RecordingSessionScanSummary mixedRgbRgbaScan = ok_record::ScanRecordingSessions(mixedRgbRgbaTimelineRoot);
        const ok_record::RecordingSessionScanResult& mixedRgbRgbaTimeline = mixedRgbRgbaScan.sessions.front();
        assert(mixedRgbRgbaTimeline.frameCount == 2);
        assert(mixedRgbRgbaTimeline.exportFrameMetadataConsistent);
        assert(mixedRgbRgbaTimeline.exportable);

        const fs::path missingSidecarFramesDir = root / "missing-sidecar" / "frames";
        WriteBytes(missingSidecarFramesDir / "frame_000001.jpg", 12);
        assert(ok_record::CollectCommittedFrames(missingSidecarFramesDir).empty());
        assert(ok_record::FindNextFrameIndex(missingSidecarFramesDir) == 1);
        assert(ok_record::CollectOrphanFramePaths(missingSidecarFramesDir).size() == 1);

        const fs::path invalidSidecarFramesDir = root / "invalid-sidecar" / "frames";
        WriteBytes(invalidSidecarFramesDir / "frame_000001.jpg", 12);
        WriteText(invalidSidecarFramesDir / "frame_000001.json", "not json");
        ExpectThrowsContaining(CollectFramesCallback, invalidSidecarFramesDir, "not a JSON object");

        const fs::path metadataIndexMismatchFramesDir = root / "metadata-index-mismatch" / "frames";
        WriteBytes(metadataIndexMismatchFramesDir / "frame_000001.jpg", 12);
        WriteText(metadataIndexMismatchFramesDir / "frame_000001.json", MetadataJson(2));
        ExpectThrowsContaining(CollectFramesCallback, metadataIndexMismatchFramesDir, "metadata index does not match filename");

        const fs::path sourceByteLengthMismatchFramesDir = root / "source-byte-length-mismatch" / "frames";
        WriteCommittedFrame(sourceByteLengthMismatchFramesDir, 1, ".jpg", std::numeric_limits<size_t>::max(), {16});
        ExpectThrowsContaining(CollectFramesCallback, sourceByteLengthMismatchFramesDir, "source byteLength does not match dimensions");

        const fs::path encodedSizeMismatchFramesDir = root / "encoded-size-mismatch" / "frames";
        WriteCommittedFrame(encodedSizeMismatchFramesDir, 1, ".jpg", 10);
        ExpectThrowsContaining(CollectFramesCallback, encodedSizeMismatchFramesDir, "Encoded frame file size does not match metadata");

        const fs::path damagedTailRoot = root / "damaged-tail";
        const fs::path damagedTailFramesDir = damagedTailRoot / "frames";
        WriteCommittedFrame(damagedTailFramesDir, 1);
        WriteCommittedFrame(damagedTailFramesDir, 2);
        WriteBytes(damagedTailFramesDir / "frame_000003.jpg", 12);
        WriteText(damagedTailFramesDir / "frame_000003.json", "{\"frameIndex\":3,");
        WriteCommittedFrame(damagedTailFramesDir, 4, ".jpg", 5);
        WriteBytes(damagedTailRoot / "temp" / "frame_000003.jpg.tmp", 3);
        WriteText(damagedTailRoot / "temp" / "frame_000003.json.tmp", "partial");
        WriteText(damagedTailRoot / "temp" / "manifest.json.tmp", "partial");
        ExpectThrowsContaining(CollectFramesCallback, damagedTailFramesDir, "not a JSON object");
        const ok_record::TailRecoveryResult damagedTail = ok_record::RecoverDamagedCommittedTail(damagedTailFramesDir);
        assert(damagedTail.frames.size() == 2);
        assert(damagedTail.frames[0].frameIndex == 3);
        assert(damagedTail.frames[0].reason == "metadata-not-json-object");
        assert(damagedTail.frames[1].frameIndex == 4);
        assert(damagedTail.frames[1].reason == "frame-size-mismatch");
        assert(fs::exists(damagedTail.quarantineDir / "frames" / "frame_000003.jpg"));
        assert(fs::exists(damagedTail.quarantineDir / "frames" / "frame_000003.json"));
        assert(fs::exists(damagedTail.quarantineDir / "frames" / "frame_000004.jpg"));
        assert(fs::exists(damagedTail.quarantineDir / "frames" / "frame_000004.json"));
        assert(fs::exists(damagedTail.quarantineDir / "temp" / "frame_000003.jpg.tmp"));
        assert(fs::exists(damagedTail.quarantineDir / "temp" / "frame_000003.json.tmp"));
        assert(fs::exists(damagedTail.quarantineDir / "temp" / "manifest.json.tmp"));
        assert(fs::exists(damagedTail.quarantineDir / "complete.txt"));
        assert(ok_record::CollectCommittedFrames(damagedTailFramesDir).size() == 2);
        assert(ok_record::FindNextFrameIndex(damagedTailFramesDir) == 3);
        assert(ok_record::RecoverDamagedCommittedTail(damagedTailFramesDir).frames.empty());
        const ok_record::RecordingSessionScanSummary recoveredScan = ok_record::ScanRecordingSessions(damagedTailRoot);
        assert(recoveredScan.sessions.size() == 1);
        assert(recoveredScan.sessions.front().frameCount == 2);

        const fs::path scanRecoveryRoot = root / "scan-recovers-tail";
        WriteCommittedFrame(scanRecoveryRoot / "frames", 1);
        WriteCommittedFrame(scanRecoveryRoot / "frames", 2, ".jpg", 6);
        const ok_record::RecordingSessionScanSummary scanRecovery = ok_record::ScanRecordingSessions(scanRecoveryRoot);
        assert(scanRecovery.sessions.size() == 1);
        assert(scanRecovery.sessions.front().frameCount == 1);
        assert(scanRecovery.tailRecovery.frames.size() == 1);
        assert(scanRecovery.tailRecovery.frames.front().reason == "frame-size-mismatch");
        assert(fs::exists(scanRecovery.tailRecovery.quarantineDir / "frames" / "frame_000002.jpg"));

        const fs::path middleDamageFramesDir = root / "middle-damage" / "frames";
        WriteCommittedFrame(middleDamageFramesDir, 1);
        WriteCommittedFrame(middleDamageFramesDir, 2, ".jpg", 4);
        WriteCommittedFrame(middleDamageFramesDir, 3);
        ExpectThrowsContaining(RecoverTailCallback, middleDamageFramesDir, "followed by a valid frame");
        assert(fs::exists(middleDamageFramesDir / "frame_000002.jpg"));
        assert(fs::exists(middleDamageFramesDir / "frame_000002.json"));
        assert(!fs::exists(middleDamageFramesDir.parent_path() / "recovery"));

        const fs::path unreadableMetadataFramesDir = root / "unreadable-metadata" / "frames";
        WriteCommittedFrame(unreadableMetadataFramesDir, 1);
        WriteBytes(unreadableMetadataFramesDir / "frame_000002.jpg", 12);
        fs::create_directory(unreadableMetadataFramesDir / "frame_000002.json");
        ExpectThrowsContaining(RecoverTailCallback, unreadableMetadataFramesDir, "Unable to open text file for read");
        assert(fs::exists(unreadableMetadataFramesDir / "frame_000002.jpg"));
        assert(!fs::exists(unreadableMetadataFramesDir.parent_path() / "recovery"));

        const fs::path interruptedRoot = root / "interrupted-recovery";
        const fs::path interruptedFramesDir = interruptedRoot / "frames";
        const fs::path interruptedQuarantine = interruptedRoot / "recovery" / "tail-1";
        WriteCommittedFrame(interruptedFramesDir, 1);
        WriteBytes(interruptedFramesDir / "frame_000002.jpg", 12);
        WriteText(interruptedFramesDir / "frame_000002.json", "{\"frameIndex\":2,");
        WriteText(interruptedQuarantine / "plan.txt", "ok-record.tail-recovery.v1\n2 .jpg metadata-not-json-object\n");
        fs::create_directories(interruptedQuarantine / "frames");
        fs::rename(interruptedFramesDir / "frame_000002.json", interruptedQuarantine / "frames" / "frame_000002.json");
        const ok_record::TailRecoveryResult resumed = ok_record::RecoverDamagedCommittedTail(interruptedFramesDir);
        assert(resumed.frames.size() == 1);
        assert(resumed.frames[0].frameIndex == 2);
        assert(fs::exists(interruptedQuarantine / "frames" / "frame_000002.jpg"));
        assert(fs::exists(interruptedQuarantine / "complete.txt"));
        assert(ok_record::CollectCommittedFrames(interruptedFramesDir).size() == 1);
        assert(ok_record::RecoverDamagedCommittedTail(interruptedFramesDir).frames.empty());

        const fs::path mixedPlanRoot = root / "mixed-recovery-plans";
        const fs::path mixedPlanFramesDir = mixedPlanRoot / "frames";
        const fs::path unfinishedWriteDir = mixedPlanRoot / "recovery" / "interrupted-1";
        WriteCommittedFrame(mixedPlanFramesDir, 1);
        WriteCommittedFrame(mixedPlanFramesDir, 2, ".jpg", 5);
        WriteText(mixedPlanRoot / "temp" / "frame_000003.json.tmp", "partial");
        WriteText(unfinishedWriteDir / "plan.txt",
            "ok-record.write-artifacts.v1 3\nT frame_000003.json.tmp\n");
        const ok_record::TailRecoveryResult mixedPlanTail =
            ok_record::RecoverDamagedCommittedTail(mixedPlanFramesDir);
        assert(mixedPlanTail.frames.size() == 1);
        assert(mixedPlanTail.frames.front().frameIndex == 2);
        assert(fs::exists(unfinishedWriteDir / "plan.txt"));
        assert(!fs::exists(unfinishedWriteDir / "complete.txt"));
        const ok_record::PreservedWriteArtifacts mixedPlanWrite =
            ok_record::PreserveUncommittedWriteArtifacts(mixedPlanFramesDir, 2);
        assert(mixedPlanWrite.paths.size() == 1);
        assert(fs::exists(unfinishedWriteDir / "temp" / "frame_000003.json.tmp"));
        assert(fs::exists(unfinishedWriteDir / "complete.txt"));

        const fs::path unfinishedTailRoot = root / "write-ignores-tail-plan";
        const fs::path unfinishedTailFramesDir = unfinishedTailRoot / "frames";
        const fs::path unfinishedTailDir = unfinishedTailRoot / "recovery" / "tail-1";
        WriteCommittedFrame(unfinishedTailFramesDir, 1);
        WriteBytes(unfinishedTailFramesDir / "frame_000002.jpg", 12);
        WriteText(unfinishedTailFramesDir / "frame_000002.json", "{\"frameIndex\":2,");
        WriteText(unfinishedTailDir / "plan.txt",
            "ok-record.tail-recovery.v1\n2 .jpg metadata-not-json-object\n");
        fs::create_directories(unfinishedTailDir / "frames");
        fs::rename(unfinishedTailFramesDir / "frame_000002.json",
            unfinishedTailDir / "frames" / "frame_000002.json");
        assert(ok_record::PreserveUncommittedWriteArtifacts(unfinishedTailFramesDir, 3).paths.empty());
        assert(!fs::exists(unfinishedTailDir / "complete.txt"));
        assert(ok_record::RecoverDamagedCommittedTail(unfinishedTailFramesDir).frames.size() == 1);
        assert(fs::exists(unfinishedTailDir / "complete.txt"));

        const fs::path orphanWriteRoot = root / "orphan-write";
        const fs::path orphanWriteFramesDir = orphanWriteRoot / "frames";
        WriteCommittedFrame(orphanWriteFramesDir, 1);
        WriteBytes(orphanWriteFramesDir / "frame_000002.jpg", 8);
        WriteBytes(orphanWriteRoot / "temp" / "frame_000002.jpg.tmp", 4);
        WriteText(orphanWriteRoot / "temp" / "frame_000002.json.tmp", "partial");
        WriteText(orphanWriteRoot / "temp" / "manifest.json.tmp", "partial");
        const ok_record::PreservedWriteArtifacts preserved =
            ok_record::PreserveUncommittedWriteArtifacts(orphanWriteFramesDir, 2);
        assert(preserved.paths.size() == 4);
        assert(fs::exists(preserved.quarantineDir / "frames" / "frame_000002.jpg"));
        assert(fs::exists(preserved.quarantineDir / "temp" / "frame_000002.jpg.tmp"));
        assert(fs::exists(preserved.quarantineDir / "temp" / "frame_000002.json.tmp"));
        assert(fs::exists(preserved.quarantineDir / "temp" / "manifest.json.tmp"));
        assert(!fs::exists(orphanWriteFramesDir / "frame_000002.jpg"));
        assert(ok_record::PreserveUncommittedWriteArtifacts(orphanWriteFramesDir, 2).paths.empty());

        const fs::path sidecarWriteFramesDir = root / "sidecar-write" / "frames";
        WriteCommittedFrame(sidecarWriteFramesDir, 1);
        WriteText(sidecarWriteFramesDir / "frame_000002.json", "partial");
        const ok_record::PreservedWriteArtifacts sidecar =
            ok_record::PreserveUncommittedWriteArtifacts(sidecarWriteFramesDir, 2);
        assert(sidecar.paths.size() == 1);
        assert(fs::exists(sidecar.quarantineDir / "frames" / "frame_000002.json"));

        const fs::path interruptedWriteRoot = root / "interrupted-write-plan";
        const fs::path interruptedWriteFramesDir = interruptedWriteRoot / "frames";
        const fs::path interruptedWriteQuarantine = interruptedWriteRoot / "recovery" / "interrupted-1";
        WriteCommittedFrame(interruptedWriteFramesDir, 1);
        WriteBytes(interruptedWriteFramesDir / "frame_000002.jpg", 8);
        WriteText(interruptedWriteRoot / "temp" / "frame_000002.json.tmp", "partial");
        WriteText(interruptedWriteQuarantine / "plan.txt",
            "ok-record.write-artifacts.v1 2\nF frame_000002.jpg\nT frame_000002.json.tmp\n");
        fs::create_directories(interruptedWriteQuarantine / "frames");
        fs::rename(interruptedWriteFramesDir / "frame_000002.jpg",
            interruptedWriteQuarantine / "frames" / "frame_000002.jpg");
        const ok_record::PreservedWriteArtifacts resumedWrite =
            ok_record::PreserveUncommittedWriteArtifacts(interruptedWriteFramesDir, 2);
        assert(resumedWrite.paths.size() == 2);
        assert(fs::exists(interruptedWriteQuarantine / "temp" / "frame_000002.json.tmp"));
        assert(fs::exists(interruptedWriteQuarantine / "complete.txt"));
        assert(ok_record::PreserveUncommittedWriteArtifacts(interruptedWriteFramesDir, 2).paths.empty());

        const fs::path occupiedFramesDir = root / "occupied-next-index" / "frames";
        WriteCommittedFrame(occupiedFramesDir, 1);
        WriteCommittedFrame(occupiedFramesDir, 2);
        ExpectThrowsContaining(
            [](const fs::path& framesDir) { (void)ok_record::PreserveUncommittedWriteArtifacts(framesDir, 2); },
            occupiedFramesDir,
            "Committed frame still occupies next write index");
        assert(fs::exists(occupiedFramesDir / "frame_000002.jpg"));

        const fs::path malformedTailRoot = root / "malformed-json-tail";
        const fs::path malformedTailFramesDir = malformedTailRoot / "frames";
        WriteCommittedFrame(malformedTailFramesDir, 1);
        WriteBytes(malformedTailFramesDir / "frame_000002.jpg", 12);
        std::string malformedMetadata = MetadataJson(2);
        malformedMetadata.insert(malformedMetadata.rfind('}'), ",");
        WriteText(malformedTailFramesDir / "frame_000002.json", malformedMetadata);
        const ok_record::TailRecoveryResult malformedTail =
            ok_record::RecoverDamagedCommittedTail(malformedTailFramesDir);
        assert(malformedTail.frames.size() == 1);
        assert(malformedTail.frames.front().reason == "metadata-invalid");
        assert(ReadText(malformedTail.frames.front().metadataPath) == malformedMetadata);
        assert(ok_record::ScanRecordingSessions(malformedTailRoot).sessions.front().frameCount == 1);

        const fs::path missingCapturedAtFramesDir = root / "missing-captured-at" / "frames";
        WriteCommittedFrame(missingCapturedAtFramesDir, 1);
        WriteBytes(missingCapturedAtFramesDir / "frame_000002.jpg", 12);
        std::string noCapturedAtMetadata = MetadataJson(2);
        const size_t capturedAtStart = noCapturedAtMetadata.find("  \"capturedAt\":");
        const size_t capturedAtEnd = noCapturedAtMetadata.find('\n', capturedAtStart);
        noCapturedAtMetadata.erase(capturedAtStart, capturedAtEnd - capturedAtStart + 1);
        WriteText(missingCapturedAtFramesDir / "frame_000002.json", noCapturedAtMetadata);
        const ok_record::TailRecoveryResult missingCapturedAt =
            ok_record::RecoverDamagedCommittedTail(missingCapturedAtFramesDir);
        assert(missingCapturedAt.frames.size() == 1);
        assert(missingCapturedAt.frames.front().reason == "metadata-invalid");

        std::string validEscapedMetadata = MetadataJson(1);
        validEscapedMetadata.replace(validEscapedMetadata.find("sRGB"), 4, "\\u4e2d\\u6587");
        assert(ok_record::ReadFrameMetadata(validEscapedMetadata).colorProfile == u8"中文");
        std::string invalidNestedMetadata = MetadataJson(1);
        invalidNestedMetadata.insert(invalidNestedMetadata.rfind('}'), ",\"future\":{\"values\":[1,]}");
        ExpectInvalidMetadata(invalidNestedMetadata, "Invalid JSON");
        std::string duplicateFieldMetadata = MetadataJson(1);
        duplicateFieldMetadata.insert(duplicateFieldMetadata.rfind('}'), ",\"frameIndex\":1");
        ExpectInvalidMetadata(duplicateFieldMetadata, "duplicate object key");
        std::string wrongTypeMetadata = MetadataJson(1);
        wrongTypeMetadata.replace(wrongTypeMetadata.find("\"width\": 4"), 10, "\"width\": \"4\"");
        ExpectInvalidMetadata(wrongTypeMetadata, "not an unsigned integer: width");
        std::string overflowMetadata = MetadataJson(1);
        overflowMetadata.replace(overflowMetadata.find("\"frameIndex\": 1"), 15, "\"frameIndex\": 4294967296");
        ExpectInvalidMetadata(overflowMetadata, "out of uint32 range: frameIndex");
        std::string loneSurrogateMetadata = MetadataJson(1);
        loneSurrogateMetadata.replace(loneSurrogateMetadata.find("sRGB"), 4, "\\ud800");
        ExpectInvalidMetadata(loneSurrogateMetadata, "missing low surrogate");

        const fs::path clearRoot = root / "clear-retires-plans";
        WriteCommittedFrame(clearRoot / "frames", 1);
        WriteText(clearRoot / "temp" / "frame_000002.json.tmp", "partial");
        WriteText(clearRoot / "manifest.json", "old manifest");
        WriteText(clearRoot / "recovery" / "tail-1" / "plan.txt",
            "ok-record.tail-recovery.v1\n2 .jpg metadata-invalid\n");
        WriteText(clearRoot / "recovery" / "tail-1" / "frames" / "frame_000002.json", "quarantined bytes");
        WriteText(clearRoot / "recovery" / "interrupted-1" / "plan.txt",
            "ok-record.write-artifacts.v1 2\nT frame_000002.json.tmp\n");
        ok_record::ClearRecordingTimeline(clearRoot);
        assert(!fs::exists(clearRoot / "recovery" / "clear-in-progress.txt"));
        assert(fs::exists(clearRoot / "recovery" / "retired" / "tail-1-clear-1" / "frames" / "frame_000002.json"));
        assert(fs::exists(clearRoot / "recovery" / "retired" / "interrupted-1-clear-1" / "plan.txt"));
        assert(!fs::exists(clearRoot / "manifest.json"));
        assert(ok_record::CollectCommittedFrames(clearRoot / "frames").empty());
        assert(ok_record::RecoverDamagedCommittedTail(clearRoot / "frames").frames.empty());
        assert(ok_record::PreserveUncommittedWriteArtifacts(clearRoot / "frames", 1).paths.empty());

        const fs::path interruptedClearRoot = root / "interrupted-clear";
        WriteCommittedFrame(interruptedClearRoot / "frames", 1);
        WriteText(interruptedClearRoot / "recovery" / "clear-in-progress.txt", "ok-record.clear-in-progress.v1\n");
        ExpectThrowsContaining(RecoverTailCallback, interruptedClearRoot / "frames", "retry clear_recording");
        ExpectThrowsContaining(
            [](const fs::path& framesDir) { (void)ok_record::PreserveUncommittedWriteArtifacts(framesDir, 1); },
            interruptedClearRoot / "frames", "retry clear_recording");
        ok_record::ClearRecordingTimeline(interruptedClearRoot);
        assert(!fs::exists(interruptedClearRoot / "recovery" / "clear-in-progress.txt"));
        assert(ok_record::CollectCommittedFrames(interruptedClearRoot / "frames").empty());

        fs::remove_all(root);
        std::cout << "native recovery scan tests passed\n";
        return 0;
    } catch (const std::exception& error) {
        std::cerr << "native recovery scan test failed: " << error.what() << "\n";
        fs::remove_all(root);
        return 1;
    } catch (...) {
        fs::remove_all(root);
        throw;
    }
}
