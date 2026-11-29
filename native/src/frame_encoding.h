#pragma once

#include "storage_recovery.h"

#include <cstddef>
#include <limits>
#include <stdexcept>

namespace ok_record {

struct WicFrameInputLayout {
    uint64_t pixelCount = 0;
    uint32_t stride = 0;
    uint32_t bufferByteLength = 0;
};

inline WicFrameInputLayout ValidateWicFrameInput(
    const FrameMetadata& source,
    uint64_t actualByteLength,
    const FrameStorageSpec& storageSpec) {
    const uint64_t sourceByteLength = ExpectedFrameByteLength(source);
    if (!IsEightBitRgbSourceMetadata(source)) {
        throw std::runtime_error("Frame encoding requires 8-bit RGB or RGBA source pixels");
    }
    if (sourceByteLength != actualByteLength) {
        throw std::runtime_error("RGB source buffer size does not match encoder input dimensions");
    }
    const uint32_t encodedComponents = IsJpegFrameStorage(storageSpec) ? 3 :
        IsPngFrameStorage(storageSpec) ? 4 : 0;
    if (encodedComponents == 0) throw std::runtime_error("Unsupported WIC frame storage format");
    const uint64_t stride = static_cast<uint64_t>(source.width) * encodedComponents;
    if (stride > std::numeric_limits<uint32_t>::max() / source.height ||
        sourceByteLength > std::numeric_limits<size_t>::max()) {
        throw std::runtime_error("Frame is too large for WIC encoder stride or buffer capacity");
    }
    const uint64_t bufferByteLength = stride * source.height;
    return {static_cast<uint64_t>(source.width) * source.height,
        static_cast<uint32_t>(stride), static_cast<uint32_t>(bufferByteLength)};
}

}  // namespace ok_record
