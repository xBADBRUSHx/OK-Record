#include "export_color_frames.h"
#include "mac_image_io.h"
#include "rgb_icc_profile.h"
#include "srgb_transfer.h"

#include <CoreGraphics/CoreGraphics.h>
#include <algorithm>
#include <cmath>
#include <cstring>
#include <fstream>
#include <stdexcept>

namespace ok_record {
namespace {

CfPtr<CGImageSourceRef> OpenImage(const fs::path& path) {
    CfPtr<CFURLRef> url(CreateFileUrl(path));
    CfPtr<CGImageSourceRef> source(url ? CGImageSourceCreateWithURL(url.get(), nullptr) : nullptr);
    if (!source) throw std::runtime_error("Unable to open video source image");
    return source;
}

CfPtr<CGColorSpaceRef> ColorSpace(const std::vector<uint8_t>& profile) {
    CfPtr<CFDataRef> data(CFDataCreate(nullptr, profile.data(), static_cast<CFIndex>(profile.size())));
    CfPtr<CGColorSpaceRef> space(data ? CGColorSpaceCreateWithICCData(data.get()) : nullptr);
    if (!space) throw std::runtime_error("Unable to load RGB recording profile");
    return space;
}

int Number(CFDictionaryRef properties, CFStringRef key, int fallback = 0) {
    const auto item = properties ? CFDictionaryGetValue(properties, key) : nullptr;
    int value = fallback;
    if (item && CFGetTypeID(item) == CFNumberGetTypeID())
        CFNumberGetValue(static_cast<CFNumberRef>(item), kCFNumberIntType, &value);
    return value;
}

CFDictionaryRef Dictionary(CFDictionaryRef properties, CFStringRef key) {
    const auto item = properties ? CFDictionaryGetValue(properties, key) : nullptr;
    return item && CFGetTypeID(item) == CFDictionaryGetTypeID() ? static_cast<CFDictionaryRef>(item) : nullptr;
}

bool HasEmbeddedProfile(CFDictionaryRef properties) {
    return properties && CFDictionaryContainsKey(properties, kCGImagePropertyProfileName);
}

struct PngColor {
    bool hasIcc = false;
    uint8_t primaries = 0;
    uint8_t transfer = 0;
};

// ImageIO can synthesize a profile from sRGB/gAMA. Inspect the color declarations
// before IDAT to distinguish legacy recorder PNGs and read cICP on older macOS.
PngColor ReadPngColor(const fs::path& path) {
    PngColor color;
    std::ifstream input(path, std::ios::binary);
    input.seekg(8);
    uint8_t header[8];
    while (input.read(reinterpret_cast<char*>(header), sizeof(header))) {
        const uint32_t length = (uint32_t(header[0]) << 24) | (uint32_t(header[1]) << 16) |
            (uint32_t(header[2]) << 8) | header[3];
        if (!std::memcmp(header + 4, "IDAT", 4) || !std::memcmp(header + 4, "IEND", 4)) break;
        if (!std::memcmp(header + 4, "iCCP", 4)) color.hasIcc = true;
        if (!std::memcmp(header + 4, "cICP", 4)) {
            uint8_t data[4]{};
            if (length != 4 || !input.read(reinterpret_cast<char*>(data), 4) || data[2] != 0 || data[3] != 1 ||
                !((data[0] == 1 && (data[1] == 1 || data[1] == 8 || data[1] == 13)) || (data[0] == 12 && data[1] == 13)))
                throw std::runtime_error("This PNG cICP color space needs a supported SDR conversion");
            color.primaries = data[0];
            color.transfer = data[1];
            input.seekg(4, std::ios::cur);
        } else {
            input.seekg(static_cast<std::streamoff>(length) + 4, std::ios::cur);
        }
    }
    return color;
}

// EXIF describes the displayed orientation in top-left coordinates. Quartz
// draws in bottom-left coordinates; the transforms below use a unit rectangle.
CGAffineTransform OrientationTransform(int orientation) {
    static constexpr CGAffineTransform transforms[] = {
        {1, 0, 0, 1, 0, 0}, {-1, 0, 0, 1, 1, 0}, {-1, 0, 0, -1, 1, 1}, {1, 0, 0, -1, 0, 1},
        {0, -1, -1, 0, 1, 1}, {0, -1, 1, 0, 0, 1}, {0, 1, 1, 0, 0, 0}, {0, 1, -1, 0, 1, 0}
    };
    return transforms[orientation - 1];
}

void DrawOnWhite(CGContextRef context, CGImageRef image, size_t width, size_t height, int orientation) {
    CGContextSetRenderingIntent(context, kCGRenderingIntentRelativeColorimetric);
    CGContextSetRGBFillColor(context, 1, 1, 1, 1);
    CGContextFillRect(context, CGRectMake(0, 0, width, height));
    CGContextScaleCTM(context, width, height);
    CGContextConcatCTM(context, OrientationTransform(orientation));
    CGContextDrawImage(context, CGRectMake(0, 0, 1, 1), image);
}

CfPtr<CGImageRef> RawImage(const ExportFrame& frame, CGColorSpaceRef space) {
    const auto& m = frame.metadata;
    const uint64_t stride = static_cast<uint64_t>(m.width) * m.components;
    if (m.componentSize != 8 || (m.components != 3 && m.components != 4) ||
        !m.width || !m.height || m.byteLength / m.height != stride || m.byteLength % m.height != 0 ||
        fs::file_size(frame.framePath) != m.byteLength)
        throw std::runtime_error("Unexpected RAW video frame dimensions or layout");
    CfPtr<CFURLRef> url(CreateFileUrl(frame.framePath));
    CfPtr<CGDataProviderRef> data(url ? CGDataProviderCreateWithURL(url.get()) : nullptr);
    const auto alpha = m.components == 4 ? kCGImageAlphaLast : kCGImageAlphaNone;
    CfPtr<CGImageRef> image(data ? CGImageCreate(m.width, m.height, 8, m.components * 8,
        stride, space, alpha, data.get(), nullptr, false, kCGRenderingIntentRelativeColorimetric) : nullptr);
    if (!image) throw std::runtime_error("Unable to read RAW video frame");
    return image;
}

void WriteRgbPng(const fs::path& path, const std::vector<uint8_t>& rgb, size_t width, size_t height) {
    CfPtr<CGColorSpaceRef> space(CGColorSpaceCreateWithName(kCGColorSpaceSRGB));
    CfPtr<CGDataProviderRef> data(CGDataProviderCreateWithData(nullptr, rgb.data(), rgb.size(), nullptr));
    CfPtr<CGImageRef> image(data && space ? CGImageCreate(width, height, 8, 24, width * 3, space.get(),
        kCGImageAlphaNone, data.get(), nullptr, false, kCGRenderingIntentRelativeColorimetric) : nullptr);
    CfPtr<CFURLRef> url(CreateFileUrl(path));
    CfPtr<CGImageDestinationRef> destination(url ? CGImageDestinationCreateWithURL(url.get(), CFSTR("public.png"), 1, nullptr) : nullptr);
    if (!image || !destination) throw std::runtime_error("Unable to create sRGB video input");
    CGImageDestinationAddImage(destination.get(), image.get(), nullptr);
    if (!CGImageDestinationFinalize(destination.get())) throw std::runtime_error("Unable to write sRGB video input");
}

}  // namespace

ExportColorFrames::ExportColorFrames() : srgb_(StandardSrgbIccProfile()) {}

const std::vector<uint8_t>& ExportColorFrames::NamedProfile(const std::string& name) {
    if (name.empty() || name == "sRGB" || name == "sRGB IEC61966-2.1") return srgb_;
    auto [entry, inserted] = namedProfiles_.try_emplace(name);
    if (inserted) entry->second = ResolveRgbIccProfile(name);
    return entry->second;
}

bool ExportColorFrames::CanReadSrgbJpegDirectly(const ExportFrame& frame) {
    const auto& m = frame.metadata;
    if (frame.metadataPath.empty() || m.sessionId != kRecordingTimelineId || m.frameStorageFormat != kFrameStorageJpeg ||
        (m.colorProfile != "sRGB" && m.colorProfile != "sRGB IEC61966-2.1")) return false;
    const auto source = OpenImage(frame.framePath);
    CfPtr<CFDictionaryRef> info(CGImageSourceCopyPropertiesAtIndex(source.get(), 0, nullptr));
    if (!info || !CFEqual(CGImageSourceGetType(source.get()), CFSTR("public.jpeg")) ||
        !Dictionary(info.get(), kCGImagePropertyJFIFDictionary) || ReadImageOrientation(info.get()) != 1 ||
        Number(info.get(), kCGImagePropertyPixelWidth) != static_cast<int>(m.width) ||
        Number(info.get(), kCGImagePropertyPixelHeight) != static_cast<int>(m.height)) return false;
    const auto model = CFDictionaryGetValue(info.get(), kCGImagePropertyColorModel);
    if (!model || !CFEqual(model, kCGImagePropertyColorModelRGB)) return false;
    if (!HasEmbeddedProfile(info.get()))
        return Number(Dictionary(info.get(), kCGImagePropertyExifDictionary), kCGImagePropertyExifColorSpace) <= 1;
    // ImageIO can expose the profile without decompressing the full raster.
    CfPtr<CGImageRef> image(CGImageSourceCreateImageAtIndex(source.get(), 0, nullptr));
    const auto space = image ? CGImageGetColorSpace(image.get()) : nullptr;
    CfPtr<CFDataRef> icc(space ? CGColorSpaceCopyICCData(space) : nullptr);
    if (!icc || srgb_.size() < 128 || static_cast<size_t>(CFDataGetLength(icc.get())) != srgb_.size()) return false;
    const auto bytes = CFDataGetBytePtr(icc.get());
    return bytes[64] == 0 && bytes[65] == 0 && bytes[66] == 0 && bytes[67] <= 3 &&
        std::equal(srgb_.begin(), srgb_.begin() + 64, bytes) &&
        std::equal(srgb_.begin() + 68, srgb_.end(), bytes + 68);
}

bool ExportColorFrames::WriteSrgbPng(const ExportFrame& frame, bool raw, const fs::path& output,
    uint32_t outputWidth, uint32_t outputHeight, bool pad, const std::atomic_bool* cancelled) {
    CheckExportCancelled(cancelled);
    const auto& m = frame.metadata;
    CfPtr<CGImageRef> image;
    int orientation = 1;
    uint8_t transfer = 13;
    bool assumedSrgb = false;
    if (raw) {
        auto space = ColorSpace(NamedProfile(m.colorProfile));
        image = RawImage(frame, space.get());
        assumedSrgb = m.colorProfile.empty();
    } else {
        auto source = OpenImage(frame.framePath);
        CfPtr<CFDictionaryRef> info(CGImageSourceCopyPropertiesAtIndex(source.get(), 0, nullptr));
        image.reset(CGImageSourceCreateImageAtIndex(source.get(), 0, nullptr));
        if (!image || !info) throw std::runtime_error("Unable to decode video source image");
        orientation = ReadImageOrientation(info.get());
        if (!frame.metadataPath.empty() &&
            (CGImageGetWidth(image.get()) != m.width || CGImageGetHeight(image.get()) != m.height))
            throw std::runtime_error("Recorded image dimensions conflict with its sidecar");
        const bool png = CFEqual(CGImageSourceGetType(source.get()), CFSTR("public.png"));
        const auto pngColor = png ? ReadPngColor(frame.framePath) : PngColor{};
        const bool embedded = png ? pngColor.hasIcc : HasEmbeddedProfile(info.get());
        const std::vector<uint8_t>* assign = nullptr;
        if (pngColor.transfer) {
            transfer = pngColor.transfer;
            assign = pngColor.primaries == 12 ? &StandardP3IccProfile(StandardP3::Display) : &srgb_;
        } else if (embedded && !m.colorProfile.empty()) {
            const auto space = CGImageGetColorSpace(image.get());
            CfPtr<CFDataRef> icc(space ? CGColorSpaceCopyICCData(space) : nullptr);
            const auto length = icc ? CFDataGetLength(icc.get()) : 0;
            if (length < 132 || static_cast<size_t>(length) > kMaxRgbIccProfileBytes)
                throw std::runtime_error("Unable to read the embedded recording ICC profile");
            const auto bytes = CFDataGetBytePtr(icc.get());
            RequireRecordedProfile({bytes, bytes + length}, m.colorProfile);
        } else if (!m.colorProfile.empty()) {
            assign = &NamedProfile(m.colorProfile);
        } else if (!embedded && Number(Dictionary(info.get(), kCGImagePropertyExifDictionary), kCGImagePropertyExifColorSpace) == 2) {
            assign = &NamedProfile("Adobe RGB (1998)");
        }
        if (assign) {
            auto space = ColorSpace(*assign);
            image.reset(CGImageCreateCopyWithColorSpace(image.get(), space.get()));
            if (!image) throw std::runtime_error("Unable to assign the recorded source profile");
        } else if (!embedded && CGImageGetColorSpace(image.get()) &&
                   CGColorSpaceGetModel(CGImageGetColorSpace(image.get())) == kCGColorSpaceModelRGB) {
            // ImageIO also handles PNG chromaticities and standardized CICP. Keep
            // that decoded space; only truly uncalibrated RGB needs an sRGB assumption.
            const auto original = CGImageGetColorSpace(image.get());
            CfPtr<CGColorSpaceRef> device(CGColorSpaceCreateDeviceRGB());
            if (device && CFEqual(original, device.get())) {
                auto space = ColorSpace(srgb_);
                image.reset(CGImageCreateCopyWithColorSpace(image.get(), space.get()));
                if (!image) throw std::runtime_error("Unable to assign sRGB to the video source");
                assumedSrgb = true;
            }
        }
    }

    size_t width = CGImageGetWidth(image.get()), height = CGImageGetHeight(image.get());
    if (orientation >= 5) std::swap(width, height);
    if (width > outputWidth || height > outputHeight) {
        if (pad) {
            const auto ratio = std::min(static_cast<double>(outputWidth) / width, static_cast<double>(outputHeight) / height);
            width = std::max(1LL, std::llround(width * ratio));
            height = std::max(1LL, std::llround(height * ratio));
        } else {
            width = outputWidth;
            height = outputHeight;
        }
    }
    auto srgb = ColorSpace(srgb_);
    const auto sourceSpace = CGImageGetColorSpace(image.get());
    const auto alpha = CGImageGetAlphaInfo(image.get());
    if (sourceSpace && !CFEqual(sourceSpace, srgb.get()) && CGColorSpaceGetModel(sourceSpace) == kCGColorSpaceModelRGB &&
        (alpha == kCGImageAlphaLast || alpha == kCGImageAlphaFirst ||
         alpha == kCGImageAlphaPremultipliedLast || alpha == kCGImageAlphaPremultipliedFirst)) {
        // Matte in the artwork's RGB space, matching the recorder's JPEG white background.
        CfPtr<CGContextRef> matte(CGBitmapContextCreate(nullptr, width, height, 8, width * 4,
            sourceSpace, kCGImageAlphaNoneSkipLast));
        if (!matte) throw std::runtime_error("Unable to create white video background");
        DrawOnWhite(matte.get(), image.get(), width, height, orientation);
        image.reset(CGBitmapContextCreateImage(matte.get()));
        if (!image) throw std::runtime_error("Unable to flatten video transparency");
        orientation = 1;
    }
    std::vector<uint16_t> rgba(width * height * 4);
    CfPtr<CGContextRef> context(CGBitmapContextCreate(rgba.data(), width, height, 16, width * 8, srgb.get(),
        kCGBitmapByteOrder16Host | static_cast<CGBitmapInfo>(kCGImageAlphaNoneSkipLast)));
    if (!context) throw std::runtime_error("Unable to create color-managed video buffer");
    DrawOnWhite(context.get(), image.get(), width, height, orientation);
    CGContextFlush(context.get());
    if (transfer_.empty() || transferKind_ != transfer) {
        transfer_ = MakeSrgbTransfer(transfer);
        transferKind_ = transfer;
    }
    std::vector<uint8_t> rgb(width * height * 3);
    for (size_t y = 0; y < height; ++y) {
        CheckExportCancelled(cancelled);
        for (size_t x = 0; x < width; ++x) {
            const size_t i = y * width + x;
            for (size_t c = 0; c < 3; ++c) rgb[i * 3 + c] = transfer_[rgba[i * 4 + c]];
        }
    }
    WriteRgbPng(output, rgb, width, height);
    return assumedSrgb;
}

}  // namespace ok_record
