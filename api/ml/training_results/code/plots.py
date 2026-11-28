"""Figures drawn ONLY from measured logs / predictions (never synthetic values).

Palette (validated with the dataviz validator, light mode): train = #2a78d6 (blue), validation = #eb6834
(orange), running train loss = #1baf7a (aqua, dashed + direct label because it is below 3:1 contrast).
Confusion matrices use the single-hue blue sequential ramp. PNG at 300 DPI + SVG.
"""
from __future__ import annotations

import json
import os

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
from matplotlib.colors import LinearSegmentedColormap  # noqa: E402

TRAIN, VAL, RUN = "#2a78d6", "#eb6834", "#1baf7a"
INK, INK2, GRID = "#0b0b0b", "#52514e", "#e4e3df"
BLUE_RAMP = ["#f7fafe", "#cde2fb", "#9ec5f4", "#6da7ec", "#3987e5", "#256abf", "#184f95", "#0d366b"]
CMAP = LinearSegmentedColormap.from_list("blue_seq", BLUE_RAMP)
LABELS = ["NOT_MENTIONED", "POS", "NEG", "NEU"]

plt.rcParams.update({
    "font.family": "DejaVu Sans", "font.size": 10, "axes.edgecolor": INK2, "axes.labelcolor": INK,
    "xtick.color": INK2, "ytick.color": INK2, "axes.titlesize": 11, "axes.titleweight": "bold",
    "figure.facecolor": "white", "axes.facecolor": "white", "savefig.facecolor": "white",
})


def _save(fig, path_png):
    os.makedirs(os.path.dirname(path_png), exist_ok=True)
    fig.savefig(path_png, dpi=300, bbox_inches="tight")
    fig.savefig(path_png[:-4] + ".svg", bbox_inches="tight")
    plt.close(fig)


def _style(ax):
    ax.grid(True, color=GRID, linewidth=0.8)
    ax.set_axisbelow(True)
    for s in ("top", "right"):
        ax.spines[s].set_visible(False)


def _end_labels(ax, items):
    """items: [(x_last, y_last, text)]. Direct labels at line ends, nudged apart (min 11 pt) to avoid overlap."""
    fig = ax.figure
    fig.canvas.draw()
    trans = ax.transData
    pts = sorted(((trans.transform((x, y))[1], x, y, t) for x, y, t in items))
    min_gap = 11 * fig.dpi / 72
    placed = []
    for ypix, x, y, t in pts:
        if placed and ypix - placed[-1] < min_gap:
            ypix = placed[-1] + min_gap
        placed.append(ypix)
        y_data = trans.inverted().transform((trans.transform((x, y))[0], ypix))[1]
        ax.annotate(t, (x, y), xytext=(x, y_data), textcoords="data", va="center", ha="left",
                    fontsize=8.5, color=INK2, annotation_clip=False,
                    xycoords="data").set_position((x + 0.12, y_data))


def curve_plot(log, keys, ylabel, title, path, best_epoch, ylim=None):
    """keys: list of (log_key, legend_label, color, linestyle, short_end_label)."""
    ep = [r["epoch"] for r in log]
    fig, ax = plt.subplots(figsize=(6.4, 4.0))
    ends = []
    for k, lab, col, ls, short in keys:
        y = [r[k] for r in log]
        ax.plot(ep, y, color=col, linewidth=2, linestyle=ls, marker="o", markersize=5, label=lab)
        ends.append((ep[-1], y[-1], short))
    ax.set_xlabel("Epoch")
    ax.set_ylabel(ylabel)
    ax.set_xticks(ep)
    if ylim:
        ax.set_ylim(*ylim)
    if best_epoch and best_epoch > 0:                    # after the y-limits are final
        ax.axvline(best_epoch, color=INK2, linewidth=1, linestyle=":")
        ax.annotate(f"selected epoch {best_epoch}", (best_epoch, 1.0), xycoords=("data", "axes fraction"),
                    xytext=(-4, -10), textcoords="offset points", fontsize=8, color=INK2, ha="right")
    ax.set_title(title, loc="left", fontsize=10)
    _style(ax)
    ax.legend(frameon=False, fontsize=8.5, loc="best")
    ax.set_xlim(min(ep) - 0.2, max(ep) + 1.3)
    _end_labels(ax, ends)
    _save(fig, path)


def training_curves(run_dir, model_title, f1_key="macro_f1", f1_label="Macro end-to-end F1"):
    log = json.load(open(os.path.join(run_dir, "logs", "epoch_log.json"), encoding="utf-8"))
    info = json.load(open(os.path.join(run_dir, "logs", "run_info.json"), encoding="utf-8"))
    best = info["best_epoch"]
    fig_dir = os.path.join(run_dir, "figures")
    curve_plot(log, [("train_loss", "Training loss (eval pass on train)", TRAIN, "-", "Train (eval)"),
                     ("val_loss", "Validation loss", VAL, "-", "Validation"),
                     ("train_loss_running", "Training loss (running, dropout on)", RUN, "--", "Train (running)")],
               "Cross-entropy loss (mean over aspects)", f"{model_title}\nTraining vs validation loss",
               os.path.join(fig_dir, "training_validation_loss.png"), best)
    curve_plot(log, [(f"train_{f1_key}", f"Training {f1_label}", TRAIN, "-", "Train"),
                     (f"val_{f1_key}", f"Validation {f1_label}", VAL, "-", "Validation")],
               f1_label, f"{model_title}\nTraining vs validation {f1_label}",
               os.path.join(fig_dir, "training_validation_f1.png"), best, ylim=(0, 1))
    curve_plot(log, [("train_accuracy", "Training accuracy", TRAIN, "-", "Train"),
                     ("val_accuracy", "Validation accuracy", VAL, "-", "Validation")],
               "Accuracy (mean over aspects, 4 classes)", f"{model_title}\nTraining vs validation accuracy",
               os.path.join(fig_dir, "training_validation_accuracy.png"), best, ylim=(0, 1))


def _cm_ax(ax, cm, title, normalized):
    data = cm / cm.sum(axis=1, keepdims=True).clip(min=1) if normalized else cm
    vmax = 1.0 if normalized else max(cm.max(), 1)
    im = ax.imshow(data, cmap=CMAP, vmin=0, vmax=vmax)
    for i in range(4):
        for j in range(4):
            v = data[i, j]
            txt = f"{v:.2f}" if normalized else f"{int(v)}"
            ax.text(j, i, txt, ha="center", va="center", fontsize=9,
                    color="white" if v > 0.55 * vmax else INK)
    ax.set_xticks(range(4), LABELS, rotation=30, ha="right", fontsize=8)
    ax.set_yticks(range(4), LABELS, fontsize=8)
    ax.set_xlabel("Predicted label")
    ax.set_ylabel("True label")
    ax.set_title(title, loc="left", fontsize=10)
    return im


def confusion_figures(metrics_json, domain, split, out_dir, model_title, aspects):
    m = json.load(open(metrics_json, encoding="utf-8"))[split][domain]
    n = m["n_samples"]
    combined, axes = plt.subplots(2, 2, figsize=(10, 9.2))
    for k, a in enumerate(aspects):
        cm = np.array(m["per_aspect"][a]["confusion"])
        for normalized in (False, True):
            fig, ax = plt.subplots(figsize=(5.0, 4.4))
            im = _cm_ax(ax, cm, f"{a}\n{model_title} · {split} (n={n})" + (" · row-normalised" if normalized else ""), normalized)
            fig.colorbar(im, ax=ax, fraction=0.046, pad=0.04)
            name = f"confusion_matrix_{a.lower()}" + ("_normalized" if normalized else "") + ".png"
            _save(fig, os.path.join(out_dir, name))
        im = _cm_ax(axes.flat[k], cm, a, False)
        combined.colorbar(im, ax=axes.flat[k], fraction=0.046, pad=0.04)
    combined.suptitle(f"{model_title} · confusion matrices · {split} (n={n})", x=0.02, ha="left", fontweight="bold")
    combined.tight_layout()
    _save(combined, os.path.join(out_dir, "confusion_matrices_all_aspects.png"))
