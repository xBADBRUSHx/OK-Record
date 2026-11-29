#include "export_runner.h"

#include <atomic>
#include <cassert>
#include <chrono>
#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <stdexcept>
#include <string>
#include <thread>
#include <vector>

namespace fs = std::filesystem;

namespace {

using namespace std::chrono_literals;

void WriteText(const fs::path& path, const std::string& text) {
    std::ofstream stream(path, std::ios::binary);
    stream << text;
    if (!stream) throw std::runtime_error("Unable to write export fixture");
}

void SetFakeMode(const char* mode) {
#ifdef _WIN32
    if (_putenv_s("OK_RECORD_FAKE_FFMPEG_MODE", mode) != 0) throw std::runtime_error("Unable to set fake FFmpeg mode");
#else
    if (setenv("OK_RECORD_FAKE_FFMPEG_MODE", mode, 1) != 0) throw std::runtime_error("Unable to set fake FFmpeg mode");
#endif
}

void PrependFfmpegPath(const fs::path& directory) {
#ifdef _WIN32
    const wchar_t* oldPath = _wgetenv(L"PATH");
    const std::wstring nextPath = directory.wstring() + L";" + (oldPath ? oldPath : L"");
    if (_wputenv_s(L"PATH", nextPath.c_str()) != 0) throw std::runtime_error("Unable to set fake FFmpeg PATH");
#else
    const char* oldPath = std::getenv("PATH");
    const std::string nextPath = directory.string() + ":" + (oldPath ? oldPath : "");
    if (setenv("PATH", nextPath.c_str(), 1) != 0) throw std::runtime_error("Unable to set fake FFmpeg PATH");
#endif
}

ok_record::ExportFrameSet BuildFixture(const fs::path& root) {
    using namespace ok_record;
    ExportFrameSet frameSet;
    frameSet.sessionRoot = root;
    frameSet.framesDir = root / "frames";
    frameSet.tempDir = root / "temp";
    frameSet.exportsDir = root / "exports";
    frameSet.logsDir = root / "logs";
    for (const fs::path& directory : {frameSet.framesDir, frameSet.tempDir, frameSet.exportsDir, frameSet.logsDir}) {
        fs::create_directories(directory);
    }
    frameSet.metadata.width = 2;
    frameSet.metadata.height = 2;
    frameSet.metadata.pixelFormat = "RGBA";
    frameSet.metadata.components = 4;
    frameSet.metadata.componentSize = 8;
    for (uint32_t index = 1; index <= 3; ++index) {
        const std::string name = FormatFrameName(index);
        const fs::path framePath = frameSet.framesDir / (name + ".rgba");
        WriteText(framePath, std::string(16, static_cast<char>(index)));
        frameSet.frames.push_back({index, name, framePath, {}, frameSet.metadata});
    }
    frameSet.storageSpec = {kFrameStorageRawRgba, kRawFrameExtension};
    frameSet.outputWidth = 2;
    frameSet.outputHeight = 2;
    return frameSet;
}

ok_record::NativeFfmpegExportRequest Request(const char* suffix) {
    ok_record::NativeFfmpegExportRequest request;
    request.targetDurationSeconds = 1.0;
    request.outputFps = 2;
    request.exportIdSuffix = suffix;
    return request;
}

void AssertOwnTempRemoved(const ok_record::ExportFrameSet& frameSet) {
    assert(fs::is_empty(frameSet.tempDir));
}

}  // namespace

int main(int argc, char* argv[]) {
    if (argc != 2) {
        std::cerr << "Expected fake FFmpeg directory\n";
        return 2;
    }
    const fs::path root = fs::temp_directory_path() /
        ("ok-record-export-cancel-" + std::to_string(std::chrono::steady_clock::now().time_since_epoch().count()));
    try {
        PrependFfmpegPath(argv[1]);
        const ok_record::ExportFrameSet frameSet = BuildFixture(root);
        WriteText(frameSet.exportsDir / "prior.mp4", "previous successful export");

        SetFakeMode("hold");
        std::atomic_bool cancelled{false};
        std::atomic_bool sawLiveEncoding{false};
        std::string cancellationError;
        const auto startedAt = std::chrono::steady_clock::now();
        std::thread worker([&] {
            try {
                (void)ok_record::RunNativeFfmpegExport(frameSet, Request("cancel"), &cancelled,
                    [&](const ok_record::ExportProgress& progress) {
                        if (progress.phase == ok_record::ExportPhase::Encoding && progress.encoding.parsed) {
                            sawLiveEncoding = true;
                        }
                    });
            } catch (const std::exception& exception) {
                cancellationError = exception.what();
            }
        });
        const auto deadline = std::chrono::steady_clock::now() + 5s;
        while (!sawLiveEncoding && std::chrono::steady_clock::now() < deadline) {
            std::this_thread::sleep_for(10ms);
        }
        cancelled = true;
        worker.join();
        assert(sawLiveEncoding);
        assert(cancellationError == "Export cancelled");
        assert(std::chrono::steady_clock::now() - startedAt < 5s);
        AssertOwnTempRemoved(frameSet);
        assert(fs::exists(frameSet.exportsDir / "prior.mp4"));
        for (const auto& frame : frameSet.frames) assert(fs::exists(frame.framePath));

        SetFakeMode("fail");
        bool failedWithLog = false;
        try {
            (void)ok_record::RunNativeFfmpegExport(frameSet, Request("failure"));
        } catch (const std::runtime_error& exception) {
            failedWithLog = std::string(exception.what()).find("FFmpeg export failed with exit code 7. Log:") != std::string::npos;
        }
        assert(failedWithLog);
        AssertOwnTempRemoved(frameSet);

        SetFakeMode("finish");
        cancelled = false;
        bool sawFinishing = false;
        const auto result = ok_record::RunNativeFfmpegExport(frameSet, Request("success"), &cancelled,
            [&](const ok_record::ExportProgress& progress) {
                if (progress.phase == ok_record::ExportPhase::Finishing) sawFinishing = true;
            });
        assert(sawFinishing);
        assert(fs::exists(result.outputPath));
        assert(result.progress.status == "end");
        cancelled = true;
        assert(fs::exists(result.outputPath));
        assert(fs::exists(frameSet.exportsDir / "prior.mp4"));
        AssertOwnTempRemoved(frameSet);

        fs::remove_all(root);
        std::cout << "native export cancel tests passed\n";
        return 0;
    } catch (const std::exception& exception) {
        std::cerr << "native export cancel test failed: " << exception.what() << "\n";
        std::cerr << "temporary test root preserved: " << root << "\n";
        return 1;
    }
}
