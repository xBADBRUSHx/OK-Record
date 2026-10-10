#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <cctype>
#include <exception>
#include <filesystem>
#include <fstream>
#include <iomanip>
#include <limits>
#include <map>
#include <memory>
#include <sstream>
#include <stdexcept>
#include <string>
#include <vector>

#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <wincodec.h>
#include <wrl/client.h>
#endif

#ifdef __APPLE__
#include <CoreFoundation/CoreFoundation.h>
#include <CoreGraphics/CoreGraphics.h>
#include <ImageIO/ImageIO.h>
#endif

#include "UxpAddon.h"
#include "export_frame_set.h"
#include "export_runner.h"
#include "export_progress.h"
#include "export_task.h"
#include "storage_recovery.h"

namespace {

namespace fs = std::filesystem;
using namespace ok_record;

constexpr uint32_t MIN_EXPORT_MAX_WIDTH = 16;
constexpr uint32_t MAX_EXPORT_MAX_WIDTH = 16384;
std::map<addon_env, std::unique_ptr<ExportTask>> exportTasks;

struct FrameWriteRequest {
    std::string outputDir;
    std::string sessionId;
    std::string requestId;
    std::string capturedAt;
    std::string pixelFormat;
    std::string colorSpace;
    std::string colorProfile;
    std::string boundsJson;
    std::string frameStorageFormat;
    std::string frameExtension;
    std::string frameQualityPreset;
    uint32_t width = 0;
    uint32_t height = 0;
    uint32_t components = 0;
    uint32_t componentSize = 0;
    uint32_t jpegQuality = 80;
    uint64_t byteLength = 0;
    bool hasAlpha = false;
};

struct ExportRequest {
    std::string outputDir;
    std::string sessionId;
    std::string aspectRatioMode = "strict";
    double targetDurationSeconds = 10.0;
    uint32_t outputFps = 30;
    uint32_t maxWidth = 1920;
    uint32_t crf = 18;
};

struct SequenceExportRequest {
    std::string framesDir;
    std::string aspectRatioMode = "strict";
    double targetDurationSeconds = 10.0;
    uint32_t outputFps = 30;
    uint32_t maxWidth = 1920;
    uint32_t crf = 18;
};

bool IsEightBitRgbSource(const std::string& pixelFormat, uint32_t components, uint32_t componentSize) {
    return IsEightBitRgbSourceFormat(pixelFormat, components, componentSize);
}

bool IsEightBitRgbSource(const FrameMetadata& metadata) {
    return IsEightBitRgbSourceMetadata(metadata);
}

bool IsEightBitRgbSource(const FrameWriteRequest& request) {
    return IsEightBitRgbSource(request.pixelFormat, request.components, request.componentSize);
}

bool IsFrameWriteFormatCompatible(const FrameMetadata& firstMetadata, const FrameWriteRequest& request) {
    if (firstMetadata.frameStorageFormat != request.frameStorageFormat ||
        firstMetadata.frameExtension != request.frameExtension ||
        firstMetadata.frameQualityPreset != request.frameQualityPreset ||
        firstMetadata.jpegQuality != request.jpegQuality) {
        return false;
    }
    if (firstMetadata.components == request.components &&
        firstMetadata.componentSize == request.componentSize &&
        firstMetadata.pixelFormat == request.pixelFormat) {
        return true;
    }

    const FrameStorageSpec storageSpec = GetFrameStorageSpecFromMetadata(firstMetadata);
    return (IsJpegFrameStorage(storageSpec) || IsPngFrameStorage(storageSpec)) &&
        IsEightBitRgbSource(firstMetadata) &&
        IsEightBitRgbSource(request);
}

addon_value ThrowAddonError(addon_env env, const std::string& message) {
    UxpAddonApis.uxp_addon_throw_error(env, nullptr, message.c_str());
    return nullptr;
}

addon_value CreateString(addon_env env, const std::string& value) {
    addon_value result = nullptr;
    Check(UxpAddonApis.uxp_addon_create_string_utf8(env, value.c_str(), value.size(), &result));
    return result;
}

void SetStringProperty(addon_env env, addon_value object, const char* name, const std::string& value) {
    Check(UxpAddonApis.uxp_addon_set_named_property(env, object, name, CreateString(env, value)));
}

void SetPathProperty(addon_env env, addon_value object, const char* name, const fs::path& value) {
    SetStringProperty(env, object, name, PathToUtf8(value));
}

void SetNumberProperty(addon_env env, addon_value object, const char* name, double value) {
    addon_value number = nullptr;
    Check(UxpAddonApis.uxp_addon_create_double(env, value, &number));
    Check(UxpAddonApis.uxp_addon_set_named_property(env, object, name, number));
}

void SetBoolProperty(addon_env env, addon_value object, const char* name, bool value) {
    addon_value boolean = nullptr;
    Check(UxpAddonApis.uxp_addon_get_boolean(env, value, &boolean));
    Check(UxpAddonApis.uxp_addon_set_named_property(env, object, name, boolean));
}

void SetValueProperty(addon_env env, addon_value object, const char* name, addon_value value) {
    Check(UxpAddonApis.uxp_addon_set_named_property(env, object, name, value));
}

addon_value GetRequiredProperty(addon_env env, addon_value object, const char* name) {
    bool hasProperty = false;
    Check(UxpAddonApis.uxp_addon_has_named_property(env, object, name, &hasProperty));
    if (!hasProperty) {
        throw std::runtime_error(std::string("Missing metadata field: ") + name);
    }

    addon_value value = nullptr;
    Check(UxpAddonApis.uxp_addon_get_named_property(env, object, name, &value));
    return value;
}

std::string GetStringProperty(addon_env env, addon_value object, const char* name) {
    addon_value value = GetRequiredProperty(env, object, name);
    size_t length = 0;
    Check(UxpAddonApis.uxp_addon_get_value_string_utf8(env, value, nullptr, 0, &length));

    std::string result;
    if (length == 0) {
        return result;
    }

    result.resize(length + 1);
    size_t actualLength = 0;
    Check(UxpAddonApis.uxp_addon_get_value_string_utf8(env, value, result.data(), result.size(), &actualLength));
    result.resize(actualLength);
    return result;
}

std::string GetOptionalStringProperty(addon_env env, addon_value object, const char* name, const std::string& defaultValue) {
    bool hasProperty = false;
    Check(UxpAddonApis.uxp_addon_has_named_property(env, object, name, &hasProperty));
    if (!hasProperty) {
        return defaultValue;
    }
    return GetStringProperty(env, object, name);
}

uint32_t GetUInt32Property(addon_env env, addon_value object, const char* name) {
    addon_value value = GetRequiredProperty(env, object, name);
    uint32_t result = 0;
    Check(UxpAddonApis.uxp_addon_get_value_uint32(env, value, &result));
    return result;
}

double GetDoubleProperty(addon_env env, addon_value object, const char* name) {
    addon_value value = GetRequiredProperty(env, object, name);
    double result = 0;
    Check(UxpAddonApis.uxp_addon_get_value_double(env, value, &result));
    return result;
}

uint64_t GetUInt64Property(addon_env env, addon_value object, const char* name) {
    addon_value value = GetRequiredProperty(env, object, name);
    double number = 0;
    Check(UxpAddonApis.uxp_addon_get_value_double(env, value, &number));
    if (number < 0 || number > static_cast<double>(std::numeric_limits<uint64_t>::max())) {
        throw std::runtime_error(std::string("Invalid numeric metadata field: ") + name);
    }
    return static_cast<uint64_t>(number);
}

bool GetBoolProperty(addon_env env, addon_value object, const char* name) {
    addon_value value = GetRequiredProperty(env, object, name);
    bool result = false;
    Check(UxpAddonApis.uxp_addon_get_value_bool(env, value, &result));
    return result;
}

uint32_t ExpectedJpegQualityForPreset(const std::string& preset) {
    if (preset == kFrameQualityLow) {
        return 60;
    }
    if (preset == kFrameQualityDefault) {
        return 80;
    }
    if (preset == kFrameQualityHigh) {
        return 92;
    }
    if (preset == kFrameQualityLossless) {
        return 0;
    }
    throw std::runtime_error("Unsupported frame quality preset: " + preset);
}

FrameStorageSpec NormalizeRequestedFrameStorage(FrameWriteRequest& request) {
    FrameStorageSpec storageSpec = NormalizeFrameStorageSpec({request.frameStorageFormat, request.frameExtension});
    request.frameStorageFormat = storageSpec.storageFormat;
    request.frameExtension = storageSpec.frameExtension;

    const uint32_t expectedJpegQuality = ExpectedJpegQualityForPreset(request.frameQualityPreset);
    if (request.jpegQuality != expectedJpegQuality) {
        throw std::runtime_error("metadata.jpegQuality does not match frameQualityPreset");
    }
    if (request.frameQualityPreset == kFrameQualityLossless) {
        if (!IsPngFrameStorage(storageSpec)) {
            throw std::runtime_error("Lossless frame quality preset must use PNG frame storage");
        }
    } else if (!IsJpegFrameStorage(storageSpec)) {
        throw std::runtime_error("JPEG frame quality presets must use JPEG frame storage");
    }
    return storageSpec;
}

FrameWriteRequest ReadFrameWriteRequest(addon_env env, addon_value metadataValue) {
    addon_valuetype type = addon_undefined;
    Check(UxpAddonApis.uxp_addon_typeof(env, metadataValue, &type));
    if (type != addon_object) {
        throw std::runtime_error("write_frame metadata must be an object");
    }

    FrameWriteRequest request;
    request.outputDir = GetStringProperty(env, metadataValue, "outputDir");
    request.sessionId = GetStringProperty(env, metadataValue, "sessionId");
    request.requestId = GetStringProperty(env, metadataValue, "requestId");
    request.capturedAt = GetStringProperty(env, metadataValue, "capturedAt");
    request.pixelFormat = GetStringProperty(env, metadataValue, "pixelFormat");
    request.colorSpace = GetStringProperty(env, metadataValue, "colorSpace");
    request.colorProfile = GetStringProperty(env, metadataValue, "colorProfile");
    request.boundsJson = GetStringProperty(env, metadataValue, "boundsJson");
    request.frameStorageFormat = GetStringProperty(env, metadataValue, "frameStorageFormat");
    request.frameExtension = GetStringProperty(env, metadataValue, "frameExtension");
    request.frameQualityPreset = GetStringProperty(env, metadataValue, "frameQualityPreset");
    request.width = GetUInt32Property(env, metadataValue, "width");
    request.height = GetUInt32Property(env, metadataValue, "height");
    request.components = GetUInt32Property(env, metadataValue, "components");
    request.componentSize = GetUInt32Property(env, metadataValue, "componentSize");
    request.jpegQuality = GetUInt32Property(env, metadataValue, "jpegQuality");
    request.byteLength = GetUInt64Property(env, metadataValue, "byteLength");
    request.hasAlpha = GetBoolProperty(env, metadataValue, "hasAlpha");

    if (request.outputDir.empty()) {
        throw std::runtime_error("metadata.outputDir is empty");
    }
    if (!IsSafeIdentifier(request.sessionId)) {
        throw std::runtime_error("metadata.sessionId must contain only letters, digits, '_' or '-'");
    }
    if (request.sessionId != kRecordingTimelineId) {
        throw std::runtime_error("metadata.sessionId must use the recording timeline id");
    }
    if (!IsSafeIdentifier(request.requestId)) {
        throw std::runtime_error("metadata.requestId must contain only letters, digits, '_' or '-'");
    }
    if (request.width == 0 || request.height == 0 || request.components == 0 || request.componentSize == 0) {
        throw std::runtime_error("Invalid empty frame dimensions or component metadata");
    }
    if (request.componentSize % 8 != 0) {
        throw std::runtime_error("Only byte-aligned component sizes can be written by the frame writer");
    }
    (void)NormalizeRequestedFrameStorage(request);

    const uint64_t bytesPerPixel = static_cast<uint64_t>(request.components) * (request.componentSize / 8);
    const uint64_t expectedBytes = static_cast<uint64_t>(request.width) * request.height * bytesPerPixel;
    if (expectedBytes != request.byteLength) {
        throw std::runtime_error("metadata.byteLength does not match frame dimensions");
    }

    return request;
}

FrameWriteRequest ReadStepFrameWriteRequest(addon_env env, addon_value metadataValue) {
    addon_valuetype type = addon_undefined;
    Check(UxpAddonApis.uxp_addon_typeof(env, metadataValue, &type));
    if (type != addon_object) {
        throw std::runtime_error("write_step_frame metadata must be an object");
    }

    FrameWriteRequest request;
    request.outputDir = GetStringProperty(env, metadataValue, "outputDir");
    request.sessionId = "step_frames";
    request.requestId = GetStringProperty(env, metadataValue, "requestId");
    request.capturedAt = GetStringProperty(env, metadataValue, "capturedAt");
    request.pixelFormat = GetStringProperty(env, metadataValue, "pixelFormat");
    request.colorSpace = GetStringProperty(env, metadataValue, "colorSpace");
    request.colorProfile = GetStringProperty(env, metadataValue, "colorProfile");
    request.boundsJson = GetStringProperty(env, metadataValue, "boundsJson");
    request.frameStorageFormat = kFrameStoragePng;
    request.frameExtension = kPngFrameExtension;
    request.frameQualityPreset = kFrameQualityLossless;
    request.width = GetUInt32Property(env, metadataValue, "width");
    request.height = GetUInt32Property(env, metadataValue, "height");
    request.components = GetUInt32Property(env, metadataValue, "components");
    request.componentSize = GetUInt32Property(env, metadataValue, "componentSize");
    request.jpegQuality = 0;
    request.byteLength = GetUInt64Property(env, metadataValue, "byteLength");
    request.hasAlpha = GetBoolProperty(env, metadataValue, "hasAlpha");

    if (request.outputDir.empty()) {
        throw std::runtime_error("step metadata.outputDir is empty");
    }
    if (!IsSafeIdentifier(request.requestId)) {
        throw std::runtime_error("step metadata.requestId must contain only letters, digits, '_' or '-'");
    }
    if (request.width == 0 || request.height == 0 || request.components == 0 || request.componentSize == 0) {
        throw std::runtime_error("Invalid empty step dimensions or component metadata");
    }
    if (request.componentSize % 8 != 0) {
        throw std::runtime_error("Only byte-aligned component sizes can be written by the step writer");
    }
    (void)NormalizeRequestedFrameStorage(request);

    const uint64_t bytesPerPixel = static_cast<uint64_t>(request.components) * (request.componentSize / 8);
    const uint64_t expectedBytes = static_cast<uint64_t>(request.width) * request.height * bytesPerPixel;
    if (expectedBytes != request.byteLength) {
        throw std::runtime_error("step metadata.byteLength does not match frame dimensions");
    }

    return request;
}

std::string ReadScanRecordingsOutputDir(addon_env env, addon_value requestValue) {
    addon_valuetype type = addon_undefined;
    Check(UxpAddonApis.uxp_addon_typeof(env, requestValue, &type));
    if (type != addon_object) {
        throw std::runtime_error("scan_recordings request must be an object");
    }

    std::string outputDir = GetStringProperty(env, requestValue, "outputDir");
    if (outputDir.empty()) {
        throw std::runtime_error("scan_recordings outputDir is empty");
    }
    return outputDir;
}

std::string ReadScanSequenceFramesDir(addon_env env, addon_value requestValue) {
    addon_valuetype type = addon_undefined;
    Check(UxpAddonApis.uxp_addon_typeof(env, requestValue, &type));
    if (type != addon_object) {
        throw std::runtime_error("scan_sequence request must be an object");
    }

    std::string framesDir = GetStringProperty(env, requestValue, "framesDir");
    if (framesDir.empty()) {
        throw std::runtime_error("scan_sequence framesDir is empty");
    }
    return framesDir;
}

ExportRequest ReadExportRequest(addon_env env, addon_value requestValue) {
    addon_valuetype type = addon_undefined;
    Check(UxpAddonApis.uxp_addon_typeof(env, requestValue, &type));
    if (type != addon_object) {
        throw std::runtime_error("export_session request must be an object");
    }

    ExportRequest request;
    request.outputDir = GetStringProperty(env, requestValue, "outputDir");
    request.sessionId = GetStringProperty(env, requestValue, "sessionId");
    request.aspectRatioMode = GetOptionalStringProperty(env, requestValue, "aspectRatioMode", "strict");
    request.targetDurationSeconds = GetDoubleProperty(env, requestValue, "targetDurationSeconds");
    request.outputFps = GetUInt32Property(env, requestValue, "outputFps");
    request.maxWidth = GetUInt32Property(env, requestValue, "maxWidth");
    request.crf = GetUInt32Property(env, requestValue, "crf");

    if (request.outputDir.empty()) {
        throw std::runtime_error("export_session outputDir is empty");
    }
    if (!IsSafeIdentifier(request.sessionId)) {
        throw std::runtime_error("export_session sessionId must contain only letters, digits, '_' or '-'");
    }
    if (request.sessionId != kRecordingTimelineId) {
        throw std::runtime_error("export_session sessionId must use the recording timeline id");
    }
    if (!IsSupportedAspectRatioMode(request.aspectRatioMode)) {
        throw std::runtime_error("export_session aspectRatioMode must be strict, pad, or majority");
    }
    if (!std::isfinite(request.targetDurationSeconds) || request.targetDurationSeconds <= 0 || request.targetDurationSeconds > 3600) {
        throw std::runtime_error("export_session targetDurationSeconds must be > 0 and <= 3600");
    }
    if (request.outputFps == 0 || request.outputFps > 120) {
        throw std::runtime_error("export_session outputFps must be between 1 and 120");
    }
    if (request.maxWidth < MIN_EXPORT_MAX_WIDTH || request.maxWidth > MAX_EXPORT_MAX_WIDTH) {
        throw std::runtime_error("export_session maxWidth must be between 16 and 16384");
    }
    if (request.crf > 51) {
        throw std::runtime_error("export_session crf must be between 0 and 51");
    }
    return request;
}

SequenceExportRequest ReadSequenceExportRequest(addon_env env, addon_value requestValue) {
    addon_valuetype type = addon_undefined;
    Check(UxpAddonApis.uxp_addon_typeof(env, requestValue, &type));
    if (type != addon_object) {
        throw std::runtime_error("export_sequence request must be an object");
    }

    SequenceExportRequest request;
    request.framesDir = GetStringProperty(env, requestValue, "framesDir");
    request.aspectRatioMode = GetOptionalStringProperty(env, requestValue, "aspectRatioMode", "strict");
    request.targetDurationSeconds = GetDoubleProperty(env, requestValue, "targetDurationSeconds");
    request.outputFps = GetUInt32Property(env, requestValue, "outputFps");
    request.maxWidth = GetUInt32Property(env, requestValue, "maxWidth");
    request.crf = GetUInt32Property(env, requestValue, "crf");

    if (request.framesDir.empty()) {
        throw std::runtime_error("export_sequence framesDir is empty");
    }
    if (!IsSupportedAspectRatioMode(request.aspectRatioMode)) {
        throw std::runtime_error("export_sequence aspectRatioMode must be strict, pad, or majority");
    }
    if (!std::isfinite(request.targetDurationSeconds) || request.targetDurationSeconds <= 0 || request.targetDurationSeconds > 3600) {
        throw std::runtime_error("export_sequence targetDurationSeconds must be > 0 and <= 3600");
    }
    if (request.outputFps == 0 || request.outputFps > 120) {
        throw std::runtime_error("export_sequence outputFps must be between 1 and 120");
    }
    if (request.maxWidth < MIN_EXPORT_MAX_WIDTH || request.maxWidth > MAX_EXPORT_MAX_WIDTH) {
        throw std::runtime_error("export_sequence maxWidth must be between 16 and 16384");
    }
    if (request.crf > 51) {
        throw std::runtime_error("export_sequence crf must be between 0 and 51");
    }
    return request;
}

std::string FormatFrameFormat(const FrameMetadata& metadata) {
    std::ostringstream text;
    text << metadata.width << "x" << metadata.height
        << ", components=" << metadata.components
        << ", componentSize=" << metadata.componentSize
        << ", pixelFormat=" << metadata.pixelFormat
        << ", storage=" << metadata.frameStorageFormat
        << ", qualityPreset=" << metadata.frameQualityPreset
        << ", jpegQuality=" << metadata.jpegQuality;
    return text.str();
}

std::string FormatFrameFormat(const FrameWriteRequest& request) {
    std::ostringstream text;
    text << request.width << "x" << request.height
        << ", components=" << request.components
        << ", componentSize=" << request.componentSize
        << ", pixelFormat=" << request.pixelFormat
        << ", storage=" << request.frameStorageFormat
        << ", qualityPreset=" << request.frameQualityPreset
        << ", jpegQuality=" << request.jpegQuality;
    return text.str();
}

FrameStorageSpec SelectFrameStorageSpec(const std::vector<CommittedFrameRecord>& existingFrames, const FrameWriteRequest& request) {
    if (existingFrames.empty()) {
        return NormalizeFrameStorageSpec({request.frameStorageFormat, request.frameExtension});
    }

    const FrameMetadata firstMetadata = ReadFrameMetadata(existingFrames.front().metadataJson);
    return GetFrameStorageSpecFromMetadata(firstMetadata);
}

std::string BuildFrameMetadataJson(
    const FrameWriteRequest& request,
    uint32_t frameIndex,
    const std::string& frameName,
    const fs::path& framePath,
    const fs::path& metadataPath,
    const FrameStorageSpec& storageSpec,
    uint64_t sourceByteLength,
    uint64_t encodedByteLength) {
    std::ostringstream json;
    json << "{\n";
    json << "  \"schema\": \"ok-record.frame.v1\",\n";
    json << "  \"sessionId\": \"" << JsonEscape(request.sessionId) << "\",\n";
    json << "  \"requestId\": \"" << JsonEscape(request.requestId) << "\",\n";
    json << "  \"frameIndex\": " << frameIndex << ",\n";
    json << "  \"frameName\": \"" << JsonEscape(frameName) << "\",\n";
    json << "  \"capturedAt\": \"" << JsonEscape(request.capturedAt) << "\",\n";
    json << "  \"framePath\": \"" << JsonEscape(PathToUtf8(framePath)) << "\",\n";
    json << "  \"metadataPath\": \"" << JsonEscape(PathToUtf8(metadataPath)) << "\",\n";
    json << "  \"frameStorageFormat\": \"" << JsonEscape(storageSpec.storageFormat) << "\",\n";
    json << "  \"frameExtension\": \"" << JsonEscape(storageSpec.frameExtension) << "\",\n";
    json << "  \"frameQualityPreset\": \"" << JsonEscape(request.frameQualityPreset) << "\",\n";
    json << "  \"jpegQuality\": " << request.jpegQuality << ",\n";
    json << "  \"width\": " << request.width << ",\n";
    json << "  \"height\": " << request.height << ",\n";
    json << "  \"components\": " << request.components << ",\n";
    json << "  \"componentSize\": " << request.componentSize << ",\n";
    json << "  \"pixelFormat\": \"" << JsonEscape(request.pixelFormat) << "\",\n";
    json << "  \"colorSpace\": \"" << JsonEscape(request.colorSpace) << "\",\n";
    json << "  \"colorProfile\": \"" << JsonEscape(request.colorProfile) << "\",\n";
    json << "  \"hasAlpha\": " << (request.hasAlpha ? "true" : "false") << ",\n";
    json << "  \"byteLength\": " << sourceByteLength << ",\n";
    json << "  \"sourceByteLength\": " << sourceByteLength << ",\n";
    json << "  \"encodedByteLength\": " << encodedByteLength << ",\n";
    json << "  \"alphaMode\": \"" << (IsJpegFrameStorage(storageSpec) ? "flattened-on-white" : "preserved") << "\",\n";
    json << "  \"boundsJson\": \"" << JsonEscape(request.boundsJson) << "\"\n";
    json << "}\n";
    return json.str();
}

addon_value CreateSessionScanValue(addon_env env, const RecordingSessionScanResult& session) {
    if (session.lastFrameIndex == std::numeric_limits<uint32_t>::max()) {
        throw std::runtime_error("Frame index overflow in scan result");
    }

    addon_value result = nullptr;
    Check(UxpAddonApis.uxp_addon_create_object(env, &result));
    SetStringProperty(env, result, "sessionId", session.sessionId);
    SetPathProperty(env, result, "sessionPath", session.sessionRoot);
    SetPathProperty(env, result, "framesPath", session.framesDir);
    SetPathProperty(env, result, "manifestPath", session.manifestPath);
    SetBoolProperty(env, result, "manifestExists", fs::exists(session.manifestPath));
    SetNumberProperty(env, result, "frameCount", session.frameCount);
    SetNumberProperty(env, result, "lastFrameIndex", session.lastFrameIndex);
    SetNumberProperty(env, result, "nextFrameIndex", static_cast<double>(session.lastFrameIndex + 1));
    SetStringProperty(env, result, "lastFrameName", session.lastFrameName);
    SetPathProperty(env, result, "lastFramePath", session.lastFramePath);
    SetPathProperty(env, result, "lastMetadataPath", session.lastMetadataPath);
    SetStringProperty(env, result, "firstFrameMetadataJson", session.firstFrameMetadataJson);
    SetStringProperty(env, result, "lastFrameMetadataJson", session.lastFrameMetadataJson);
    SetBoolProperty(env, result, "exportFrameMetadataConsistent", session.exportFrameMetadataConsistent);
    SetBoolProperty(env, result, "aspectRatioConsistent", session.aspectRatioConsistent);
    SetStringProperty(env, result, "aspectRatioGroupsJson", session.aspectRatioGroupsJson);
    SetStringProperty(env, result, "majorityAspectRatioKey", session.majorityAspectRatioKey);
    SetNumberProperty(env, result, "majorityAspectRatioFrameCount", session.majorityAspectRatioFrameCount);
    SetStringProperty(env, result, "inconsistentFrameName", session.inconsistentFrameName);
    SetPathProperty(env, result, "inconsistentMetadataPath", session.inconsistentMetadataPath);
    SetBoolProperty(env, result, "contiguousFrames", session.contiguousFrames);
    SetBoolProperty(env, result, "exportable", session.exportable);
    SetNumberProperty(env, result, "firstMissingFrameIndex", session.firstMissingFrameIndex);
    SetNumberProperty(env, result, "orphanFrameCount", session.orphanFrameCount);
    SetPathProperty(env, result, "firstOrphanFramePath", session.firstOrphanFramePath);
    SetStringProperty(env, result, "exportBlockReason", session.exportBlockReason);
    return result;
}

void SetTailRecoveryProperties(addon_env env, addon_value result, const TailRecoveryResult& recovery) {
    SetNumberProperty(env, result, "recoveredTailFrameCount", static_cast<double>(recovery.frames.size()));
    SetPathProperty(env, result, "recoveryDirectory", recovery.quarantineDir);
    std::string reasons;
    for (const QuarantinedTailFrame& frame : recovery.frames) {
        if (!reasons.empty()) {
            reasons += "; ";
        }
        reasons += FormatFrameName(frame.frameIndex) + ": " + frame.reason;
    }
    SetStringProperty(env, result, "recoveryReason", reasons);
}

addon_value CreateDeferredExportError(
    addon_env env,
    std::exception_ptr error,
    const TailRecoveryResult& recovery) {
    std::string message = "Unknown native export error";
    try {
        if (error) {
            std::rethrow_exception(error);
        }
    } catch (const std::exception& exception) {
        message = exception.what();
    } catch (...) {
    }
    addon_value result = nullptr;
    Check(UxpAddonApis.uxp_addon_create_error(env, nullptr, CreateString(env, message), &result));
    SetTailRecoveryProperties(env, result, recovery);
    return result;
}

addon_value CreateInvalidSessionScanValue(addon_env env, const InvalidRecordingSessionScanResult& session) {
    addon_value result = nullptr;
    Check(UxpAddonApis.uxp_addon_create_object(env, &result));
    SetStringProperty(env, result, "sessionId", session.sessionId);
    SetPathProperty(env, result, "sessionPath", session.sessionRoot);
    SetPathProperty(env, result, "framesPath", session.framesDir);
    SetStringProperty(env, result, "error", session.error);
    return result;
}

addon_value CreateRecordingsScanValue(
    addon_env env,
    const fs::path& recordingsRoot,
    const RecordingSessionScanSummary& scan) {
    const std::vector<RecordingSessionScanResult>& sessions = scan.sessions;
    const std::vector<InvalidRecordingSessionScanResult>& invalidSessions = scan.invalidSessions;
    addon_value result = nullptr;
    Check(UxpAddonApis.uxp_addon_create_object(env, &result));
    SetStringProperty(env, result, "schema", "ok-record.scan-result.v1");
    SetPathProperty(env, result, "rootPath", recordingsRoot);
    SetBoolProperty(env, result, "restored", !sessions.empty());
    SetNumberProperty(env, result, "sessionCount", static_cast<double>(sessions.size()));
    SetBoolProperty(env, result, "hasInvalidSessions", !invalidSessions.empty());
    SetNumberProperty(env, result, "invalidSessionCount", static_cast<double>(invalidSessions.size()));
    SetTailRecoveryProperties(env, result, scan.tailRecovery);

    addon_value sessionsArray = nullptr;
    Check(UxpAddonApis.uxp_addon_create_array_with_length(env, sessions.size(), &sessionsArray));
    addon_value activeSession = nullptr;
    for (size_t index = 0; index < sessions.size(); ++index) {
        addon_value sessionValue = CreateSessionScanValue(env, sessions[index]);
        if (index == 0) {
            activeSession = sessionValue;
        }
        Check(UxpAddonApis.uxp_addon_set_element(env, sessionsArray, static_cast<uint32_t>(index), sessionValue));
    }
    SetValueProperty(env, result, "sessions", sessionsArray);
    addon_value invalidSessionsArray = nullptr;
    Check(UxpAddonApis.uxp_addon_create_array_with_length(env, invalidSessions.size(), &invalidSessionsArray));
    for (size_t index = 0; index < invalidSessions.size(); ++index) {
        addon_value sessionValue = CreateInvalidSessionScanValue(env, invalidSessions[index]);
        Check(UxpAddonApis.uxp_addon_set_element(env, invalidSessionsArray, static_cast<uint32_t>(index), sessionValue));
    }
    SetValueProperty(env, result, "invalidSessions", invalidSessionsArray);
    if (activeSession != nullptr) {
        SetValueProperty(env, result, "activeSession", activeSession);
        SetNumberProperty(env, result, "frameCount", sessions.front().frameCount);
        SetNumberProperty(env, result, "nextFrameIndex", static_cast<double>(sessions.front().lastFrameIndex + 1));
    } else {
        SetNumberProperty(env, result, "frameCount", 0);
        SetNumberProperty(env, result, "nextFrameIndex", 1);
    }
    return result;
}

addon_value CreateSequenceScanValue(
    addon_env env,
    const fs::path& framesDir,
    const std::vector<SequenceFrameRecord>& frames) {
    addon_value result = nullptr;
    Check(UxpAddonApis.uxp_addon_create_object(env, &result));
    SetStringProperty(env, result, "schema", "ok-record.sequence-scan-result.v1");
    SetPathProperty(env, result, "framesDir", framesDir);
    SetBoolProperty(env, result, "exists", fs::exists(framesDir));
    SetNumberProperty(env, result, "frameCount", static_cast<double>(frames.size()));
    if (frames.empty()) {
        SetNumberProperty(env, result, "firstFrameIndex", 0);
        SetNumberProperty(env, result, "lastFrameIndex", 0);
        SetStringProperty(env, result, "firstFrameName", "");
        SetStringProperty(env, result, "lastFrameName", "");
        SetStringProperty(env, result, "firstFramePath", "");
        SetStringProperty(env, result, "lastFramePath", "");
        SetStringProperty(env, result, "filenamePrefix", "");
        SetNumberProperty(env, result, "indexDigits", 0);
        SetStringProperty(env, result, "frameExtension", "");
        SetStringProperty(env, result, "frameStorageFormat", "");
        SetBoolProperty(env, result, "aspectRatioConsistent", true);
        SetStringProperty(env, result, "aspectRatioGroupsJson", "[]");
        SetStringProperty(env, result, "majorityAspectRatioKey", "");
        SetNumberProperty(env, result, "majorityAspectRatioFrameCount", 0);
        return result;
    }

    const SequenceFrameRecord& firstFrame = frames.front();
    const SequenceFrameRecord& lastFrame = frames.back();
    const FrameStorageSpec storageSpec = GetSequenceFrameStorageSpec(firstFrame);
    std::vector<ExportAspectGroup> aspectGroups;
    for (const SequenceFrameRecord& frame : frames) {
        const ImageDimensions dimensions = ReadEncodedImageDimensions(frame.framePath);
        if (dimensions.width > 0 && dimensions.height > 0) {
            AddExportAspectGroupFrame(aspectGroups, dimensions.width, dimensions.height);
        }
    }
    const ExportAspectGroup majorityAspectGroup = SelectMajorityAspectGroup(aspectGroups);
    SetNumberProperty(env, result, "firstFrameIndex", firstFrame.frameIndex);
    SetNumberProperty(env, result, "lastFrameIndex", lastFrame.frameIndex);
    SetStringProperty(env, result, "firstFrameName", firstFrame.frameName);
    SetStringProperty(env, result, "lastFrameName", lastFrame.frameName);
    SetPathProperty(env, result, "firstFramePath", firstFrame.framePath);
    SetPathProperty(env, result, "lastFramePath", lastFrame.framePath);
    SetStringProperty(env, result, "filenamePrefix", firstFrame.filenamePrefix);
    SetNumberProperty(env, result, "indexDigits", firstFrame.indexDigits);
    SetStringProperty(env, result, "frameExtension", firstFrame.frameExtension);
    SetStringProperty(env, result, "frameStorageFormat", storageSpec.storageFormat);
    SetBoolProperty(env, result, "aspectRatioConsistent", aspectGroups.size() <= 1);
    SetStringProperty(env, result, "aspectRatioGroupsJson", BuildExportAspectGroupsJson(aspectGroups));
    SetStringProperty(env, result, "majorityAspectRatioKey", majorityAspectGroup.key);
    SetNumberProperty(env, result, "majorityAspectRatioFrameCount", majorityAspectGroup.frameCount);
    return result;
}

#ifdef _WIN32
std::string FormatHResult(HRESULT hr) {
    std::ostringstream text;
    text << "0x" << std::hex << std::setw(8) << std::setfill('0') << static_cast<uint32_t>(hr);
    return text.str();
}

void ThrowIfFailed(HRESULT hr, const char* message) {
    if (FAILED(hr)) {
        throw std::runtime_error(std::string(message) + " (HRESULT " + FormatHResult(hr) + ")");
    }
}

class ComInitializer {
public:
    ComInitializer() {
        const HRESULT hr = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
        if (SUCCEEDED(hr)) {
            initialized_ = true;
            return;
        }
        if (hr == RPC_E_CHANGED_MODE) {
            initialized_ = false;
            return;
        }
        ThrowIfFailed(hr, "Unable to initialize COM for WIC encoding");
    }

    ~ComInitializer() {
        if (initialized_) {
            CoUninitialize();
        }
    }

    ComInitializer(const ComInitializer&) = delete;
    ComInitializer& operator=(const ComInitializer&) = delete;

private:
    bool initialized_ = false;
};

#endif

#ifdef __APPLE__
template <typename T>
class CfPtr {
public:
    explicit CfPtr(T value = nullptr) : value_(value) {}
    ~CfPtr() {
        if (value_) {
            CFRelease(value_);
        }
    }

    CfPtr(const CfPtr&) = delete;
    CfPtr& operator=(const CfPtr&) = delete;

    T get() const {
        return value_;
    }

    explicit operator bool() const {
        return value_ != nullptr;
    }

private:
    T value_ = nullptr;
};

CFURLRef CreateFileUrl(const fs::path& path) {
    const std::string utf8Path = PathToUtf8(path);
    return CFURLCreateFromFileSystemRepresentation(
        nullptr,
        reinterpret_cast<const UInt8*>(utf8Path.data()),
        static_cast<CFIndex>(utf8Path.size()),
        false);
}

void ThrowIfFalse(bool condition, const char* message) {
    if (!condition) {
        throw std::runtime_error(message);
    }
}

#endif

uint8_t FlattenChannelOnWhite(uint8_t channel, uint8_t alpha) {
    return static_cast<uint8_t>((static_cast<uint32_t>(channel) * alpha + 255u * (255u - alpha) + 127u) / 255u);
}

size_t GetExpectedRgbSourceByteLength(uint64_t pixelCount, uint32_t components, const std::string& storageFormat) {
    if (pixelCount > std::numeric_limits<size_t>::max() / components) {
        throw std::runtime_error("Frame is too large to encode as " + storageFormat);
    }
    return static_cast<size_t>(pixelCount) * components;
}

std::vector<uint8_t> ConvertRgbSourceToBgrOnWhite(const void* frameData, size_t byteLength, const FrameWriteRequest& request) {
    if (!IsEightBitRgbSource(request)) {
        throw std::runtime_error("JPEG frame storage currently requires 8-bit RGB or RGBA source pixels");
    }

    const uint64_t pixelCount = static_cast<uint64_t>(request.width) * request.height;
    if (pixelCount > std::numeric_limits<size_t>::max() / 3) {
        throw std::runtime_error("Frame is too large to encode as JPEG");
    }
    const size_t expectedByteLength = GetExpectedRgbSourceByteLength(pixelCount, request.components, "JPEG");
    if (byteLength != expectedByteLength) {
        throw std::runtime_error("RGB source buffer size does not match JPEG encoder input dimensions");
    }

    const uint8_t* sourcePixels = static_cast<const uint8_t*>(frameData);
    std::vector<uint8_t> bgr(static_cast<size_t>(pixelCount) * 3);
    for (uint64_t pixel = 0; pixel < pixelCount; ++pixel) {
        const size_t source = static_cast<size_t>(pixel) * request.components;
        const size_t target = static_cast<size_t>(pixel * 3);
        const uint8_t alpha = request.components == 4 ? sourcePixels[source + 3] : 255;
        bgr[target] = FlattenChannelOnWhite(sourcePixels[source + 2], alpha);
        bgr[target + 1] = FlattenChannelOnWhite(sourcePixels[source + 1], alpha);
        bgr[target + 2] = FlattenChannelOnWhite(sourcePixels[source], alpha);
    }
    return bgr;
}

std::vector<uint8_t> ConvertRgbSourceToRgbaOnWhite(const void* frameData, size_t byteLength, const FrameWriteRequest& request) {
    if (!IsEightBitRgbSource(request)) {
        throw std::runtime_error("JPEG frame storage currently requires 8-bit RGB or RGBA source pixels");
    }

    const uint64_t pixelCount = static_cast<uint64_t>(request.width) * request.height;
    if (pixelCount > std::numeric_limits<size_t>::max() / 4) {
        throw std::runtime_error("Frame is too large to encode as JPEG");
    }
    const size_t expectedByteLength = GetExpectedRgbSourceByteLength(pixelCount, request.components, "JPEG");
    if (byteLength != expectedByteLength) {
        throw std::runtime_error("RGB source buffer size does not match JPEG encoder input dimensions");
    }

    const uint8_t* sourcePixels = static_cast<const uint8_t*>(frameData);
    std::vector<uint8_t> flattened(static_cast<size_t>(pixelCount) * 4);
    for (uint64_t pixel = 0; pixel < pixelCount; ++pixel) {
        const size_t source = static_cast<size_t>(pixel) * request.components;
        const size_t target = static_cast<size_t>(pixel * 4);
        const uint8_t alpha = request.components == 4 ? sourcePixels[source + 3] : 255;
        flattened[target] = FlattenChannelOnWhite(sourcePixels[source], alpha);
        flattened[target + 1] = FlattenChannelOnWhite(sourcePixels[source + 1], alpha);
        flattened[target + 2] = FlattenChannelOnWhite(sourcePixels[source + 2], alpha);
        flattened[target + 3] = 255;
    }
    return flattened;
}

uint64_t WriteJpegFrameAtomically(
    const fs::path& tempPath,
    const fs::path& finalPath,
    const void* frameData,
    size_t byteLength,
    const FrameWriteRequest& request) {
    if (fs::exists(tempPath)) {
        throw std::runtime_error("Temp frame path already exists");
    }
    if (fs::exists(finalPath)) {
        throw std::runtime_error("Final frame path already exists");
    }

#ifdef _WIN32
    try {
        std::vector<uint8_t> bgr = ConvertRgbSourceToBgrOnWhite(frameData, byteLength, request);
        if (request.width > std::numeric_limits<UINT>::max() ||
            request.height > std::numeric_limits<UINT>::max() ||
            static_cast<uint64_t>(request.width) * 3 > std::numeric_limits<UINT>::max() ||
            bgr.size() > std::numeric_limits<UINT>::max()) {
            throw std::runtime_error("Frame is too large for WIC JPEG encoder");
        }

        ComInitializer com;
        using Microsoft::WRL::ComPtr;
        ComPtr<IWICImagingFactory> factory;
        ThrowIfFailed(
            CoCreateInstance(CLSID_WICImagingFactory, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&factory)),
            "Unable to create WIC imaging factory");

        ComPtr<IWICStream> stream;
        ThrowIfFailed(factory->CreateStream(&stream), "Unable to create WIC stream");
        ThrowIfFailed(stream->InitializeFromFilename(tempPath.wstring().c_str(), GENERIC_WRITE), "Unable to open temp JPEG");

        ComPtr<IWICBitmapEncoder> encoder;
        ThrowIfFailed(factory->CreateEncoder(GUID_ContainerFormatJpeg, nullptr, &encoder), "Unable to create JPEG encoder");
        ThrowIfFailed(encoder->Initialize(stream.Get(), WICBitmapEncoderNoCache), "Unable to initialize JPEG encoder");

        ComPtr<IWICBitmapFrameEncode> frameEncode;
        ComPtr<IPropertyBag2> encoderOptions;
        ThrowIfFailed(encoder->CreateNewFrame(&frameEncode, &encoderOptions), "Unable to create JPEG frame");
        if (encoderOptions) {
            PROPBAG2 option = {};
            option.pstrName = const_cast<LPOLESTR>(L"ImageQuality");
            VARIANT value = {};
            value.vt = VT_R4;
            value.fltVal = static_cast<float>(request.jpegQuality) / 100.0f;
            ThrowIfFailed(encoderOptions->Write(1, &option, &value), "Unable to set JPEG quality");
        }

        ThrowIfFailed(frameEncode->Initialize(encoderOptions.Get()), "Unable to initialize JPEG frame");
        ThrowIfFailed(frameEncode->SetSize(request.width, request.height), "Unable to set JPEG frame size");
        WICPixelFormatGUID pixelFormat = GUID_WICPixelFormat24bppBGR;
        ThrowIfFailed(frameEncode->SetPixelFormat(&pixelFormat), "Unable to set JPEG pixel format");
        if (!IsEqualGUID(pixelFormat, GUID_WICPixelFormat24bppBGR)) {
            throw std::runtime_error("WIC JPEG encoder did not accept 24bpp BGR pixels");
        }

        const UINT stride = request.width * 3;
        ThrowIfFailed(
            frameEncode->WritePixels(request.height, stride, static_cast<UINT>(bgr.size()), bgr.data()),
            "Unable to write JPEG pixels");
        ThrowIfFailed(frameEncode->Commit(), "Unable to commit JPEG frame");
        ThrowIfFailed(encoder->Commit(), "Unable to commit JPEG encoder");

        encoderOptions.Reset();
        frameEncode.Reset();
        encoder.Reset();
        stream.Reset();
        factory.Reset();

        fs::rename(tempPath, finalPath);
        return fs::file_size(finalPath);
    } catch (...) {
        if (fs::exists(tempPath)) {
            fs::remove(tempPath);
        }
        throw;
    }
#elif defined(__APPLE__)
    try {
        std::vector<uint8_t> rgba = ConvertRgbSourceToRgbaOnWhite(frameData, byteLength, request);
        if (request.width == 0 || request.height == 0) {
            throw std::runtime_error("JPEG frame dimensions are empty");
        }

        CfPtr<CGColorSpaceRef> colorSpace(CGColorSpaceCreateDeviceRGB());
        ThrowIfFalse(static_cast<bool>(colorSpace), "Unable to create JPEG color space");
        CfPtr<CGDataProviderRef> provider(CGDataProviderCreateWithData(nullptr, rgba.data(), rgba.size(), nullptr));
        ThrowIfFalse(static_cast<bool>(provider), "Unable to create JPEG data provider");

        const size_t bytesPerRow = static_cast<size_t>(request.width) * 4;
        CfPtr<CGImageRef> image(CGImageCreate(
            request.width,
            request.height,
            8,
            32,
            bytesPerRow,
            colorSpace.get(),
            kCGImageAlphaNoneSkipLast | kCGBitmapByteOrder32Big,
            provider.get(),
            nullptr,
            false,
            kCGRenderingIntentDefault));
        ThrowIfFalse(static_cast<bool>(image), "Unable to create JPEG image");

        CfPtr<CFURLRef> url(CreateFileUrl(tempPath));
        ThrowIfFalse(static_cast<bool>(url), "Unable to create temp JPEG URL");
        CfPtr<CGImageDestinationRef> destination(CGImageDestinationCreateWithURL(url.get(), CFSTR("public.jpeg"), 1, nullptr));
        ThrowIfFalse(static_cast<bool>(destination), "Unable to create JPEG destination");

        const double quality = static_cast<double>(request.jpegQuality) / 100.0;
        CfPtr<CFNumberRef> qualityValue(CFNumberCreate(nullptr, kCFNumberDoubleType, &quality));
        ThrowIfFalse(static_cast<bool>(qualityValue), "Unable to create JPEG quality value");
        CfPtr<CFMutableDictionaryRef> properties(CFDictionaryCreateMutable(
            nullptr,
            1,
            &kCFTypeDictionaryKeyCallBacks,
            &kCFTypeDictionaryValueCallBacks));
        ThrowIfFalse(static_cast<bool>(properties), "Unable to create JPEG properties");
        CFDictionarySetValue(properties.get(), kCGImageDestinationLossyCompressionQuality, qualityValue.get());

        CGImageDestinationAddImage(destination.get(), image.get(), properties.get());
        ThrowIfFalse(CGImageDestinationFinalize(destination.get()), "Unable to write JPEG image");

        fs::rename(tempPath, finalPath);
        return fs::file_size(finalPath);
    } catch (...) {
        if (fs::exists(tempPath)) {
            fs::remove(tempPath);
        }
        throw;
    }
#else
    (void)tempPath;
    (void)finalPath;
    (void)frameData;
    (void)byteLength;
    (void)request;
    throw std::runtime_error("JPEG encoding is not implemented on this platform");
#endif
}

std::vector<uint8_t> ConvertRgbSourceToBgra(const void* frameData, size_t byteLength, const FrameWriteRequest& request) {
    if (!IsEightBitRgbSource(request)) {
        throw std::runtime_error("PNG frame storage currently requires 8-bit RGB or RGBA source pixels");
    }

    const uint64_t pixelCount = static_cast<uint64_t>(request.width) * request.height;
    if (pixelCount > std::numeric_limits<size_t>::max() / 4) {
        throw std::runtime_error("Frame is too large to encode as PNG");
    }
    const size_t expectedByteLength = GetExpectedRgbSourceByteLength(pixelCount, request.components, "PNG");
    if (byteLength != expectedByteLength) {
        throw std::runtime_error("RGB source buffer size does not match PNG encoder input dimensions");
    }

    const uint8_t* sourcePixels = static_cast<const uint8_t*>(frameData);
    std::vector<uint8_t> bgra(static_cast<size_t>(pixelCount) * 4);
    for (uint64_t pixel = 0; pixel < pixelCount; ++pixel) {
        const size_t source = static_cast<size_t>(pixel) * request.components;
        const size_t target = static_cast<size_t>(pixel * 4);
        bgra[target] = sourcePixels[source + 2];
        bgra[target + 1] = sourcePixels[source + 1];
        bgra[target + 2] = sourcePixels[source];
        bgra[target + 3] = request.components == 4 ? sourcePixels[source + 3] : 255;
    }
    return bgra;
}

std::vector<uint8_t> ConvertRgbSourceToRgba(const void* frameData, size_t byteLength, const FrameWriteRequest& request) {
    if (!IsEightBitRgbSource(request)) {
        throw std::runtime_error("PNG frame storage currently requires 8-bit RGB or RGBA source pixels");
    }

    const uint64_t pixelCount = static_cast<uint64_t>(request.width) * request.height;
    if (pixelCount > std::numeric_limits<size_t>::max() / 4) {
        throw std::runtime_error("Frame is too large to encode as PNG");
    }
    const size_t expectedByteLength = GetExpectedRgbSourceByteLength(pixelCount, request.components, "PNG");
    if (byteLength != expectedByteLength) {
        throw std::runtime_error("RGB source buffer size does not match PNG encoder input dimensions");
    }

    const uint8_t* sourcePixels = static_cast<const uint8_t*>(frameData);
    std::vector<uint8_t> rgba(static_cast<size_t>(pixelCount) * 4);
    for (uint64_t pixel = 0; pixel < pixelCount; ++pixel) {
        const size_t source = static_cast<size_t>(pixel) * request.components;
        const size_t target = static_cast<size_t>(pixel * 4);
        rgba[target] = sourcePixels[source];
        rgba[target + 1] = sourcePixels[source + 1];
        rgba[target + 2] = sourcePixels[source + 2];
        rgba[target + 3] = request.components == 4 ? sourcePixels[source + 3] : 255;
    }
    return rgba;
}

uint64_t WritePngFrameAtomically(
    const fs::path& tempPath,
    const fs::path& finalPath,
    const void* frameData,
    size_t byteLength,
    const FrameWriteRequest& request) {
    if (fs::exists(tempPath)) {
        throw std::runtime_error("Temp frame path already exists");
    }
    if (fs::exists(finalPath)) {
        throw std::runtime_error("Final frame path already exists");
    }

#ifdef _WIN32
    try {
        std::vector<uint8_t> bgra = ConvertRgbSourceToBgra(frameData, byteLength, request);
        if (request.width > std::numeric_limits<UINT>::max() ||
            request.height > std::numeric_limits<UINT>::max() ||
            static_cast<uint64_t>(request.width) * 4 > std::numeric_limits<UINT>::max() ||
            bgra.size() > std::numeric_limits<UINT>::max()) {
            throw std::runtime_error("Frame is too large for WIC PNG encoder");
        }

        ComInitializer com;
        using Microsoft::WRL::ComPtr;
        ComPtr<IWICImagingFactory> factory;
        ThrowIfFailed(
            CoCreateInstance(CLSID_WICImagingFactory, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&factory)),
            "Unable to create WIC imaging factory");

        ComPtr<IWICStream> stream;
        ThrowIfFailed(factory->CreateStream(&stream), "Unable to create WIC stream");
        ThrowIfFailed(stream->InitializeFromFilename(tempPath.wstring().c_str(), GENERIC_WRITE), "Unable to open temp PNG");

        ComPtr<IWICBitmapEncoder> encoder;
        ThrowIfFailed(factory->CreateEncoder(GUID_ContainerFormatPng, nullptr, &encoder), "Unable to create PNG encoder");
        ThrowIfFailed(encoder->Initialize(stream.Get(), WICBitmapEncoderNoCache), "Unable to initialize PNG encoder");

        ComPtr<IWICBitmapFrameEncode> frameEncode;
        ComPtr<IPropertyBag2> encoderOptions;
        ThrowIfFailed(encoder->CreateNewFrame(&frameEncode, &encoderOptions), "Unable to create PNG frame");
        ThrowIfFailed(frameEncode->Initialize(encoderOptions.Get()), "Unable to initialize PNG frame");
        ThrowIfFailed(frameEncode->SetSize(request.width, request.height), "Unable to set PNG frame size");
        WICPixelFormatGUID pixelFormat = GUID_WICPixelFormat32bppBGRA;
        ThrowIfFailed(frameEncode->SetPixelFormat(&pixelFormat), "Unable to set PNG pixel format");
        if (!IsEqualGUID(pixelFormat, GUID_WICPixelFormat32bppBGRA)) {
            throw std::runtime_error("WIC PNG encoder did not accept 32bpp BGRA pixels");
        }

        const UINT stride = request.width * 4;
        ThrowIfFailed(
            frameEncode->WritePixels(request.height, stride, static_cast<UINT>(bgra.size()), bgra.data()),
            "Unable to write PNG pixels");
        ThrowIfFailed(frameEncode->Commit(), "Unable to commit PNG frame");
        ThrowIfFailed(encoder->Commit(), "Unable to commit PNG encoder");

        encoderOptions.Reset();
        frameEncode.Reset();
        encoder.Reset();
        stream.Reset();
        factory.Reset();

        fs::rename(tempPath, finalPath);
        return fs::file_size(finalPath);
    } catch (...) {
        if (fs::exists(tempPath)) {
            fs::remove(tempPath);
        }
        throw;
    }
#elif defined(__APPLE__)
    try {
        std::vector<uint8_t> rgba = ConvertRgbSourceToRgba(frameData, byteLength, request);

        CfPtr<CGColorSpaceRef> colorSpace(CGColorSpaceCreateDeviceRGB());
        ThrowIfFalse(static_cast<bool>(colorSpace), "Unable to create PNG color space");
        CfPtr<CGDataProviderRef> provider(CGDataProviderCreateWithData(nullptr, rgba.data(), rgba.size(), nullptr));
        ThrowIfFalse(static_cast<bool>(provider), "Unable to create PNG data provider");

        const size_t bytesPerRow = static_cast<size_t>(request.width) * 4;
        CfPtr<CGImageRef> image(CGImageCreate(
            request.width,
            request.height,
            8,
            32,
            bytesPerRow,
            colorSpace.get(),
            kCGImageAlphaLast | kCGBitmapByteOrder32Big,
            provider.get(),
            nullptr,
            false,
            kCGRenderingIntentDefault));
        ThrowIfFalse(static_cast<bool>(image), "Unable to create PNG image");

        CfPtr<CFURLRef> url(CreateFileUrl(tempPath));
        ThrowIfFalse(static_cast<bool>(url), "Unable to create temp PNG URL");
        CfPtr<CGImageDestinationRef> destination(CGImageDestinationCreateWithURL(url.get(), CFSTR("public.png"), 1, nullptr));
        ThrowIfFalse(static_cast<bool>(destination), "Unable to create PNG destination");

        CGImageDestinationAddImage(destination.get(), image.get(), nullptr);
        ThrowIfFalse(CGImageDestinationFinalize(destination.get()), "Unable to write PNG image");

        fs::rename(tempPath, finalPath);
        return fs::file_size(finalPath);
    } catch (...) {
        if (fs::exists(tempPath)) {
            fs::remove(tempPath);
        }
        throw;
    }
#else
    (void)tempPath;
    (void)finalPath;
    (void)frameData;
    (void)byteLength;
    (void)request;
    throw std::runtime_error("PNG encoding is not implemented on this platform");
#endif
}

void WriteBytesAtomically(const fs::path& tempPath, const fs::path& finalPath, const void* data, size_t byteLength) {
    if (fs::exists(tempPath)) {
        throw std::runtime_error("Temp frame path already exists");
    }
    if (fs::exists(finalPath)) {
        throw std::runtime_error("Final frame path already exists");
    }

    {
        std::ofstream stream(tempPath, std::ios::binary);
        if (!stream) {
            throw std::runtime_error("Unable to open temp frame for write");
        }
        stream.write(static_cast<const char*>(data), static_cast<std::streamsize>(byteLength));
        if (!stream) {
            throw std::runtime_error("Unable to write full frame buffer");
        }
    }

    fs::rename(tempPath, finalPath);
}

void WriteTextAtomically(const fs::path& tempPath, const fs::path& finalPath, const std::string& text) {
    if (fs::exists(tempPath)) {
        throw std::runtime_error("Temp metadata path already exists");
    }
    if (fs::exists(finalPath)) {
        throw std::runtime_error("Final metadata path already exists");
    }

    {
        std::ofstream stream(tempPath, std::ios::binary);
        if (!stream) {
            throw std::runtime_error("Unable to open temp metadata for write");
        }
        stream.write(text.data(), static_cast<std::streamsize>(text.size()));
        if (!stream) {
            throw std::runtime_error("Unable to write metadata");
        }
    }

    fs::rename(tempPath, finalPath);
}

void ReplaceTextAtomically(const fs::path& tempPath, const fs::path& finalPath, const std::string& text) {
    if (fs::exists(tempPath)) {
        throw std::runtime_error("Temp manifest path already exists");
    }

    {
        std::ofstream stream(tempPath, std::ios::binary);
        if (!stream) {
            throw std::runtime_error("Unable to open temp manifest for write");
        }
        stream.write(text.data(), static_cast<std::streamsize>(text.size()));
        if (!stream) {
            throw std::runtime_error("Unable to write manifest");
        }
    }

#ifdef _WIN32
    if (!MoveFileExW(tempPath.wstring().c_str(), finalPath.wstring().c_str(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH)) {
        throw std::runtime_error("Unable to publish manifest");
    }
#else
    if (fs::exists(finalPath)) {
        fs::remove(finalPath);
    }
    fs::rename(tempPath, finalPath);
#endif
}

void SetExportProgressProperties(addon_env env, addon_value result, const FfmpegExportProgress& progress) {
    SetStringProperty(env, result, "progressSchema", "ok-record.export-progress.v1");
    SetBoolProperty(env, result, "progressParsed", progress.parsed);
    SetStringProperty(env, result, "progressStatus", progress.status);
    SetNumberProperty(env, result, "progressFrame", progress.frame);
    SetNumberProperty(env, result, "progressFps", progress.fps);
    SetNumberProperty(env, result, "progressOutTimeSeconds", progress.outTimeSeconds);
    SetNumberProperty(env, result, "progressTargetDurationSeconds", progress.targetDurationSeconds);
    SetNumberProperty(env, result, "progressPercent", progress.percent);
    SetNumberProperty(env, result, "progressTotalSizeBytes", static_cast<double>(progress.totalSizeBytes));
    SetStringProperty(env, result, "progressBitrate", progress.bitrate);
    SetStringProperty(env, result, "progressSpeed", progress.speed);
}

addon_value CreateNativeExportResultValue(
    addon_env env,
    const std::string& sessionId,
    const ExportFrameSet& frameSet,
    const NativeFfmpegExportRequest& request,
    const NativeFfmpegExportResult& exportResult) {
    addon_value result = nullptr;
    Check(UxpAddonApis.uxp_addon_create_object(env, &result));
    SetStringProperty(env, result, "schema", "ok-record.export-result.v1");
    SetTailRecoveryProperties(env, result, frameSet.tailRecovery);
    SetStringProperty(env, result, "sessionId", sessionId);
    SetStringProperty(env, result, "sourceType", frameSet.sourceType);
    SetPathProperty(env, result, "sourcePath", frameSet.sourcePath);
    SetPathProperty(env, result, "ffmpegPath", exportResult.ffmpegPath);
    SetPathProperty(env, result, "outputPath", exportResult.outputPath);
    SetPathProperty(env, result, "logPath", exportResult.logPath);
    SetPathProperty(env, result, "progressPath", exportResult.progressPath);
    SetNumberProperty(env, result, "frameCount", exportResult.sourceFrameCount);
    SetNumberProperty(env, result, "sourceFrameCount", exportResult.sourceFrameCount);
    SetNumberProperty(env, result, "exportedFrameCount", exportResult.exportedFrameCount);
    SetNumberProperty(env, result, "skippedFrameCount", exportResult.skippedFrameCount);
    SetBoolProperty(env, result, "samplingApplied", exportResult.samplingApplied);
    SetNumberProperty(env, result, "holdSeconds", exportResult.holdSeconds);
    SetNumberProperty(env, result, "exportedFrameHoldSeconds", exportResult.holdSeconds);
    SetNumberProperty(env, result, "targetDurationSeconds", exportResult.targetDurationSeconds);
    SetNumberProperty(env, result, "outputFps", request.outputFps);
    SetNumberProperty(env, result, "sourceWidth", frameSet.metadata.width);
    SetNumberProperty(env, result, "sourceHeight", frameSet.metadata.height);
    SetNumberProperty(env, result, "outputWidth", frameSet.outputWidth);
    SetNumberProperty(env, result, "outputHeight", frameSet.outputHeight);
    SetStringProperty(env, result, "inputPixelFormat", frameSet.metadata.pixelFormat);
    SetStringProperty(env, result, "inputFrameStorageFormat", frameSet.storageSpec.storageFormat);
    SetStringProperty(env, result, "inputFrameExtension", frameSet.storageSpec.frameExtension);
    SetStringProperty(env, result, "filter", exportResult.filter);
    SetExportProgressProperties(env, result, exportResult.progress);
    return result;
}

addon_value Ping(addon_env env, addon_callback_info info) {
    try {
        (void)info;

        constexpr char kMessage[] = "ok-record-native:ready";
        addon_value result = nullptr;
        Check(UxpAddonApis.uxp_addon_create_string_utf8(env, kMessage, std::strlen(kMessage), &result));
        return result;
    } catch (...) {
        return CreateErrorFromException(env);
    }
}

addon_value WriteFrame(addon_env env, addon_callback_info info) {
    try {
        addon_value args[2] = {nullptr, nullptr};
        size_t argc = 2;
        Check(UxpAddonApis.uxp_addon_get_cb_info(env, info, &argc, args, nullptr, nullptr));
        if (argc != 2) {
            throw std::runtime_error("write_frame(metadata, arrayBuffer) expects 2 arguments");
        }

        FrameWriteRequest request = ReadFrameWriteRequest(env, args[0]);
        StorageMutation storageMutation;

        bool isArrayBuffer = false;
        Check(UxpAddonApis.uxp_addon_is_arraybuffer(env, args[1], &isArrayBuffer));
        if (!isArrayBuffer) {
            throw std::runtime_error("write_frame second argument must be an ArrayBuffer");
        }

        void* frameData = nullptr;
        size_t actualByteLength = 0;
        Check(UxpAddonApis.uxp_addon_get_arraybuffer_info(env, args[1], &frameData, &actualByteLength));
        if (frameData == nullptr || actualByteLength == 0) {
            throw std::runtime_error("ArrayBuffer is empty");
        }
        if (static_cast<uint64_t>(actualByteLength) != request.byteLength) {
            throw std::runtime_error("ArrayBuffer byteLength does not match metadata.byteLength");
        }

        const fs::path recordingsRoot = GetRecordingsRootPath(request.outputDir);
        const fs::path sessionRoot = recordingsRoot;
        const fs::path tempDir = sessionRoot / "temp";
        const fs::path framesDir = sessionRoot / "frames";
        const fs::path exportsDir = sessionRoot / "exports";
        const fs::path logsDir = sessionRoot / "logs";
        fs::create_directories(tempDir);
        fs::create_directories(framesDir);
        fs::create_directories(exportsDir);
        fs::create_directories(logsDir);

        const TailRecoveryResult tailRecovery = RecoverDamagedCommittedTail(framesDir);
        std::vector<CommittedFrameRecord> frames = CollectCommittedFrames(framesDir);
        const FrameStorageSpec storageSpec = SelectFrameStorageSpec(frames, request);
        if (!frames.empty()) {
            const FrameMetadata firstMetadata = ReadFrameMetadata(frames.front().metadataJson);
            if (!IsFrameWriteFormatCompatible(firstMetadata, request)) {
                throw std::runtime_error(
                    "write_frame metadata is incompatible with existing timeline. expected " +
                    FormatFrameFormat(firstMetadata) + ", got " + FormatFrameFormat(request));
            }
        }

        const uint32_t frameIndex = FindNextFrameIndex(frames);
        const std::string frameName = FormatFrameName(frameIndex);
        const fs::path finalFramePath = framesDir / (frameName + storageSpec.frameExtension);
        const fs::path tempFramePath = tempDir / (frameName + storageSpec.frameExtension + ".tmp");
        const fs::path finalMetadataPath = framesDir / (frameName + kMetadataExtension);
        const fs::path tempMetadataPath = tempDir / (frameName + std::string(kMetadataExtension) + ".tmp");
        const fs::path finalManifestPath = sessionRoot / "manifest.json";
        const fs::path tempManifestPath = tempDir / "manifest.json.tmp";
        const PreservedWriteArtifacts preservedArtifacts = PreserveUncommittedWriteArtifacts(framesDir, frameIndex);

        uint64_t encodedByteLength = 0;
        if (IsRawFrameStorage(storageSpec)) {
            WriteBytesAtomically(tempFramePath, finalFramePath, frameData, actualByteLength);
            encodedByteLength = static_cast<uint64_t>(actualByteLength);
        } else if (IsJpegFrameStorage(storageSpec)) {
            encodedByteLength = WriteJpegFrameAtomically(tempFramePath, finalFramePath, frameData, actualByteLength, request);
        } else if (IsPngFrameStorage(storageSpec)) {
            encodedByteLength = WritePngFrameAtomically(tempFramePath, finalFramePath, frameData, actualByteLength, request);
        } else {
            throw std::runtime_error("Unsupported frame storage format: " + storageSpec.storageFormat);
        }

        const std::string metadataJson =
            BuildFrameMetadataJson(request, frameIndex, frameName, finalFramePath, finalMetadataPath, storageSpec, actualByteLength, encodedByteLength);
        WriteTextAtomically(tempMetadataPath, finalMetadataPath, metadataJson);
        const CommittedFrameRecord committedFrame{
            frameIndex, frameName, finalFramePath, finalMetadataPath, metadataJson};
        ValidateCommittedFrameRecord(committedFrame);
        frames.push_back(committedFrame);
        const RecordingSessionScanResult timelineScan = SummarizeRecordingSession(sessionRoot, frames, {});
        const std::string manifestJson = BuildManifestJsonFromCommittedFrames(
            request.sessionId,
            sessionRoot,
            framesDir,
            finalManifestPath,
            frames);
        ReplaceTextAtomically(tempManifestPath, finalManifestPath, manifestJson);

        addon_value result = nullptr;
        Check(UxpAddonApis.uxp_addon_create_object(env, &result));
        SetStringProperty(env, result, "sessionId", request.sessionId);
        SetTailRecoveryProperties(env, result, tailRecovery);
        SetNumberProperty(env, result, "preservedUncommittedFileCount", static_cast<double>(preservedArtifacts.paths.size()));
        SetPathProperty(env, result, "preservedUncommittedDirectory", preservedArtifacts.quarantineDir);
        SetPathProperty(env, result, "sessionPath", sessionRoot);
        SetPathProperty(env, result, "framesPath", framesDir);
        SetPathProperty(env, result, "manifestPath", finalManifestPath);
        SetNumberProperty(env, result, "frameCount", static_cast<double>(frames.size()));
        SetStringProperty(env, result, "lastCaptureAt", request.capturedAt);
        SetNumberProperty(env, result, "frameIndex", frameIndex);
        SetStringProperty(env, result, "frameName", frameName);
        SetPathProperty(env, result, "framePath", finalFramePath);
        SetPathProperty(env, result, "metadataPath", finalMetadataPath);
        SetPathProperty(env, result, "rootPath", recordingsRoot);
        SetStringProperty(env, result, "frameStorageFormat", storageSpec.storageFormat);
        SetStringProperty(env, result, "frameExtension", storageSpec.frameExtension);
        SetStringProperty(env, result, "frameQualityPreset", request.frameQualityPreset);
        SetNumberProperty(env, result, "jpegQuality", request.jpegQuality);
        SetNumberProperty(env, result, "byteLength", static_cast<double>(actualByteLength));
        SetNumberProperty(env, result, "sourceByteLength", static_cast<double>(actualByteLength));
        SetNumberProperty(env, result, "encodedByteLength", static_cast<double>(encodedByteLength));
        SetNumberProperty(env, result, "width", request.width);
        SetNumberProperty(env, result, "height", request.height);
        SetBoolProperty(env, result, "exportFrameMetadataConsistent", timelineScan.exportFrameMetadataConsistent);
        SetBoolProperty(env, result, "aspectRatioConsistent", timelineScan.aspectRatioConsistent);
        SetStringProperty(env, result, "aspectRatioGroupsJson", timelineScan.aspectRatioGroupsJson);
        SetStringProperty(env, result, "majorityAspectRatioKey", timelineScan.majorityAspectRatioKey);
        SetNumberProperty(env, result, "majorityAspectRatioFrameCount", timelineScan.majorityAspectRatioFrameCount);
        SetStringProperty(env, result, "inconsistentFrameName", timelineScan.inconsistentFrameName);
        SetPathProperty(env, result, "inconsistentMetadataPath", timelineScan.inconsistentMetadataPath);
        return result;
    } catch (const std::exception& exception) {
        return ThrowAddonError(env, exception.what());
    } catch (...) {
        return ThrowAddonError(env, "Unknown native write_frame error");
    }
}

addon_value WriteStepFrame(addon_env env, addon_callback_info info) {
    try {
        addon_value args[2] = {nullptr, nullptr};
        size_t argc = 2;
        Check(UxpAddonApis.uxp_addon_get_cb_info(env, info, &argc, args, nullptr, nullptr));
        if (argc != 2) {
            throw std::runtime_error("write_step_frame(metadata, arrayBuffer) expects 2 arguments");
        }

        FrameWriteRequest request = ReadStepFrameWriteRequest(env, args[0]);
        StorageMutation storageMutation;

        bool isArrayBuffer = false;
        Check(UxpAddonApis.uxp_addon_is_arraybuffer(env, args[1], &isArrayBuffer));
        if (!isArrayBuffer) {
            throw std::runtime_error("write_step_frame second argument must be an ArrayBuffer");
        }

        void* frameData = nullptr;
        size_t actualByteLength = 0;
        Check(UxpAddonApis.uxp_addon_get_arraybuffer_info(env, args[1], &frameData, &actualByteLength));
        if (frameData == nullptr || actualByteLength == 0) {
            throw std::runtime_error("ArrayBuffer is empty");
        }
        if (static_cast<uint64_t>(actualByteLength) != request.byteLength) {
            throw std::runtime_error("ArrayBuffer byteLength does not match step metadata.byteLength");
        }

        const fs::path outputDir = PathFromUtf8(request.outputDir);
        fs::create_directories(outputDir);
        const uint32_t frameIndex = FindNextStepFrameIndex(outputDir);
        const std::string frameName = FormatStepFrameName(frameIndex);
        const fs::path finalFramePath = outputDir / (frameName + kPngFrameExtension);
        const fs::path tempFramePath = outputDir / (frameName + std::string(kPngFrameExtension) + ".tmp");

        const uint64_t encodedByteLength = WritePngFrameAtomically(tempFramePath, finalFramePath, frameData, actualByteLength, request);
        const std::vector<SequenceFrameRecord> frames = CollectStepFrames(outputDir);

        addon_value result = nullptr;
        Check(UxpAddonApis.uxp_addon_create_object(env, &result));
        SetStringProperty(env, result, "schema", "ok-record.step-result.v1");
        SetPathProperty(env, result, "rootPath", outputDir);
        SetNumberProperty(env, result, "frameCount", static_cast<double>(frames.size()));
        SetStringProperty(env, result, "capturedAt", request.capturedAt);
        SetNumberProperty(env, result, "frameIndex", frameIndex);
        SetStringProperty(env, result, "frameName", frameName);
        SetPathProperty(env, result, "framePath", finalFramePath);
        SetStringProperty(env, result, "frameStorageFormat", kFrameStoragePng);
        SetStringProperty(env, result, "frameExtension", kPngFrameExtension);
        SetNumberProperty(env, result, "byteLength", static_cast<double>(actualByteLength));
        SetNumberProperty(env, result, "sourceByteLength", static_cast<double>(actualByteLength));
        SetNumberProperty(env, result, "encodedByteLength", static_cast<double>(encodedByteLength));
        SetNumberProperty(env, result, "width", request.width);
        SetNumberProperty(env, result, "height", request.height);
        return result;
    } catch (const std::exception& exception) {
        return ThrowAddonError(env, exception.what());
    } catch (...) {
        return ThrowAddonError(env, "Unknown native write_step_frame error");
    }
}

addon_value ScanSequence(addon_env env, addon_callback_info info) {
    try {
        addon_value args[1] = {nullptr};
        size_t argc = 1;
        Check(UxpAddonApis.uxp_addon_get_cb_info(env, info, &argc, args, nullptr, nullptr));
        if (argc != 1) {
            throw std::runtime_error("scan_sequence({ framesDir }) expects 1 argument");
        }

        const std::string framesDir = ReadScanSequenceFramesDir(env, args[0]);
        const fs::path framesPath = PathFromUtf8(framesDir);
        const std::vector<SequenceFrameRecord> frames = CollectExportableSequenceFrames(framesPath);
        return CreateSequenceScanValue(env, framesPath, frames);
    } catch (const std::exception& exception) {
        return ThrowAddonError(env, exception.what());
    } catch (...) {
        return ThrowAddonError(env, "Unknown native scan_sequence error");
    }
}

addon_value ScanRecordings(addon_env env, addon_callback_info info) {
    try {
        addon_value args[1] = {nullptr};
        size_t argc = 1;
        Check(UxpAddonApis.uxp_addon_get_cb_info(env, info, &argc, args, nullptr, nullptr));
        if (argc != 1) {
            throw std::runtime_error("scan_recordings({ outputDir }) expects 1 argument");
        }

        const std::string outputDir = ReadScanRecordingsOutputDir(env, args[0]);
        StorageMutation storageMutation;
        const fs::path recordingsRoot = GetRecordingsRootPath(outputDir);
        const RecordingSessionScanSummary scan = ScanRecordingSessions(recordingsRoot);
        return CreateRecordingsScanValue(env, recordingsRoot, scan);
    } catch (const std::exception& exception) {
        return ThrowAddonError(env, exception.what());
    } catch (...) {
        return ThrowAddonError(env, "Unknown native scan_recordings error");
    }
}

addon_value InspectRecordingProject(addon_env env, addon_callback_info info) {
    try {
        addon_value args[1] = {nullptr};
        size_t argc = 1;
        Check(UxpAddonApis.uxp_addon_get_cb_info(env, info, &argc, args, nullptr, nullptr));
        if (argc != 1) {
            throw std::runtime_error("inspect_recording_project({ selectedPath }) expects 1 argument");
        }
        const std::string selectedPath = GetStringProperty(env, args[0], "selectedPath");
        if (selectedPath.empty()) {
            throw std::runtime_error("inspect_recording_project selectedPath is empty");
        }
        const RecordingProjectInspection inspection = InspectRecordingProjectPath(PathFromUtf8(selectedPath));
        addon_value result = nullptr;
        Check(UxpAddonApis.uxp_addon_create_object(env, &result));
        SetStringProperty(env, result, "schema", "ok-record.project-inspection.v1");
        SetStringProperty(env, result, "kind", inspection.kind);
        SetPathProperty(env, result, "outputDir", inspection.outputDir);
        SetStringProperty(env, result, "reason", inspection.reason);
        return result;
    } catch (const std::exception& exception) {
        return ThrowAddonError(env, exception.what());
    } catch (...) {
        return ThrowAddonError(env, "Unknown native inspect_recording_project error");
    }
}

addon_value ClearRecording(addon_env env, addon_callback_info info) {
    try {
        addon_value args[1] = {nullptr};
        size_t argc = 1;
        Check(UxpAddonApis.uxp_addon_get_cb_info(env, info, &argc, args, nullptr, nullptr));
        if (argc != 1) {
            throw std::runtime_error("clear_recording({ outputDir }) expects 1 argument");
        }

        const std::string outputDir = ReadScanRecordingsOutputDir(env, args[0]);
        StorageMutation storageMutation;
        const fs::path recordingsRoot = GetRecordingsRootPath(outputDir);
        const fs::path framesDir = recordingsRoot / "frames";
        const fs::path manifestPath = recordingsRoot / "manifest.json";

        ClearRecordingTimeline(recordingsRoot);

        addon_value result = nullptr;
        Check(UxpAddonApis.uxp_addon_create_object(env, &result));
        SetStringProperty(env, result, "schema", "ok-record.clear-recording-result.v1");
        SetPathProperty(env, result, "rootPath", recordingsRoot);
        SetPathProperty(env, result, "framesPath", framesDir);
        SetPathProperty(env, result, "manifestPath", manifestPath);
        SetNumberProperty(env, result, "frameCount", 0);
        return result;
    } catch (const std::exception& exception) {
        return ThrowAddonError(env, exception.what());
    } catch (...) {
        return ThrowAddonError(env, "Unknown native clear_recording error");
    }
}

addon_value ExportSession(addon_env env, addon_callback_info info) {
    try {
        addon_value args[1] = {nullptr};
        size_t argc = 1;
        Check(UxpAddonApis.uxp_addon_get_cb_info(env, info, &argc, args, nullptr, nullptr));
        if (argc != 1) {
            throw std::runtime_error("export_session({ outputDir, sessionId, aspectRatioMode, targetDurationSeconds, outputFps, maxWidth, crf }) expects 1 argument");
        }

        const ExportRequest request = ReadExportRequest(env, args[0]);
        auto tailRecovery = std::make_shared<TailRecoveryResult>();
        return exportTasks.at(env)->Start(env,
            [request, tailRecovery](const std::atomic_bool& cancelled, const ExportProgressCallback& progress) {
                CheckExportCancelled(&cancelled);
                TimelineExportFrameSetRequest frameSetRequest;
                frameSetRequest.outputDir = request.outputDir;
                frameSetRequest.aspectRatioMode = request.aspectRatioMode;
                frameSetRequest.maxWidth = request.maxWidth;
                const fs::path framesDir = GetRecordingsRootPath(request.outputDir) / "frames";
                *tailRecovery = RecoverDamagedCommittedTail(framesDir, &cancelled);
                CheckExportCancelled(&cancelled);
                ExportFrameSet frameSet = BuildTimelineExportFrameSet(frameSetRequest, tailRecovery.get(), &cancelled);
                NativeFfmpegExportRequest exportRequest;
                exportRequest.targetDurationSeconds = request.targetDurationSeconds;
                exportRequest.outputFps = request.outputFps;
                exportRequest.crf = request.crf;
                exportRequest.exportIdSuffix = FormatFrameName(frameSet.frames.back().frameIndex);
                NativeFfmpegExportResult exportResult = RunNativeFfmpegExport(frameSet, exportRequest, &cancelled, progress);
                return [sessionId = request.sessionId, frameSet = std::move(frameSet),
                        exportRequest, exportResult = std::move(exportResult)](addon_env scriptEnv) {
                    return CreateNativeExportResultValue(scriptEnv, sessionId, frameSet, exportRequest, exportResult);
                };
            },
            [tailRecovery](addon_env scriptEnv, std::exception_ptr error) {
                return CreateDeferredExportError(scriptEnv, error, *tailRecovery);
            });
    } catch (const std::exception& exception) {
        return ThrowAddonError(env, exception.what());
    } catch (...) {
        return ThrowAddonError(env, "Unknown native export_session error");
    }
}

addon_value ExportSequence(addon_env env, addon_callback_info info) {
    try {
        addon_value args[1] = {nullptr};
        size_t argc = 1;
        Check(UxpAddonApis.uxp_addon_get_cb_info(env, info, &argc, args, nullptr, nullptr));
        if (argc != 1) {
            throw std::runtime_error("export_sequence({ framesDir, targetDurationSeconds, outputFps, maxWidth, crf }) expects 1 argument");
        }

        const SequenceExportRequest request = ReadSequenceExportRequest(env, args[0]);
        return exportTasks.at(env)->Start(env,
            [request](const std::atomic_bool& cancelled, const ExportProgressCallback& progress) {
                SequenceExportFrameSetRequest frameSetRequest;
                frameSetRequest.framesDir = request.framesDir;
                frameSetRequest.aspectRatioMode = request.aspectRatioMode;
                frameSetRequest.maxWidth = request.maxWidth;
                ExportFrameSet frameSet = BuildSequenceExportFrameSet(frameSetRequest, &cancelled);
                NativeFfmpegExportRequest exportRequest;
                exportRequest.targetDurationSeconds = request.targetDurationSeconds;
                exportRequest.outputFps = request.outputFps;
                exportRequest.crf = request.crf;
                exportRequest.exportIdSuffix = frameSet.frames.back().frameName;
                NativeFfmpegExportResult exportResult = RunNativeFfmpegExport(frameSet, exportRequest, &cancelled, progress);
                return [frameSet = std::move(frameSet), exportRequest,
                        exportResult = std::move(exportResult)](addon_env scriptEnv) {
                    return CreateNativeExportResultValue(scriptEnv, "", frameSet, exportRequest, exportResult);
                };
            },
            [](addon_env scriptEnv, std::exception_ptr error) {
                return CreateDeferredExportError(scriptEnv, error, {});
            });
    } catch (const std::exception& exception) {
        return ThrowAddonError(env, exception.what());
    } catch (...) {
        return ThrowAddonError(env, "Unknown native export_sequence error");
    }
}

addon_value GetExportProgress(addon_env env, addon_callback_info info) {
    try {
        addon_value args[1] = {nullptr};
        size_t argc = 1;
        Check(UxpAddonApis.uxp_addon_get_cb_info(env, info, &argc, args, nullptr, nullptr));
        if (argc != 0) {
            throw std::runtime_error("get_export_progress() expects no arguments");
        }
        const ExportTaskProgress progress = exportTasks.at(env)->Progress();
        const char* phase = "idle";
        switch (progress.phase) {
            case ExportPhase::Preparing: phase = "preparing"; break;
            case ExportPhase::Encoding: phase = "encoding"; break;
            case ExportPhase::Finishing: phase = "finishing"; break;
            case ExportPhase::Idle: break;
        }
        addon_value result = nullptr;
        Check(UxpAddonApis.uxp_addon_create_object(env, &result));
        SetStringProperty(env, result, "schema", "ok-record.export-task-progress.v1");
        SetStringProperty(env, result, "phase", phase);
        SetNumberProperty(env, result, "elapsedSeconds", progress.elapsedSeconds);
        SetExportProgressProperties(env, result, progress.encoding);
        return result;
    } catch (const std::exception& exception) {
        return ThrowAddonError(env, exception.what());
    } catch (...) {
        return ThrowAddonError(env, "Unknown native get_export_progress error");
    }
}

addon_value CancelExport(addon_env env, addon_callback_info info) {
    try {
        addon_value args[1] = {nullptr};
        size_t argc = 1;
        Check(UxpAddonApis.uxp_addon_get_cb_info(env, info, &argc, args, nullptr, nullptr));
        if (argc != 0) {
            throw std::runtime_error("cancel_export() expects no arguments");
        }
        exportTasks.at(env)->Cancel();
        addon_value result = nullptr;
        Check(UxpAddonApis.uxp_addon_get_undefined(env, &result));
        return result;
    } catch (const std::exception& exception) {
        return ThrowAddonError(env, exception.what());
    } catch (...) {
        return ThrowAddonError(env, "Unknown native cancel_export error");
    }
}

void ExportFunction(addon_env env, addon_value exports, const addon_apis& addonAPIs, const char* name, addon_callback callback) {
    addon_value function = nullptr;
    addon_status status = addonAPIs.uxp_addon_create_function(env, nullptr, 0, callback, nullptr, &function);
    if (status != addon_ok) {
        addonAPIs.uxp_addon_throw_error(env, nullptr, "Unable to wrap native function");
        return;
    }

    status = addonAPIs.uxp_addon_set_named_property(env, exports, name, function);
    if (status != addon_ok) {
        addonAPIs.uxp_addon_throw_error(env, nullptr, "Unable to export native function");
    }
}

addon_value Init(addon_env env, addon_value exports, const addon_apis& addonAPIs) {
    exportTasks.emplace(env, std::make_unique<ExportTask>());
    ExportFunction(env, exports, addonAPIs, "ping", Ping);
    ExportFunction(env, exports, addonAPIs, "write_frame", WriteFrame);
    ExportFunction(env, exports, addonAPIs, "write_step_frame", WriteStepFrame);
    ExportFunction(env, exports, addonAPIs, "scan_recordings", ScanRecordings);
    ExportFunction(env, exports, addonAPIs, "inspect_recording_project", InspectRecordingProject);
    ExportFunction(env, exports, addonAPIs, "scan_sequence", ScanSequence);
    ExportFunction(env, exports, addonAPIs, "clear_recording", ClearRecording);
    ExportFunction(env, exports, addonAPIs, "export_session", ExportSession);
    ExportFunction(env, exports, addonAPIs, "export_sequence", ExportSequence);
    ExportFunction(env, exports, addonAPIs, "get_export_progress", GetExportProgress);
    ExportFunction(env, exports, addonAPIs, "cancel_export", CancelExport);
    return exports;
}

void Terminate(addon_env env) {
    exportTasks.erase(env);
}

}  // namespace

UXP_ADDON_INIT(Init)
UXP_ADDON_TERMINATE(Terminate)
