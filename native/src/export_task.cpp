#include "export_task.h"

#include <algorithm>
#include <cstdio>
#include <exception>
#include <mutex>
#include <stdexcept>
#include <utility>

#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#endif

namespace ok_record {

namespace {

std::mutex storageMutex;
bool exportActive = false;
uint32_t storageMutations = 0;

void ReportCompletionFailure(const char* message) noexcept {
#ifdef _WIN32
    OutputDebugStringA(message);
#else
    std::fputs(message, stderr);
#endif
}

void BeginExport() {
    std::lock_guard<std::mutex> lock(storageMutex);
    if (exportActive || storageMutations != 0) {
        throw std::runtime_error("Native storage is busy with another export or mutation");
    }
    exportActive = true;
}

void EndExport() noexcept {
    std::lock_guard<std::mutex> lock(storageMutex);
    exportActive = false;
}

}  // namespace

StorageMutation::StorageMutation() {
    std::lock_guard<std::mutex> lock(storageMutex);
    if (exportActive) {
        throw std::runtime_error("Native storage is busy exporting");
    }
    ++storageMutations;
}

StorageMutation::~StorageMutation() {
    std::lock_guard<std::mutex> lock(storageMutex);
    --storageMutations;
}

struct ExportTask::Job {
    addon_env env = nullptr;
    addon_deferred deferred = nullptr;
    std::atomic_bool cancelled{false};
    std::atomic_bool settled{false};
    std::mutex mutex;
    bool closing = false;
    ExportTaskProgress progress;
    std::chrono::steady_clock::time_point startedAt;
    Completion completion;
    ErrorFactory errorFactory;
    std::exception_ptr error;

    void Complete() noexcept {
        std::lock_guard<std::mutex> lock(mutex);
        if (closing) {
            return;
        }
        try {
            HandlerScope scope(env);
            try {
                if (error) {
                    addon_value rejection = errorFactory(env, error);
                    Check(UxpAddonApis.uxp_addon_reject_deferred(env, deferred, rejection));
                } else {
                    addon_value resolution = completion(env);
                    Check(UxpAddonApis.uxp_addon_resolve_deferred(env, deferred, resolution));
                }
            } catch (...) {
                try {
                    addon_value rejection = CreateErrorFromException(env);
                    Check(UxpAddonApis.uxp_addon_reject_deferred(env, deferred, rejection));
                } catch (...) {
                    ReportCompletionFailure("OK-Record export: unable to reject a failed deferred result.\n");
                }
            }
            settled = true;
        } catch (...) {
            ReportCompletionFailure("OK-Record export: scripting environment unavailable for completion.\n");
            settled = true;
        }
    }

    static void Run(addon_task_data data) noexcept {
        (*static_cast<std::shared_ptr<Job>*>(data))->Complete();
    }

    static void Delete(addon_task_data data) noexcept {
        delete static_cast<std::shared_ptr<Job>*>(data);
    }
};

ExportTask::~ExportTask() {
    Stop();
}

addon_value ExportTask::Start(addon_env env, Work work, ErrorFactory errorFactory) {
    if (job_ && !job_->settled) {
        throw std::runtime_error("An export is already running");
    }
    if (worker_.joinable()) {
        worker_.join();
    }
    BeginExport();
    try {
        auto job = std::make_shared<Job>();
        job->env = env;
        job->errorFactory = std::move(errorFactory);
        job->progress.phase = ExportPhase::Preparing;
        job->startedAt = std::chrono::steady_clock::now();
        addon_value promise = nullptr;
        Check(UxpAddonApis.uxp_addon_create_promise(env, &job->deferred, &promise));
        auto queued = std::make_unique<std::shared_ptr<Job>>(job);
        worker_ = std::thread([job, work = std::move(work), queued = std::move(queued)]() mutable {
            try {
                job->completion = work(job->cancelled, [job](const ExportProgress& progress) {
                    std::lock_guard<std::mutex> lock(job->mutex);
                    job->progress.phase = progress.phase;
                    job->progress.encoding = progress.encoding;
                    job->progress.encoding.percent = std::clamp(job->progress.encoding.percent, 0.0, 99.0);
                });
            } catch (...) {
                job->error = std::current_exception();
            }
            EndExport();
            std::lock_guard<std::mutex> lock(job->mutex);
            if (!job->closing) {
                UxpAddonApis.uxp_addon_schedule_on_javascript_queue(
                    job->env, Job::Run, queued.release(), Job::Delete);
            }
        });
        job_ = std::move(job);
        return promise;
    } catch (...) {
        EndExport();
        throw;
    }
}

ExportTaskProgress ExportTask::Progress() const {
    if (!job_ || job_->settled) {
        return {};
    }
    std::lock_guard<std::mutex> lock(job_->mutex);
    ExportTaskProgress progress = job_->progress;
    progress.elapsedSeconds = std::chrono::duration<double>(
        std::chrono::steady_clock::now() - job_->startedAt).count();
    return progress;
}

void ExportTask::Cancel() noexcept {
    if (job_ && !job_->settled) {
        job_->cancelled = true;
    }
}

void ExportTask::Stop() noexcept {
    if (job_) {
        std::lock_guard<std::mutex> lock(job_->mutex);
        job_->closing = true;
        job_->cancelled = true;
    }
    if (worker_.joinable()) {
        worker_.join();
    }
    job_.reset();
}

}  // namespace ok_record
