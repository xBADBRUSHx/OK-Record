#pragma once

#include <atomic>
#include <stdexcept>

namespace ok_record {

inline void CheckExportCancelled(const std::atomic_bool* cancelled) {
    if (cancelled && cancelled->load()) {
        throw std::runtime_error("Export cancelled");
    }
}

}  // namespace ok_record
