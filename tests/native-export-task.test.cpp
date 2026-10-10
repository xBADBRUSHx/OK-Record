#include "export_cancel.h"
#include "export_task.h"

#include <atomic>
#include <cassert>
#include <chrono>
#include <condition_variable>
#include <exception>
#include <iostream>
#include <mutex>
#include <stdexcept>
#include <string>
#include <thread>
#include <vector>

namespace {

using namespace std::chrono_literals;

struct QueuedTask {
    addon_task run = nullptr;
    addon_task_data data = nullptr;
    addon_task_destructor destroy = nullptr;
};

std::mutex queueMutex;
std::condition_variable queueReady;
std::vector<QueuedTask> queue;
int resolvedCount = 0;
int rejectedCount = 0;
int completionCount = 0;
std::string lastError;
int token = 0;

addon_value Value() {
    return reinterpret_cast<addon_value>(&token);
}

addon_status CreatePromise(addon_env, addon_deferred* deferred, addon_value* promise) {
    *deferred = reinterpret_cast<addon_deferred>(&token);
    *promise = Value();
    return addon_ok;
}

addon_status Resolve(addon_env, addon_deferred, addon_value value) {
    assert(value == Value());
    ++resolvedCount;
    return addon_ok;
}

addon_status Reject(addon_env, addon_deferred, addon_value value) {
    assert(value == Value());
    ++rejectedCount;
    return addon_ok;
}

addon_status OpenScope(addon_env, addon_handle_scope* scope) {
    *scope = reinterpret_cast<addon_handle_scope>(&token);
    return addon_ok;
}

addon_status CloseScope(addon_env, addon_handle_scope) {
    return addon_ok;
}

void Schedule(addon_env, addon_task run, addon_task_data data, addon_task_destructor destroy) {
    {
        std::lock_guard<std::mutex> lock(queueMutex);
        queue.push_back({run, data, destroy});
    }
    queueReady.notify_one();
}

void RunQueuedTask() {
    QueuedTask task;
    {
        std::unique_lock<std::mutex> lock(queueMutex);
        if (!queueReady.wait_for(lock, 5s, [] { return !queue.empty(); })) {
            throw std::runtime_error("Export worker did not schedule a completion");
        }
        task = queue.front();
        queue.erase(queue.begin());
    }
    task.run(task.data);
    task.destroy(task.data);
}

template <typename Predicate>
void WaitUntil(Predicate predicate) {
    const auto deadline = std::chrono::steady_clock::now() + 5s;
    while (!predicate()) {
        if (std::chrono::steady_clock::now() >= deadline) {
            throw std::runtime_error("Timed out waiting for native export task state");
        }
        std::this_thread::sleep_for(5ms);
    }
}

}  // namespace

int main() {
    addon_apis apis = {};
    apis.uxp_addon_create_promise = CreatePromise;
    apis.uxp_addon_resolve_deferred = Resolve;
    apis.uxp_addon_reject_deferred = Reject;
    apis.uxp_addon_open_handle_scope = OpenScope;
    apis.uxp_addon_close_handle_scope = CloseScope;
    apis.uxp_addon_schedule_on_javascript_queue = Schedule;
    UxpAddonInterface::instance().setAddonAPIs(apis);
    addon_env env = reinterpret_cast<addon_env>(&token);

    try {
        ok_record::ExportTask task;
        std::atomic_bool release{false};
        const auto before = std::chrono::steady_clock::now();
        assert(task.Start(env,
            [&](const std::atomic_bool& cancelled, const ok_record::ExportProgressCallback& progress) {
                ok_record::FfmpegExportProgress encoding;
                encoding.parsed = true;
                encoding.percent = 100.0;
                progress({ok_record::ExportPhase::Encoding, encoding});
                while (!release) {
                    ok_record::CheckExportCancelled(&cancelled);
                    std::this_thread::sleep_for(5ms);
                }
                return [](addon_env) {
                    ++completionCount;
                    return Value();
                };
            },
            [](addon_env, std::exception_ptr) { return Value(); }) == Value());
        assert(std::chrono::steady_clock::now() - before < 200ms);
        WaitUntil([&] { return task.Progress().phase == ok_record::ExportPhase::Encoding; });
        assert(task.Progress().encoding.percent == 99.0);
        assert(task.Progress().elapsedSeconds >= 0.0);
        bool storageRejected = false;
        try {
            ok_record::StorageMutation mutation;
        } catch (const std::runtime_error&) {
            storageRejected = true;
        }
        assert(storageRejected);
        bool parallelExportRejected = false;
        try {
            (void)task.Start(env, [](const std::atomic_bool&, const ok_record::ExportProgressCallback&) {
                return ok_record::ExportTask::Completion{};
            }, [](addon_env, std::exception_ptr) { return Value(); });
        } catch (const std::runtime_error&) {
            parallelExportRejected = true;
        }
        assert(parallelExportRejected);
        release = true;
        RunQueuedTask();
        assert(resolvedCount == 1);
        assert(completionCount == 1);
        assert(task.Progress().phase == ok_record::ExportPhase::Idle);

        {
            ok_record::StorageMutation mutation;
            bool exportRejected = false;
            try {
                (void)task.Start(env, [](const std::atomic_bool&, const ok_record::ExportProgressCallback&) {
                    return ok_record::ExportTask::Completion{};
                }, [](addon_env, std::exception_ptr) { return Value(); });
            } catch (const std::runtime_error&) {
                exportRejected = true;
            }
            assert(exportRejected);
        }

        assert(task.Start(env,
            [](const std::atomic_bool& cancelled, const ok_record::ExportProgressCallback&) {
                while (!cancelled) std::this_thread::sleep_for(5ms);
                ok_record::CheckExportCancelled(&cancelled);
                return ok_record::ExportTask::Completion{};
            },
            [](addon_env, std::exception_ptr error) {
                try { std::rethrow_exception(error); }
                catch (const std::exception& exception) { lastError = exception.what(); }
                return Value();
            }) == Value());
        task.Cancel();
        RunQueuedTask();
        assert(rejectedCount == 1);
        assert(lastError == "Export cancelled");

        assert(task.Start(env,
            [](const std::atomic_bool& cancelled, const ok_record::ExportProgressCallback&) {
                while (!cancelled) std::this_thread::sleep_for(5ms);
                ok_record::CheckExportCancelled(&cancelled);
                return ok_record::ExportTask::Completion{};
            },
            [](addon_env, std::exception_ptr) { return Value(); }) == Value());
        task.Stop();
        {
            std::lock_guard<std::mutex> lock(queueMutex);
            assert(queue.empty());
        }
        assert(resolvedCount == 1);
        assert(rejectedCount == 1);
        std::cout << "native export task tests passed\n";
        return 0;
    } catch (const std::exception& exception) {
        std::cerr << "native export task test failed: " << exception.what() << "\n";
        return 1;
    }
}
