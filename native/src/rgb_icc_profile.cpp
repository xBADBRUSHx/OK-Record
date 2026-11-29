#include "rgb_icc_profile.h"
#include "storage_recovery.h"
#include "../../third_party/compact_icc/p3_profiles.h"

#include <algorithm>
#include <array>
#include <cstring>
#include <cstdlib>
#include <fstream>
#include <iterator>
#include <stdexcept>
#ifdef _WIN32
#include <windows.h>
#include <icm.h>
#include <shlobj.h>
#elif defined(__APPLE__)
#include "mac_image_io.h"
#include <CoreGraphics/CoreGraphics.h>
#endif

namespace ok_record {
namespace {

using Bytes = std::vector<uint8_t>;

uint32_t U32(const uint8_t* data) {
    return (uint32_t(data[0]) << 24) | (uint32_t(data[1]) << 16) |
        (uint32_t(data[2]) << 8) | uint32_t(data[3]);
}

bool Signature(const uint8_t* p, const char (&value)[5]) {
    return std::memcmp(p, value, 4) == 0;
}

// These are two names for the IEC standard space in Photoshop and historic sidecars.
std::string CanonicalName(const std::string& name) {
    return name == "sRGB" ? "sRGB IEC61966-2.1" : name;
}

std::u16string Utf16Name(const std::string& name) {
#ifdef _WIN32
    const auto wide = Utf8ToWide(name);
    return {wide.begin(), wide.end()};
#elif defined(__APPLE__)
    CfPtr<CFStringRef> text(CFStringCreateWithCString(nullptr, name.c_str(), kCFStringEncodingUTF8));
    if (!text) return {};
    const auto length = CFStringGetLength(text.get());
    std::vector<UniChar> units(static_cast<size_t>(length));
    CFStringGetCharacters(text.get(), CFRangeMake(0, length), units.data());
    return {units.begin(), units.end()};
#endif
}

bool MatchesUtf16Be(const uint8_t* text, size_t bytes, const std::u16string& name) {
    if (bytes >= 2 && text[bytes - 2] == 0 && text[bytes - 1] == 0) bytes -= 2;
    if (bytes % 2 || bytes / 2 != name.size()) return false;
    for (size_t i = 0; i < name.size(); ++i) {
        if (name[i] != char16_t(unsigned(text[2 * i]) * 256 + text[2 * i + 1])) return false;
    }
    return true;
}

bool MatchDescription(const uint8_t* tag, size_t length, const std::string& name) {
    if (length < 12) return false;
    if (Signature(tag, "desc")) {
        const size_t count = U32(tag + 8);
        if (count == 0 || count > length - 12 || tag[12 + count - 1] != 0) return false;
        if (CanonicalName(std::string(reinterpret_cast<const char*>(tag + 12), count - 1)) == name) return true;
        // ICC v2 optionally follows its ASCII name with a localized Unicode name.
        const size_t offset = 12 + count;
        if (length - offset < 8) return false;
        const size_t units = U32(tag + offset + 4);
        return units && units <= (length - offset - 8) / 2 &&
            MatchesUtf16Be(tag + offset + 8, units * 2, Utf16Name(name));
    }
    if (!Signature(tag, "mluc") || length < 16) return false;
    const size_t count = U32(tag + 8), recordSize = U32(tag + 12);
    if (recordSize < 12 || count > (length - 16) / recordSize) return false;
    const auto wideName = Utf16Name(name);
    for (size_t i = 0; i < count; ++i) {
        const auto* record = tag + 16 + i * recordSize;
        const size_t size = U32(record + 4), offset = U32(record + 8);
        if (offset <= length && size <= length - offset && MatchesUtf16Be(tag + offset, size, wideName)) return true;
    }
    return false;
}

bool HasRgbHeader(const uint8_t* header) {
    return Signature(header + 36, "acsp") && Signature(header + 16, "RGB ") &&
        (Signature(header + 20, "XYZ ") || Signature(header + 20, "Lab ")) &&
        (Signature(header + 12, "mntr") || Signature(header + 12, "scnr") ||
         Signature(header + 12, "prtr") || Signature(header + 12, "spac"));
}

bool ValidProfile(const Bytes& bytes) {
#ifdef _WIN32
    PROFILE source{PROFILE_MEMBUFFER, const_cast<uint8_t*>(bytes.data()), static_cast<DWORD>(bytes.size())};
    const auto handle = OpenColorProfileW(&source, PROFILE_READ, FILE_SHARE_READ, OPEN_EXISTING);
    if (!handle) return false;
    BOOL valid = FALSE;
    const bool result = IsColorProfileValid(handle, &valid) && valid;
    CloseColorProfile(handle);
    return result;
#elif defined(__APPLE__)
    CfPtr<CFDataRef> data(CFDataCreate(nullptr, bytes.data(), static_cast<CFIndex>(bytes.size())));
    CfPtr<CGColorSpaceRef> space(data ? CGColorSpaceCreateWithICCData(data.get()) : nullptr);
    return space && CGColorSpaceGetModel(space.get()) == kCGColorSpaceModelRGB;
#endif
}

Bytes ReadProfile(std::ifstream& stream, uint64_t available, const std::string& name) {
    if (available < 132) return {};
    std::array<uint8_t, 128> header{};
    if (!stream.read(reinterpret_cast<char*>(header.data()), header.size()) || !HasRgbHeader(header.data())) return {};
    const auto length = U32(header.data());
    if (length < 132 || length > available || length > kMaxRgbIccProfileBytes) return {};
    Bytes bytes(length);
    std::copy(header.begin(), header.end(), bytes.begin());
    if (!stream.read(reinterpret_cast<char*>(bytes.data() + header.size()), length - header.size())) return {};
    return RgbIccProfileMatches(bytes, name) ? bytes : Bytes{};
}

Bytes ReadProfileFile(const fs::path& path, const std::string& name) {
    std::ifstream stream(path, std::ios::binary | std::ios::ate);
    const auto length = stream.tellg();
    if (length < 132) return {};
    stream.seekg(0);
    return ReadProfile(stream, static_cast<uint64_t>(length), name);
}

Bytes ReadDocumentProfile(const fs::path& path, const std::string& name) {
    const auto extension = NormalizeExtension(path);
    if (extension != ".psd" && extension != ".psb") return {};
    std::ifstream stream(path, std::ios::binary | std::ios::ate);
    const auto fileSize = stream.tellg();
    if (fileSize < 34) return {};
    stream.seekg(0);
    const auto read = [&](uint8_t* data, size_t size) {
        return bool(stream.read(reinterpret_cast<char*>(data), size));
    };
    // PSD and PSB use the same 26-byte header followed by length-prefixed
    // color mode data and image resources. Layer and composite pixels follow them.
    std::array<uint8_t, 30> header{};
    if (!read(header.data(), header.size()) || !Signature(header.data(), "8BPS") ||
        header[4] != 0 || (header[5] != 1 && header[5] != 2) || header[24] != 0 || header[25] != 3) return {};
    const uint64_t sizeOffset = 30ull + U32(header.data() + 26);
    if (sizeOffset + 4 > static_cast<uint64_t>(fileSize)) return {};
    stream.seekg(sizeOffset);
    std::array<uint8_t, 7> record{};
    if (!read(record.data(), 4)) return {};
    uint64_t pos = sizeOffset + 4;
    const uint64_t end = pos + U32(record.data());
    if (end > static_cast<uint64_t>(fileSize)) return {};
    while (end - pos >= 12) {
        stream.seekg(pos);
        if (!read(record.data(), record.size()) || !Signature(record.data(), "8BIM")) return {};
        const auto id = unsigned(record[4]) * 256 + record[5];
        // The Pascal resource name and the data are independently padded to even lengths.
        pos += 6 + ((unsigned(record[6]) + 2) & ~1u);
        if (pos + 4 > end) return {};
        stream.seekg(pos);
        if (!read(record.data(), 4)) return {};
        const uint64_t length = U32(record.data());
        pos += 4 + ((length + 1) & ~uint64_t(1));
        if (pos > end) return {};
        if (id == 1039) return ReadProfile(stream, length, name);
    }
    return {};
}

#ifdef _WIN32
fs::path StandardSrgbPath() {
    DWORD size = 0;
    GetStandardColorSpaceProfileW(nullptr, LCS_sRGB, nullptr, &size);
    if (size < sizeof(wchar_t)) throw std::runtime_error("Windows RGB profile directory is unavailable");
    std::vector<wchar_t> buffer((size + sizeof(wchar_t) - 1) / sizeof(wchar_t));
    if (!GetStandardColorSpaceProfileW(nullptr, LCS_sRGB, buffer.data(), &size))
        throw std::runtime_error("Cannot locate the Windows sRGB profile");
    return buffer.data();
}

fs::path KnownFolder(REFKNOWNFOLDERID id) {
    PWSTR p = nullptr;
    if (FAILED(SHGetKnownFolderPath(id, KF_FLAG_DONT_VERIFY, nullptr, &p))) return {};
    fs::path result(p);
    CoTaskMemFree(p);
    return result;
}
#elif defined(__APPLE__)
Bytes SystemIccProfile(CFStringRef name) {
    CfPtr<CGColorSpaceRef> space(CGColorSpaceCreateWithName(name));
    CfPtr<CFDataRef> icc(space ? CGColorSpaceCopyICCData(space.get()) : nullptr);
    if (!icc) throw std::runtime_error("Cannot read the macOS standard RGB profile.");
    const auto* start = CFDataGetBytePtr(icc.get());
    return {start, start + CFDataGetLength(icc.get())};
}
#endif

void FindNamedProfile(const fs::path& directory, const std::string& name, Bytes& match) {
    std::error_code error;
    for (fs::directory_iterator it(directory, fs::directory_options::skip_permission_denied, error), end;
         !error && it != end; it.increment(error)) {
        const auto& item = *it;
        const auto extension = NormalizeExtension(item.path());
        std::error_code entryError;
        if ((extension != ".icc" && extension != ".icm") ||
            !item.is_regular_file(entryError)) continue;
        auto bytes = ReadProfileFile(item.path(), name);
        if (bytes.empty()) continue;
        if (!match.empty() && match != bytes) throw std::runtime_error(
            u8"找到了多个名称为“" + name + u8"”的颜色配置。请使用嵌入原始配置的图片导出。\n"
            "Multiple different ICC profiles match '" + name + "'. Export requires the image's original profile.");
        match = std::move(bytes);
    }
}

}  // namespace

bool RgbIccProfileMatches(const std::vector<uint8_t>& profile, const std::string& profileName) {
    if (profileName.empty() || profile.size() < 132 || profile.size() > kMaxRgbIccProfileBytes ||
        U32(profile.data()) != profile.size() ||
        !HasRgbHeader(profile.data())) return false;
    const auto name = CanonicalName(profileName);
    const size_t count = U32(profile.data() + 128);
    if (count > (profile.size() - 132) / 12) return false;
    for (size_t i = 0; i < count; ++i) {
        const auto* entry = profile.data() + 132 + 12 * i;
        if (!Signature(entry, "desc")) continue;
        const size_t offset = U32(entry + 4), length = U32(entry + 8);
        return offset <= profile.size() && length <= profile.size() - offset &&
            MatchDescription(profile.data() + offset, length, name) && ValidProfile(profile);
    }
    return false;
}

std::vector<uint8_t> StandardSrgbIccProfile() {
#ifdef _WIN32
    auto bytes = ReadProfileFile(StandardSrgbPath(), "sRGB IEC61966-2.1");
    if (bytes.empty()) throw std::runtime_error("The Windows standard sRGB ICC profile is unavailable.");
    return bytes;
#elif defined(__APPLE__)
    return SystemIccProfile(kCGColorSpaceSRGB);
#endif
}

const std::vector<uint8_t>& StandardP3IccProfile(StandardP3 space) {
    static const Bytes display(std::begin(compact_icc::kDisplayP3), std::end(compact_icc::kDisplayP3));
    static const Bytes cinema(std::begin(compact_icc::kCinemaP3), std::end(compact_icc::kCinemaP3));
    return space == StandardP3::Display ? display : cinema;
}

std::vector<uint8_t> ResolveRgbIccProfile(const std::string& profileName) {
    if (profileName.empty()) throw std::runtime_error("Photoshop did not identify the sampled RGB color profile.");
    const auto name = CanonicalName(profileName);
    Bytes match;
#ifdef _WIN32
    const auto standard = StandardSrgbPath();
    FindNamedProfile(standard.parent_path(), name, match);
    // Adobe installs its stock RGB profiles in Common Files (x86) on many
    // x64 hosts. Match descriptions rather than filename or display device.
    for (const auto* id : {&FOLDERID_ProgramFilesCommonX86, &FOLDERID_ProgramFilesCommonX64, &FOLDERID_RoamingAppData}) {
        const auto base = KnownFolder(*id);
        if (base.empty()) continue;
        const auto adobe = base / L"Adobe";
        FindNamedProfile(adobe / L"Color" / L"Profiles", name, match);
        FindNamedProfile(adobe / L"Color" / L"Profiles" / L"Recommended", name, match);
        FindNamedProfile(adobe / L"Color", name, match);
    }
#elif defined(__APPLE__)
    if (name == "sRGB IEC61966-2.1") return StandardSrgbIccProfile();
    for (const fs::path& library : {fs::path("/Library"), fs::path("/System/Library")}) {
        FindNamedProfile(library / "ColorSync/Profiles", name, match);
    }
    if (const char* home = std::getenv("HOME"))
        FindNamedProfile(fs::path(home) / "Library/ColorSync/Profiles", name, match);
    const fs::path adobe = "/Library/Application Support/Adobe/Color/Profiles";
    FindNamedProfile(adobe, name, match);
    FindNamedProfile(adobe / "Recommended", name, match);
    if (match.empty() && name == "Adobe RGB (1998)") return SystemIccProfile(kCGColorSpaceAdobeRGB1998);
#endif
    if (!match.empty()) return match;
    if (name == "Display P3") return StandardP3IccProfile(StandardP3::Display);
    if (name == "DCI P3 DCI") return StandardP3IccProfile(StandardP3::Cinema);
    throw std::runtime_error(
        u8"找不到“" + name + u8"”的 RGB ICC 色彩配置文件。请安装原配置后重试。\n"
        "Install the original RGB ICC profile for '" + name + "' and retry.");
}

std::vector<uint8_t> ResolveCaptureRgbIccProfile(const std::string& profileName, const fs::path& sourceDocumentPath) {
    const auto name = CanonicalName(profileName);
    if (!sourceDocumentPath.empty()) {
        auto embedded = ReadDocumentProfile(sourceDocumentPath, name);
        if (!embedded.empty()) return embedded;
    }
    if (name == "sRGB IEC61966-2.1") return StandardSrgbIccProfile();
    try {
        return ResolveRgbIccProfile(name);
    } catch (const std::runtime_error&) {
        throw std::runtime_error(u8"无法识别采样色彩配置“" + name + u8"”。请在保存 PSD 或 PSB 时嵌入色彩配置，再重试。\n"
            "Save the PSD or PSB with its RGB profile embedded, then retry.");
    }
}

}  // namespace ok_record
