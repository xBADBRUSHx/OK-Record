#pragma once

#include <algorithm>
#include <cstdint>
#include <numeric>
#include <sstream>
#include <string>
#include <vector>

namespace ok_record {

inline std::string BuildAspectRatioKey(uint32_t width, uint32_t height) {
    if (!width || !height) return "0:0";
    const uint32_t divisor = std::gcd(width, height);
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

    void Add(uint32_t width, uint32_t height) {
        const std::string key = BuildAspectRatioKey(width, height);
        for (auto& group : groups) {
            if (group.key != key) continue;
            ++group.frameCount;
            group.maxWidth = std::max(group.maxWidth, width);
            group.maxHeight = std::max(group.maxHeight, height);
            return;
        }
        groups.push_back({key, 1, width, height});
    }

    void Finish() {
        if (groups.empty()) return;
        // Stable display order and padding canvas. Ties still require an
        // explicit choice before excluding any frames from the video.
        std::sort(groups.begin(), groups.end(), [](const auto& lhs, const auto& rhs) {
            if (lhs.frameCount != rhs.frameCount) return lhs.frameCount > rhs.frameCount;
            return lhs.key < rhs.key;
        });
        majorityKey = groups.front().key;
        majorityFrameCount = groups.front().frameCount;
    }
};

inline std::string BuildAspectRatioGroupsJson(const AspectRatioSummary& summary) {
    std::ostringstream json;
    json << "[";
    for (size_t index = 0; index < summary.groups.size(); ++index) {
        const auto& group = summary.groups[index];
        if (index != 0) json << ",";
        // Keys contain only two unsigned integers separated by a colon.
        json << "{\"ratio\":\"" << group.key << "\","
             << "\"frameCount\":" << group.frameCount << ","
             << "\"maxWidth\":" << group.maxWidth << ","
             << "\"maxHeight\":" << group.maxHeight << "}";
    }
    json << "]";
    return json.str();
}

}  // namespace ok_record
