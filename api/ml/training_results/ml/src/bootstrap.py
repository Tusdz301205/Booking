"""Paired row bootstrap of E1 (mean of three seed scores) minus E0.

paired_bootstrap(gold[N,A], baseline_pred[N,A], seed_preds[3,N,A],
                 iterations=2000, seed=2026) -> (JSON-safe summary, arrays).
Array callers must supply identical row/aspect order; no alignment is inferred.
All models use the SAME indices[B,N], with replacement. Scores are macro
end-to-end F1, excluding aspects absent from both gold and prediction as in
metrics.evaluate. All-absent samples score zero, also matching that evaluator.
Percentile CI measures row-sampling uncertainty with seed variation averaged.

CLI (only after final evaluation): python -m ml.src.bootstrap --baseline E0.npz
  --seeds E1_seed42.npz E1_seed43.npz E1_seed44.npz
NPZs must contain ids[N] (unique Unicode strings), gold[N,A], pred[N,A]. CLI
rejects mismatched IDs/order or gold. save_bootstrap writes exclusively to
RUN_ROOT/bootstrap: indices.npy, distribution.npz, distribution.csv, summary.json.
summary records both the canonical raw index hash and artifact file hashes.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
from pathlib import Path

import numpy as np

from .data import ASPECTS, LABELS, RUN_ROOT, sha256, write_json


def _labels(value, name: str) -> np.ndarray:
    value = np.asarray(value)
    if value.dtype.kind not in "iu" or not np.isin(value, np.arange(len(LABELS))).all():
        raise ValueError(f"{name} must contain integer label codes 0..3")
    return value


def _macro(gold: np.ndarray, pred: np.ndarray) -> float:
    gm, pm = gold > 0, pred > 0
    tp = (gm & pm & (gold == pred)).sum(0)
    fp = (pm & (~gm | (gold != pred))).sum(0)
    fn = (gm & (~pm | (gold != pred))).sum(0)
    defined = (tp + fp + fn) > 0
    # Algebraically equivalent to the frozen evaluator's precision/recall F1.
    precision = np.divide(tp, tp + fp, out=np.zeros(len(tp)), where=(tp + fp) > 0)
    recall = np.divide(tp, tp + fn, out=np.zeros(len(tp)), where=(tp + fn) > 0)
    f1 = np.divide(2 * precision * recall, precision + recall,
                   out=np.zeros(len(tp)), where=(precision + recall) > 0)
    return float(f1[defined].mean()) if defined.any() else 0.0


def paired_bootstrap(gold, baseline_pred, seed_preds, iterations=2000, seed=2026):
    """Return (summary, arrays), without reading or writing files."""
    gold = _labels(gold, "gold")
    baseline_pred = _labels(baseline_pred, "baseline_pred")
    seed_preds = _labels(seed_preds, "seed_preds")
    if gold.ndim != 2 or gold.shape[0] == 0 or gold.shape[1] != len(ASPECTS):
        raise ValueError("gold must be a nonempty [N, len(ASPECTS)] array")
    if baseline_pred.shape != gold.shape or seed_preds.shape != (3, *gold.shape):
        raise ValueError("Expected aligned E0 [N,A] and exactly three E1 seeds [3,N,A]")
    if isinstance(iterations, bool) or not isinstance(iterations, (int, np.integer)) or iterations < 1:
        raise ValueError("iterations must be a positive integer")
    if isinstance(seed, bool) or not isinstance(seed, (int, np.integer)) or seed < 0:
        raise ValueError("seed must be a nonnegative integer")
    indices = np.random.default_rng(seed).integers(
        0, len(gold), size=(iterations, len(gold)), dtype=np.int64)
    e0 = np.empty(iterations)
    seeds = np.empty((iterations, 3))
    for b, idx in enumerate(indices):
        sampled_gold = gold[idx]
        e0[b] = _macro(sampled_gold, baseline_pred[idx])
        for j, pred in enumerate(seed_preds):
            seeds[b, j] = _macro(sampled_gold, pred[idx])
    e1 = seeds.mean(axis=1)
    difference = e1 - e0
    observed_e0 = _macro(gold, baseline_pred)
    observed_seeds = [_macro(gold, pred) for pred in seed_preds]
    low, high = np.percentile(difference, [2.5, 97.5])
    summary = {
        "comparison": "E1 - E0", "metric": "macro_e2e_f1", "iterations": int(iterations),
        "seed": int(seed), "n_rows": len(gold), "n_e1_seeds": 3,
        "aspects": list(ASPECTS), "observed_e0": observed_e0,
        "observed_e1_per_seed": observed_seeds,
        "observed_e1_mean": float(np.mean(observed_seeds)),
        "observed_diff": float(np.mean(observed_seeds) - observed_e0),
        "ci95_low": float(low), "ci95_high": float(high),
        "share_resamples_diff_gt_0": float((difference > 0).mean()),
        "indices_sha256": hashlib.sha256(indices.astype("<i8", copy=False).tobytes(order="C")).hexdigest(),
        "indices_hash_encoding": "C-order little-endian int64 raw bytes",
        "interval_method": "percentile 2.5/97.5; shared row draws; mean of seed F1 scores",
    }
    return summary, {"indices": indices, "e0": e0, "e1_seed_scores": seeds,
                     "e1_mean": e1, "difference": difference}


def save_bootstrap(summary: dict, arrays: dict, output_dir: Path | str | None = None) -> Path:
    """Persist a paired_bootstrap result; refuse any existing output directory."""
    out = Path(output_dir) if output_dir is not None else RUN_ROOT / "bootstrap"
    out.mkdir(parents=True, exist_ok=False)
    np.save(out / "indices.npy", arrays["indices"], allow_pickle=False)
    np.savez_compressed(out / "distribution.npz", **{k: v for k, v in arrays.items() if k != "indices"})
    with (out / "distribution.csv").open("x", encoding="utf-8", newline="") as fh:
        writer = csv.writer(fh, lineterminator="\n")
        writer.writerow(["draw", "e0", "e1_seed_0", "e1_seed_1", "e1_seed_2", "e1_mean", "difference"])
        for i in range(len(arrays["e0"])):
            writer.writerow([i, arrays["e0"][i], *arrays["e1_seed_scores"][i],
                             arrays["e1_mean"][i], arrays["difference"][i]])
    hashes = {p.name: sha256(p) for p in sorted(out.iterdir())}
    write_json(out / "summary.json", {**summary, "artifact_sha256": hashes})
    return out


def load_aligned_predictions(baseline_path: Path | str, seed_paths) -> tuple:
    """Load final NPZ outputs, failing closed on missing/misaligned IDs or gold."""
    paths = [Path(baseline_path), *map(Path, seed_paths)]
    if len(paths) != 4 or len(set(p.resolve() for p in paths)) != 4:
        raise ValueError("Supply E0 and three distinct E1 prediction files")
    reference_ids, reference_gold, predictions = None, None, []
    for path in paths:
        with np.load(path, allow_pickle=False) as data:
            ids, gold, pred = data["ids"], data["gold"], data["pred"]
        if ids.ndim != 1 or ids.dtype.kind != "U" or len(set(ids.tolist())) != len(ids):
            raise ValueError(f"Expected unique Unicode row IDs: {path}")
        if gold.ndim != 2 or len(ids) != len(gold) or pred.shape != gold.shape:
            raise ValueError(f"Prediction dimensions disagree: {path}")
        if reference_ids is None:
            reference_ids, reference_gold = ids, gold
        elif not np.array_equal(ids, reference_ids) or not np.array_equal(gold, reference_gold):
            raise ValueError(f"IDs/order or gold labels differ: {path}")
        predictions.append(pred)
    return reference_gold, predictions[0], np.stack(predictions[1:])


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--baseline", required=True, type=Path)
    parser.add_argument("--seeds", required=True, nargs=3, type=Path)
    args = parser.parse_args()
    gold, baseline, seeds = load_aligned_predictions(args.baseline, args.seeds)
    summary, arrays = paired_bootstrap(gold, baseline, seeds)
    summary["prediction_sources"] = [
        {"path": str(p), "sha256": sha256(p)} for p in [args.baseline, *args.seeds]]
    save_bootstrap(summary, arrays)


if __name__ == "__main__":
    main()
