#pragma once

#include <cstddef>
#include <cstdint>
#include <filesystem>
#include <string>
#include <vector>

namespace ok_record {

// Allows a 255^3, three-channel, 16-bit RGB lookup table while bounding
// allocation for a profile received from Photoshop or an installed file.
inline constexpr size_t kMaxRgbIccProfileBytes = 128u * 1024 * 1024;

// Match the ICC description reported for the RGB samples, including localized v4 names.
bool RgbIccProfileMatches(const std::vector<uint8_t>& profile, const std::string& profileName);

// The Windows standard is the conversion target for normalized RGB pixels.
std::vector<uint8_t> StandardSrgbIccProfile();

// Display P3 uses D65 and the sRGB curve. Cinema P3 uses DCI white and gamma 2.6.
enum class StandardP3 { Display, Cinema };
const std::vector<uint8_t>& StandardP3IccProfile(StandardP3 space);

// Use the matching ICC embedded in a saved RGB PSD/PSB, then an installed profile.
// An explicit sRGB capture passes an empty document path.
std::vector<uint8_t> ResolveCaptureRgbIccProfile(const std::string& profileName,
    const std::filesystem::path& sourceDocumentPath);

// Old sidecars identify profiles by name only. Use an unambiguous installed
// profile first, then a standard fallback for the two named P3 spaces.
std::vector<uint8_t> ResolveRgbIccProfile(const std::string& profileName);

}  // namespace ok_record
