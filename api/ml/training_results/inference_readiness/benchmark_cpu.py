#!/usr/bin/env python3
"""CPU performance of E1 inference: cold start, latency p50/p95, throughput, memory. Measured, not estimated.

    python benchmark_cpu.py                     # writes outputs/performance_report.json

Workload: the 375 Beauty Test reviews (synthetic, ~29 tokens on average); no real data.
Memory = Windows process working set / private bytes (psapi.GetProcessMemoryInfo, via ctypes;
psutil is not installed in this environment and is not added).
"""
from __future__ import annotations

import argparse
import ctypes
import json
import os
import platform
import statistics
import subprocess
import sys
import time

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
T_IMPORT0 = time.perf_counter()
import inference as I  # noqa: E402
IMPORT_S = time.perf_counter() - T_IMPORT0
import numpy as np  # noqa: E402
import torch  # noqa: E402
import common as C  # noqa: E402

MB = 1024 * 1024


class _PMC(ctypes.Structure):
    _fields_ = [("cb", ctypes.c_ulong), ("PageFaultCount", ctypes.c_ulong), ("PeakWorkingSetSize", ctypes.c_size_t),
                ("WorkingSetSize", ctypes.c_size_t), ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
                ("QuotaPagedPoolUsage", ctypes.c_size_t), ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
                ("QuotaNonPagedPoolUsage", ctypes.c_size_t), ("PagefileUsage", ctypes.c_size_t),
                ("PeakPagefileUsage", ctypes.c_size_t), ("PrivateUsage", ctypes.c_size_t)]


def memory_mb():
    if os.name != "nt":
        return None
    pmc = _PMC()
    pmc.cb = ctypes.sizeof(_PMC)
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.GetCurrentProcess.restype = ctypes.c_void_p
    kernel32.K32GetProcessMemoryInfo.argtypes = [ctypes.c_void_p, ctypes.POINTER(_PMC), ctypes.c_ulong]
    kernel32.K32GetProcessMemoryInfo.restype = ctypes.c_int
    if not kernel32.K32GetProcessMemoryInfo(kernel32.GetCurrentProcess(), ctypes.byref(pmc), pmc.cb):
        return None
    return {"working_set_mb": round(pmc.WorkingSetSize / MB, 1), "peak_working_set_mb": round(pmc.PeakWorkingSetSize / MB, 1),
            "private_mb": round(pmc.PrivateUsage / MB, 1)}


def hardware():
    info = {"platform": platform.platform(), "python": platform.python_version(), "torch": torch.__version__,
            "torch_threads": torch.get_num_threads(), "logical_cpus": os.cpu_count(), "cpu": platform.processor()}
    if os.name == "nt":
        try:
            import winreg
            with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"HARDWARE\DESCRIPTION\System\CentralProcessor\0") as key:
                info["cpu"] = winreg.QueryValueEx(key, "ProcessorNameString")[0].strip()

            class _MS(ctypes.Structure):
                _fields_ = [("dwLength", ctypes.c_ulong), ("dwMemoryLoad", ctypes.c_ulong), ("ullTotalPhys", ctypes.c_ulonglong),
                            ("ullAvailPhys", ctypes.c_ulonglong), ("ullTotalPageFile", ctypes.c_ulonglong),
                            ("ullAvailPageFile", ctypes.c_ulonglong), ("ullTotalVirtual", ctypes.c_ulonglong),
                            ("ullAvailVirtual", ctypes.c_ulonglong), ("ullAvailExtendedVirtual", ctypes.c_ulonglong)]
            ms = _MS()
            ms.dwLength = ctypes.sizeof(_MS)
            ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(ms))
            info["ram_total_gb"] = round(ms.ullTotalPhys / 1024 ** 3, 1)
        except OSError:
            pass
    return info


def stats(values_s):
    ms = sorted(v * 1000 for v in values_s)
    return {"n": len(ms), "mean_ms": round(statistics.fmean(ms), 2), "p50_ms": round(float(np.percentile(ms, 50)), 2),
            "p95_ms": round(float(np.percentile(ms, 95)), 2), "min_ms": round(ms[0], 2), "max_ms": round(ms[-1], 2)}


def child_cold_start():
    """Run in a fresh process: import, load, first prediction. Prints one JSON line."""
    mem0 = memory_mb()
    t0 = time.perf_counter()
    predictor = I.E1Predictor(device="cpu")
    load_s = time.perf_counter() - t0
    mem_loaded = memory_mb()
    t0 = time.perf_counter()
    predictor.predict("Thợ làm kỹ, màu đẹp nhưng chờ hơi lâu.")
    first_s = time.perf_counter() - t0
    print(json.dumps({"import_s": round(IMPORT_S, 3), "predictor_init_s": round(load_s, 3), "load_breakdown": predictor.load_info,
                      "first_prediction_s": round(first_s, 3), "memory_at_start": mem0, "memory_after_load": mem_loaded,
                      "memory_after_first_prediction": memory_mb()}))


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--child-cold-start", action="store_true", help=argparse.SUPPRESS)
    ap.add_argument("--cold-runs", type=int, default=3)
    ap.add_argument("--e2e-single-runs", type=int, default=30)
    ap.add_argument("--model-single-runs", type=int, default=200)
    ap.add_argument("--throughput-repeats", type=int, default=3)
    ap.add_argument("--output", default=os.path.join(HERE, "outputs", "performance_report.json"))
    args = ap.parse_args(argv)
    if args.child_cold_start:
        child_cold_start()
        return 0
    sys.stdout.reconfigure(encoding="utf-8")
    report = {"task": "CPU performance", "hardware": hardware(), "device": "cpu", "precision": "float32",
              "workload": "Beauty Test synthetic reviews (375); token length mean 29.1, max 71",
              "note": "Wall-clock on a laptop with other processes running; GPU not used. Java segmentation is a "
                      "separate JVM per call (same invocation as training), which dominates single-review latency."}

    # 1. cold start: fresh Python process each time
    cold = []
    for _ in range(args.cold_runs):
        t0 = time.perf_counter()
        out = subprocess.run([sys.executable, "-X", "utf8", "-I", "-B", os.path.abspath(__file__), "--child-cold-start"],
                             capture_output=True, text=True, encoding="utf-8", check=True)
        item = json.loads(out.stdout.strip().splitlines()[-1])
        item["process_wall_s"] = round(time.perf_counter() - t0, 3)
        cold.append(item)
    report["cold_start"] = {"runs": cold, "summary": {
        k: round(statistics.fmean(c[k] for c in cold), 3) for k in ("import_s", "predictor_init_s", "first_prediction_s", "process_wall_s")}}

    # 2. warm process
    mem_before = memory_mb()
    predictor = I.E1Predictor(device="cpu", batch_size=32)
    mem_loaded = memory_mb()
    test = C.read_csv_examples(C.BEAUTY_FILES["test"], list(I.ASPECTS), "beauty-test")
    texts = [e.text for e in test]
    for t in texts[:3]:                                    # warmup: JVM file cache, torch kernels
        predictor.predict(t)

    e2e = []
    for i in range(args.e2e_single_runs):                  # full pipeline incl. one JVM segmentation call
        t0 = time.perf_counter()
        predictor.predict(texts[i % len(texts)])
        e2e.append(time.perf_counter() - t0)
    seg = []
    for i in range(min(10, args.e2e_single_runs)):
        norm = I.validate_text(texts[i])[0]
        t0 = time.perf_counter()
        I.Segmenter(cache_dir=None)([norm])
        seg.append(time.perf_counter() - t0)

    segmented = I.Segmenter(cache_dir=None)([I.validate_text(t)[0] for t in texts])
    id_lists = [I.encode(s, predictor.tokenizer)[0] for s in segmented]
    model_only = []
    for _ in range(5):
        predictor._forward([id_lists[0]])
    for i in range(args.model_single_runs):                # tokenized review -> probabilities, batch 1
        t0 = time.perf_counter()
        predictor._forward([id_lists[i % len(id_lists)]])
        model_only.append(time.perf_counter() - t0)

    throughput = {}
    for bs in (1, 8, 16, 32):
        predictor.batch_size = bs
        runs = []
        for _ in range(args.throughput_repeats):
            t0 = time.perf_counter()
            predictor._forward(id_lists)
            runs.append(time.perf_counter() - t0)
        best, mean = min(runs), statistics.fmean(runs)
        throughput[f"batch_{bs}"] = {"reviews": len(id_lists), "repeats": len(runs), "mean_s": round(mean, 3),
                                     "reviews_per_s_mean": round(len(id_lists) / mean, 1),
                                     "ms_per_review_mean": round(1000 * mean / len(id_lists), 2), "best_s": round(best, 3)}
    predictor.batch_size = 32
    e2e_batch = []
    for _ in range(args.throughput_repeats):
        t0 = time.perf_counter()
        records = predictor.predict_batch(texts)
        e2e_batch.append(time.perf_counter() - t0)
    assert all(r["status"] == "ok" for r in records)
    report["warm"] = {
        "memory_before_load": mem_before, "memory_after_load": mem_loaded,
        "single_review_end_to_end_incl_java_segmentation": stats(e2e),
        "segmentation_only_one_review_jvm_call": stats(seg),
        "single_review_model_only_tokenized_to_probabilities": stats(model_only),
        "model_only_throughput_375_reviews": throughput,
        "end_to_end_batch_375_reviews_batch32": {"repeats": len(e2e_batch), "mean_s": round(statistics.fmean(e2e_batch), 3),
                                                 "reviews_per_s": round(len(texts) / statistics.fmean(e2e_batch), 1)},
        "memory_at_end": memory_mb(),
    }
    os.makedirs(os.path.dirname(I.guard_output_path(args.output)), exist_ok=True)
    with open(args.output, "w", encoding="utf-8") as fh:
        json.dump(report, fh, ensure_ascii=False, indent=1)
    w = report["warm"]
    print(json.dumps({"cold_start": report["cold_start"]["summary"],
                      "e2e_single": w["single_review_end_to_end_incl_java_segmentation"],
                      "model_single": w["single_review_model_only_tokenized_to_probabilities"],
                      "throughput": {k: v["reviews_per_s_mean"] for k, v in throughput.items()},
                      "e2e_batch": w["end_to_end_batch_375_reviews_batch32"], "memory_at_end": w["memory_at_end"],
                      "hardware": report["hardware"]}, ensure_ascii=False, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())
