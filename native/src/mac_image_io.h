#pragma once

#include <CoreFoundation/CoreFoundation.h>
#include <ImageIO/ImageIO.h>

#include <filesystem>
#include <memory>
#include <type_traits>

namespace ok_record {

struct ReleaseCfObject {
    void operator()(const void* value) const { CFRelease(value); }
};

template <typename T>
using CfPtr = std::unique_ptr<std::remove_pointer_t<T>, ReleaseCfObject>;

inline CFURLRef CreateFileUrl(const std::filesystem::path& path) {
    const auto& bytes = path.native();
    return CFURLCreateFromFileSystemRepresentation(nullptr,
        reinterpret_cast<const UInt8*>(bytes.data()), static_cast<CFIndex>(bytes.size()), false);
}

inline int ReadImageOrientation(CFDictionaryRef properties) {
    int orientation = 1;
    auto value = properties ? CFDictionaryGetValue(properties, kCGImagePropertyOrientation) : nullptr;
    if (value && CFGetTypeID(value) == CFNumberGetTypeID())
        CFNumberGetValue(static_cast<CFNumberRef>(value), kCFNumberIntType, &orientation);
    return orientation >= 1 && orientation <= 8 ? orientation : 1;
}

inline int ReadImageOrientation(CGImageSourceRef source) {
    CfPtr<CFDictionaryRef> properties(CGImageSourceCopyPropertiesAtIndex(source, 0, nullptr));
    return ReadImageOrientation(properties.get());
}

}  // namespace ok_record
