#!/usr/bin/env python3
"""Draw every required figure from the measured logs/metrics of finished runs.

* PhoBERT Beauty runs (E1/E2/E3): loss, macro-F1 and accuracy curves (train vs validation) and four
  4x4 confusion matrices on the Beauty TEST set (+ row-normalised copies, + one combined figure).
* VLSP intermediate runs: loss / micro-F1 (selection metric) / accuracy curves.
* Baseline E0: confusion matrices only (no epochs exist for logistic regression -> no curves).
"""
from __future__ import annotations

import glob
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import common as C  # noqa: E402
import plots as P  # noqa: E402

BEAUTY_RUNS = [
    ("phobert_beauty/seed*", "E1 PhoBERT Beauty only"),
    ("phobert_transfer/beauty_from_vlsp_expanded/seed*", "E2 PhoBERT VLSP-expanded→Beauty"),
    ("phobert_transfer/beauty_from_vlsp_original/seed*", "E3 PhoBERT VLSP-original→Beauty"),
    ("phobert_transfer/beauty_from_vlsp_expanded_20ep/seed*", "E2-L PhoBERT VLSP-expanded(≤20ep)→Beauty"),
    ("phobert_transfer/beauty_from_vlsp_original_20ep/seed*", "E3-L PhoBERT VLSP-original(≤20ep)→Beauty"),
]
INTER_RUNS = [
    ("phobert_transfer/intermediate_vlsp_expanded/seed*", "E2 step 1 PhoBERT on VLSP-expanded"),
    ("phobert_transfer/intermediate_vlsp_original/seed*", "E3 step 1 PhoBERT on VLSP-original"),
    ("phobert_transfer/intermediate_vlsp_expanded_20ep/seed*", "E2-L step 1 PhoBERT on VLSP-expanded (≤20 ep)"),
    ("phobert_transfer/intermediate_vlsp_original_20ep/seed*", "E3-L step 1 PhoBERT on VLSP-original (≤20 ep)"),
]


def main():
    made = []
    for pattern, title in BEAUTY_RUNS:
        for run in sorted(glob.glob(os.path.join(C.ROOT, pattern))):
            fm = os.path.join(run, "metrics", "final_metrics.json")
            if not os.path.exists(fm):
                continue
            seed = os.path.basename(run)
            P.training_curves(run, f"{title} ({seed})")
            P.confusion_figures(fm, "beauty", "test", os.path.join(run, "figures"), f"{title} ({seed})", C.BEAUTY_ASPECTS)
            made.append(run)
    for pattern, title in INTER_RUNS:
        for run in sorted(glob.glob(os.path.join(C.ROOT, pattern))):
            if not os.path.exists(os.path.join(run, "metrics", "final_metrics.json")):
                continue
            P.training_curves(run, f"{title} ({os.path.basename(run)})", f1_key="micro_f1",
                              f1_label="micro e2e F1 (hotel/restaurant mean)")
            made.append(run)
    base = os.path.join(C.ROOT, "baseline")
    if os.path.exists(os.path.join(base, "metrics", "final_metrics.json")):
        P.confusion_figures(os.path.join(base, "metrics", "final_metrics.json"), "beauty", "test",
                            os.path.join(base, "figures"), "E0 TF-IDF + LogReg", C.BEAUTY_ASPECTS)
        made.append(base)
    print("figures for:", *[os.path.relpath(m, C.ROOT) for m in made], sep="\n  ")


if __name__ == "__main__":
    main()
