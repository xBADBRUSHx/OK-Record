#pragma once

#include <cmath>
#include <cstdint>
#include <vector>

namespace ok_record {

// ICC-converted and ordinary sRGB samples only need 16-to-8-bit quantization.
// cICP may instead declare Rec.709 (1) or linear (8) with the same primaries.
inline std::vector<uint8_t> MakeSrgbTransfer(uint8_t transfer) {
    std::vector<uint8_t> values(65536);
    for (size_t i = 0; i < values.size(); ++i) {
        const double e = static_cast<double>(i) / 65535.0;
        if (transfer == 13) {
            values[i] = static_cast<uint8_t>((i + 128u) / 257u);
            continue;
        }
        const double linear = transfer == 8 ? e :
            e < 0.081 ? e / 4.5 : std::pow((e + 0.099) / 1.099, 1.0 / 0.45);
        const double signal = linear <= 0.0031308 ? 12.92 * linear : 1.055 * std::pow(linear, 1.0 / 2.4) - 0.055;
        values[i] = static_cast<uint8_t>(std::lround(signal * 255.0));
    }
    return values;
}

}  // namespace ok_record
