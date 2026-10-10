#pragma once

#include "UxpAddon.h"
#include "export_progress.h"

#include <atomic>
#include <chrono>
#include <functional>
#include <memory>
#include <thread>

namespace ok_record {

struct ExportTaskProgress {
    ExportPhase phase = ExportPhase::Idle;
    FfmpegExportProgress encoding;
    double elapsedSeconds = 0.0;
};

// An export owns native work on a worker and creates JS values only on the
// addon's scripting queue. The environment owns the task through Terminate.
class ExportTask final {
public:
    using Completion = std::function<addon_value(addon_env)>;
    using Work = std::function<Completion(const std::atomic_bool&, const ExportProgressCallback&)>;
    using ErrorFactory = std::function<addon_value(addon_env, std::exception_ptr)>;

    ExportTask() = default;
    ~ExportTask();
    ExportTask(const ExportTask&) = delete;
    ExportTask& operator=(const ExportTask&) = delete;

    addon_value Start(addon_env env, Work work, ErrorFactory errorFactory);
    ExportTaskProgress Progress() const;
    void Cancel() noexcept;
    void Stop() noexcept;

private:
    struct Job;
    std::shared_ptr<Job> job_;
    std::thread worker_;
};

// Synchronous frame writes, scans that perform recovery, and clear cannot race
// the asynchronous export. The gate also rejects overlapping exports.
class StorageMutation final {
public:
    StorageMutation();
    ~StorageMutation();
    StorageMutation(const StorageMutation&) = delete;
    StorageMutation& operator=(const StorageMutation&) = delete;
};

}  // namespace ok_record
