#!/usr/bin/env python3
"""Paired bootstrap over Beauty TEST reviews for differences in macro end-to-end F1.

For each of B resamples (same review indices for every experiment), each experiment's score is the mean over
its seeds of macro end-to-end F1 on the resample. Reported: observed difference, 95% percentile CI and the
share of resamples with difference > 0. This captures test-sample variability with seed variation averaged;
it does not replace more seeds. Writes comparison/bootstrap_test_differences.csv.
"""
from __future__ import annotations

import csv
import glob
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import common as C  # noqa: E402

RUNS = {
    "E0": "baseline",
    "E1": "phobert_beauty/seed*",
    "E2": "phobert_transfer/beauty_from_vlsp_expanded/seed*",
    "E3": "phobert_transfer/beauty_from_vlsp_original/seed*",
    "E2-L": "phobert_transfer/beauty_from_vlsp_expanded_20ep/seed*",
    "E3-L": "phobert_transfer/beauty_from_vlsp_original_20ep/seed*",
}
PAIRS = [("E1", "E0"), ("E2", "E1"), ("E3", "E1"), ("E2", "E3"), ("E2-L", "E1"), ("E3-L", "E1"), ("E2-L", "E3-L"),
         ("E2-L", "E2"), ("E3-L", "E3")]
B = 2000
SEED = 2026


def load_preds(run_dir):
    with open(os.path.join(run_dir, "predictions", "beauty_test_predictions.csv"), encoding="utf-8") as fh:
        rows = list(csv.DictReader(fh))
    gold = np.array([[int(r[f"gold_{a}"]) for a in C.BEAUTY_ASPECTS] for r in rows])
    pred = np.array([[int(r[f"pred_{a}"]) for a in C.BEAUTY_ASPECTS] for r in rows])
    return gold, pred


def macro_e2e_f1(gold, pred):
    gm, pm = gold > 0, pred > 0
    tp = (gm & pm & (gold == pred)).sum(0)
    fp = (pm & (~gm | (gold != pred))).sum(0)
    fn = (gm & (~pm | (gold != pred))).sum(0)
    p = np.divide(tp, tp + fp, out=np.zeros(len(tp), float), where=(tp + fp) > 0)
    r = np.divide(tp, tp + fn, out=np.zeros(len(tp), float), where=(tp + fn) > 0)
    f = np.divide(2 * p * r, p + r, out=np.zeros(len(tp), float), where=(p + r) > 0)
    defined = (tp + fp + fn) > 0
    return f[defined].mean()


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    preds, gold_ref = {}, None
    for eid, pattern in RUNS.items():
        dirs = sorted(d for d in glob.glob(os.path.join(C.ROOT, pattern))
                      if os.path.exists(os.path.join(d, "predictions", "beauty_test_predictions.csv")))
        if not dirs:
            continue
        ps = []
        for d in dirs:
            g, p = load_preds(d)
            if gold_ref is None:
                gold_ref = g
            assert (g == gold_ref).all(), "test gold labels differ between runs"
            ps.append(p)
        preds[eid] = ps
    n = gold_ref.shape[0]
    rng = np.random.default_rng(SEED)
    idx = rng.integers(0, n, size=(B, n))
    score = {e: np.array([np.mean([macro_e2e_f1(gold_ref[i], p[i]) for p in ps]) for i in idx]) for e, ps in preds.items()}
    full = {e: float(np.mean([macro_e2e_f1(gold_ref, p) for p in ps])) for e, ps in preds.items()}
    out = []
    for a, b in PAIRS:
        if a not in preds or b not in preds:
            continue
        d = score[a] - score[b]
        row = {"comparison": f"{a} - {b}", "n_seeds_a": len(preds[a]), "n_seeds_b": len(preds[b]),
               "observed_diff": round(full[a] - full[b], 4), "ci95_low": round(float(np.percentile(d, 2.5)), 4),
               "ci95_high": round(float(np.percentile(d, 97.5)), 4), "share_resamples_diff_gt_0": round(float((d > 0).mean()), 4),
               "bootstrap_resamples": B, "test_reviews": n}
        out.append(row)
        print(row)
    os.makedirs(os.path.join(C.ROOT, "comparison"), exist_ok=True)
    with open(os.path.join(C.ROOT, "comparison", "bootstrap_test_differences.csv"), "w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=list(out[0].keys()), lineterminator="\n")
        w.writeheader()
        w.writerows(out)


if __name__ == "__main__":
    main()
