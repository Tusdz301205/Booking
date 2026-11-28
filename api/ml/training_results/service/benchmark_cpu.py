"""Fixed historical CPU workload. Execution requires explicit parent authorization."""
from __future__ import annotations

import argparse
import ctypes
import json
import os
from pathlib import Path
import platform
import statistics
import subprocess
import sys
import threading
import time

# Support the historical isolated fresh-process invocation without old imports.
if not __package__:
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
T_IMPORT0 = time.perf_counter()
import numpy as np
import torch
from training_results.service.predictor import Predictor, encode
from training_results.ml.src.data import ROOT, load_data, sha256, write_json
from training_results.ml.src.preprocess import normalize
IMPORT_S = time.perf_counter() - T_IMPORT0

DEFAULT_OUTPUT = ROOT / "reports/rebuild/performance_report.json"
BASELINE = ROOT / "inference_readiness/outputs/performance_report.json"
MB = 1024 * 1024


class _PMC(ctypes.Structure):
    _fields_ = [("cb", ctypes.c_ulong), ("PageFaultCount", ctypes.c_ulong),
                ("PeakWorkingSetSize", ctypes.c_size_t), ("WorkingSetSize", ctypes.c_size_t),
                ("QuotaPeakPagedPoolUsage", ctypes.c_size_t), ("QuotaPagedPoolUsage", ctypes.c_size_t),
                ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t), ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                ("PagefileUsage", ctypes.c_size_t), ("PeakPagefileUsage", ctypes.c_size_t),
                ("PrivateUsage", ctypes.c_size_t)]


def memory_mb(pid=None):
    """Win32 working set/high-water working set/private bytes, in MiB (old keys retained)."""
    if os.name != "nt":
        return None
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.GetCurrentProcess.restype = ctypes.c_void_p
    kernel.OpenProcess.argtypes = [ctypes.c_ulong, ctypes.c_int, ctypes.c_ulong]
    kernel.OpenProcess.restype = ctypes.c_void_p
    kernel.CloseHandle.argtypes = [ctypes.c_void_p]
    kernel.K32GetProcessMemoryInfo.argtypes = [ctypes.c_void_p, ctypes.POINTER(_PMC), ctypes.c_ulong]
    kernel.K32GetProcessMemoryInfo.restype = ctypes.c_int
    handle = kernel.GetCurrentProcess() if pid is None else kernel.OpenProcess(0x0400 | 0x0010, False, pid)
    if not handle:
        return None
    counters = _PMC()
    counters.cb = ctypes.sizeof(counters)
    try:
        if not kernel.K32GetProcessMemoryInfo(handle, ctypes.byref(counters), counters.cb):
            return None
        return {"working_set_mb": round(counters.WorkingSetSize / MB, 1),
                "peak_working_set_mb": round(counters.PeakWorkingSetSize / MB, 1),
                "private_mb": round(counters.PrivateUsage / MB, 1)}
    finally:
        if pid is not None:
            kernel.CloseHandle(handle)


class MemorySampler:
    """Simultaneous RSS samples; combined sampled peak is NOT an OS high-water mark."""
    def __init__(self):
        self.predictor = None
        self.stop = threading.Event()
        self.thread = None
        self.samples = 0
        self.java_samples = 0
        self.python_peak = self.java_peak = self.combined_peak = 0.0
        self.java_os_peak = 0.0

    def sample(self):
        py = memory_mb()
        if py is None:
            return
        self.samples += 1
        self.python_peak = max(self.python_peak, py["working_set_mb"])
        segmenter = getattr(self.predictor, "segmenter", None)
        process = getattr(segmenter, "process", None)
        java = memory_mb(process.pid) if process is not None and process.poll() is None else None
        if java:
            self.java_samples += 1
            self.java_peak = max(self.java_peak, java["working_set_mb"])
            self.java_os_peak = max(self.java_os_peak, java["peak_working_set_mb"])
            self.combined_peak = max(self.combined_peak, py["working_set_mb"] + java["working_set_mb"])

    def _run(self):
        while not self.stop.wait(0.05):
            self.sample()

    def __enter__(self):
        self.sample()
        self.thread = threading.Thread(target=self._run, daemon=True)
        self.thread.start()
        return self

    def __exit__(self, *args):
        self.stop.set()
        self.thread.join(timeout=3)
        self.sample()

    def report(self):
        return {"unit": "MiB", "interval_ms": 50, "python_samples": self.samples,
                "java_samples": self.java_samples, "python_sampled_peak_rss_mib": self.python_peak,
                "java_sampled_peak_rss_mib": self.java_peak if self.java_samples else None,
                "java_os_peak_working_set_mib": self.java_os_peak if self.java_samples else None,
                "combined_sampled_peak_rss_mib": self.combined_peak if self.java_samples else None,
                "note": "Combined peak is max simultaneous Python+Java working-set samples, not the sum of separate peaks; "
                        "50 ms sampling can miss peaks. Historical 1777.2 MiB is Python-only OS PeakWorkingSetSize."}


def baseline():
    old = json.loads(BASELINE.read_text(encoding="utf-8"))
    warm = old["warm"]
    return {"status": "historical baseline; not remeasured", "source": str(BASELINE.relative_to(ROOT)),
            "source_sha256": sha256(BASELINE), "hardware": old["hardware"],
            "e2e_p50_ms": warm["single_review_end_to_end_incl_java_segmentation"]["p50_ms"],
            "e2e_p95_ms": warm["single_review_end_to_end_incl_java_segmentation"]["p95_ms"],
            "segmentation_p50_ms": warm["segmentation_only_one_review_jvm_call"]["p50_ms"],
            "model_only_p50_ms": warm["single_review_model_only_tokenized_to_probabilities"]["p50_ms"],
            "full_batch_reviews_per_s": warm["end_to_end_batch_375_reviews_batch32"]["reviews_per_s"],
            "cold_process_wall_s": old["cold_start"]["summary"]["process_wall_s"],
            "python_peak_rss_mib": warm["memory_at_end"]["peak_working_set_mb"]}


def hardware():
    info = {"platform": platform.platform(), "python": platform.python_version(), "torch": torch.__version__,
            "torch_threads": torch.get_num_threads(), "logical_cpus": os.cpu_count(), "cpu": platform.processor()}
    if os.name == "nt":
        import winreg
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"HARDWARE\DESCRIPTION\System\CentralProcessor\0") as key:
            info["cpu"] = winreg.QueryValueEx(key, "ProcessorNameString")[0].strip()
    return info


def stats(values_s):
    ms = sorted(v * 1000 for v in values_s)
    return {"n": len(ms), "mean_ms": round(statistics.fmean(ms), 2),
            "p50_ms": round(float(np.percentile(ms, 50)), 2), "p95_ms": round(float(np.percentile(ms, 95)), 2),
            "min_ms": round(ms[0], 2), "max_ms": round(ms[-1], 2)}


def timed(call):
    start = time.perf_counter()
    call()
    return time.perf_counter() - start


def require_ok(records):
    if any(row["status"] != "ok" for row in records):
        raise RuntimeError("benchmark inference item failed")


def child_cold_start():
    mem0 = memory_mb()
    with MemorySampler() as sampler:
        start = time.perf_counter()
        with Predictor() as predictor:
            sampler.predictor = predictor
            load_s = time.perf_counter() - start
            mem_loaded = memory_mb()
            first_s = timed(lambda: require_ok([predictor.predict("Thợ làm kỹ, màu đẹp nhưng chờ hơi lâu.")]))
            sampler.sample()
            result = {"import_s": round(IMPORT_S, 3), "predictor_init_s": round(load_s, 3),
                      "load_breakdown": predictor.load_info, "first_prediction_s": round(first_s, 3),
                      "memory_at_start": mem0, "memory_after_load": mem_loaded,
                      "memory_after_first_prediction": memory_mb()}
    result["sampled_memory"] = sampler.report()
    return result


def benchmark(output=DEFAULT_OUTPUT):
    historical = baseline()
    threads = historical["hardware"]["torch_threads"]
    torch.set_num_threads(threads)
    if torch.get_num_threads() != threads:
        raise RuntimeError("historical CPU thread count mismatch")
    report = {"task": "CPU performance", "hardware": hardware(), "device": "cpu", "precision": "float32",
              "historical_baseline": historical, "thread_count_matches_historical": True,
              "workload": {"split": "Beauty Test", "reviews": 375, "cold_processes": 3,
                           "full_single_warmup": 3, "full_single_runs": 30, "segmentation_single_runs": 10,
                           "model_single_warmup": 5, "model_single_runs": 200,
                           "throughput_batch_sizes": [1, 8, 16, 32], "throughput_repeats": 3,
                           "full_batch_size": 32, "full_batch_repeats": 3},
              "note": "Same historical workload/counts; persistent Java replaces historical per-call JVM. "
                      "Wall-clock on this host; no training or model selection."}
    cold = []
    for _ in range(3):
        start = time.perf_counter()
        proc = subprocess.run([sys.executable, "-X", "utf8", "-I", "-B", str(Path(__file__).resolve()),
                               "--child-cold-start"], capture_output=True, text=True, encoding="utf-8",
                              timeout=180, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        if proc.returncode:
            raise RuntimeError("cold process failed")
        item = json.loads(proc.stdout.strip().splitlines()[-1])
        item["process_wall_s"] = round(time.perf_counter() - start, 3)
        cold.append(item)
    report["cold_start"] = {"runs": cold, "summary": {
        k: round(statistics.fmean(c[k] for c in cold), 3)
        for k in ("import_s", "predictor_init_s", "first_prediction_s", "process_wall_s")}}
    with MemorySampler() as sampler:
        mem_before = memory_mb()
        with Predictor(batch_size=32) as predictor:
            sampler.predictor = predictor
            mem_loaded = memory_mb()
            examples = load_data(("test",))["test"]
            if len(examples) != 375:
                raise RuntimeError("unexpected benchmark workload size")
            texts = [row.text for row in examples]
            for text in texts[:3]:
                require_ok([predictor.predict(text)])
            e2e = [timed(lambda i=i: require_ok([predictor.predict(texts[i])])) for i in range(30)]
            seg = []
            for text in texts[:10]:
                norm = normalize(text)
                seg.append(timed(lambda: predictor.segmenter.segment(norm)))
            segmented = predictor.segmenter.segment_many([normalize(t) for t in texts])
            id_lists = [encode(s, predictor.tokenizer, predictor.max_length)[0] for s in segmented]
            for _ in range(5):
                predictor._forward([id_lists[0]])
            model_only = [timed(lambda i=i: predictor._forward([id_lists[i]])) for i in range(200)]
            throughput = {}
            for bs in (1, 8, 16, 32):
                predictor.batch_size = bs
                runs = [timed(lambda: predictor._forward(id_lists)) for _ in range(3)]
                mean = statistics.fmean(runs)
                throughput[f"batch_{bs}"] = {"reviews": 375, "repeats": 3, "runs_s": runs,
                    "mean_s": round(mean, 3), "reviews_per_s_mean": round(375 / mean, 1),
                    "ms_per_review_mean": round(1000 * mean / 375, 2), "best_s": round(min(runs), 3)}
            predictor.batch_size = 32
            batches = [timed(lambda: require_ok(predictor.predict_batch(texts))) for _ in range(3)]
            sampler.sample()
            end_memory = memory_mb()
            java_process = predictor.segmenter.process
            report["warm"] = {"memory_before_load": mem_before, "memory_after_load": mem_loaded,
                "single_review_end_to_end_incl_java_segmentation": stats(e2e),
                "segmentation_only_one_review_persistent_jvm": stats(seg),
                "single_review_model_only_tokenized_to_probabilities": stats(model_only),
                "model_only_throughput_375_reviews": throughput,
                "end_to_end_batch_375_reviews_batch32": {"repeats": 3, "runs_s": batches,
                    "mean_s": round(statistics.fmean(batches), 3),
                    "reviews_per_s": round(375 / statistics.fmean(batches), 1)},
                "memory_at_end": end_memory}
        if java_process is None or java_process.poll() is None:
            raise RuntimeError("benchmark Java worker did not close")
    report["sampled_memory"] = sampler.report()
    report["python_peak_rss_mib"] = end_memory["peak_working_set_mb"] if end_memory else None
    report["memory_comparison"] = {"comparable_measurement": "Python-only OS PeakWorkingSetSize in MiB",
        "historical_python_peak_rss_mib": historical["python_peak_rss_mib"],
        "new_python_peak_rss_mib": report["python_peak_rss_mib"],
        "combined_sampled_memory_is_different_measurement": True}
    report["segmenter_closed"] = True
    write_json(output, report)
    return report


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--child-cold-start", action="store_true", help=argparse.SUPPRESS)
    parser.add_argument("--output", default=str(DEFAULT_OUTPUT))
    args = parser.parse_args(argv)
    try:
        if args.child_cold_start:
            torch.set_num_threads(baseline()["hardware"]["torch_threads"])
            report = child_cold_start()
        else:
            report = benchmark(args.output)
    except Exception as exc:
        print(json.dumps({"error_type": type(exc).__name__, "status": "failed"}))
        return 2
    print(json.dumps(report, ensure_ascii=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
