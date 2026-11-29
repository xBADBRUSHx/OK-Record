#include "wic_frame_io.h"
#include "frame_encoding.h"
#include "rgb_icc_profile.h"

#include <iomanip>
#include <sstream>
#include <wincodec.h>
#include <wrl/client.h>

namespace ok_record {

static std::string FormatHResult(HRESULT hr) {
    std::ostringstream text;
    text << "0x" << std::hex << std::setw(8) << std::setfill('0') << static_cast<uint32_t>(hr);
    return text.str();
}

void CheckWicResult(HRESULT hr, const char* message) {
    if (FAILED(hr)) {
        throw std::runtime_error(std::string(message) + " (HRESULT " + FormatHResult(hr) + ")");
    }
}

WicApartment::WicApartment() {
    const HRESULT result = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    if (result != RPC_E_CHANGED_MODE) CheckWicResult(result, "Unable to initialize COM for WIC");
    initialized_ = SUCCEEDED(result);
}

WicApartment::~WicApartment() {
    if (initialized_) CoUninitialize();
}

static uint8_t FlattenChannelOnWhite(uint8_t channel, uint8_t alpha) {
    return static_cast<uint8_t>((static_cast<uint32_t>(channel) * alpha + 255u * (255u - alpha) + 127u) / 255u);
}

static std::vector<uint8_t> ConvertRgbSourceToBgrOnWhite(const void* frameData, const FrameMetadata& request, const WicFrameInputLayout& layout) {
    const uint8_t* sourcePixels = static_cast<const uint8_t*>(frameData);
    std::vector<uint8_t> bgr(layout.bufferByteLength);
    for (uint64_t pixel = 0; pixel < layout.pixelCount; ++pixel) {
        const size_t source = static_cast<size_t>(pixel) * request.components;
        const size_t target = static_cast<size_t>(pixel * 3);
        const uint8_t alpha = request.components == 4 ? sourcePixels[source + 3] : 255;
        bgr[target] = FlattenChannelOnWhite(sourcePixels[source + 2], alpha);
        bgr[target + 1] = FlattenChannelOnWhite(sourcePixels[source + 1], alpha);
        bgr[target + 2] = FlattenChannelOnWhite(sourcePixels[source], alpha);
    }
    return bgr;
}

static std::vector<uint8_t> ConvertRgbSourceToBgra(const void* frameData, const FrameMetadata& request, const WicFrameInputLayout& layout) {
    const uint8_t* sourcePixels = static_cast<const uint8_t*>(frameData);
    std::vector<uint8_t> bgra(layout.bufferByteLength);
    for (uint64_t pixel = 0; pixel < layout.pixelCount; ++pixel) {
        const size_t source = static_cast<size_t>(pixel) * request.components;
        const size_t target = static_cast<size_t>(pixel * 4);
        bgra[target] = sourcePixels[source + 2];
        bgra[target + 1] = sourcePixels[source + 1];
        bgra[target + 2] = sourcePixels[source];
        bgra[target + 3] = request.components == 4 ? sourcePixels[source + 3] : 255;
    }
    return bgra;
}

static void SetWicFrameIccProfile(IWICImagingFactory* factory, IWICBitmapFrameEncode* frame, const std::vector<uint8_t>& profile) {
    Microsoft::WRL::ComPtr<IWICColorContext> context;
    CheckWicResult(factory->CreateColorContext(&context), "Unable to create image color context");
    CheckWicResult(context->InitializeFromMemory(profile.data(), static_cast<UINT>(profile.size())),
        "Unable to initialize image ICC profile");
    auto* rawContext = context.Get();
    CheckWicResult(frame->SetColorContexts(1, &rawContext), "Unable to embed image ICC profile");
}

void WriteWicFramePixels(const fs::path& path, const void* frameData, size_t byteLength, const FrameMetadata& request,
                         const FrameStorageSpec& storage, const fs::path& sourceDocumentPath) {
    const bool jpeg = IsJpegFrameStorage(storage);
    const auto layout = ValidateWicFrameInput(request, byteLength, storage);
    const auto profile = ResolveCaptureRgbIccProfile(request.colorProfile, sourceDocumentPath);
    // JPEG ICC APP2 allows 255 segments of 65,519 profile bytes each.
    if (jpeg && profile.size() > 255u * 65519u)
        throw std::runtime_error(u8"此色彩配置文件超过 JPEG 容量。请选择无损 PNG 录制。\n"
            "The ICC profile exceeds JPEG capacity. Use lossless PNG recording.");
    auto packed = jpeg ? ConvertRgbSourceToBgrOnWhite(frameData, request, layout)
                       : ConvertRgbSourceToBgra(frameData, request, layout);

    WicApartment com;
    using Microsoft::WRL::ComPtr;
    ComPtr<IWICImagingFactory> factory;
    CheckWicResult(
        CoCreateInstance(CLSID_WICImagingFactory, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&factory)),
        "Unable to create WIC imaging factory");

    ComPtr<IWICStream> stream;
    CheckWicResult(factory->CreateStream(&stream), "Unable to create WIC stream");
    CheckWicResult(stream->InitializeFromFilename(path.c_str(), GENERIC_WRITE), "Unable to open temporary recording frame");

    ComPtr<IWICBitmapEncoder> encoder;
    CheckWicResult(factory->CreateEncoder(jpeg ? GUID_ContainerFormatJpeg : GUID_ContainerFormatPng, nullptr, &encoder), "Unable to create recording frame encoder");
    CheckWicResult(encoder->Initialize(stream.Get(), WICBitmapEncoderNoCache), "Unable to initialize recording frame encoder");

    ComPtr<IWICBitmapFrameEncode> frameEncode;
    ComPtr<IPropertyBag2> encoderOptions;
    CheckWicResult(encoder->CreateNewFrame(&frameEncode, &encoderOptions), "Unable to create recording frame");
    if (jpeg && encoderOptions) {
        PROPBAG2 option{};
        option.pstrName = const_cast<LPOLESTR>(L"ImageQuality");
        VARIANT value{};
        value.vt = VT_R4;
        value.fltVal = static_cast<float>(request.jpegQuality) / 100.0f;
        CheckWicResult(encoderOptions->Write(1, &option, &value), "Unable to set JPEG quality");
    }
    CheckWicResult(frameEncode->Initialize(encoderOptions.Get()), "Unable to initialize recording frame");
    CheckWicResult(frameEncode->SetSize(request.width, request.height), "Unable to set recording frame size");
    const auto expectedFormat = jpeg ? GUID_WICPixelFormat24bppBGR : GUID_WICPixelFormat32bppBGRA;
    WICPixelFormatGUID pixelFormat = expectedFormat;
    CheckWicResult(frameEncode->SetPixelFormat(&pixelFormat), "Unable to set recording pixel format");
    if (!IsEqualGUID(pixelFormat, expectedFormat)) {
        throw std::runtime_error("WIC frame encoder did not accept the requested pixel format");
    }
    SetWicFrameIccProfile(factory.Get(), frameEncode.Get(), profile);

    CheckWicResult(
        frameEncode->WritePixels(request.height, layout.stride, layout.bufferByteLength, packed.data()),
        "Unable to write recording pixels");
    CheckWicResult(frameEncode->Commit(), "Unable to commit recording frame");
    CheckWicResult(encoder->Commit(), "Unable to commit recording encoder");
}

}  // namespace ok_record
