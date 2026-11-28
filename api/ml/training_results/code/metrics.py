"""Evaluator shared by every experiment (baseline, PhoBERT, VLSP intermediate).

Inputs: gold, pred: int arrays (N, A) with 0=NOT_MENTIONED, 1=POS, 2=NEG, 3=NEU.
        probs (optional): float array (N, A, 4) used for sentiment-given-gold-aspect.

End-to-end (aspect, polarity) pair metric, per aspect a:
  TP = gold mentioned & pred mentioned & same polarity
  FP = pred mentioned & (gold not mentioned or different polarity)
  FN = gold mentioned & (pred not mentioned or different polarity)
A wrong polarity therefore counts once in FP and once in FN. NOT_MENTIONED never produces a TP.
Macro end-to-end F1 = mean over aspects of per-aspect F1 (PRIMARY metric).
Aspects with no gold AND no predicted mention have undefined F1 and are excluded from the macro mean
(the number excluded is reported). Micro end-to-end F1 pools TP/FP/FN over aspects (VLSP-style).
"""
from __future__ import annotations

import numpy as np

N_CLASSES = 4


def _prf(tp, fp, fn):
    p = tp / (tp + fp) if tp + fp else 0.0
    r = tp / (tp + fn) if tp + fn else 0.0
    f = 2 * p * r / (p + r) if p + r else 0.0
    return p, r, f


def confusion(gold_col, pred_col):
    m = np.zeros((N_CLASSES, N_CLASSES), dtype=np.int64)
    for g, p in zip(gold_col, pred_col):
        m[int(g), int(p)] += 1
    return m


def multiclass_macro_f1(gold_col, pred_col, classes):
    fs = []
    for c in classes:
        tp = int(np.sum((gold_col == c) & (pred_col == c)))
        fp = int(np.sum((gold_col != c) & (pred_col == c)))
        fn = int(np.sum((gold_col == c) & (pred_col != c)))
        if tp + fp + fn == 0:
            continue                        # class absent from gold and pred
        fs.append(_prf(tp, fp, fn)[2])
    return float(np.mean(fs)) if fs else 0.0


def evaluate(gold, pred, aspects, probs=None):
    gold = np.asarray(gold, dtype=np.int64)
    pred = np.asarray(pred, dtype=np.int64)
    assert gold.shape == pred.shape and gold.shape[1] == len(aspects)
    per = {}
    tot = {"tp": 0, "fp": 0, "fn": 0, "dtp": 0, "dfp": 0, "dfn": 0}
    e2e_f1s, det_f1s, mc_f1s, accs, sent_f1s = [], [], [], [], []
    excluded = []
    pooled_sent_gold, pooled_sent_pred = [], []
    for j, a in enumerate(aspects):
        g, p = gold[:, j], pred[:, j]
        gm, pm = g > 0, p > 0
        tp = int(np.sum(gm & pm & (g == p)))
        fp = int(np.sum(pm & (~gm | (g != p))))
        fn = int(np.sum(gm & (~pm | (g != p))))
        dtp, dfp, dfn = int(np.sum(gm & pm)), int(np.sum(~gm & pm)), int(np.sum(gm & ~pm))
        e2e = _prf(tp, fp, fn)
        det = _prf(dtp, dfp, dfn)
        mc = multiclass_macro_f1(g, p, range(N_CLASSES))
        acc = float(np.mean(g == p))
        # sentiment given the gold aspect: restrict to gold-mentioned rows, choose among POS/NEG/NEU only
        if probs is not None:
            sp = np.argmax(np.asarray(probs)[:, j, 1:], axis=1) + 1
        else:
            sp = np.where(p > 0, p, 0)        # without probabilities a NOT_MENTIONED prediction counts as wrong
        sg = g[gm]
        sp = sp[gm]
        sent = multiclass_macro_f1(sg, sp, (1, 2, 3)) if len(sg) else 0.0
        pooled_sent_gold.extend(sg.tolist())
        pooled_sent_pred.extend(sp.tolist())
        per[a] = {
            "support_mentioned": int(gm.sum()), "predicted_mentioned": int(pm.sum()),
            "e2e_tp": tp, "e2e_fp": fp, "e2e_fn": fn,
            "e2e_precision": e2e[0], "e2e_recall": e2e[1], "e2e_f1": e2e[2],
            "detection_precision": det[0], "detection_recall": det[1], "detection_f1": det[2],
            "sentiment_macro_f1_gold_aspect": sent, "macro_f1_4class": mc, "accuracy": acc,
            "confusion": confusion(g, p).tolist(),
        }
        for k, v in (("tp", tp), ("fp", fp), ("fn", fn), ("dtp", dtp), ("dfp", dfp), ("dfn", dfn)):
            tot[k] += v
        if tp + fp + fn == 0:
            excluded.append(a)
        else:
            e2e_f1s.append(e2e[2])
        if dtp + dfp + dfn:
            det_f1s.append(det[2])
        mc_f1s.append(mc)
        accs.append(acc)
        if len(sg):
            sent_f1s.append(sent)
    micro = _prf(tot["tp"], tot["fp"], tot["fn"])
    dmicro = _prf(tot["dtp"], tot["dfp"], tot["dfn"])
    psg, psp = np.array(pooled_sent_gold), np.array(pooled_sent_pred)
    return {
        "n_samples": int(gold.shape[0]), "n_aspects": len(aspects),
        "n_gold_mentions": int((gold > 0).sum()), "n_pred_mentions": int((pred > 0).sum()),
        "macro_e2e_f1": float(np.mean(e2e_f1s)) if e2e_f1s else 0.0,
        "macro_e2e_precision": float(np.mean([per[a]["e2e_precision"] for a in aspects if a not in excluded])) if e2e_f1s else 0.0,
        "macro_e2e_recall": float(np.mean([per[a]["e2e_recall"] for a in aspects if a not in excluded])) if e2e_f1s else 0.0,
        "aspects_excluded_from_macro": excluded,
        "micro_e2e_precision": micro[0], "micro_e2e_recall": micro[1], "micro_e2e_f1": micro[2],
        "micro_detection_precision": dmicro[0], "micro_detection_recall": dmicro[1], "micro_detection_f1": dmicro[2],
        "macro_detection_f1": float(np.mean(det_f1s)) if det_f1s else 0.0,
        "macro_sentiment_f1_gold_aspect": float(np.mean(sent_f1s)) if sent_f1s else 0.0,
        "pooled_sentiment_macro_f1_gold_aspect": multiclass_macro_f1(psg, psp, (1, 2, 3)) if len(psg) else 0.0,
        "macro_f1_4class": float(np.mean(mc_f1s)),
        "accuracy_mean_over_aspects": float(np.mean(accs)),
        "exact_match_accuracy": float(np.mean(np.all(gold == pred, axis=1))),
        "per_aspect": per,
    }
