#include "export_color_frames.h"
#include "rec709_transfer.h"
#include "rgb_icc_profile.h"
#include "frame_encoding.h"

#include <algorithm>
#include <array>
#include <cmath>
#include <cstring>
#include <wrl/implements.h>
#include <wincodecsdk.h>
#include <fstream>
#include <limits>
#include <stdexcept>

namespace ok_record {
namespace {
using Microsoft::WRL::ComPtr;

struct ImageColor {
    std::vector<uint8_t> icc;
    UINT exif = 0;
    BYTE cicpPrimaries = 0;
    BYTE cicpTransfer = 0;
    bool embedded = false;   // WIC also creates usable ICCs from PNG gamma and chromaticity.
    bool chromaticity = false;
};

constexpr std::pair<const wchar_t*, UINT> kRec709Primaries[] = {
    {L"/cHRM/WhitePointX", 31270}, {L"/cHRM/WhitePointY", 32900},
    {L"/cHRM/RedX", 64000}, {L"/cHRM/RedY", 33000}, {L"/cHRM/GreenX", 30000},
    {L"/cHRM/GreenY", 60000}, {L"/cHRM/BlueX", 15000}, {L"/cHRM/BlueY", 6000}};

// cICP has precedence over legacy PNG declarations. WIC exposes it as an
// unknown metadata block on current Windows. Read only its 12-byte prefix.
void ReadPngMetadata(IWICBitmapFrameDecode* frame, ImageColor& color) {
    ComPtr<IWICMetadataBlockReader> blocks;
    CheckWicResult(frame->QueryInterface(IID_PPV_ARGS(&blocks)), "Unable to inspect PNG color metadata");
    UINT count = 0;
    CheckWicResult(blocks->GetCount(&count), "Unable to count PNG metadata blocks");
    for (UINT i = 0; i < count; ++i) {
        ComPtr<IWICMetadataReader> reader;
        GUID format{};
        CheckWicResult(blocks->GetReaderByIndex(i, &reader), "Unable to inspect PNG metadata block");
        CheckWicResult(reader->GetMetadataFormat(&format), "Unable to identify PNG metadata block");
        if (format == GUID_MetadataFormatChunkiCCP) color.embedded = true;
        else if (format == GUID_MetadataFormatChunksRGB) color.exif = 1;
        else if (format == GUID_MetadataFormatChunkcHRM) color.chromaticity = true;
        else if (format == GUID_MetadataFormatUnknown) {
            ComPtr<IWICStreamProvider> provider;
            ComPtr<IStream> stream;
            CheckWicResult(reader.As(&provider), "Unable to inspect PNG color declaration");
            CheckWicResult(provider->GetStream(&stream), "Unable to open PNG metadata block");
            BYTE header[12]{};
            ULONG read = 0;
            CheckWicResult(stream->Read(header, sizeof(header), &read), "Unable to read PNG metadata prefix");
            if (read < 8 || std::memcmp(header + 4, "cICP", 4)) continue;
            const bool rec709 = header[8] == 1 && (header[9] == 1 || header[9] == 8 || header[9] == 13);
            const bool displayP3 = header[8] == 12 && header[9] == 13;
            if (read != sizeof(header) || header[10] != 0 || header[11] != 1 || (!rec709 && !displayP3))
                throw std::runtime_error(u8"请先将这张图片转换为带有颜色配置的标准动态范围 RGB，再导出视频。\n"
                    "This PNG cICP color space needs a supported SDR conversion");
            color.cicpPrimaries = header[8];
            color.cicpTransfer = header[9];
        }
    }
}

// WIC can expose both an actual ICC and an EXIF hint for the same frame.
ImageColor ReadImageColor(IWICImagingFactory* factory, IWICBitmapFrameDecode* frame, bool png) {
    ImageColor info;
    if (png) ReadPngMetadata(frame, info);
    if (info.cicpTransfer) return info;
    UINT count = 0;
    HRESULT hr = frame->GetColorContexts(0, nullptr, &count);
    if (hr != WINCODEC_ERR_UNSUPPORTEDOPERATION) CheckWicResult(hr, "Unable to inspect image color profiles");
    if (count) {
        std::vector<ComPtr<IWICColorContext>> owned(count);
        std::vector<IWICColorContext*> contexts(count);
        for (UINT i = 0; i < count; ++i) {
            CheckWicResult(factory->CreateColorContext(&owned[i]), "Unable to create image color context");
            contexts[i] = owned[i].Get();
        }
        CheckWicResult(frame->GetColorContexts(count, contexts.data(), &count), "Unable to read image color profiles");
        for (UINT i = 0; i < count; ++i) {
            WICColorContextType type;
            CheckWicResult(contexts[i]->GetType(&type), "Unable to identify image color profile");
            if (type == WICColorContextExifColorSpace) {
                CheckWicResult(contexts[i]->GetExifColorSpace(&info.exif), "Unable to read EXIF color space");
            } else if (type == WICColorContextProfile) {
                UINT length = 0;
                CheckWicResult(contexts[i]->GetProfileBytes(0, nullptr, &length), "Unable to size embedded ICC profile");
                if (!length || length > kMaxRgbIccProfileBytes) throw std::runtime_error("Invalid size for embedded ICC profile");
                std::vector<uint8_t> profile(length);
                CheckWicResult(contexts[i]->GetProfileBytes(length, profile.data(), &length), "Unable to read embedded ICC profile");
                if (!info.icc.empty() && info.icc != profile)
                    throw std::runtime_error("The image has conflicting embedded ICC profiles");
                info.icc = std::move(profile);
                if (!png) info.embedded = true;
            }
        }
    }
    if (info.embedded && info.icc.empty()) throw std::runtime_error("Unable to decode the embedded PNG ICC profile");
    // A PNG with cHRM alone has no transfer. Only a matching sRGB/Rec.709 gamut
    // can use the documented default transfer without discarding its declared gamut.
    if (info.chromaticity && info.icc.empty() && info.exif != 1) {
        ComPtr<IWICMetadataQueryReader> metadata;
        CheckWicResult(frame->GetMetadataQueryReader(&metadata), "Unable to inspect PNG primaries");
        for (const auto& [key, coordinate] : kRec709Primaries) {
            PROPVARIANT value{};
            CheckWicResult(metadata->GetMetadataByName(key, &value), "Unable to read PNG chromaticity");
            const bool standard = value.vt == VT_UI4 && value.ulVal == coordinate;
            PropVariantClear(&value);
            if (!standard) throw std::runtime_error("PNG requires an embedded ICC profile or transfer for its declared primaries");
        }
    }
    return info;
}

ComPtr<IWICColorContext> MakeContext(IWICImagingFactory* factory, const std::vector<uint8_t>& bytes) {
    ComPtr<IWICColorContext> context;
    CheckWicResult(factory->CreateColorContext(&context), "Unable to create ICC context");
    CheckWicResult(context->InitializeFromMemory(bytes.data(), static_cast<UINT>(bytes.size())),
        "Unable to load ICC profile");
    return context;
}



void EncodeRec709Png(IWICImagingFactory* factory, IWICBitmapSource* srgb, const fs::path& output,
    const std::vector<uint8_t>& transfer, const std::atomic_bool* cancelled) {
    UINT width = 0, height = 0;
    CheckWicResult(srgb->GetSize(&width, &height), "Unable to read frame dimensions");
    constexpr auto maxDimension = static_cast<UINT>(std::numeric_limits<INT>::max());
    if (!width || !height || width > maxDimension / 6 || height > maxDimension)
        throw std::runtime_error("Unsupported color conversion dimensions");

    ComPtr<IWICStream> stream;
    CheckWicResult(factory->CreateStream(&stream), "Unable to create video input stream");
    CheckWicResult(stream->InitializeFromFilename(output.c_str(), GENERIC_WRITE), "Unable to open video input PNG");
    ComPtr<IWICBitmapEncoder> encoder;
    CheckWicResult(factory->CreateEncoder(GUID_ContainerFormatPng, nullptr, &encoder), "Unable to create video input encoder");
    CheckWicResult(encoder->Initialize(stream.Get(), WICBitmapEncoderNoCache), "Unable to initialize video input encoder");
    ComPtr<IWICBitmapFrameEncode> frame;
    CheckWicResult(encoder->CreateNewFrame(&frame, nullptr), "Unable to create video input frame");
    CheckWicResult(frame->Initialize(nullptr), "Unable to initialize video input frame");
    CheckWicResult(frame->SetSize(width, height), "Unable to set video input size");
    WICPixelFormatGUID format = GUID_WICPixelFormat24bppBGR;
    CheckWicResult(frame->SetPixelFormat(&format), "Unable to set video input format");
    if (format != GUID_WICPixelFormat24bppBGR) throw std::runtime_error("Video input encoder requires BGR pixels");
    // Supplying the actual primaries prevents WIC adding a default sRGB transfer.
    // The private image2 input declares the exact Rec.709 transfer to FFmpeg.
    ComPtr<IWICMetadataQueryWriter> metadata;
    CheckWicResult(frame->GetMetadataQueryWriter(&metadata), "Unable to set video input color metadata");
    for (const auto& [key, coordinate] : kRec709Primaries) {
        PROPVARIANT value{};
        value.vt = VT_UI4;
        value.ulVal = coordinate;
        CheckWicResult(metadata->SetMetadataByName(key, &value), "Unable to write Rec.709 primaries");
    }

    const UINT rowsPerBand = std::clamp(1024u * 1024u / (width * 6), 1u, std::min(height, 64u));
    std::vector<uint16_t> rgb(static_cast<size_t>(width) * rowsPerBand * 3);
    std::vector<uint8_t> bgr(rgb.size());
    for (UINT y = 0; y < height;) {
        CheckExportCancelled(cancelled);
        const UINT rows = std::min(rowsPerBand, height - y);
        WICRect rect{0, static_cast<INT>(y), static_cast<INT>(width), static_cast<INT>(rows)};
        CheckWicResult(srgb->CopyPixels(&rect, width * 6, rows * width * 6, reinterpret_cast<BYTE*>(rgb.data())),
            "Unable to convert image pixels to sRGB");
        const size_t values = static_cast<size_t>(rows) * width * 3;
        for (size_t i = 0; i < values; ++i) bgr[i] = transfer[rgb[i]];
        CheckWicResult(frame->WritePixels(rows, width * 3, rows * width * 3, bgr.data()), "Unable to write Rec.709 pixels");
        y += rows;
    }
    CheckExportCancelled(cancelled);
    CheckWicResult(frame->Commit(), "Unable to commit video input frame");
    CheckWicResult(encoder->Commit(), "Unable to commit video input PNG");
}

// The video and JPEG capture share a white matte in source RGB. Expose it
// as a band-readable bitmap so a large transparent PSD needs no extra full-frame copy.
class WhiteMatteSource final : public Microsoft::WRL::RuntimeClass<
    Microsoft::WRL::RuntimeClassFlags<Microsoft::WRL::ClassicCom>, IWICBitmapSource> {
public:
    WhiteMatteSource(IWICBitmapSource* bgra, const std::atomic_bool* cancelled) : bgra_(bgra), cancelled_(cancelled) {}
    IFACEMETHOD(GetSize)(UINT* width, UINT* height) override { return bgra_->GetSize(width, height); }
    IFACEMETHOD(GetResolution)(double* x, double* y) override { return bgra_->GetResolution(x, y); }
    IFACEMETHOD(GetPixelFormat)(WICPixelFormatGUID* format) override {
        if (!format) return E_POINTER;
        *format = GUID_WICPixelFormat48bppBGR;
        return S_OK;
    }
    IFACEMETHOD(CopyPalette)(IWICPalette*) override { return WINCODEC_ERR_PALETTEUNAVAILABLE; }
    IFACEMETHOD(CopyPixels)(const WICRect* requested, UINT stride, UINT capacity, BYTE* output) override {
        UINT width = 0, height = 0;
        HRESULT hr = GetSize(&width, &height);
        if (FAILED(hr)) return hr;
        if (!output || width > INT_MAX || height > INT_MAX) return E_INVALIDARG;
        WICRect area = requested ? *requested : WICRect{0, 0, INT(width), INT(height)};
        if (area.X < 0 || area.Y < 0 || area.Width <= 0 || area.Height <= 0 ||
            uint64_t(area.X) + area.Width > width || uint64_t(area.Y) + area.Height > height ||
            UINT(area.Width) > UINT_MAX / 8 || uint64_t(area.Width) * 6 > stride ||
            uint64_t(area.Height - 1) * stride + uint64_t(area.Width) * 6 > capacity) return E_INVALIDARG;
        const UINT fromStride = UINT(area.Width) * 8;
        const UINT bandHeight = std::clamp(1024u * 1024u / fromStride, 1u, std::min(UINT(area.Height), 64u));
        try {
            std::vector<uint16_t> source(static_cast<size_t>(fromStride / 2) * bandHeight);
            for (UINT y = 0; y < UINT(area.Height);) {
                if (cancelled_ && cancelled_->load()) return HRESULT_FROM_WIN32(ERROR_CANCELLED);
                const UINT rows = std::min(bandHeight, UINT(area.Height) - y);
                WICRect band{area.X, area.Y + INT(y), area.Width, INT(rows)};
                hr = bgra_->CopyPixels(&band, fromStride, fromStride * rows, reinterpret_cast<BYTE*>(source.data()));
                if (FAILED(hr)) return hr;
                for (UINT row = 0; row < rows; ++row) {
                    const uint16_t* from = source.data() + size_t(row) * area.Width * 4;
                    BYTE* to = output + size_t(y + row) * stride;
                    for (INT x = 0; x < area.Width; ++x, from += 4, to += 6) {
                        const UINT alpha = from[3];
                        const UINT white = (65535 - alpha) * 65535u + 32767;
                        for (unsigned c = 0; c < 3; ++c) {
                            const auto value = static_cast<uint16_t>((from[c] * alpha + white) / 65535);
                            std::memcpy(to + 2 * c, &value, sizeof(value));
                        }
                    }
                }
                y += rows;
            }
        } catch (const std::bad_alloc&) { return E_OUTOFMEMORY; }
        return S_OK;
    }
private:
    ComPtr<IWICBitmapSource> bgra_;
    const std::atomic_bool* cancelled_;
};

ComPtr<IWICBitmapSource> ReadOpaqueRgb(IWICImagingFactory* factory, IWICBitmapSource* source,
    const WICPixelFormatGUID& format, const std::atomic_bool* cancelled) {
    ComPtr<IWICComponentInfo> component;
    CheckWicResult(factory->CreateComponentInfo(format, &component), "Unable to identify source alpha");
    ComPtr<IWICPixelFormatInfo2> pixelInfo;
    CheckWicResult(component.As(&pixelInfo), "Unable to inspect source alpha");
    BOOL hasAlpha = FALSE;
    CheckWicResult(pixelInfo->SupportsTransparency(&hasAlpha), "Unable to inspect source transparency");
    WICPixelFormatNumericRepresentation representation{};
    CheckWicResult(pixelInfo->GetNumericRepresentation(&representation), "Unable to identify indexed pixels");
    // Palette alpha (PNG tRNS) is independent of the index pixel format. WIC expands it to BGRA.
    hasAlpha = hasAlpha || representation == WICPixelFormatNumericRepresentationIndexed;
    ComPtr<IWICBitmapSource> pixels;
    CheckWicResult(WICConvertBitmapSource(hasAlpha ? GUID_WICPixelFormat64bppBGRA : GUID_WICPixelFormat48bppBGR,
        source, &pixels), "Unable to read RGB video source pixels");
    if (!hasAlpha) return pixels;
    auto matted = Microsoft::WRL::Make<WhiteMatteSource>(pixels.Get(), cancelled);
    if (!matted) throw std::bad_alloc();
    return matted;
}

bool IsCmyk(const WICPixelFormatGUID& format) {
    return format == GUID_WICPixelFormat32bppCMYK || format == GUID_WICPixelFormat64bppCMYK ||
        format == GUID_WICPixelFormat40bppCMYKAlpha || format == GUID_WICPixelFormat80bppCMYKAlpha;
}

struct EncodedImage {
    ComPtr<IWICBitmapFrameDecode> frame;
    GUID container{};
};

EncodedImage OpenEncodedImage(IWICImagingFactory* factory, const fs::path& path) {
    ComPtr<IWICBitmapDecoder> decoder;
    CheckWicResult(factory->CreateDecoderFromFilename(path.c_str(), nullptr, GENERIC_READ,
        WICDecodeMetadataCacheOnDemand, &decoder), "Unable to open image for video color conversion");
    EncodedImage image;
    CheckWicResult(decoder->GetFrame(0, &image.frame), "Unable to decode video source image");
    CheckWicResult(decoder->GetContainerFormat(&image.container), "Unable to identify video source image");
    return image;
}
}  // namespace

WICBitmapTransformOptions ReadJpegOrientation(IWICBitmapFrameDecode* frame) {
    ComPtr<IWICMetadataQueryReader> reader;
    CheckWicResult(frame->GetMetadataQueryReader(&reader), "Unable to inspect JPEG orientation");
    PROPVARIANT value{};
    const HRESULT hr = reader->GetMetadataByName(L"/app1/ifd/{ushort=274}", &value);
    const UINT orientation = SUCCEEDED(hr) && value.vt == VT_UI2 ? value.uiVal : 1;
    PropVariantClear(&value);
    if (hr != WINCODEC_ERR_PROPERTYNOTFOUND && hr != WINCODEC_ERR_UNSUPPORTEDOPERATION)
        CheckWicResult(hr, "Unable to read JPEG orientation");
    // WIC flips the source axes before rotating clockwise. EXIF 5 and 7
    // reflect across the main and opposite diagonal respectively.
    static constexpr WICBitmapTransformOptions transforms[] = {
        WICBitmapTransformRotate0, WICBitmapTransformFlipHorizontal,
        WICBitmapTransformRotate180, WICBitmapTransformFlipVertical,
        static_cast<WICBitmapTransformOptions>(WICBitmapTransformRotate270 | WICBitmapTransformFlipHorizontal),
        WICBitmapTransformRotate90,
        static_cast<WICBitmapTransformOptions>(WICBitmapTransformRotate90 | WICBitmapTransformFlipHorizontal),
        WICBitmapTransformRotate270
    };
    return orientation >= 1 && orientation <= 8 ? transforms[orientation - 1] : WICBitmapTransformRotate0;
}

ExportColorFrames::ExportColorFrames() : srgb_(StandardSrgbIccProfile()) {
    CheckWicResult(CoCreateInstance(CLSID_WICImagingFactory, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&factory_)),
        "Unable to create video color factory");
}

const std::vector<uint8_t>& ExportColorFrames::NamedProfile(const std::string& name) {
    auto entry = namedProfiles_.find(name);
    if (entry == namedProfiles_.end()) {
        // The PSD may have been edited since this frame was recorded.
        auto profile = ResolveRgbIccProfile(name);
        entry = namedProfiles_.emplace(name, std::move(profile)).first;
    }
    return entry->second;
}

bool ExportColorFrames::CanReadSrgbJpegDirectly(const ExportFrame& record) {
    const auto& m = record.metadata;
    if (record.metadataPath.empty() || m.sessionId != kRecordingTimelineId || m.frameStorageFormat != kFrameStorageJpeg ||
        (m.colorProfile != "sRGB" && m.colorProfile != "sRGB IEC61966-2.1")) return false;
    const auto image = OpenEncodedImage(factory_.Get(), record.framePath);
    if (image.container != GUID_ContainerFormatJpeg) return false;
    ComPtr<IWICJpegFrameDecode> jpeg;
    if (FAILED(image.frame.As(&jpeg))) return false;
    WICJpegFrameHeader header{};
    CheckWicResult(jpeg->GetFrameHeader(&header), "Unable to inspect JPEG encoding");
    if (header.cComponents != 3 || header.TransferMatrix != WICJpegTransferMatrixBT601 ||
        header.Width != m.width || header.Height != m.height ||
        ReadJpegOrientation(image.frame.Get()) != WICBitmapTransformRotate0) return false;
    const auto color = ReadImageColor(factory_.Get(), image.frame.Get(), false);
    if (color.icc.empty()) return color.exif <= 1;
    // Photoshop's stock sRGB uses the same ICC colorants and curves as Windows,
    // with a different default rendering intent in the four-byte header field.
    return color.icc.size() == srgb_.size() && color.icc.size() >= 128 &&
        color.icc[64] == 0 && color.icc[65] == 0 && color.icc[66] == 0 && color.icc[67] <= 3 &&
        std::equal(color.icc.begin(), color.icc.begin() + 64, srgb_.begin()) &&
        std::equal(color.icc.begin() + 68, color.icc.end(), srgb_.begin() + 68);
}

bool ExportColorFrames::WriteRec709Png(const ExportFrame& record, bool raw, const fs::path& output,
    uint32_t outputWidth, uint32_t outputHeight, bool pad, const std::atomic_bool* cancelled) {
    CheckExportCancelled(cancelled);
    const auto& metadata = record.metadata;
    std::vector<BYTE> rawPixels;
    ComPtr<IWICBitmapSource> source;
    ImageColor color;
    if (raw) {
        const auto length = fs::file_size(record.framePath);
        ValidateWicFrameInput(metadata, length, {kFrameStoragePng, kPngFrameExtension});
        rawPixels.resize(static_cast<size_t>(length));
        std::ifstream input(record.framePath, std::ios::binary);
        for (size_t read = 0; read < rawPixels.size();) {
            CheckExportCancelled(cancelled);
            const size_t chunk = std::min<size_t>(rawPixels.size() - read, 1024 * 1024);
            if (!input.read(reinterpret_cast<char*>(rawPixels.data() + read), chunk))
                throw std::runtime_error("Unable to read complete RAW frame");
            read += chunk;
        }
        if (input.peek() != std::char_traits<char>::eof()) throw std::runtime_error("Unexpected trailing RAW pixels");
        ComPtr<IWICBitmap> bitmap;
        CheckWicResult(factory_->CreateBitmapFromMemory(metadata.width, metadata.height,
            metadata.components == 3 ? GUID_WICPixelFormat24bppRGB : GUID_WICPixelFormat32bppRGBA,
            metadata.width * metadata.components, static_cast<UINT>(length), rawPixels.data(), &bitmap),
            "Unable to open RAW frame pixels");
        source = bitmap;
    } else {
        const auto image = OpenEncodedImage(factory_.Get(), record.framePath);
        const auto& frame = image.frame;
        if (!record.metadataPath.empty()) {
            UINT width = 0, height = 0;
            CheckWicResult(frame->GetSize(&width, &height), "Unable to read recorded image dimensions");
            if (width != metadata.width || height != metadata.height)
                throw std::runtime_error("Recorded image dimensions conflict with its sidecar");
        }
        color = ReadImageColor(factory_.Get(), frame.Get(), image.container == GUID_ContainerFormatPng);
        source = frame;
        if (image.container == GUID_ContainerFormatJpeg) {
            const auto orientation = ReadJpegOrientation(frame.Get());
            if (orientation != WICBitmapTransformRotate0) {
                ComPtr<IWICBitmapFlipRotator> rotator;
                CheckWicResult(factory_->CreateBitmapFlipRotator(&rotator), "Unable to create JPEG orientation transform");
                CheckWicResult(rotator->Initialize(frame.Get(), orientation), "Unable to apply JPEG orientation");
                source = rotator;
            }
        }
    }

    bool usedSrgbDefault = false;
    BYTE sourceTransfer = 0;
    const std::vector<uint8_t>* profile = &color.icc;
    if (color.cicpTransfer) {
        // PNG gives a recognized cICP declaration precedence over iCCP and other color chunks.
        profile = color.cicpPrimaries == 12 ? &StandardP3IccProfile(StandardP3::Display) : &srgb_;
        sourceTransfer = color.cicpTransfer;
    } else if (!metadata.colorProfile.empty()) {
        // Old WIC PNGs carry an sRGB marker even for Adobe RGB document pixels.
        if (!color.embedded) profile = &NamedProfile(metadata.colorProfile);
        else if (!RgbIccProfileMatches(color.icc, metadata.colorProfile))
            throw std::runtime_error(u8"图片的颜色配置与录制记录不符。请从同一份备份恢复这张图片和配套 JSON。\n"
                "The embedded ICC profile conflicts with its recording sidecar");
    } else if (color.icc.empty()) {
        if (color.exif == 2) {
            profile = &NamedProfile("Adobe RGB (1998)");
        } else if (color.exif && color.exif != 1 && color.exif != 65535) {
            throw std::runtime_error(u8"请在 Photoshop 中确认这张图片的颜色配置，保存一份嵌入该配置的副本后再导出。\n"
                "This source color space needs an embedded ICC profile for SDR conversion");
        } else {
            usedSrgbDefault = color.exif != 1;
            profile = &srgb_;
        }
    }
    WICPixelFormatGUID originalFormat{};
    CheckWicResult(source->GetPixelFormat(&originalFormat), "Unable to identify video source pixel format");
    ComPtr<IWICBitmapSource> working;
    if (profile->size() < 20) throw std::runtime_error("Invalid embedded ICC color profile");
    const std::string model(reinterpret_cast<const char*>(profile->data() + 16), 4);
    if (IsCmyk(originalFormat)) {
        if (model != "CMYK") throw std::runtime_error("CMYK image requires a matching embedded CMYK profile");
        working = source;
    } else if (model == "RGB ") {
        working = ReadOpaqueRgb(factory_.Get(), source.Get(), originalFormat, cancelled);
    } else if (model == "GRAY") {
        const auto opaque = ReadOpaqueRgb(factory_.Get(), source.Get(), originalFormat, cancelled);
        CheckWicResult(WICConvertBitmapSource(GUID_WICPixelFormat16bppGray, opaque.Get(), &working),
            "Unable to read grayscale video pixels");
    } else {
        throw std::runtime_error("Embedded ICC profile is incompatible with the image pixel format");
    }
    if (*profile != srgb_) {
        auto from = MakeContext(factory_.Get(), *profile);
        auto to = MakeContext(factory_.Get(), srgb_);
        ComPtr<IWICColorTransform> transform;
        CheckWicResult(factory_->CreateColorTransformer(&transform), "Unable to create video ICC transform");
        CheckWicResult(transform->Initialize(working.Get(), from.Get(), to.Get(), GUID_WICPixelFormat48bppBGR),
            "Unable to convert the source ICC profile to sRGB");
        working = transform;
    }
    // Limit lossless scratch to the final video dimensions, including for very large PSDs.
    // Keep undersized inputs at their original size; FFmpeg does any remaining upscale/padding.
    UINT width = 0, height = 0;
    CheckWicResult(working->GetSize(&width, &height), "Unable to measure video input");
    if (width > outputWidth || height > outputHeight) {
        UINT targetWidth = outputWidth, targetHeight = outputHeight;
        if (pad) {
            const double ratio = std::min(static_cast<double>(outputWidth) / width, static_cast<double>(outputHeight) / height);
            targetWidth = static_cast<UINT>(std::max(1LL, std::llround(width * ratio)));
            targetHeight = static_cast<UINT>(std::max(1LL, std::llround(height * ratio)));
        }
        ComPtr<IWICBitmapScaler> scaler;
        CheckWicResult(factory_->CreateBitmapScaler(&scaler), "Unable to create video frame scaler");
        CheckWicResult(scaler->Initialize(working.Get(), targetWidth, targetHeight, WICBitmapInterpolationModeFant),
            "Unable to resize the video source");
        CheckWicResult(WICConvertBitmapSource(GUID_WICPixelFormat48bppBGR, scaler.Get(), working.ReleaseAndGetAddressOf()),
            "Unable to read resized RGB pixels");
    }
    if (transfer_.empty() || transferKind_ != sourceTransfer) {
        transfer_ = MakeRec709Transfer(sourceTransfer);
        transferKind_ = sourceTransfer;
    }
    EncodeRec709Png(factory_.Get(), working.Get(), output, transfer_, cancelled);
    return usedSrgbDefault;
}

}  // namespace ok_record
