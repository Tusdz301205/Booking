#!/usr/bin/env python3
"""Collect measured metrics of all experiments into comparison/ (CSV, PNG, markdown summary).

Every number comes from metrics files written by the training/evaluation scripts. Multi-seed runs are
summarised as mean ± sample standard deviation; single runs are reported as-is with n_seeds = 1.
"""
from __future__ import annotations

import csv
import glob
import json
import os
import statistics
import sys
import textwrap

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import common as C  # noqa: E402
import plots as P  # noqa: E402
import matplotlib.pyplot as plt  # noqa: E402

EXPERIMENTS = [
    ("E0", "TF-IDF + LogReg", "baseline"),
    ("E1", "PhoBERT Beauty only", "phobert_beauty/seed*"),
    ("E2", "PhoBERT VLSP-expanded → Beauty", "phobert_transfer/beauty_from_vlsp_expanded/seed*"),
    ("E3", "PhoBERT VLSP-original → Beauty", "phobert_transfer/beauty_from_vlsp_original/seed*"),
    ("E2-L", "PhoBERT VLSP-expanded (≤20 ep) → Beauty [suppl.]", "phobert_transfer/beauty_from_vlsp_expanded_20ep/seed*"),
    ("E3-L", "PhoBERT VLSP-original (≤20 ep) → Beauty [suppl.]", "phobert_transfer/beauty_from_vlsp_original_20ep/seed*"),
]
KEYS = ["macro_e2e_f1", "micro_e2e_f1", "macro_e2e_precision", "macro_e2e_recall", "micro_detection_f1",
        "macro_detection_f1", "macro_sentiment_f1_gold_aspect", "macro_f1_4class", "accuracy_mean_over_aspects",
        "exact_match_accuracy"]
SERIES = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300"]


def mean_sd(xs):
    return (statistics.mean(xs), statistics.stdev(xs) if len(xs) > 1 else 0.0)


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    out = os.path.join(C.ROOT, "comparison")
    os.makedirs(out, exist_ok=True)
    rows, per_aspect, found = [], {}, {}
    for eid, name, pattern in EXPERIMENTS:
        runs = sorted(glob.glob(os.path.join(C.ROOT, pattern)))
        runs = [r for r in runs if os.path.exists(os.path.join(r, "metrics", "final_metrics.json"))]
        if not runs:
            rows.append({"experiment": eid, "model": name, "status": "NOT RUN", "n_seeds": 0})
            continue
        found[eid] = runs
        ms = [C.load_json(os.path.join(r, "metrics", "final_metrics.json")) for r in runs]
        row = {"experiment": eid, "model": name, "status": "completed", "n_seeds": len(runs),
               "seeds": ";".join(os.path.basename(r).replace("seed", "") if "seed" in os.path.basename(r) else "deterministic"
                                 for r in runs)}
        for split in ("dev", "test"):
            for k in KEYS:
                m, sd = mean_sd([x[split]["beauty"][k] for x in ms])
                row[f"{split}_{k}_mean"] = round(m, 4)
                row[f"{split}_{k}_sd"] = round(sd, 4)
        infos = [os.path.join(r, "logs", "run_info.json") for r in runs]
        if all(os.path.exists(i) for i in infos):
            ii = [C.load_json(i) for i in infos]
            row["best_epoch"] = ";".join(str(i["best_epoch"]) for i in ii)
            row["epochs_run"] = ";".join(str(i["epochs_run"]) for i in ii)
        per_aspect[eid] = {a: mean_sd([x["test"]["beauty"]["per_aspect"][a]["e2e_f1"] for x in ms]) for a in C.BEAUTY_ASPECTS}
        per_aspect[eid]["_seed_values"] = [x["test"]["beauty"]["macro_e2e_f1"] for x in ms]
        rows.append(row)
    fields = []
    for r in rows:
        for k in r:
            if k not in fields:
                fields.append(k)
    with open(os.path.join(out, "model_comparison.csv"), "w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=fields, lineterminator="\n")
        w.writeheader()
        w.writerows(rows)

    # intermediate VLSP results (official dev/test)
    inter = []
    for variant in ("original", "expanded", "original_20ep", "expanded_20ep"):
        for r in sorted(glob.glob(os.path.join(C.ROOT, f"phobert_transfer/intermediate_vlsp_{variant}/seed*"))):
            fm = os.path.join(r, "metrics", "final_metrics.json")
            if not os.path.exists(fm):
                continue
            m = C.load_json(fm)
            info = C.load_json(os.path.join(r, "logs", "run_info.json"))
            for d in ("hotel", "restaurant"):
                for split in ("dev", "test"):
                    x = m[split][d]
                    inter.append({"variant": variant, "seed": os.path.basename(r)[4:], "domain": d, "split": split,
                                  "micro_e2e_f1": round(x["micro_e2e_f1"], 4), "micro_detection_f1": round(x["micro_detection_f1"], 4),
                                  "macro_e2e_f1": round(x["macro_e2e_f1"], 4), "n": x["n_samples"],
                                  "best_epoch": info["best_epoch"], "epochs_run": info["epochs_run"],
                                  "train_size": info["data"][d]["train"]["n"]})
    if inter:
        with open(os.path.join(out, "vlsp_intermediate_results.csv"), "w", encoding="utf-8", newline="") as fh:
            w = csv.DictWriter(fh, fieldnames=list(inter[0].keys()), lineterminator="\n")
            w.writeheader()
            w.writerows(inter)

    # figure 1: test macro end-to-end F1 per experiment (single measure -> one hue), seed dots, sd whiskers
    done = [r for r in rows if r["status"] == "completed"]
    fig, ax = plt.subplots(figsize=(max(7.2, 1.75 * len(done) + 1.5), 4.6))
    xs = range(len(done))
    means = [r["test_macro_e2e_f1_mean"] for r in done]
    sds = [r["test_macro_e2e_f1_sd"] for r in done]
    ax.bar(xs, means, width=0.55, color=P.TRAIN, edgecolor="white", linewidth=2, zorder=2)
    ax.errorbar(xs, means, yerr=sds, fmt="none", ecolor=P.INK2, capsize=4, linewidth=1.2, zorder=3)
    for i, r in enumerate(done):
        vals = per_aspect[r["experiment"]]["_seed_values"]
        ax.scatter([i] * len(vals), vals, s=22, color="white", edgecolor=P.INK, linewidth=0.8, zorder=4)
        lab = f"{r['test_macro_e2e_f1_mean']:.3f}" + (f" ± {r['test_macro_e2e_f1_sd']:.3f}" if r["n_seeds"] > 1 else "")
        ax.annotate(lab, (i, r["test_macro_e2e_f1_mean"] + r["test_macro_e2e_f1_sd"]), xytext=(0, 5),
                    textcoords="offset points", ha="center", fontsize=8.5, color=P.INK)
    ax.set_xticks(list(xs), [r["experiment"] + "\n" + textwrap.fill(r["model"], 18) + f"\n(n={r['n_seeds']})"
                             for r in done], fontsize=8)
    ax.set_ylabel("Macro end-to-end F1 (Beauty test)")
    ax.set_ylim(0, 1)
    ax.set_title("Beauty Services ABSA · synthetic test set · mean ± sd over seeds (dots = seeds)", loc="left", fontsize=10)
    P._style(ax)
    ax.grid(axis="x", visible=False)
    P._save(fig, os.path.join(out, "model_comparison.png"))

    # figure 2: per-aspect test e2e F1 (grouped bars, fixed categorical order, legend + values)
    fig, ax = plt.subplots(figsize=(8.6, 4.4))
    n = len(done)
    width = 0.8 / n
    for k, r in enumerate(done):
        vals = [per_aspect[r["experiment"]][a][0] for a in C.BEAUTY_ASPECTS]
        pos = [i + (k - (n - 1) / 2) * width for i in range(4)]
        ax.bar(pos, vals, width=width * 0.92, color=SERIES[k], edgecolor="white", linewidth=1.5,
               label=f"{r['experiment']} {r['model']}", zorder=2)
        for x, v in zip(pos, vals):
            ax.annotate(f"{v:.2f}", (x, v), xytext=(0, 2), textcoords="offset points", ha="center", fontsize=6.5, color=P.INK2)
    ax.set_xticks(range(4), C.BEAUTY_ASPECTS, fontsize=8.5)
    ax.set_ylabel("End-to-end F1 (Beauty test, mean over seeds)")
    ax.set_ylim(0, 1.05)
    ax.set_title("Per-aspect end-to-end F1 on the synthetic Beauty test set", loc="left", fontsize=10)
    P._style(ax)
    ax.grid(axis="x", visible=False)
    ax.legend(frameon=False, fontsize=8, ncol=2, loc="upper center", bbox_to_anchor=(0.5, -0.1))
    P._save(fig, os.path.join(out, "per_aspect_comparison.png"))
    for r in rows:
        print(r["experiment"], r["status"], r.get("n_seeds"), r.get("test_macro_e2e_f1_mean"), r.get("test_macro_e2e_f1_sd"))


if __name__ == "__main__":
    main()
