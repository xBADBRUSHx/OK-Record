#pragma once

#include <cmath>
#include <cstdint>
#include <vector>

namespace ok_record {

// The ICC conversion supplies full-range sRGB values. Standard cICP sources
// may already carry Rec.709 (1) or linear (8) samples with the same primaries.
inline std::vector<uint8_t> MakeRec709Transfer(uint8_t transfer) {
    std::vector<uint8_t> values(65536);
    for (size_t i = 0; i < values.size(); ++i) {
        const double e = static_cast<double>(i) / 65535.0;
        if (transfer == 1) {
            values[i] = static_cast<uint8_t>(std::lround(e * 255.0));
            continue;
        }
        const double linear = transfer == 8 ? e :
            e <= 0.04045 ? e / 12.92 : std::pow((e + 0.055) / 1.055, 2.4);
        const double signal = linear < 0.018 ? 4.5 * linear : 1.099 * std::pow(linear, 0.45) - 0.099;
        values[i] = static_cast<uint8_t>(std::lround(signal * 255.0));
    }
    return values;
}

}  // namespace ok_record
