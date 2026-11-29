#pragma once

#include "storage_recovery.h"

#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>

namespace ok_record {

void CheckWicResult(HRESULT result, const char* message);

class WicApartment final {
public:
    WicApartment();
    ~WicApartment();
    WicApartment(const WicApartment&) = delete;
    WicApartment& operator=(const WicApartment&) = delete;

private:
    bool initialized_ = false;
};

// The caller owns publication and cleanup of the destination.
void WriteWicFramePixels(const fs::path& path, const void* pixels, size_t byteLength, const FrameMetadata& metadata,
    const FrameStorageSpec& storage, const fs::path& sourceDocumentPath);

}  // namespace ok_record
