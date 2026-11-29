#include "export_runner.h"
#include "export_color_frames.h"

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstring>
#include <ctime>
#include <exception>
#include <functional>
#include <fstream>
#include <iomanip>
#include <limits>
#include <sstream>
#include <stdexcept>
#include <thread>

#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#endif

#ifdef __APPLE__
#include <cerrno>
#include <cstdlib>
#include <fcntl.h>
#include <spawn.h>
#include <signal.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <unistd.h>

extern char** environ;
#endif

namespace ok_record {

namespace {

#ifdef _WIN32
using ProcessArgument = std::wstring;
#else
using ProcessArgument = std::string;
#endif

std::string FormatUtcTimestampForFilename() {
    const auto now = std::chrono::system_clock::now();
    const std::time_t nowTime = std::chrono::system_clock::to_time_t(now);
    std::tm utcTime = {};
#ifdef _WIN32
    gmtime_s(&utcTime, &nowTime);
#else
    gmtime_r(&utcTime, &nowTime);
#endif

    std::ostringstream timestamp;
    timestamp << std::put_time(&utcTime, "%Y%m%d%H%M%S");
    return timestamp.str();
}

ProcessArgument ImageSequencePattern(const fs::path& directory, const std::string& extension) {
    ProcessArgument pattern;
    for (const auto ch : directory.native()) {
        if (ch == '%') pattern += ch;
        pattern += ch;
    }
    pattern += fs::path::preferred_separator;
    return pattern + fs::path("frame_%06d" + extension).native();
}

uint32_t CalculateMaxExportedFrameCount(double targetDurationSeconds, uint32_t outputFps) {
    if (!std::isfinite(targetDurationSeconds) || targetDurationSeconds <= 0.0) {
        throw std::runtime_error("Export targetDurationSeconds must be greater than zero");
    }
    if (outputFps == 0) {
        throw std::runtime_error("Export outputFps must be greater than zero");
    }

    const double rawFrameCount = std::floor((targetDurationSeconds * static_cast<double>(outputFps)) + 0.0000001);
    if (rawFrameCount < 1.0) {
        return 1;
    }
    if (rawFrameCount > static_cast<double>(std::numeric_limits<uint32_t>::max())) {
        throw std::runtime_error("Export target frame count is too large");
    }
    return static_cast<uint32_t>(rawFrameCount);
}

std::vector<const ExportFrame*> SelectRepresentativeFrames(
    const std::vector<ExportFrame>& frames,
    uint32_t maxFrameCount) {
    if (frames.empty()) {
        return {};
    }
    if (maxFrameCount == 0) {
        throw std::runtime_error("Export representative frame count must be greater than zero");
    }
    std::vector<const ExportFrame*> selectedFrames;
    if (frames.size() <= maxFrameCount) {
        selectedFrames.reserve(frames.size());
        for (const auto& frame : frames) selectedFrames.push_back(&frame);
        return selectedFrames;
    }
    if (maxFrameCount == 1) {
        return {&frames.back()};
    }

    selectedFrames.reserve(maxFrameCount);
    const double sourceLastIndex = static_cast<double>(frames.size() - 1);
    const double selectedLastIndex = static_cast<double>(maxFrameCount - 1);
    size_t previousSourceIndex = 0;
    for (uint32_t selectedIndex = 0; selectedIndex < maxFrameCount; ++selectedIndex) {
        size_t sourceIndex = static_cast<size_t>(std::llround((static_cast<double>(selectedIndex) * sourceLastIndex) / selectedLastIndex));
        if (!selectedFrames.empty() && sourceIndex <= previousSourceIndex) {
            sourceIndex = previousSourceIndex + 1;
        }
        if (sourceIndex >= frames.size()) {
            sourceIndex = frames.size() - 1;
        }
        selectedFrames.push_back(&frames[sourceIndex]);
        previousSourceIndex = sourceIndex;
    }
    selectedFrames.front() = &frames.front();
    selectedFrames.back() = &frames.back();
    return selectedFrames;
}

#ifdef _WIN32
std::wstring WidenAscii(const std::string& value) {
    return std::wstring(value.begin(), value.end());
}

ProcessArgument MakeProcessArgument(const char* value) {
    return WidenAscii(std::string(value));
}

ProcessArgument MakeProcessArgument(const std::string& value) {
    return WidenAscii(value);
}

ProcessArgument MakeProcessArgument(const fs::path& value) {
    return value.wstring();
}

fs::path GetCurrentModulePath() {
    HMODULE module = nullptr;
    const DWORD flags = GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT;
    if (!GetModuleHandleExW(flags, reinterpret_cast<LPCWSTR>(&GetCurrentModulePath), &module) || module == nullptr) {
        return {};
    }

    std::vector<wchar_t> buffer(MAX_PATH);
    while (true) {
        const DWORD length = GetModuleFileNameW(module, buffer.data(), static_cast<DWORD>(buffer.size()));
        if (length == 0) {
            return {};
        }
        if (length < buffer.size() - 1) {
            return fs::path(std::wstring(buffer.data(), length));
        }
        buffer.resize(buffer.size() * 2);
    }
}

std::wstring QuoteWindowsArgument(const std::wstring& value) {
    std::wstring result = L"\"";
    size_t backslashCount = 0;
    for (wchar_t ch : value) {
        if (ch == L'\\') {
            ++backslashCount;
            continue;
        }
        if (ch == L'"') {
            result.append(backslashCount * 2 + 1, L'\\');
            result.push_back(ch);
            backslashCount = 0;
            continue;
        }

        result.append(backslashCount, L'\\');
        backslashCount = 0;
        result.push_back(ch);
    }
    result.append(backslashCount * 2, L'\\');
    result.push_back(L'"');
    return result;
}

std::wstring JoinWindowsCommandLine(const std::vector<std::wstring>& arguments) {
    std::wstring commandLine;
    for (size_t index = 0; index < arguments.size(); ++index) {
        if (index > 0) {
            commandLine.push_back(L' ');
        }
        commandLine += QuoteWindowsArgument(arguments[index]);
    }
    return commandLine;
}
#else
ProcessArgument MakeProcessArgument(const char* value) {
    return std::string(value);
}

ProcessArgument MakeProcessArgument(const std::string& value) {
    return value;
}

ProcessArgument MakeProcessArgument(const fs::path& value) {
    return PathToUtf8(value);
}
#endif

uint32_t RunProcessToLog(
    const fs::path& executablePath,
    const std::vector<ProcessArgument>& arguments,
    const fs::path& logPath,
    const std::atomic_bool* cancelled,
    const std::function<void()>& pollProgress) {
#ifdef _WIN32
    SECURITY_ATTRIBUTES securityAttributes = {};
    securityAttributes.nLength = sizeof(securityAttributes);
    securityAttributes.bInheritHandle = TRUE;

    HANDLE logHandle = CreateFileW(
        logPath.wstring().c_str(),
        GENERIC_WRITE,
        FILE_SHARE_READ,
        &securityAttributes,
        CREATE_NEW,
        FILE_ATTRIBUTE_NORMAL,
        nullptr);
    if (logHandle == INVALID_HANDLE_VALUE) {
        throw std::runtime_error("Unable to create export log: " + PathToUtf8(logPath));
    }

    STARTUPINFOW startupInfo = {};
    startupInfo.cb = sizeof(startupInfo);
    startupInfo.dwFlags = STARTF_USESTDHANDLES;
    startupInfo.hStdOutput = logHandle;
    startupInfo.hStdError = logHandle;
    startupInfo.hStdInput = nullptr;

    PROCESS_INFORMATION processInfo = {};
    std::wstring commandLine = JoinWindowsCommandLine(arguments);
    BOOL started = CreateProcessW(
        executablePath.wstring().c_str(),
        commandLine.data(),
        nullptr,
        nullptr,
        TRUE,
        CREATE_NO_WINDOW,
        nullptr,
        nullptr,
        &startupInfo,
        &processInfo);

    if (!started) {
        CloseHandle(logHandle);
        throw std::runtime_error("Unable to start FFmpeg process");
    }

    CloseHandle(processInfo.hThread);
    DWORD waitResult = WAIT_TIMEOUT;
    std::exception_ptr progressError;
    while ((waitResult = WaitForSingleObject(processInfo.hProcess, 50)) == WAIT_TIMEOUT) {
        try {
            pollProgress();
        } catch (...) {
            progressError = std::current_exception();
        }
        if ((cancelled && cancelled->load()) || progressError) {
            if (!TerminateProcess(processInfo.hProcess, ERROR_CANCELLED) &&
                WaitForSingleObject(processInfo.hProcess, 0) != WAIT_OBJECT_0) {
                CloseHandle(processInfo.hProcess);
                CloseHandle(logHandle);
                throw std::runtime_error("Unable to stop FFmpeg process");
            }
            waitResult = WaitForSingleObject(processInfo.hProcess, INFINITE);
            break;
        }
    }
    if (waitResult != WAIT_OBJECT_0) {
        TerminateProcess(processInfo.hProcess, ERROR_CANCELLED);
        WaitForSingleObject(processInfo.hProcess, INFINITE);
        CloseHandle(processInfo.hProcess);
        CloseHandle(logHandle);
        throw std::runtime_error("Unable to wait for FFmpeg process");
    }

    DWORD exitCode = 0;
    if (!GetExitCodeProcess(processInfo.hProcess, &exitCode)) {
        CloseHandle(processInfo.hProcess);
        CloseHandle(logHandle);
        throw std::runtime_error("Unable to read FFmpeg exit code");
    }

    CloseHandle(processInfo.hProcess);
    CloseHandle(logHandle);
    if (progressError) {
        std::rethrow_exception(progressError);
    }
    return static_cast<uint32_t>(exitCode);
#elif defined(__APPLE__)
    const std::string logPathUtf8 = PathToUtf8(logPath);
    const int logFile = open(logPathUtf8.c_str(), O_WRONLY | O_CREAT | O_EXCL, S_IRUSR | S_IWUSR | S_IRGRP | S_IROTH);
    if (logFile < 0) {
        throw std::runtime_error("Unable to create export log: " + PathToUtf8(logPath));
    }

    posix_spawn_file_actions_t actions;
    if (posix_spawn_file_actions_init(&actions) != 0) {
        close(logFile);
        throw std::runtime_error("Unable to initialize FFmpeg process actions");
    }
    auto addSpawnAction = [&](int status, const char* message) {
        if (status != 0) {
            posix_spawn_file_actions_destroy(&actions);
            close(logFile);
            throw std::runtime_error(std::string(message) + ": " + std::strerror(status));
        }
    };
    addSpawnAction(posix_spawn_file_actions_adddup2(&actions, logFile, STDOUT_FILENO), "Unable to redirect FFmpeg stdout");
    addSpawnAction(posix_spawn_file_actions_adddup2(&actions, logFile, STDERR_FILENO), "Unable to redirect FFmpeg stderr");
    addSpawnAction(posix_spawn_file_actions_addclose(&actions, logFile), "Unable to close FFmpeg log handle in child");

    std::vector<std::string> argumentStorage = arguments;
    std::vector<char*> argv;
    argv.reserve(argumentStorage.size() + 1);
    for (std::string& argument : argumentStorage) {
        argv.push_back(argument.data());
    }
    argv.push_back(nullptr);

    pid_t processId = 0;
    const std::string executable = PathToUtf8(executablePath);
    const int spawnStatus = posix_spawn(&processId, executable.c_str(), &actions, nullptr, argv.data(), environ);
    posix_spawn_file_actions_destroy(&actions);
    close(logFile);

    if (spawnStatus != 0) {
        throw std::runtime_error(std::string("Unable to start FFmpeg process: ") + std::strerror(spawnStatus));
    }

    int status = 0;
    std::exception_ptr progressError;
    while (true) {
        const pid_t completed = waitpid(processId, &status, WNOHANG);
        if (completed == processId) {
            break;
        }
        if (completed < 0 && errno != EINTR) {
            throw std::runtime_error("Unable to wait for FFmpeg process");
        }
        if (completed == 0) {
            try {
                pollProgress();
            } catch (...) {
                progressError = std::current_exception();
            }
            if ((cancelled && cancelled->load()) || progressError) {
                kill(processId, SIGTERM);
                const auto deadline = std::chrono::steady_clock::now() + std::chrono::seconds(1);
                while (std::chrono::steady_clock::now() < deadline) {
                    const pid_t stopped = waitpid(processId, &status, WNOHANG);
                    if (stopped == processId) {
                        if (progressError) std::rethrow_exception(progressError);
                        return 128 + SIGTERM;
                    }
                    if (stopped < 0 && errno != EINTR) {
                        throw std::runtime_error("Unable to wait for cancelled FFmpeg process");
                    }
                    std::this_thread::sleep_for(std::chrono::milliseconds(25));
                }
                kill(processId, SIGKILL);
                while (waitpid(processId, &status, 0) < 0) {
                    if (errno != EINTR) {
                        throw std::runtime_error("Unable to reap cancelled FFmpeg process");
                    }
                }
                if (progressError) std::rethrow_exception(progressError);
                return 128 + SIGKILL;
            }
            std::this_thread::sleep_for(std::chrono::milliseconds(50));
        }
    }
    if (progressError) std::rethrow_exception(progressError);
    if (WIFEXITED(status)) {
        return static_cast<uint32_t>(WEXITSTATUS(status));
    }
    if (WIFSIGNALED(status)) {
        return static_cast<uint32_t>(128 + WTERMSIG(status));
    }
    throw std::runtime_error("Unable to read FFmpeg exit code");
#else
    (void)executablePath;
    (void)arguments;
    (void)logPath;
    (void)cancelled;
    (void)pollProgress;
    throw std::runtime_error("Process execution is not implemented on this platform");
#endif
}

}  // namespace

fs::path ResolveBundledFfmpegPathFromModulePath(const fs::path& modulePath) {
    if (modulePath.empty()) {
        return {};
    }

    const fs::path packageRoot = modulePath.parent_path().parent_path().parent_path();
    const fs::path candidate = packageRoot / "vendor" / "ffmpeg" / "win" / "x64" / "ffmpeg.exe";
    std::error_code error;
    if (fs::is_regular_file(candidate, error)) {
        return fs::absolute(candidate);
    }
    return {};
}

fs::path ResolveFfmpegPath() {
#ifdef _WIN32
    const fs::path bundledFfmpegPath = ResolveBundledFfmpegPathFromModulePath(GetCurrentModulePath());
    if (!bundledFfmpegPath.empty()) {
        return bundledFfmpegPath;
    }

    std::vector<wchar_t> buffer(32768);
    const DWORD length = SearchPathW(nullptr, L"ffmpeg.exe", nullptr, static_cast<DWORD>(buffer.size()), buffer.data(), nullptr);
    if (length == 0 || length >= buffer.size()) {
        throw std::runtime_error("FFmpeg was not found. Install FFmpeg or use the OK-Record with-ffmpeg package.");
    }
    return fs::path(std::wstring(buffer.data(), length));
#elif defined(__APPLE__)
    const char* pathValue = std::getenv("PATH");
    if (!pathValue || std::strlen(pathValue) == 0) {
        throw std::runtime_error("FFmpeg was not found in PATH");
    }

    std::stringstream pathStream(pathValue);
    std::string directory;
    while (std::getline(pathStream, directory, ':')) {
        if (directory.empty()) {
            continue;
        }
        fs::path candidate = fs::path(directory) / "ffmpeg";
        const std::string candidatePath = PathToUtf8(candidate);
        if (access(candidatePath.c_str(), X_OK) == 0 && fs::is_regular_file(candidate)) {
            return fs::absolute(candidate);
        }
    }
    throw std::runtime_error("FFmpeg was not found in PATH");
#else
    throw std::runtime_error("FFmpeg discovery is not implemented on this platform");
#endif
}

static std::string BuildExportFilter(const ExportFrameSet& frameSet, const FrameMetadata* jpegSource) {
    std::ostringstream filter;
    if (jpegSource) {
        if (jpegSource->width != frameSet.outputWidth || jpegSource->height != frameSet.outputHeight)
            filter << "scale=" << frameSet.outputWidth << ":" << frameSet.outputHeight
                << ":in_range=full:out_range=full:in_color_matrix=bt601:out_color_matrix=bt601,";
        // WIC stores these sRGB samples as full-range JFIF Y'CbCr (BT.601 matrix).
        filter << "colorspace=all=bt709:iprimaries=bt709:itrc=srgb:ispace=bt470bg:irange=pc:range=tv:format=yuv420p";
        return filter.str();
    }
    filter << "scale=" << frameSet.outputWidth << ":" << frameSet.outputHeight;
    if (frameSet.padToOutput) filter << ":force_original_aspect_ratio=decrease";
    // Request subsampling on this scale so that it owns the RGB-to-YUV matrix.
    filter << ":in_range=full:out_range=limited:out_color_matrix=bt709,format=yuv420p";
    if (frameSet.padToOutput)
        filter << ",pad=" << frameSet.outputWidth << ":" << frameSet.outputHeight << ":(ow-iw)/2:(oh-ih)/2";
    return filter.str();
}

NativeFfmpegExportResult RunNativeFfmpegExport(
    const ExportFrameSet& frameSet,
    const NativeFfmpegExportRequest& request, const std::atomic_bool* cancelled,
    const ExportProgressCallback& reportProgress) {
    CheckExportCancelled(cancelled);
    if (frameSet.frames.empty()) {
        throw std::runtime_error("Export frame set is empty");
    }
    if (!std::isfinite(request.targetDurationSeconds) || request.targetDurationSeconds <= 0.0) {
        throw std::runtime_error("Export targetDurationSeconds must be greater than zero");
    }

    const fs::path ffmpegPath = ResolveFfmpegPath();
    const std::string exportId =
        "OK-Record_timelapse_" + FormatUtcTimestampForFilename() + "_" + request.exportIdSuffix;
    const fs::path finalOutputPath = frameSet.exportsDir / (exportId + ".mp4");
    const fs::path tempOutputPath = frameSet.tempDir / (exportId + ".mp4.tmp");
    const fs::path logPath = frameSet.logsDir / (exportId + ".log");
    const fs::path progressPath = frameSet.logsDir / (exportId + ".progress");
    const fs::path stagedInputDir = frameSet.tempDir / (exportId + "_frames");
    if (fs::exists(finalOutputPath)) {
        throw std::runtime_error("Export output already exists: " + PathToUtf8(finalOutputPath));
    }
    if (fs::exists(tempOutputPath)) {
        throw std::runtime_error("Export temp output already exists: " + PathToUtf8(tempOutputPath));
    }
    if (fs::exists(stagedInputDir)) {
        throw std::runtime_error("Export staged input already exists: " + PathToUtf8(stagedInputDir));
    }

    const uint32_t sourceFrameCount = static_cast<uint32_t>(frameSet.frames.size());
    const uint32_t maxExportedFrameCount = CalculateMaxExportedFrameCount(request.targetDurationSeconds, request.outputFps);
    // Selection borrows records only for this synchronous call; frameSet is not mutated.
    const auto exportFrames = SelectRepresentativeFrames(frameSet.frames, maxExportedFrameCount);
    if (exportFrames.empty()) {
        throw std::runtime_error("Export representative frame set is empty");
    }
    const uint32_t exportedFrameCount = static_cast<uint32_t>(exportFrames.size());
    const double holdSeconds = request.targetDurationSeconds / static_cast<double>(exportedFrameCount);
    if (!std::isfinite(holdSeconds) || holdSeconds <= 0.0) {
        throw std::runtime_error("Export calculated holdSeconds must be greater than zero");
    }
    const bool samplingApplied = exportedFrameCount < sourceFrameCount;
    const bool rawInput = IsRawFrameStorage(frameSet.storageSpec);
    const auto expectedFrames = static_cast<uint32_t>(std::max(1LL, std::llround(request.targetDurationSeconds * request.outputFps)));
    const std::string inputRate = std::to_string(static_cast<uint64_t>(exportedFrameCount) * request.outputFps) +
        "/" + std::to_string(expectedFrames);
    // The bundled image2 demuxer requires seekable numbered files.
    // Reserve the directory atomically so two exports cannot clean up each other's files.
    if (!fs::create_directory(stagedInputDir))
        throw std::runtime_error("Export staged input already exists: " + PathToUtf8(stagedInputDir));

    const auto cleanup = [&](bool published) {
        std::error_code videoError, framesError;
        if (!published) fs::remove(tempOutputPath, videoError);
        fs::remove_all(stagedInputDir, framesError);
        if (videoError || framesError) {
            std::ofstream(logPath, std::ios::app) << "\nExport scratch cleanup warning (system errors): video="
                << videoError.value() << ", staged frames=" << framesError.value() << "\n";
        }
    };

    NativeFfmpegExportResult result;
    try {
        ExportColorFrames colors;
        const auto& first = *exportFrames.front();
        const bool directJpeg = frameSet.sourceType == "timeline" && IsJpegFrameStorage(frameSet.storageSpec)
            && !frameSet.padToOutput && std::all_of(exportFrames.begin(), exportFrames.end(), [&](const auto* frame) {
                CheckExportCancelled(cancelled);
                return frame->metadata.width == first.metadata.width && frame->metadata.height == first.metadata.height
                    && colors.CanReadSrgbJpegDirectly(*frame);
            });
        // image2 requires consecutive files and looks one frame ahead with a signed index.
        const auto lastIndex = exportFrames.back()->frameIndex;
        const bool readOriginals = directJpeg && lastIndex < static_cast<uint32_t>(std::numeric_limits<int32_t>::max())
            && uint64_t(lastIndex) + 1 == uint64_t(first.frameIndex) + exportedFrameCount;
        const std::string inputExtension = directJpeg ? frameSet.storageSpec.frameExtension : kPngFrameExtension;
        uint32_t assumedSrgb = 0;
        if (!readOriginals) {
            uint32_t stagedIndex = 1;
            for (const auto* frame : exportFrames) {
                CheckExportCancelled(cancelled);
                const auto name = FormatFrameName(stagedIndex++);
                try {
                    if (directJpeg) fs::copy_file(frame->framePath, stagedInputDir / (name + inputExtension));
                    else assumedSrgb += colors.WriteRec709Png(*frame, rawInput, stagedInputDir / (name + kPngFrameExtension),
                        frameSet.outputWidth, frameSet.outputHeight, frameSet.padToOutput, cancelled);
                } catch (const std::exception& error) {
                    CheckExportCancelled(cancelled);
                    throw std::runtime_error("Unable to prepare video frame " + PathToUtf8(frame->framePath) + ": " + error.what());
                }
            }
        }
        const auto framePattern = ImageSequencePattern(readOriginals ? first.framePath.parent_path() : stagedInputDir, inputExtension);
        const auto filter = BuildExportFilter(frameSet, directJpeg ? &first.metadata : nullptr);
        std::vector<ProcessArgument> command = {
            MakeProcessArgument(ffmpegPath),
            MakeProcessArgument("-y"),
            MakeProcessArgument("-hide_banner"),
            MakeProcessArgument("-xerror"),
            MakeProcessArgument("-progress"),
            MakeProcessArgument(progressPath),
            MakeProcessArgument("-f"),
            MakeProcessArgument("image2"),
            MakeProcessArgument("-framerate"),
            MakeProcessArgument(inputRate),
        };
        if (!directJpeg) command.insert(command.end(), {
            // WIC wrote full-range Rec.709 RGB samples; image2 gets their exact transfer here.
            MakeProcessArgument("-color_primaries"), MakeProcessArgument("bt709"),
            MakeProcessArgument("-color_trc"), MakeProcessArgument("bt709"),
            MakeProcessArgument("-colorspace"), MakeProcessArgument("rgb"),
            MakeProcessArgument("-color_range"), MakeProcessArgument("pc"),
        });
        command.insert(command.end(), {
            MakeProcessArgument("-start_number_range"),
            MakeProcessArgument("1"),
            MakeProcessArgument("-start_number"),
            MakeProcessArgument(std::to_string(readOriginals ? first.frameIndex : 1)),
            MakeProcessArgument("-i"),
            framePattern,
        });
        if (readOriginals) {
            // A filtered timeline can end before the last JPEG on disk or gain frames while encoding.
            command.insert(command.end(), {MakeProcessArgument("-frames:v"), MakeProcessArgument(std::to_string(expectedFrames))});
        }
        command.insert(command.end(), {
            MakeProcessArgument("-vf"),
            MakeProcessArgument(filter),
            // Output CFR scheduling spans decoder/filter reinitialization when inputs change size.
            MakeProcessArgument("-r"),
            MakeProcessArgument(std::to_string(request.outputFps)),
            MakeProcessArgument("-fps_mode"),
            MakeProcessArgument("cfr"),
            MakeProcessArgument("-c:v"),
            MakeProcessArgument("libx264"),
            MakeProcessArgument("-color_primaries"), MakeProcessArgument("bt709"),
            MakeProcessArgument("-color_trc"), MakeProcessArgument("bt709"),
            MakeProcessArgument("-colorspace"), MakeProcessArgument("bt709"),
            MakeProcessArgument("-color_range"), MakeProcessArgument("tv"),
            MakeProcessArgument("-crf"),
            MakeProcessArgument(std::to_string(request.crf)),
            MakeProcessArgument("-preset"),
            MakeProcessArgument("medium"),
            MakeProcessArgument("-movflags"),
            MakeProcessArgument("+faststart"),
            MakeProcessArgument("-f"),
            MakeProcessArgument("mp4"),
            MakeProcessArgument(tempOutputPath),
        });

        CheckExportCancelled(cancelled);
        const double targetDurationSeconds = static_cast<double>(exportedFrameCount) * holdSeconds;
        if (reportProgress) reportProgress({ExportPhase::Encoding, {}});
        auto nextProgressRead = std::chrono::steady_clock::now();
        const uint32_t exitCode = RunProcessToLog(ffmpegPath, command, logPath, cancelled, [&] {
            const auto now = std::chrono::steady_clock::now();
            if (!reportProgress || now < nextProgressRead) return;
            nextProgressRead = now + std::chrono::milliseconds(250);
            // The file is created by FFmpeg after process startup.
            if (!fs::exists(progressPath)) return;
            const auto progress = ParseFfmpegProgressFile(progressPath, targetDurationSeconds,
                expectedFrames);
            if (progress.parsed) reportProgress({
                progress.status == "end" ? ExportPhase::Finishing : ExportPhase::Encoding, progress});
        });
        if (assumedSrgb) {
            std::ofstream(logPath, std::ios::app) << "\nFrames with unspecified color treated as sRGB: " << assumedSrgb << "\n";
        }
        CheckExportCancelled(cancelled);
        if (exitCode != 0) {
            throw std::runtime_error(
                "FFmpeg export failed with exit code " + std::to_string(exitCode) +
                ". Log: " + PathToUtf8(logPath) +
                ". Progress: " + PathToUtf8(progressPath));
        }
        if (!fs::exists(tempOutputPath)) {
            throw std::runtime_error("FFmpeg did not create export output. Log: " + PathToUtf8(logPath));
        }
        const FfmpegExportProgress progress = ParseFfmpegProgressFile(
            progressPath,
            targetDurationSeconds,
            expectedFrames);
        if (!progress.parsed || progress.status != "end" || progress.frame != expectedFrames)
            throw std::runtime_error("FFmpeg export failed to encode the complete timeline. Log: " + PathToUtf8(logPath));
        result = {
            ffmpegPath,
            finalOutputPath,
            logPath,
            progressPath,
            filter,
            holdSeconds,
            targetDurationSeconds,
            sourceFrameCount,
            exportedFrameCount,
            sourceFrameCount - exportedFrameCount,
            samplingApplied,
            progress,
        };
        if (reportProgress) reportProgress({ExportPhase::Finishing, progress});
        CheckExportCancelled(cancelled);
        fs::rename(tempOutputPath, finalOutputPath);
    } catch (...) {
        cleanup(false);
        throw;
    }
    cleanup(true);
    return result;
}

}  // namespace ok_record
