#include "storage_recovery.h"
#include "export_cancel.h"

#include <algorithm>
#include <cctype>
#include <fstream>
#include <limits>
#include <sstream>
#include <stdexcept>
#include <unordered_map>
#include <unordered_set>
#include <utility>

#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#endif

namespace ok_record {

namespace {

bool IsSupportedFrameExtension(const std::string& extension) {
    return extension == kRawFrameExtension ||
        extension == kJpegFrameExtension ||
        extension == ".jpeg" ||
        extension == kPngFrameExtension;
}

uint32_t GreatestCommonDivisor(uint32_t lhs, uint32_t rhs) {
    while (rhs != 0) {
        const uint32_t next = lhs % rhs;
        lhs = rhs;
        rhs = next;
    }
    return lhs == 0 ? 1 : lhs;
}

std::string BuildAspectRatioKey(uint32_t width, uint32_t height) {
    if (width == 0 || height == 0) {
        return "0:0";
    }
    const uint32_t divisor = GreatestCommonDivisor(width, height);
    return std::to_string(width / divisor) + ":" + std::to_string(height / divisor);
}

struct AspectRatioGroup {
    std::string key;
    uint32_t frameCount = 0;
    uint32_t maxWidth = 0;
    uint32_t maxHeight = 0;
};

struct AspectRatioSummary {
    std::vector<AspectRatioGroup> groups;
    std::string majorityKey;
    uint32_t majorityFrameCount = 0;
};

AspectRatioSummary AnalyzeAspectRatios(const std::vector<CommittedFrameRecord>& frames) {
    AspectRatioSummary summary;
    for (const CommittedFrameRecord& frame : frames) {
        const FrameMetadata metadata = ReadFrameMetadata(frame.metadataJson);
        const std::string key = BuildAspectRatioKey(metadata.width, metadata.height);
        auto group = std::find_if(summary.groups.begin(), summary.groups.end(), [&key](const AspectRatioGroup& candidate) {
            return candidate.key == key;
        });
        if (group == summary.groups.end()) {
            summary.groups.push_back({key, 0, 0, 0});
            group = summary.groups.end() - 1;
        }
        group->frameCount += 1;
        group->maxWidth = std::max(group->maxWidth, metadata.width);
        group->maxHeight = std::max(group->maxHeight, metadata.height);
    }

    std::sort(summary.groups.begin(), summary.groups.end(), [](const AspectRatioGroup& lhs, const AspectRatioGroup& rhs) {
        if (lhs.frameCount != rhs.frameCount) {
            return lhs.frameCount > rhs.frameCount;
        }
        return lhs.key < rhs.key;
    });
    if (!summary.groups.empty()) {
        summary.majorityKey = summary.groups.front().key;
        summary.majorityFrameCount = summary.groups.front().frameCount;
    }
    return summary;
}

std::string BuildAspectRatioGroupsJson(const AspectRatioSummary& summary) {
    std::ostringstream json;
    json << "[";
    for (size_t index = 0; index < summary.groups.size(); ++index) {
        const AspectRatioGroup& group = summary.groups[index];
        if (index > 0) {
            json << ",";
        }
        json << "{\"ratio\":\"" << JsonEscape(group.key) << "\",";
        json << "\"frameCount\":" << group.frameCount << ",";
        json << "\"maxWidth\":" << group.maxWidth << ",";
        json << "\"maxHeight\":" << group.maxHeight << "}";
    }
    json << "]";
    return json.str();
}

std::string ReadTextFile(const fs::path& path) {
    std::ifstream stream(path, std::ios::binary);
    if (!stream) {
        throw std::runtime_error("Unable to open text file for read: " + PathToUtf8(path));
    }

    std::ostringstream text;
    text << stream.rdbuf();
    if (!stream.good() && !stream.eof()) {
        throw std::runtime_error("Unable to read full text file: " + PathToUtf8(path));
    }
    return text.str();
}

void ThrowIfClearInProgress(const fs::path& sessionRoot) {
    const fs::path marker = sessionRoot / "recovery" / "clear-in-progress.txt";
    if (fs::exists(marker)) {
        throw std::runtime_error("Recording clear was interrupted; retry clear_recording: " + PathToUtf8(marker));
    }
}

bool LooksLikeJsonObject(const std::string& text) {
    const auto first = text.find_first_not_of(" \t\r\n");
    const auto last = text.find_last_not_of(" \t\r\n");
    return first != std::string::npos && text[first] == '{' && text[last] == '}';
}

enum class JsonValueKind { object, array, string, number, boolean, nullValue };

struct JsonFieldValue {
    JsonValueKind kind;
    std::string text;
};

using JsonObjectFields = std::unordered_map<std::string, JsonFieldValue>;

class JsonParser {
public:
    explicit JsonParser(const std::string& text) : text_(text) {}

    JsonObjectFields ParseDocumentObject() {
        SkipWhitespace();
        if (AtEnd() || text_[offset_] != '{') {
            Fail("expected object");
        }
        JsonObjectFields fields = ParseObject(true);
        SkipWhitespace();
        if (!AtEnd()) {
            Fail("trailing content");
        }
        return fields;
    }

private:
    bool AtEnd() const { return offset_ == text_.size(); }

    void Fail(const char* reason) const {
        throw std::runtime_error("Invalid JSON at byte " + std::to_string(offset_) + ": " + reason);
    }

    void SkipWhitespace() {
        while (!AtEnd() && (text_[offset_] == ' ' || text_[offset_] == '\t' ||
            text_[offset_] == '\r' || text_[offset_] == '\n')) {
            ++offset_;
        }
    }

    bool Consume(char expected) {
        if (!AtEnd() && text_[offset_] == expected) {
            ++offset_;
            return true;
        }
        return false;
    }

    void Expect(char expected) {
        if (!Consume(expected)) {
            Fail("unexpected character");
        }
    }

    void EnterContainer() {
        if (++depth_ > 64) {
            Fail("nesting too deep");
        }
    }

    static void AppendUtf8(std::string& result, uint32_t codePoint) {
        if (codePoint <= 0x7f) {
            result.push_back(static_cast<char>(codePoint));
        } else if (codePoint <= 0x7ff) {
            result.push_back(static_cast<char>(0xc0 | (codePoint >> 6)));
            result.push_back(static_cast<char>(0x80 | (codePoint & 0x3f)));
        } else if (codePoint <= 0xffff) {
            result.push_back(static_cast<char>(0xe0 | (codePoint >> 12)));
            result.push_back(static_cast<char>(0x80 | ((codePoint >> 6) & 0x3f)));
            result.push_back(static_cast<char>(0x80 | (codePoint & 0x3f)));
        } else {
            result.push_back(static_cast<char>(0xf0 | (codePoint >> 18)));
            result.push_back(static_cast<char>(0x80 | ((codePoint >> 12) & 0x3f)));
            result.push_back(static_cast<char>(0x80 | ((codePoint >> 6) & 0x3f)));
            result.push_back(static_cast<char>(0x80 | (codePoint & 0x3f)));
        }
    }

    uint32_t ParseHexQuad() {
        uint32_t value = 0;
        for (int digit = 0; digit < 4; ++digit) {
            if (AtEnd()) {
                Fail("incomplete Unicode escape");
            }
            const char ch = text_[offset_++];
            value <<= 4;
            if (ch >= '0' && ch <= '9') value |= static_cast<uint32_t>(ch - '0');
            else if (ch >= 'a' && ch <= 'f') value |= static_cast<uint32_t>(ch - 'a' + 10);
            else if (ch >= 'A' && ch <= 'F') value |= static_cast<uint32_t>(ch - 'A' + 10);
            else Fail("invalid Unicode escape");
        }
        return value;
    }

    std::string ParseString() {
        Expect('"');
        std::string result;
        while (!AtEnd()) {
            const unsigned char ch = static_cast<unsigned char>(text_[offset_++]);
            if (ch == '"') {
                return result;
            }
            if (ch < 0x20) {
                Fail("unescaped control character");
            }
            if (ch != '\\') {
                result.push_back(static_cast<char>(ch));
                if (ch >= 0x80) {
                    const size_t continuationCount = ch >= 0xc2 && ch <= 0xdf ? 1 :
                        (ch >= 0xe0 && ch <= 0xef ? 2 : (ch >= 0xf0 && ch <= 0xf4 ? 3 : 0));
                    if (continuationCount == 0 || text_.size() - offset_ < continuationCount) {
                        Fail("invalid UTF-8 string");
                    }
                    const unsigned char second = static_cast<unsigned char>(text_[offset_]);
                    if ((ch == 0xe0 && second < 0xa0) || (ch == 0xed && second > 0x9f) ||
                        (ch == 0xf0 && second < 0x90) || (ch == 0xf4 && second > 0x8f)) {
                        Fail("invalid UTF-8 string");
                    }
                    for (size_t index = 0; index < continuationCount; ++index) {
                        const unsigned char continuation = static_cast<unsigned char>(text_[offset_++]);
                        if (continuation < 0x80 || continuation > 0xbf) {
                            Fail("invalid UTF-8 string");
                        }
                        result.push_back(static_cast<char>(continuation));
                    }
                }
                continue;
            }
            if (AtEnd()) {
                Fail("incomplete escape");
            }
            switch (text_[offset_++]) {
            case '"': result.push_back('"'); break;
            case '\\': result.push_back('\\'); break;
            case '/': result.push_back('/'); break;
            case 'b': result.push_back('\b'); break;
            case 'f': result.push_back('\f'); break;
            case 'n': result.push_back('\n'); break;
            case 'r': result.push_back('\r'); break;
            case 't': result.push_back('\t'); break;
            case 'u': {
                uint32_t codePoint = ParseHexQuad();
                if (codePoint >= 0xd800 && codePoint <= 0xdbff) {
                    if (!Consume('\\') || !Consume('u')) {
                        Fail("missing low surrogate");
                    }
                    const uint32_t low = ParseHexQuad();
                    if (low < 0xdc00 || low > 0xdfff) {
                        Fail("invalid low surrogate");
                    }
                    codePoint = 0x10000 + ((codePoint - 0xd800) << 10) + (low - 0xdc00);
                } else if (codePoint >= 0xdc00 && codePoint <= 0xdfff) {
                    Fail("unexpected low surrogate");
                }
                AppendUtf8(result, codePoint);
                break;
            }
            default: Fail("invalid escape");
            }
        }
        Fail("unterminated string");
        return {};
    }

    std::string ParseNumber() {
        const size_t start = offset_;
        Consume('-');
        if (Consume('0')) {
            if (!AtEnd() && text_[offset_] >= '0' && text_[offset_] <= '9') {
                Fail("leading zero");
            }
        } else {
            if (AtEnd() || text_[offset_] < '1' || text_[offset_] > '9') {
                Fail("invalid number");
            }
            while (!AtEnd() && text_[offset_] >= '0' && text_[offset_] <= '9') ++offset_;
        }
        if (Consume('.')) {
            if (AtEnd() || text_[offset_] < '0' || text_[offset_] > '9') Fail("invalid fraction");
            while (!AtEnd() && text_[offset_] >= '0' && text_[offset_] <= '9') ++offset_;
        }
        if (Consume('e') || Consume('E')) {
            if (!AtEnd() && (text_[offset_] == '+' || text_[offset_] == '-')) ++offset_;
            if (AtEnd() || text_[offset_] < '0' || text_[offset_] > '9') Fail("invalid exponent");
            while (!AtEnd() && text_[offset_] >= '0' && text_[offset_] <= '9') ++offset_;
        }
        return text_.substr(start, offset_ - start);
    }

    void ConsumeLiteral(const char* literal) {
        for (const char* ch = literal; *ch; ++ch) Expect(*ch);
    }

    JsonObjectFields ParseObject(bool collectFields) {
        EnterContainer();
        Expect('{');
        JsonObjectFields fields;
        std::unordered_set<std::string> keys;
        SkipWhitespace();
        if (Consume('}')) {
            --depth_;
            return fields;
        }
        while (true) {
            if (AtEnd() || text_[offset_] != '"') Fail("expected object key");
            std::string key = ParseString();
            if (!keys.insert(key).second) Fail("duplicate object key");
            SkipWhitespace();
            Expect(':');
            SkipWhitespace();
            JsonFieldValue value = ParseValue();
            if (collectFields) fields.emplace(std::move(key), std::move(value));
            SkipWhitespace();
            if (Consume('}')) break;
            Expect(',');
            SkipWhitespace();
        }
        --depth_;
        return fields;
    }

    void ParseArray() {
        EnterContainer();
        Expect('[');
        SkipWhitespace();
        if (Consume(']')) {
            --depth_;
            return;
        }
        while (true) {
            ParseValue();
            SkipWhitespace();
            if (Consume(']')) break;
            Expect(',');
            SkipWhitespace();
        }
        --depth_;
    }

    JsonFieldValue ParseValue() {
        if (AtEnd()) Fail("missing value");
        if (text_[offset_] == '"') return {JsonValueKind::string, ParseString()};
        if (text_[offset_] == '{') { ParseObject(false); return {JsonValueKind::object, {}}; }
        if (text_[offset_] == '[') { ParseArray(); return {JsonValueKind::array, {}}; }
        if (text_[offset_] == 't') { ConsumeLiteral("true"); return {JsonValueKind::boolean, "true"}; }
        if (text_[offset_] == 'f') { ConsumeLiteral("false"); return {JsonValueKind::boolean, "false"}; }
        if (text_[offset_] == 'n') { ConsumeLiteral("null"); return {JsonValueKind::nullValue, {}}; }
        if (text_[offset_] == '-' || (text_[offset_] >= '0' && text_[offset_] <= '9')) {
            return {JsonValueKind::number, ParseNumber()};
        }
        Fail("invalid value");
        return {JsonValueKind::nullValue, {}};
    }

    const std::string& text_;
    size_t offset_ = 0;
    size_t depth_ = 0;
};

const JsonFieldValue& RequiredJsonField(const JsonObjectFields& fields, const char* key) {
    const auto field = fields.find(key);
    if (field == fields.end()) {
        throw std::runtime_error(std::string("Frame metadata is missing field: ") + key);
    }
    return field->second;
}

std::string RequiredJsonString(const JsonObjectFields& fields, const char* key) {
    const JsonFieldValue& field = RequiredJsonField(fields, key);
    if (field.kind != JsonValueKind::string) {
        throw std::runtime_error(std::string("Frame metadata field is not a string: ") + key);
    }
    return field.text;
}

std::string OptionalJsonString(const JsonObjectFields& fields, const char* key) {
    if (fields.find(key) == fields.end()) return {};
    return RequiredJsonString(fields, key);
}

uint64_t RequiredJsonUnsigned(const JsonObjectFields& fields, const char* key) {
    const JsonFieldValue& field = RequiredJsonField(fields, key);
    if (field.kind != JsonValueKind::number || field.text.empty() ||
        field.text.find_first_not_of("0123456789") != std::string::npos) {
        throw std::runtime_error(std::string("Frame metadata field is not an unsigned integer: ") + key);
    }
    uint64_t value = 0;
    for (char ch : field.text) {
        const uint64_t digit = static_cast<uint64_t>(ch - '0');
        if (value > (std::numeric_limits<uint64_t>::max() - digit) / 10) {
            throw std::runtime_error(std::string("Frame metadata numeric field overflow: ") + key);
        }
        value = value * 10 + digit;
    }
    return value;
}

uint32_t RequiredJsonUInt32(const JsonObjectFields& fields, const char* key) {
    const uint64_t value = RequiredJsonUnsigned(fields, key);
    if (value > std::numeric_limits<uint32_t>::max()) {
        throw std::runtime_error(std::string("Frame metadata field is out of uint32 range: ") + key);
    }
    return static_cast<uint32_t>(value);
}

}  // namespace

#ifdef _WIN32
std::wstring Utf8ToWide(const std::string& value) {
    if (value.empty()) {
        return {};
    }
    if (value.size() > static_cast<size_t>(std::numeric_limits<int>::max())) {
        throw std::runtime_error("UTF-8 string is too long to convert");
    }

    const int sourceLength = static_cast<int>(value.size());
    const int wideLength = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, value.data(), sourceLength, nullptr, 0);
    if (wideLength <= 0) {
        throw std::runtime_error("Invalid UTF-8 string");
    }

    std::wstring result(static_cast<size_t>(wideLength), L'\0');
    const int convertedLength = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, value.data(), sourceLength, result.data(), wideLength);
    if (convertedLength != wideLength) {
        throw std::runtime_error("Unable to convert UTF-8 string");
    }
    return result;
}

std::string WideToUtf8(const std::wstring& value) {
    if (value.empty()) {
        return {};
    }
    if (value.size() > static_cast<size_t>(std::numeric_limits<int>::max())) {
        throw std::runtime_error("Wide string is too long to convert");
    }

    const int sourceLength = static_cast<int>(value.size());
    const int utf8Length = WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, value.data(), sourceLength, nullptr, 0, nullptr, nullptr);
    if (utf8Length <= 0) {
        throw std::runtime_error("Invalid wide string");
    }

    std::string result(static_cast<size_t>(utf8Length), '\0');
    const int convertedLength = WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, value.data(), sourceLength, result.data(), utf8Length, nullptr, nullptr);
    if (convertedLength != utf8Length) {
        throw std::runtime_error("Unable to convert wide string");
    }
    return result;
}

fs::path PathFromUtf8(const std::string& value) {
    return fs::path(Utf8ToWide(value));
}

std::string PathToUtf8(const fs::path& path) {
    return WideToUtf8(path.wstring());
}
#else
fs::path PathFromUtf8(const std::string& value) {
    return fs::u8path(value);
}

std::string PathToUtf8(const fs::path& path) {
    return path.u8string();
}
#endif

bool IsSafeIdentifier(const std::string& value) {
    if (value.empty()) {
        return false;
    }

    for (char ch : value) {
        const bool isDigit = ch >= '0' && ch <= '9';
        const bool isLower = ch >= 'a' && ch <= 'z';
        const bool isUpper = ch >= 'A' && ch <= 'Z';
        if (!isDigit && !isLower && !isUpper && ch != '_' && ch != '-') {
            return false;
        }
    }

    return true;
}

std::string FormatFrameName(uint32_t frameIndex) {
    std::ostringstream name;
    name << "frame_";
    name.width(6);
    name.fill('0');
    name << frameIndex;
    return name.str();
}

std::string NormalizeExtension(const fs::path& path) {
    std::string extension = path.extension().string();
    std::transform(extension.begin(), extension.end(), extension.begin(), [](unsigned char ch) {
        return static_cast<char>(std::tolower(ch));
    });
    return extension;
}

std::string JsonEscape(const std::string& value) {
    std::ostringstream escaped;
    for (char ch : value) {
        switch (ch) {
        case '\\': escaped << "\\\\"; break;
        case '"': escaped << "\\\""; break;
        case '\b': escaped << "\\b"; break;
        case '\f': escaped << "\\f"; break;
        case '\n': escaped << "\\n"; break;
        case '\r': escaped << "\\r"; break;
        case '\t': escaped << "\\t"; break;
        default:
            const auto byte = static_cast<unsigned char>(ch);
            if (byte < 0x20) {
                escaped << "\\u";
                escaped << "00";
                constexpr char kHex[] = "0123456789abcdef";
                escaped << kHex[(byte >> 4) & 0x0f] << kHex[byte & 0x0f];
            } else {
                escaped << ch;
            }
            break;
        }
    }
    return escaped.str();
}

bool IsRawFrameStorage(const FrameStorageSpec& storageSpec) {
    return storageSpec.storageFormat == kFrameStorageRawRgba ||
        storageSpec.frameExtension == kRawFrameExtension;
}

bool IsJpegFrameStorage(const FrameStorageSpec& storageSpec) {
    return storageSpec.storageFormat == kFrameStorageJpeg ||
        storageSpec.frameExtension == kJpegFrameExtension ||
        storageSpec.frameExtension == ".jpeg";
}

bool IsPngFrameStorage(const FrameStorageSpec& storageSpec) {
    return storageSpec.storageFormat == kFrameStoragePng ||
        storageSpec.frameExtension == kPngFrameExtension;
}

FrameStorageSpec NormalizeFrameStorageSpec(const FrameStorageSpec& storageSpec) {
    FrameStorageSpec normalized = storageSpec;
    std::transform(
        normalized.storageFormat.begin(),
        normalized.storageFormat.end(),
        normalized.storageFormat.begin(),
        [](unsigned char ch) { return static_cast<char>(std::tolower(ch)); });
    std::transform(
        normalized.frameExtension.begin(),
        normalized.frameExtension.end(),
        normalized.frameExtension.begin(),
        [](unsigned char ch) { return static_cast<char>(std::tolower(ch)); });

    if (normalized.frameExtension.empty()) {
        if (normalized.storageFormat == kFrameStorageRawRgba) {
            normalized.frameExtension = kRawFrameExtension;
        } else if (normalized.storageFormat == kFrameStoragePng) {
            normalized.frameExtension = kPngFrameExtension;
        } else {
            normalized.frameExtension = kJpegFrameExtension;
        }
    }
    if (normalized.storageFormat.empty()) {
        if (normalized.frameExtension == kRawFrameExtension) {
            normalized.storageFormat = kFrameStorageRawRgba;
        } else if (normalized.frameExtension == kPngFrameExtension) {
            normalized.storageFormat = kFrameStoragePng;
        } else {
            normalized.storageFormat = kFrameStorageJpeg;
        }
    }
    if (!IsSupportedFrameExtension(normalized.frameExtension)) {
        throw std::runtime_error("Unsupported frame extension: " + normalized.frameExtension);
    }
    if (normalized.storageFormat == kFrameStorageRawRgba) {
        if (normalized.frameExtension != kRawFrameExtension) {
            throw std::runtime_error("Raw frame storage must use .rgba extension");
        }
    } else if (normalized.storageFormat == kFrameStorageJpeg) {
        if (normalized.frameExtension != kJpegFrameExtension && normalized.frameExtension != ".jpeg") {
            throw std::runtime_error("JPEG frame storage must use .jpg or .jpeg extension");
        }
    } else if (normalized.storageFormat == kFrameStoragePng) {
        if (normalized.frameExtension != kPngFrameExtension) {
            throw std::runtime_error("PNG frame storage must use .png extension");
        }
    } else {
        throw std::runtime_error("Unsupported frame storage format: " + normalized.storageFormat);
    }
    return normalized;
}

bool ParseFrameIndex(const fs::path& framePath, uint32_t& frameIndex) {
    if (!IsSupportedFrameExtension(NormalizeExtension(framePath))) {
        return false;
    }

    const std::string stem = framePath.stem().string();
    constexpr size_t kPrefixLength = 6;
    constexpr size_t kDigits = 6;
    if (stem.size() != kPrefixLength + kDigits || stem.rfind("frame_", 0) != 0) {
        return false;
    }

    uint32_t value = 0;
    for (size_t offset = kPrefixLength; offset < stem.size(); ++offset) {
        const char ch = stem[offset];
        if (ch < '0' || ch > '9') {
            return false;
        }
        value = (value * 10) + static_cast<uint32_t>(ch - '0');
    }

    if (value == 0) {
        return false;
    }

    frameIndex = value;
    return true;
}

uint32_t FindNextFrameIndex(const std::vector<CommittedFrameRecord>& frames) {
    if (!frames.empty() && frames.front().frameIndex != 1) {
        throw std::runtime_error("Recording timeline is missing committed frame 1");
    }
    uint32_t highestFrameIndex = 0;
    for (const CommittedFrameRecord& frame : frames) {
        highestFrameIndex = std::max(highestFrameIndex, frame.frameIndex);
    }

    if (highestFrameIndex == std::numeric_limits<uint32_t>::max()) {
        throw std::runtime_error("Frame index overflow");
    }

    return highestFrameIndex + 1;
}

uint32_t FindNextFrameIndex(const fs::path& framesDir) {
    return FindNextFrameIndex(CollectCommittedFrames(framesDir));
}

void ValidateCommittedFrameRecord(const CommittedFrameRecord& frame) {
    const FrameMetadata metadata = ReadFrameMetadata(frame.metadataJson);
    if (metadata.frameIndex != frame.frameIndex) {
        throw std::runtime_error("Frame metadata index does not match filename: " + PathToUtf8(frame.metadataPath));
    }
    if (NormalizeExtension(frame.framePath) != metadata.frameExtension) {
        throw std::runtime_error("Frame file extension does not match metadata: " + PathToUtf8(frame.framePath));
    }

    const uint64_t expectedBytes = ExpectedFrameByteLength(metadata);
    if (metadata.byteLength != expectedBytes) {
        throw std::runtime_error("Frame metadata source byteLength does not match dimensions: " + PathToUtf8(frame.metadataPath));
    }

    const FrameStorageSpec storageSpec = GetFrameStorageSpecFromMetadata(metadata);
    const uint64_t fileSize = fs::file_size(frame.framePath);
    if (IsRawFrameStorage(storageSpec)) {
        if (fileSize != metadata.byteLength) {
            throw std::runtime_error("Raw frame file size does not match metadata: " + PathToUtf8(frame.framePath));
        }
    } else if (metadata.encodedByteLength == 0 || fileSize != metadata.encodedByteLength) {
        throw std::runtime_error("Encoded frame file size does not match metadata: " + PathToUtf8(frame.framePath));
    }
}

namespace {

struct TailCandidate {
    CommittedFrameRecord frame;
    std::string damageReason;
};

struct TailRecoveryPlanEntry {
    uint32_t frameIndex = 0;
    std::string extension;
    std::string reason;
};

std::string ClassifyCommittedFrameDamage(const CommittedFrameRecord& frame) {
    if (!LooksLikeJsonObject(frame.metadataJson)) {
        return "metadata-not-json-object";
    }
    try {
        ValidateCommittedFrameRecord(frame);
    } catch (const fs::filesystem_error&) {
        throw;
    } catch (const std::runtime_error& error) {
        const std::string message = error.what();
        return message.find("file size does not match metadata") != std::string::npos ?
            "frame-size-mismatch" : "metadata-invalid";
    }
    return "";
}

std::vector<TailRecoveryPlanEntry> ReadTailRecoveryPlan(const fs::path& planPath) {
    std::istringstream input(ReadTextFile(planPath));
    std::string header;
    if (!std::getline(input, header) || header != "ok-record.tail-recovery.v1") {
        throw std::runtime_error("Invalid tail recovery plan: " + PathToUtf8(planPath));
    }

    std::vector<TailRecoveryPlanEntry> entries;
    std::string line;
    uint32_t previousIndex = 0;
    while (std::getline(input, line)) {
        std::istringstream fields(line);
        TailRecoveryPlanEntry entry;
        std::string extra;
        if (!(fields >> entry.frameIndex >> entry.extension >> entry.reason) ||
            (fields >> extra) || entry.frameIndex <= 1 ||
            (previousIndex != 0 && entry.frameIndex != previousIndex + 1) ||
            !IsSupportedFrameExtension(entry.extension) ||
            (entry.reason != "metadata-not-json-object" &&
                entry.reason != "metadata-invalid" &&
                entry.reason != "frame-size-mismatch")) {
            throw std::runtime_error("Invalid tail recovery plan entry: " + PathToUtf8(planPath));
        }
        entries.push_back(entry);
        previousIndex = entry.frameIndex;
    }
    if (entries.empty()) {
        throw std::runtime_error("Empty tail recovery plan: " + PathToUtf8(planPath));
    }
    return entries;
}

void MoveRecoveryFile(const fs::path& source, const fs::path& destination, bool required) {
    const bool sourceExists = fs::exists(source);
    const bool destinationExists = fs::exists(destination);
    if (sourceExists && destinationExists) {
        throw std::runtime_error("Tail recovery file exists in both locations: " + PathToUtf8(source));
    }
    if (!sourceExists) {
        if (required && !destinationExists) {
            throw std::runtime_error("Tail recovery file is missing: " + PathToUtf8(source));
        }
        return;
    }
    if (!fs::is_regular_file(source)) {
        throw std::runtime_error("Tail recovery source is not a regular file: " + PathToUtf8(source));
    }
    fs::create_directories(destination.parent_path());
    fs::rename(source, destination);
}

TailRecoveryResult FinishTailRecoveryPlan(const fs::path& framesDir, const fs::path& quarantineDir) {
    const std::vector<TailRecoveryPlanEntry> entries = ReadTailRecoveryPlan(quarantineDir / "plan.txt");
    const fs::path tempDir = framesDir.parent_path() / "temp";
    TailRecoveryResult result;
    result.quarantineDir = quarantineDir;
    for (const TailRecoveryPlanEntry& entry : entries) {
        const std::string frameName = FormatFrameName(entry.frameIndex);
        const std::string imageName = frameName + entry.extension;
        const std::string metadataName = frameName + kMetadataExtension;
        const fs::path originalImagePath = framesDir / imageName;
        const fs::path quarantinedImagePath = quarantineDir / "frames" / imageName;
        const fs::path originalMetadataPath = framesDir / metadataName;
        const fs::path quarantinedMetadataPath = quarantineDir / "frames" / metadataName;
        const fs::path imagePath = fs::exists(quarantinedImagePath) ? quarantinedImagePath : originalImagePath;
        const fs::path metadataPath = fs::exists(quarantinedMetadataPath) ? quarantinedMetadataPath : originalMetadataPath;
        const CommittedFrameRecord frame{
            entry.frameIndex, frameName, imagePath, metadataPath, ReadTextFile(metadataPath)};
        if (ClassifyCommittedFrameDamage(frame) != entry.reason) {
            throw std::runtime_error("Tail recovery plan no longer matches damaged frame: " + PathToUtf8(imagePath));
        }
        MoveRecoveryFile(framesDir / metadataName, quarantineDir / "frames" / metadataName, true);
        MoveRecoveryFile(framesDir / imageName, quarantineDir / "frames" / imageName, true);
        MoveRecoveryFile(framesDir / (imageName + ".tmp"), quarantineDir / "frames" / (imageName + ".tmp"), false);
        MoveRecoveryFile(framesDir / (metadataName + ".tmp"), quarantineDir / "frames" / (metadataName + ".tmp"), false);
        MoveRecoveryFile(tempDir / (imageName + ".tmp"), quarantineDir / "temp" / (imageName + ".tmp"), false);
        MoveRecoveryFile(tempDir / (metadataName + ".tmp"), quarantineDir / "temp" / (metadataName + ".tmp"), false);
        result.frames.push_back({entry.frameIndex,
            quarantineDir / "frames" / imageName,
            quarantineDir / "frames" / metadataName,
            entry.reason});
    }
    MoveRecoveryFile(tempDir / "manifest.json.tmp", quarantineDir / "temp" / "manifest.json.tmp", false);

    const fs::path completePath = quarantineDir / "complete.txt";
    if (!fs::exists(completePath)) {
        const fs::path tempCompletePath = quarantineDir / "complete.txt.tmp";
        {
            std::ofstream stream(tempCompletePath, std::ios::binary | std::ios::trunc);
            if (!stream || !(stream << "ok-record.tail-recovery.complete.v1\n")) {
                throw std::runtime_error("Unable to write tail recovery completion marker: " + PathToUtf8(tempCompletePath));
            }
        }
        fs::rename(tempCompletePath, completePath);
    }
    return result;
}

std::vector<TailCandidate> CollectTailCandidates(
    const fs::path& framesDir,
    const std::atomic_bool* cancelled) {
    std::vector<TailCandidate> candidates;
    for (const auto& directoryEntry : fs::directory_iterator(framesDir)) {
        CheckExportCancelled(cancelled);
        if (!directoryEntry.is_regular_file()) {
            continue;
        }
        uint32_t frameIndex = 0;
        if (!ParseFrameIndex(directoryEntry.path(), frameIndex)) {
            continue;
        }
        const std::string frameName = directoryEntry.path().stem().string();
        const fs::path metadataPath = framesDir / (frameName + kMetadataExtension);
        if (!fs::exists(metadataPath)) {
            continue;
        }
        // I/O failures are not evidence of corruption and must leave files in place.
        const std::string metadataJson = ReadTextFile(metadataPath);
        TailCandidate candidate{{frameIndex, frameName, directoryEntry.path(), metadataPath, metadataJson}, ""};
        candidate.damageReason = ClassifyCommittedFrameDamage(candidate.frame);
        candidates.push_back(candidate);
    }
    std::sort(candidates.begin(), candidates.end(), [](const TailCandidate& lhs, const TailCandidate& rhs) {
        return lhs.frame.frameIndex < rhs.frame.frameIndex;
    });
    return candidates;
}

}  // namespace

TailRecoveryResult RecoverDamagedCommittedTail(
    const fs::path& framesDir,
    const std::atomic_bool* cancelled) {
    CheckExportCancelled(cancelled);
    TailRecoveryResult result;
    ThrowIfClearInProgress(framesDir.parent_path());
    if (!fs::exists(framesDir)) {
        return result;
    }
    if (!fs::is_directory(framesDir)) {
        throw std::runtime_error("Frame directory is not a directory: " + PathToUtf8(framesDir));
    }

    const fs::path recoveryRoot = framesDir.parent_path() / "recovery";
    if (fs::exists(recoveryRoot)) {
        for (const auto& entry : fs::directory_iterator(recoveryRoot)) {
            // A committed recovery plan is finished before cancellation, so
            // the next scan sees a complete transition.
            if (entry.is_directory() && entry.path().filename().string().rfind("tail-", 0) == 0 &&
                fs::exists(entry.path() / "plan.txt") &&
                !fs::exists(entry.path() / "complete.txt")) {
                const TailRecoveryResult resumed = FinishTailRecoveryPlan(framesDir, entry.path());
                result.quarantineDir = resumed.quarantineDir;
                result.frames.insert(result.frames.end(), resumed.frames.begin(), resumed.frames.end());
            }
        }
    }

    CheckExportCancelled(cancelled);
    const std::vector<TailCandidate> candidates = CollectTailCandidates(framesDir, cancelled);
    if (candidates.empty()) {
        return result;
    }
    uint32_t expectedIndex = 1;
    bool damagedTail = false;
    for (const TailCandidate& candidate : candidates) {
        CheckExportCancelled(cancelled);
        if (candidate.frame.frameIndex != expectedIndex) {
            if (damagedTail) {
                throw std::runtime_error("Damaged tail is not contiguous: " + PathToUtf8(candidate.frame.framePath));
            }
            return result;
        }
        if (candidate.damageReason.empty() && damagedTail) {
            throw std::runtime_error("Damaged frame is followed by a valid frame: " + PathToUtf8(candidate.frame.framePath));
        }
        if (!candidate.damageReason.empty()) {
            if (expectedIndex == 1) {
                return result;
            }
            damagedTail = true;
        }
        if (expectedIndex == std::numeric_limits<uint32_t>::max()) {
            throw std::runtime_error("Frame index overflow during tail recovery");
        }
        ++expectedIndex;
    }
    if (!damagedTail) {
        return result;
    }

    // Once a quarantine plan starts, finish its resumable file transition.
    CheckExportCancelled(cancelled);
    fs::create_directories(recoveryRoot);
    fs::path quarantineDir;
    for (uint32_t number = 1; number < std::numeric_limits<uint32_t>::max(); ++number) {
        const fs::path candidateDir = recoveryRoot / ("tail-" + std::to_string(number));
        if (fs::create_directory(candidateDir)) {
            quarantineDir = candidateDir;
            break;
        }
    }
    if (quarantineDir.empty()) {
        throw std::runtime_error("No available tail recovery directory: " + PathToUtf8(recoveryRoot));
    }

    const fs::path tempPlanPath = quarantineDir / "plan.txt.tmp";
    {
        std::ofstream stream(tempPlanPath, std::ios::binary);
        if (!stream) {
            throw std::runtime_error("Unable to open tail recovery plan: " + PathToUtf8(tempPlanPath));
        }
        stream << "ok-record.tail-recovery.v1\n";
        for (const TailCandidate& candidate : candidates) {
            if (!candidate.damageReason.empty()) {
                stream << candidate.frame.frameIndex << " "
                    << NormalizeExtension(candidate.frame.framePath) << " "
                    << candidate.damageReason << "\n";
            }
        }
        if (!stream.good()) {
            throw std::runtime_error("Unable to write tail recovery plan: " + PathToUtf8(tempPlanPath));
        }
    }
    fs::rename(tempPlanPath, quarantineDir / "plan.txt");
    const TailRecoveryResult recovered = FinishTailRecoveryPlan(framesDir, quarantineDir);
    result.quarantineDir = recovered.quarantineDir;
    result.frames.insert(result.frames.end(), recovered.frames.begin(), recovered.frames.end());
    return result;
}

namespace {

fs::path CreateRecoveryDirectory(const fs::path& recoveryRoot, const std::string& prefix) {
    fs::create_directories(recoveryRoot);
    for (uint32_t number = 1; number < std::numeric_limits<uint32_t>::max(); ++number) {
        const fs::path candidate = recoveryRoot / (prefix + std::to_string(number));
        if (fs::create_directory(candidate)) {
            return candidate;
        }
    }
    throw std::runtime_error("No available recovery directory: " + PathToUtf8(recoveryRoot));
}

void MarkRecoveryComplete(const fs::path& quarantineDir) {
    const fs::path completePath = quarantineDir / "complete.txt";
    if (fs::exists(completePath)) {
        return;
    }
    const fs::path temporaryPath = quarantineDir / "complete.txt.tmp";
    {
        std::ofstream stream(temporaryPath, std::ios::binary | std::ios::trunc);
        if (!stream || !(stream << "ok-record.write-artifacts.complete.v1\n")) {
            throw std::runtime_error("Unable to write recovery completion marker: " + PathToUtf8(temporaryPath));
        }
    }
    fs::rename(temporaryPath, completePath);
}

bool IsExpectedWriteArtifactName(const std::string& filename, uint32_t frameIndex, char location) {
    const std::string frameName = FormatFrameName(frameIndex);
    if (location == 'T' && (filename == frameName + ".json.tmp" || filename == "manifest.json.tmp")) {
        return true;
    }
    if (location == 'F' && (filename == frameName + ".json" || filename == frameName + ".json.tmp")) {
        return true;
    }
    for (const char* extension : {kRawFrameExtension, kJpegFrameExtension, ".jpeg", kPngFrameExtension}) {
        const std::string imageName = frameName + extension;
        if ((location == 'F' && (filename == imageName || filename == imageName + ".tmp")) ||
            (location == 'T' && filename == imageName + ".tmp")) {
            return true;
        }
    }
    return false;
}

PreservedWriteArtifacts FinishWriteArtifactPlan(const fs::path& framesDir, const fs::path& quarantineDir) {
    std::istringstream input(ReadTextFile(quarantineDir / "plan.txt"));
    std::string header;
    uint32_t frameIndex = 0;
    if (!(input >> header >> frameIndex) || header != "ok-record.write-artifacts.v1" || frameIndex == 0) {
        throw std::runtime_error("Invalid interrupted-write recovery plan: " + PathToUtf8(quarantineDir));
    }
    PreservedWriteArtifacts result;
    result.quarantineDir = quarantineDir;
    std::vector<std::pair<char, std::string>> artifacts;
    std::string line;
    std::getline(input, line);
    if (line.find_first_not_of(" \t\r") != std::string::npos) {
        throw std::runtime_error("Invalid interrupted-write recovery plan header: " + PathToUtf8(quarantineDir));
    }
    while (std::getline(input, line)) {
        std::istringstream fields(line);
        char location = 0;
        std::string filename;
        std::string extra;
        if (!(fields >> location >> filename) || (fields >> extra) ||
            !IsExpectedWriteArtifactName(filename, frameIndex, location)) {
            throw std::runtime_error("Invalid interrupted-write artifact in recovery plan: " + PathToUtf8(quarantineDir));
        }
        artifacts.push_back({location, filename});
    }
    if (artifacts.empty()) {
        throw std::runtime_error("Empty interrupted-write recovery plan: " + PathToUtf8(quarantineDir));
    }
    const fs::path tempDir = framesDir.parent_path() / "temp";
    for (const auto& artifact : artifacts) {
        const char location = artifact.first;
        const std::string& filename = artifact.second;
        const fs::path sourceDir = location == 'F' ? framesDir : tempDir;
        const fs::path destination = quarantineDir / (location == 'F' ? "frames" : "temp") / filename;
        MoveRecoveryFile(sourceDir / filename, destination, true);
        result.paths.push_back(destination);
    }
    MarkRecoveryComplete(quarantineDir);
    return result;
}

}  // namespace

PreservedWriteArtifacts PreserveUncommittedWriteArtifacts(const fs::path& framesDir, uint32_t frameIndex) {
    ThrowIfClearInProgress(framesDir.parent_path());
    if (frameIndex == 0 || !fs::is_directory(framesDir)) {
        throw std::runtime_error("Invalid frame directory or index for write preparation");
    }
    const fs::path recoveryRoot = framesDir.parent_path() / "recovery";
    PreservedWriteArtifacts result;
    if (fs::exists(recoveryRoot)) {
        for (const auto& entry : fs::directory_iterator(recoveryRoot)) {
            if (entry.is_directory() && entry.path().filename().string().rfind("interrupted-", 0) == 0 &&
                fs::exists(entry.path() / "plan.txt") && !fs::exists(entry.path() / "complete.txt")) {
                const PreservedWriteArtifacts resumed = FinishWriteArtifactPlan(framesDir, entry.path());
                result.quarantineDir = resumed.quarantineDir;
                result.paths.insert(result.paths.end(), resumed.paths.begin(), resumed.paths.end());
            }
        }
    }

    const std::string frameName = FormatFrameName(frameIndex);
    const fs::path tempDir = framesDir.parent_path() / "temp";
    std::vector<std::pair<char, std::string>> artifacts;
    const fs::path metadataPath = framesDir / (frameName + ".json");
    if (fs::exists(metadataPath)) {
        artifacts.push_back({'F', frameName + ".json"});
    }
    if (fs::exists(framesDir / (frameName + ".json.tmp"))) {
        artifacts.push_back({'F', frameName + ".json.tmp"});
    }
    for (const char* extension : {kRawFrameExtension, kJpegFrameExtension, ".jpeg", kPngFrameExtension}) {
        const std::string imageName = frameName + extension;
        if (fs::exists(framesDir / imageName)) {
            if (fs::exists(metadataPath)) {
                throw std::runtime_error("Committed frame still occupies next write index: " + frameName);
            }
            artifacts.push_back({'F', imageName});
        }
        if (fs::exists(framesDir / (imageName + ".tmp"))) {
            artifacts.push_back({'F', imageName + ".tmp"});
        }
        if (fs::exists(tempDir / (imageName + ".tmp"))) {
            artifacts.push_back({'T', imageName + ".tmp"});
        }
    }
    if (fs::exists(tempDir / (frameName + ".json.tmp"))) {
        artifacts.push_back({'T', frameName + ".json.tmp"});
    }
    if (fs::exists(tempDir / "manifest.json.tmp")) {
        artifacts.push_back({'T', "manifest.json.tmp"});
    }
    if (artifacts.empty()) {
        return result;
    }

    const fs::path quarantineDir = CreateRecoveryDirectory(recoveryRoot, "interrupted-");
    const fs::path temporaryPlanPath = quarantineDir / "plan.txt.tmp";
    {
        std::ofstream stream(temporaryPlanPath, std::ios::binary);
        if (!stream) {
            throw std::runtime_error("Unable to open interrupted-write recovery plan: " + PathToUtf8(temporaryPlanPath));
        }
        stream << "ok-record.write-artifacts.v1 " << frameIndex << "\n";
        for (const auto& artifact : artifacts) {
            stream << artifact.first << " " << artifact.second << "\n";
        }
        if (!stream.good()) {
            throw std::runtime_error("Unable to write interrupted-write recovery plan: " + PathToUtf8(temporaryPlanPath));
        }
    }
    fs::rename(temporaryPlanPath, quarantineDir / "plan.txt");
    const PreservedWriteArtifacts recovered = FinishWriteArtifactPlan(framesDir, quarantineDir);
    result.quarantineDir = recovered.quarantineDir;
    result.paths.insert(result.paths.end(), recovered.paths.begin(), recovered.paths.end());
    return result;
}

void ClearRecordingTimeline(const fs::path& sessionRoot) {
    const fs::path recoveryRoot = sessionRoot / "recovery";
    const fs::path marker = recoveryRoot / "clear-in-progress.txt";
    fs::create_directories(recoveryRoot);
    if (!fs::exists(marker)) {
        const fs::path temporaryMarker = recoveryRoot / "clear-in-progress.txt.tmp";
        {
            std::ofstream stream(temporaryMarker, std::ios::binary | std::ios::trunc);
            if (!stream || !(stream << "ok-record.clear-in-progress.v1\n")) {
                throw std::runtime_error("Unable to write clear recording marker: " + PathToUtf8(temporaryMarker));
            }
        }
        fs::rename(temporaryMarker, marker);
    }

    const fs::path retiredRoot = recoveryRoot / "retired";
    std::vector<fs::path> unfinishedPlans;
    for (const auto& entry : fs::directory_iterator(recoveryRoot)) {
        if (!entry.is_directory()) continue;
        const std::string name = entry.path().filename().string();
        if (name.rfind("tail-", 0) != 0 && name.rfind("interrupted-", 0) != 0) continue;
        if (!fs::exists(entry.path() / "plan.txt") || fs::exists(entry.path() / "complete.txt")) continue;
        unfinishedPlans.push_back(entry.path());
    }
    for (const fs::path& planDirectory : unfinishedPlans) {
        const std::string name = planDirectory.filename().string();
        fs::create_directories(retiredRoot);
        fs::path destination;
        for (uint32_t number = 1; number < std::numeric_limits<uint32_t>::max(); ++number) {
            const fs::path candidate = retiredRoot / (name + "-clear-" + std::to_string(number));
            if (!fs::exists(candidate)) {
                destination = candidate;
                break;
            }
        }
        if (destination.empty()) {
            throw std::runtime_error("No available retired recovery directory: " + PathToUtf8(retiredRoot));
        }
        fs::rename(planDirectory, destination);
    }

    fs::remove_all(sessionRoot / "frames");
    fs::remove_all(sessionRoot / "temp");
    const fs::path manifestPath = sessionRoot / "manifest.json";
    if (fs::exists(manifestPath)) fs::remove(manifestPath);
    fs::create_directories(sessionRoot / "frames");
    fs::create_directories(sessionRoot / "temp");
    fs::create_directories(sessionRoot / "exports");
    fs::create_directories(sessionRoot / "logs");
    fs::remove(marker);
}

std::vector<CommittedFrameRecord> CollectCommittedFrames(
    const fs::path& framesDir,
    const std::atomic_bool* cancelled) {
    std::vector<CommittedFrameRecord> frames;
    if (!fs::exists(framesDir)) {
        return frames;
    }

    for (const auto& entry : fs::directory_iterator(framesDir)) {
        CheckExportCancelled(cancelled);
        if (!entry.is_regular_file()) {
            continue;
        }

        uint32_t frameIndex = 0;
        if (!ParseFrameIndex(entry.path(), frameIndex)) {
            continue;
        }

        const std::string frameName = entry.path().stem().string();
        const fs::path metadataPath = framesDir / (frameName + ".json");
        if (!fs::exists(metadataPath)) {
            continue;
        }

        std::string metadataJson = ReadTextFile(metadataPath);
        if (!LooksLikeJsonObject(metadataJson)) {
            throw std::runtime_error("Committed frame metadata is not a JSON object: " + PathToUtf8(metadataPath));
        }

        CommittedFrameRecord frame{frameIndex, frameName, entry.path(), metadataPath, metadataJson};
        ValidateCommittedFrameRecord(frame);
        frames.push_back(frame);
    }

    std::sort(frames.begin(), frames.end(), [](const CommittedFrameRecord& lhs, const CommittedFrameRecord& rhs) {
        return lhs.frameIndex < rhs.frameIndex;
    });
    for (size_t index = 1; index < frames.size(); ++index) {
        CheckExportCancelled(cancelled);
        if (frames[index - 1].frameIndex == frames[index].frameIndex) {
            throw std::runtime_error("Duplicate committed frame index: " + frames[index].frameName);
        }
    }
    return frames;
}

std::vector<fs::path> CollectOrphanFramePaths(const fs::path& framesDir) {
    std::vector<fs::path> orphanFramePaths;
    if (!fs::exists(framesDir)) {
        return orphanFramePaths;
    }

    for (const auto& entry : fs::directory_iterator(framesDir)) {
        if (!entry.is_regular_file()) {
            continue;
        }

        uint32_t frameIndex = 0;
        if (!ParseFrameIndex(entry.path(), frameIndex)) {
            continue;
        }

        const std::string frameName = entry.path().stem().string();
        const fs::path metadataPath = framesDir / (frameName + ".json");
        if (!fs::exists(metadataPath)) {
            orphanFramePaths.push_back(entry.path());
        }
    }

    std::sort(orphanFramePaths.begin(), orphanFramePaths.end());
    return orphanFramePaths;
}

std::string BuildManifestJsonFromCommittedFrames(
    const std::string& sessionId,
    const fs::path& sessionRoot,
    const fs::path& framesDir,
    const fs::path& manifestPath,
    const std::vector<CommittedFrameRecord>& frames) {
    if (frames.empty()) {
        throw std::runtime_error("Cannot rebuild manifest without committed frames: " + PathToUtf8(sessionRoot));
    }

    const FrameMetadata firstMetadata = ReadFrameMetadata(frames.front().metadataJson);
    const FrameMetadata lastMetadata = ReadFrameMetadata(frames.back().metadataJson);
    const FrameStorageSpec storageSpec = GetFrameStorageSpecFromMetadata(firstMetadata);

    for (const CommittedFrameRecord& frame : frames) {
        const FrameMetadata metadata = ReadFrameMetadata(frame.metadataJson);
        if (!metadata.sessionId.empty() && metadata.sessionId != sessionId) {
            throw std::runtime_error("Frame metadata sessionId does not match recording timeline: " + PathToUtf8(frame.metadataPath));
        }
    }

    const uint32_t lastFrameIndex = frames.back().frameIndex;
    const std::string lastFrameName = frames.back().frameName;

    std::ostringstream json;
    json << "{\n";
    json << "  \"schema\": \"ok-record.manifest.v1\",\n";
    json << "  \"sessionId\": \"" << JsonEscape(sessionId) << "\",\n";
    json << "  \"updatedAt\": \"" << JsonEscape(lastMetadata.capturedAt) << "\",\n";
    json << "  \"state\": \"Idle\",\n";
    json << "  \"sessionPath\": \"" << JsonEscape(PathToUtf8(sessionRoot)) << "\",\n";
    json << "  \"manifestPath\": \"" << JsonEscape(PathToUtf8(manifestPath)) << "\",\n";
    json << "  \"framesPath\": \"" << JsonEscape(PathToUtf8(framesDir)) << "\",\n";
    json << "  \"frameCount\": " << frames.size() << ",\n";
    json << "  \"lastFrameIndex\": " << lastFrameIndex << ",\n";
    json << "  \"lastFrameName\": \"" << JsonEscape(lastFrameName) << "\",\n";
    json << "  \"lastCaptureAt\": \"" << JsonEscape(lastMetadata.capturedAt) << "\",\n";
    json << "  \"metadataSidecarsAreAuthority\": true,\n";
    json << "  \"frameFormat\": {\n";
    json << "    \"storageFormat\": \"" << JsonEscape(storageSpec.storageFormat) << "\",\n";
    json << "    \"frameExtension\": \"" << JsonEscape(storageSpec.frameExtension) << "\",\n";
    json << "    \"frameQualityPreset\": \"" << JsonEscape(firstMetadata.frameQualityPreset) << "\",\n";
    json << "    \"jpegQuality\": " << firstMetadata.jpegQuality << ",\n";
    json << "    \"metadataExtension\": \"" << kMetadataExtension << "\",\n";
    json << "    \"pixelFormat\": \"" << JsonEscape(firstMetadata.pixelFormat) << "\",\n";
    json << "    \"colorSpace\": \"" << JsonEscape(firstMetadata.colorSpace) << "\",\n";
    json << "    \"colorProfile\": \"" << JsonEscape(firstMetadata.colorProfile) << "\",\n";
    json << "    \"components\": " << firstMetadata.components << ",\n";
    json << "    \"componentSize\": " << firstMetadata.componentSize << "\n";
    json << "  },\n";
    json << "  \"frames\": [\n";

    for (size_t index = 0; index < frames.size(); ++index) {
        const CommittedFrameRecord& frame = frames[index];
        json << "    {\n";
        json << "      \"frameIndex\": " << frame.frameIndex << ",\n";
        json << "      \"frameName\": \"" << JsonEscape(frame.frameName) << "\",\n";
        json << "      \"framePath\": \"" << JsonEscape(PathToUtf8(frame.framePath)) << "\",\n";
        json << "      \"metadataPath\": \"" << JsonEscape(PathToUtf8(frame.metadataPath)) << "\",\n";
        json << "      \"metadata\": " << frame.metadataJson << "\n";
        json << "    }";
        if (index + 1 < frames.size()) {
            json << ",";
        }
        json << "\n";
    }

    json << "  ]\n";
    json << "}\n";
    return json.str();
}

void RebuildManifestFromCommittedFrames(
    const fs::path& sessionRoot,
    const std::vector<CommittedFrameRecord>& frames) {
    if (frames.empty()) {
        return;
    }

    const std::string sessionId = kRecordingTimelineId;
    const fs::path framesDir = sessionRoot / "frames";
    const fs::path manifestPath = sessionRoot / "manifest.json";
    const fs::path tempDir = sessionRoot / "temp";
    const fs::path tempManifestPath = tempDir / "manifest.json.rebuild.tmp";
    fs::create_directories(tempDir);

    if (fs::exists(tempManifestPath)) {
        fs::remove(tempManifestPath);
    }

    const std::string manifestJson = BuildManifestJsonFromCommittedFrames(
        sessionId,
        sessionRoot,
        framesDir,
        manifestPath,
        frames);

    {
        std::ofstream stream(tempManifestPath, std::ios::binary);
        if (!stream) {
            throw std::runtime_error("Unable to open temp manifest for rebuild: " + PathToUtf8(tempManifestPath));
        }
        stream.write(manifestJson.data(), static_cast<std::streamsize>(manifestJson.size()));
        if (!stream.good()) {
            throw std::runtime_error("Unable to write rebuilt manifest: " + PathToUtf8(tempManifestPath));
        }
    }

    if (fs::exists(manifestPath)) {
        fs::remove(manifestPath);
    }
    fs::rename(tempManifestPath, manifestPath);
}

uint32_t FindFirstMissingCommittedFrameIndex(const std::vector<CommittedFrameRecord>& frames) {
    if (frames.empty()) {
        return 0;
    }

    uint32_t expectedFrameIndex = 1;
    for (const CommittedFrameRecord& frame : frames) {
        if (frame.frameIndex != expectedFrameIndex) {
            return expectedFrameIndex;
        }
        if (expectedFrameIndex != std::numeric_limits<uint32_t>::max()) {
            ++expectedFrameIndex;
        }
    }
    return 0;
}

RecordingSessionScanResult SummarizeRecordingSession(
    const fs::path& sessionRoot,
    const std::vector<CommittedFrameRecord>& frames,
    const std::vector<fs::path>& orphanFramePaths) {
    if (frames.empty() || frames.size() > std::numeric_limits<uint32_t>::max()) {
        throw std::runtime_error("Recording timeline has invalid frame count: " + PathToUtf8(sessionRoot));
    }

    const CommittedFrameRecord& firstFrame = frames.front();
    const CommittedFrameRecord& lastFrame = frames.back();
    const FrameMetadata firstMetadata = ReadFrameMetadata(firstFrame.metadataJson);
    bool exportFrameMetadataConsistent = true;
    std::string inconsistentFrameName;
    fs::path inconsistentMetadataPath;
    for (const CommittedFrameRecord& frame : frames) {
        const FrameMetadata metadata = ReadFrameMetadata(frame.metadataJson);
        if (!IsTimelineFrameFormatCompatible(firstMetadata, metadata) ||
            NormalizeExtension(frame.framePath) != metadata.frameExtension) {
            exportFrameMetadataConsistent = false;
            inconsistentFrameName = frame.frameName;
            inconsistentMetadataPath = frame.metadataPath;
            break;
        }
    }
    const AspectRatioSummary aspectRatioSummary = AnalyzeAspectRatios(frames);
    const bool aspectRatioConsistent = aspectRatioSummary.groups.size() <= 1;
    const uint32_t firstMissingFrameIndex = FindFirstMissingCommittedFrameIndex(frames);
    const bool contiguousFrames = firstMissingFrameIndex == 0;
    const bool exportable = contiguousFrames && exportFrameMetadataConsistent;
    std::string exportBlockReason;
    if (!contiguousFrames) {
        exportBlockReason = "Frame sequence is not contiguous at expected frame index: " + std::to_string(firstMissingFrameIndex);
    } else if (!exportFrameMetadataConsistent) {
        exportBlockReason = "Export frame metadata is inconsistent at: " + inconsistentFrameName;
    }

    return {
        kRecordingTimelineId,
        sessionRoot,
        sessionRoot / "frames",
        sessionRoot / "manifest.json",
        static_cast<uint32_t>(frames.size()),
        lastFrame.frameIndex,
        lastFrame.frameName,
        lastFrame.framePath,
        lastFrame.metadataPath,
        firstFrame.metadataJson,
        lastFrame.metadataJson,
        exportFrameMetadataConsistent,
        aspectRatioConsistent,
        BuildAspectRatioGroupsJson(aspectRatioSummary),
        aspectRatioSummary.majorityKey,
        aspectRatioSummary.majorityFrameCount,
        inconsistentFrameName,
        inconsistentMetadataPath,
        contiguousFrames,
        exportable,
        firstMissingFrameIndex,
        static_cast<uint32_t>(orphanFramePaths.size()),
        orphanFramePaths.empty() ? fs::path() : orphanFramePaths.front(),
        exportBlockReason,
    };
}

RecordingSessionScanSummary ScanRecordingSessions(const fs::path& recordingsRoot) {
    RecordingSessionScanSummary summary;
    if (!fs::exists(recordingsRoot)) {
        return summary;
    }
    if (!fs::is_directory(recordingsRoot)) {
        throw std::runtime_error("Recordings root is not a directory: " + PathToUtf8(recordingsRoot));
    }

    const fs::path sessionRoot = recordingsRoot;
    const fs::path framesDir = sessionRoot / "frames";
    const std::string sessionId = kRecordingTimelineId;
    auto recordInvalidSession = [&summary, &sessionId, &sessionRoot, &framesDir](const std::string& error) {
        summary.invalidSessions.push_back({sessionId, sessionRoot, framesDir, error});
    };

    try {
        summary.tailRecovery = RecoverDamagedCommittedTail(framesDir);
        const std::vector<CommittedFrameRecord> frames = CollectCommittedFrames(framesDir);
        const std::vector<fs::path> orphanFramePaths = CollectOrphanFramePaths(framesDir);
        if (frames.empty()) {
            return summary;
        }
        RecordingSessionScanResult session = SummarizeRecordingSession(sessionRoot, frames, orphanFramePaths);
        RebuildManifestFromCommittedFrames(sessionRoot, frames);
        summary.sessions.push_back(std::move(session));
    } catch (const std::exception& exception) {
        recordInvalidSession(exception.what());
    }
    return summary;
}

FrameMetadata ReadFrameMetadata(const std::string& metadataJson) {
    if (!LooksLikeJsonObject(metadataJson)) {
        throw std::runtime_error("Frame metadata is not a JSON object");
    }

    const JsonObjectFields fields = JsonParser(metadataJson).ParseDocumentObject();
    if (RequiredJsonString(fields, "schema") != "ok-record.frame.v1") {
        throw std::runtime_error("Frame metadata schema is not ok-record.frame.v1");
    }

    FrameMetadata metadata;
    metadata.frameIndex = RequiredJsonUInt32(fields, "frameIndex");
    metadata.width = RequiredJsonUInt32(fields, "width");
    metadata.height = RequiredJsonUInt32(fields, "height");
    metadata.components = RequiredJsonUInt32(fields, "components");
    metadata.componentSize = RequiredJsonUInt32(fields, "componentSize");
    metadata.byteLength = RequiredJsonUnsigned(fields, "byteLength");
    metadata.pixelFormat = RequiredJsonString(fields, "pixelFormat");
    metadata.sessionId = RequiredJsonString(fields, "sessionId");
    metadata.capturedAt = RequiredJsonString(fields, "capturedAt");
    if (metadata.sessionId != kRecordingTimelineId || metadata.capturedAt.empty()) {
        throw std::runtime_error("Frame metadata sessionId or capturedAt is invalid");
    }
    metadata.colorSpace = OptionalJsonString(fields, "colorSpace");
    metadata.colorProfile = OptionalJsonString(fields, "colorProfile");
    metadata.frameStorageFormat = RequiredJsonString(fields, "frameStorageFormat");
    metadata.frameExtension = RequiredJsonString(fields, "frameExtension");
    FrameStorageSpec storageSpec = NormalizeFrameStorageSpec({metadata.frameStorageFormat, metadata.frameExtension});
    metadata.frameStorageFormat = storageSpec.storageFormat;
    metadata.frameExtension = storageSpec.frameExtension;
    metadata.encodedByteLength = RequiredJsonUnsigned(fields, "encodedByteLength");
    metadata.frameQualityPreset = RequiredJsonString(fields, "frameQualityPreset");
    const uint64_t jpegQuality = RequiredJsonUnsigned(fields, "jpegQuality");
    if (jpegQuality > 100) {
        throw std::runtime_error("Frame metadata jpegQuality is out of range");
    }
    metadata.jpegQuality = static_cast<uint32_t>(jpegQuality);
    return metadata;
}

bool IsRecordingManifestJson(const std::string& manifestJson) {
    try {
        const JsonObjectFields fields = JsonParser(manifestJson).ParseDocumentObject();
        const auto schema = fields.find("schema");
        const auto sessionId = fields.find("sessionId");
        return schema != fields.end() && schema->second.kind == JsonValueKind::string &&
            schema->second.text == "ok-record.manifest.v1" &&
            sessionId != fields.end() && sessionId->second.kind == JsonValueKind::string &&
            sessionId->second.text == kRecordingTimelineId;
    } catch (const std::runtime_error&) {
        return false;
    }
}

FrameStorageSpec GetFrameStorageSpecFromMetadata(const FrameMetadata& metadata) {
    return NormalizeFrameStorageSpec({metadata.frameStorageFormat, metadata.frameExtension});
}

bool IsEightBitRgbSourceFormat(const std::string& pixelFormat, uint32_t components, uint32_t componentSize) {
    return componentSize == 8 &&
        ((pixelFormat == "RGB" && components == 3) || (pixelFormat == "RGBA" && components == 4));
}

bool IsEightBitRgbSourceMetadata(const FrameMetadata& metadata) {
    return IsEightBitRgbSourceFormat(metadata.pixelFormat, metadata.components, metadata.componentSize);
}

bool IsTimelineFrameFormatCompatible(const FrameMetadata& firstMetadata, const FrameMetadata& metadata) {
    if (metadata.frameStorageFormat != firstMetadata.frameStorageFormat ||
        metadata.frameQualityPreset != firstMetadata.frameQualityPreset ||
        metadata.jpegQuality != firstMetadata.jpegQuality ||
        metadata.frameExtension != firstMetadata.frameExtension) {
        return false;
    }
    if (metadata.components == firstMetadata.components &&
        metadata.componentSize == firstMetadata.componentSize &&
        metadata.pixelFormat == firstMetadata.pixelFormat) {
        return true;
    }

    const FrameStorageSpec storageSpec = GetFrameStorageSpecFromMetadata(firstMetadata);
    return (IsJpegFrameStorage(storageSpec) || IsPngFrameStorage(storageSpec)) &&
        IsEightBitRgbSourceMetadata(firstMetadata) &&
        IsEightBitRgbSourceMetadata(metadata);
}

uint64_t ExpectedFrameByteLength(const FrameMetadata& metadata) {
    if (metadata.width == 0 || metadata.height == 0 || metadata.components == 0 || metadata.componentSize == 0) {
        throw std::runtime_error("Frame metadata contains empty dimensions or component fields");
    }
    if (metadata.componentSize % 8 != 0) {
        throw std::runtime_error("Frame metadata componentSize is not byte aligned");
    }

    const uint64_t bytesPerPixel = static_cast<uint64_t>(metadata.components) * (metadata.componentSize / 8);
    return static_cast<uint64_t>(metadata.width) * metadata.height * bytesPerPixel;
}

}  // namespace ok_record
