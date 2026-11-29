#pragma once

#include "export_runner.h"

#include <map>
#ifdef _WIN32
#include "wic_frame_io.h"
#include <wincodec.h>
#include <wrl/client.h>
#endif

namespace ok_record {

// Used by both the sequence aspect-ratio scan and the WIC pixel transform.
#ifdef _WIN32
WICBitmapTransformOptions ReadJpegOrientation(IWICBitmapFrameDecode* frame);
#endif

// One instance per synchronous export. Neither the input files nor their profiles are modified.
class ExportColorFrames final {
public:
    ExportColorFrames();
    bool CanReadSrgbJpegDirectly(const ExportFrame& record);
    bool WriteRec709Png(const ExportFrame& record, bool raw, const fs::path& output,
        uint32_t outputWidth, uint32_t outputHeight, bool pad, const std::atomic_bool* cancelled);

private:
    const std::vector<uint8_t>& NamedProfile(const std::string& name);
#ifdef _WIN32
    WicApartment apartment_;
    Microsoft::WRL::ComPtr<IWICImagingFactory> factory_;
#endif
    std::vector<uint8_t> transfer_;
    uint8_t transferKind_ = 0;
    std::vector<uint8_t> srgb_;
    std::map<std::string, std::vector<uint8_t>> namedProfiles_;
};

}  // namespace ok_record
