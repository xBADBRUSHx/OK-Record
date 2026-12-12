#include "export_color_frames.h"
#include "rgb_icc_profile.h"
#include "wic_frame_io.h"

#include <array>
#include <wincodec.h>
#include <wrl/client.h>

namespace {
using namespace ok_record;
using Microsoft::WRL::ComPtr;

void CheckEmbeddedProfile(IWICImagingFactory* factory, IWICBitmapFrameDecode* frame,
                          const std::vector<uint8_t>& expected) {
    UINT count = 0;
    CheckWicResult(frame->GetColorContexts(0, nullptr, &count), "Count stored color contexts");
    std::vector<ComPtr<IWICColorContext>> owned(count);
    std::vector<IWICColorContext*> contexts;
    for (auto& context : owned) {
        CheckWicResult(factory->CreateColorContext(&context), "Create readback color context");
        contexts.push_back(context.Get());
    }
    CheckWicResult(frame->GetColorContexts(count, contexts.data(), &count), "Read stored color contexts");
    for (auto* context : contexts) {
        WICColorContextType type;
        CheckWicResult(context->GetType(&type), "Read color context type");
        if (type != WICColorContextProfile) continue;
        UINT size = 0;
        CheckWicResult(context->GetProfileBytes(0, nullptr, &size), "Measure stored ICC");
        std::vector<uint8_t> bytes(size);
        CheckWicResult(context->GetProfileBytes(size, bytes.data(), &size), "Read stored ICC");
        if (bytes == expected) return;
    }
    throw std::runtime_error("Captured image did not embed the source RGB profile");
}
}

void AssertCapturedFrameColors(const std::filesystem::path& root) {
    using namespace ok_record;
    WicApartment apartment;
    Microsoft::WRL::ComPtr<IWICImagingFactory> factory;
    CheckWicResult(CoCreateInstance(CLSID_WICImagingFactory, nullptr, CLSCTX_INPROC_SERVER,
        IID_PPV_ARGS(&factory)), "Create readback WIC factory");
    FrameMetadata frame;
    frame.width = 2;
    frame.height = 1;
    frame.components = 4;
    frame.componentSize = 8;
    frame.pixelFormat = "RGBA";
    frame.jpegQuality = 80;
    const std::array<uint8_t, 8> rgba{30, 198, 84, 128, 30, 198, 84, 0};
    for (const std::string profile : {"sRGB IEC61966-2.1", "Display P3"}) {
        frame.colorProfile = profile;
        const auto expected = ResolveCaptureRgbIccProfile(profile, {});
        if (!RgbIccProfileMatches(expected, profile)) throw std::runtime_error("Wrong source ICC");
        for (const FrameStorageSpec storage : {FrameStorageSpec{kFrameStoragePng, kPngFrameExtension},
                                              FrameStorageSpec{kFrameStorageJpeg, kJpegFrameExtension}}) {
            const auto path = root / (profile + storage.frameExtension);
            WriteWicFramePixels(path, rgba.data(), rgba.size(), frame, storage, {});
            Microsoft::WRL::ComPtr<IWICBitmapDecoder> decoder;
            Microsoft::WRL::ComPtr<IWICBitmapFrameDecode> decoded;
            CheckWicResult(factory->CreateDecoderFromFilename(path.c_str(), nullptr, GENERIC_READ,
                WICDecodeMetadataCacheOnDemand, &decoder), "Open captured image");
            CheckWicResult(decoder->GetFrame(0, &decoded), "Read captured image");
            CheckEmbeddedProfile(factory.Get(), decoded.Get(), expected);
            if (IsPngFrameStorage(storage)) {
                Microsoft::WRL::ComPtr<IWICBitmapSource> straight;
                CheckWicResult(WICConvertBitmapSource(GUID_WICPixelFormat32bppRGBA, decoded.Get(), &straight),
                    "Read straight RGBA");
                std::array<uint8_t, 8> pixels{};
                CheckWicResult(straight->CopyPixels(nullptr, 8, 8, pixels.data()), "Read step PNG pixels");
                if (pixels != rgba) throw std::runtime_error("Step PNG changed RGB or alpha");

                ExportFrame recorded{};
                recorded.framePath = path;
                recorded.metadata = frame;
                const auto staged = root / (profile + "-export.png");
                ExportColorFrames colors;
                colors.WriteSrgbPng(recorded, false, staged, 2, 1, false, nullptr);
                CheckWicResult(factory->CreateDecoderFromFilename(staged.c_str(), nullptr, GENERIC_READ,
                    WICDecodeMetadataCacheOnDemand, decoder.ReleaseAndGetAddressOf()), "Open video input PNG");
                CheckWicResult(decoder->GetFrame(0, decoded.ReleaseAndGetAddressOf()), "Read video input PNG");
                CheckWicResult(WICConvertBitmapSource(GUID_WICPixelFormat24bppRGB, decoded.Get(),
                    straight.ReleaseAndGetAddressOf()), "Read normalized sRGB");
                std::array<uint8_t, 6> normalized{};
                CheckWicResult(straight->CopyPixels(nullptr, 6, 6, normalized.data()), "Read normalized pixels");
                // Half-opacity green on white, then Display P3 to sRGB when applicable.
                const std::array<uint8_t, 6> reference = profile == "Display P3"
                    ? std::array<uint8_t, 6>{111, 229, 164, 255, 255, 255}
                    : std::array<uint8_t, 6>{142, 226, 169, 255, 255, 255};
                for (size_t i = 0; i < normalized.size(); ++i) {
                    if (std::abs(normalized[i] - reference[i]) > 2)
                        throw std::runtime_error("Recorded frame did not reach the expected sRGB color on white");
                }
            }
        }
    }
}
