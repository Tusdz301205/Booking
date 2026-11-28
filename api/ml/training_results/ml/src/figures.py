"""Render figures from supplied final outputs only; import creates no plots.

plot_training_curves(histories, output_dir): histories maps run/seed names to
nonempty lists of epoch records with epoch, train_loss, dev_macro_e2e_f1 and
optional dev_loss. Writes training_loss.png and dev_f1.png; E0 has no epochs.
Native epoch_log.json records from train_phobert are accepted directly: val_loss
aliases dev_loss and val_macro_f1 aliases dev_macro_e2e_f1. If train_macro_f1 is
present at every epoch, its curve is included alongside Dev.
plot_confusion_matrices(gold[N,A], pred[N,A], output_dir, model_name=...,
                        split=...): integer label codes in ASPECTS/LABELS order;
writes confusion_matrices.png with gold rows / predicted columns, raw counts.
All outputs refuse overwrite. No fabricated curves or example data are emitted.

CLI: python -m ml.src.figures --predictions final_predictions.npz --split test
  --model-name E1_seed42 --output-dir PATH [--histories histories.json]
Prediction NPZ contains gold and pred. histories.json has the mapping above.
Use distinct output directories per model/split. Call only on real saved outputs.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np

from .data import ASPECTS, LABELS


def _pyplot():
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    return plt


def _targets(output_dir, names):
    out = Path(output_dir)
    paths = [out / name for name in names]
    if any(p.exists() for p in paths):
        raise FileExistsError("Figure output exists; choose a new output directory")
    out.mkdir(parents=True, exist_ok=True)
    return paths


def plot_training_curves(histories: dict, output_dir) -> list[Path]:
    """Plot logged train/dev loss and dev macro E2E F1 for every supplied seed."""
    if not histories:
        raise ValueError("No epoch history supplied")
    validated = {}
    for name, records in histories.items():
        if not records:
            raise ValueError(f"Empty epoch history: {name}")
        values = np.asarray([[r["epoch"], r["train_loss"],
                              r["dev_macro_e2e_f1"] if "dev_macro_e2e_f1" in r else r["val_macro_f1"]]
                             for r in records], dtype=float)
        if not np.isfinite(values).all() or (np.diff(values[:, 0]) <= 0).any():
            raise ValueError("Epochs must increase and all logged values must be finite")
        if (values[:, 0] < 1).any() or (values[:, 0] % 1 != 0).any():
            raise ValueError("Epochs must be positive integers")
        if (values[:, 1] < 0).any() or ((values[:, 2] < 0) | (values[:, 2] > 1)).any():
            raise ValueError("Loss must be nonnegative and F1 in [0,1]")
        dev_loss = [r.get("dev_loss", r.get("val_loss", np.nan)) for r in records]
        supplied = ["dev_loss" in r or "val_loss" in r for r in records]
        if any(supplied) and not all(supplied):
            raise ValueError("dev_loss must be supplied for every epoch or omitted")
        if all(supplied) and (not np.isfinite(dev_loss).all() or (np.asarray(dev_loss) < 0).any()):
            raise ValueError("dev_loss must be finite and nonnegative")
        train_f1 = [r.get("train_macro_f1", np.nan) for r in records]
        train_supplied = ["train_macro_f1" in r for r in records]
        if any(train_supplied) and (not all(train_supplied) or not np.isfinite(train_f1).all()
                                    or ((np.asarray(train_f1) < 0) | (np.asarray(train_f1) > 1)).any()):
            raise ValueError("train_macro_f1 must be finite, in [0,1], and supplied at every epoch")
        validated[name] = (values, dev_loss if all(supplied) else None,
                           train_f1 if all(train_supplied) else None)
    paths = _targets(output_dir, ["training_loss.png", "dev_f1.png"])
    plt = _pyplot()
    for path, column, ylabel in [(paths[0], 1, "Cross-entropy loss"),
                                  (paths[1], 2, "Macro end-to-end F1")]:
        fig, ax = plt.subplots(figsize=(8, 5), layout="constrained")
        try:
            for name, (values, dev_loss, train_f1) in validated.items():
                line, = ax.plot(values[:, 0], values[:, column], marker="o",
                                label=f"{name} train" if column == 1 else f"{name} dev")
                if column == 1 and dev_loss is not None:
                    ax.plot(values[:, 0], dev_loss, linestyle="--", marker="o",
                            color=line.get_color(), label=f"{name} dev")
                if column == 2 and train_f1 is not None:
                    ax.plot(values[:, 0], train_f1, linestyle="--", marker="o",
                            color=line.get_color(), label=f"{name} train")
            ax.set(xlabel="Epoch", ylabel=ylabel)
            if column == 2:
                ax.set_ylim(0, 1)
            ax.legend()
            ax.grid(alpha=0.2)
            fig.savefig(path, dpi=180)
        finally:
            plt.close(fig)
    return paths


def plot_confusion_matrices(gold, pred, output_dir, *, model_name: str, split: str) -> Path:
    """Plot raw count matrices for aligned final predictions; no normalization."""
    gold, pred = np.asarray(gold), np.asarray(pred)
    if gold.ndim != 2 or gold.shape != pred.shape or gold.shape[1] != len(ASPECTS) or not len(gold):
        raise ValueError("Expected aligned nonempty [N,len(ASPECTS)] arrays")
    for arr in (gold, pred):
        if arr.dtype.kind not in "iu" or not np.isin(arr, np.arange(len(LABELS))).all():
            raise ValueError("Expected integer label codes 0..3")
    path, = _targets(output_dir, ["confusion_matrices.png"])
    matrices = [np.bincount(len(LABELS) * gold[:, j] + pred[:, j],
                           minlength=len(LABELS) ** 2).reshape(len(LABELS), len(LABELS))
                for j in range(len(ASPECTS))]
    plt = _pyplot()
    fig, axes = plt.subplots(2, 2, figsize=(12, 10), layout="constrained")
    try:
        maximum = max(int(m.max()) for m in matrices)
        for ax, aspect, matrix in zip(axes.flat, ASPECTS, matrices):
            ax.imshow(matrix, cmap="Blues", vmin=0, vmax=maximum)
            ax.set(title=aspect, xlabel="Predicted label", ylabel="Gold label",
                   xticks=range(len(LABELS)), yticks=range(len(LABELS)),
                   xticklabels=LABELS, yticklabels=LABELS)
            ax.tick_params(axis="x", labelrotation=35)
            for g in range(len(LABELS)):
                for p in range(len(LABELS)):
                    ax.text(p, g, str(matrix[g, p]), ha="center", va="center",
                            color="white" if matrix[g, p] > maximum / 2 else "black")
        fig.suptitle(f"{model_name} — {split} (raw counts; N={len(gold)})")
        fig.savefig(path, dpi=180)
    finally:
        plt.close(fig)
    return path


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--predictions", required=True, type=Path)
    parser.add_argument("--model-name", required=True)
    parser.add_argument("--split", required=True, choices=("train", "dev", "test"))
    parser.add_argument("--output-dir", required=True, type=Path)
    parser.add_argument("--histories", type=Path)
    args = parser.parse_args()
    with np.load(args.predictions, allow_pickle=False) as data:
        plot_confusion_matrices(data["gold"], data["pred"], args.output_dir,
                                model_name=args.model_name, split=args.split)
    if args.histories:
        plot_training_curves(json.loads(args.histories.read_text(encoding="utf-8")), args.output_dir)


if __name__ == "__main__":
    main()
