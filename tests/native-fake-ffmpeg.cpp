#include <chrono>
#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <string>
#include <thread>

int main(int argc, char* argv[]) {
    namespace fs = std::filesystem;
    fs::path progressPath;
    for (int index = 1; index + 1 < argc; ++index) {
        if (std::string(argv[index]) == "-progress") {
            progressPath = argv[index + 1];
            break;
        }
    }
    if (progressPath.empty() || argc < 2) {
        return 4;
    }
    const fs::path outputPath = argv[argc - 1];
    const std::string mode = std::getenv("OK_RECORD_FAKE_FFMPEG_MODE") ?
        std::getenv("OK_RECORD_FAKE_FFMPEG_MODE") : "";
    {
        std::ofstream output(outputPath, std::ios::binary);
        output << "partial export";
        if (!output) return 5;
    }
    {
        std::ofstream progress(progressPath, std::ios::binary);
        progress << "frame=1\nout_time=00:00:00.500000\nprogress=continue\n";
        if (!progress) return 6;
    }
    if (mode == "hold") {
        for (;;) std::this_thread::sleep_for(std::chrono::seconds(1));
    }
    if (mode == "fail") {
        std::cerr << "deliberate fake FFmpeg failure\n";
        return 7;
    }
    {
        std::ofstream progress(progressPath, std::ios::binary | std::ios::app);
        progress << "frame=2\nout_time=00:00:01.000000\nprogress=end\n";
    }
    return 0;
}
