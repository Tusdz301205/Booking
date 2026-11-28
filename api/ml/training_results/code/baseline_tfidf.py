#!/usr/bin/env python3
"""E0 baseline: TF-IDF + one 4-class Logistic Regression per Beauty aspect.

  python code/baseline_tfidf.py --config configs/e0_baseline_tfidf.json

* Text: preprocess.normalize (prep-v1, no word segmentation).
* Features: word n-grams and/or char_wb n-grams. The vectorizer is fitted on TRAIN only.
* Grid search over the config grid; selection by Beauty DEV macro end-to-end F1. TEST is evaluated once,
  after the configuration is fixed. No per-epoch curves exist for this model (closed-form-ish solver).
"""
from __future__ import annotations

import argparse
import csv
import itertools
import json
import os
import sys
import time

import joblib
import numpy as np
from scipy.sparse import hstack
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import common as C  # noqa: E402
import metrics as M  # noqa: E402
from preprocess import PREP_VERSION, normalize  # noqa: E402


class Featurizer:
    def __init__(self, kind, min_df):
        self.kind = kind
        self.vecs = []
        if kind in ("word", "word+char"):
            self.vecs.append(TfidfVectorizer(analyzer="word", ngram_range=(1, 2), min_df=min_df, sublinear_tf=True,
                                             token_pattern=r"(?u)\b\w+\b", lowercase=True))
        if kind in ("char", "word+char"):
            self.vecs.append(TfidfVectorizer(analyzer="char_wb", ngram_range=(2, 5), min_df=min_df, sublinear_tf=True,
                                             lowercase=True))

    def fit_transform(self, texts):
        return hstack([v.fit_transform(texts) for v in self.vecs]).tocsr()

    def transform(self, texts):
        return hstack([v.transform(texts) for v in self.vecs]).tocsr()


def fit_predict(Xtr, ytr, Xs, C_, cw, seed):
    clfs, preds, probs = [], [], []
    for j in range(ytr.shape[1]):
        clf = LogisticRegression(C=C_, class_weight=cw, max_iter=3000, random_state=seed)
        clf.fit(Xtr, ytr[:, j])
        clfs.append(clf)
    for X in Xs:
        P = np.zeros((X.shape[0], ytr.shape[1], 4))
        for j, clf in enumerate(clfs):
            P[:, j, clf.classes_] = clf.predict_proba(X)
        probs.append(P)
        preds.append(P.argmax(-1))
    return clfs, preds, probs


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--config", required=True)
    args = ap.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    cfg = C.load_json(args.config)
    out = os.path.join(C.ROOT, cfg["output_dir"])
    for sub in ("models", "metrics", "figures", "reports", "predictions"):
        os.makedirs(os.path.join(out, sub), exist_ok=True)
    C.set_seed(cfg["seed"])
    data = {s: C.read_csv_examples(p, C.BEAUTY_ASPECTS, f"beauty-{s}") for s, p in C.BEAUTY_FILES.items()}
    texts = {s: [normalize(e.text) for e in ex] for s, ex in data.items()}
    y = {s: np.array([e.labels for e in ex]) for s, ex in data.items()}

    grid_log = []
    t0 = time.time()
    feats = {}
    for kind, min_df in itertools.product(cfg["grid"]["features"], cfg["grid"]["min_df"]):
        f = Featurizer(kind, min_df)
        Xtr = f.fit_transform(texts["train"])           # TRAIN only
        feats[(kind, min_df)] = (f, Xtr, f.transform(texts["dev"]))
    for (kind, min_df), C_, cw in itertools.product(feats, cfg["grid"]["C"], cfg["grid"]["class_weight"]):
        f, Xtr, Xdv = feats[(kind, min_df)]
        _, (pdv,), (prdv,) = fit_predict(Xtr, y["train"], [Xdv], C_, None if cw == "none" else cw, cfg["seed"])
        m = M.evaluate(y["dev"], pdv, C.BEAUTY_ASPECTS, probs=prdv)
        row = {"features": kind, "min_df": min_df, "C": C_, "class_weight": cw, "n_features": Xtr.shape[1],
               "dev_macro_e2e_f1": m["macro_e2e_f1"], "dev_micro_e2e_f1": m["micro_e2e_f1"],
               "dev_macro_f1_4class": m["macro_f1_4class"], "dev_accuracy": m["accuracy_mean_over_aspects"]}
        grid_log.append(row)
        print(json.dumps({k: (round(v, 4) if isinstance(v, float) else v) for k, v in row.items()}))
    best = max(grid_log, key=lambda r: (r["dev_macro_e2e_f1"], r["dev_micro_e2e_f1"]))
    with open(os.path.join(out, "metrics", "grid_search_dev.csv"), "w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=list(grid_log[0].keys()), lineterminator="\n")
        w.writeheader()
        w.writerows(grid_log)

    # refit the selected configuration on TRAIN, evaluate DEV and (once) TEST
    f = Featurizer(best["features"], best["min_df"])
    Xtr = f.fit_transform(texts["train"])
    Xdv, Xte = f.transform(texts["dev"]), f.transform(texts["test"])
    cw = None if best["class_weight"] == "none" else best["class_weight"]
    clfs, (ptr, pdv, pte), (prtr, prdv, prte) = fit_predict(Xtr, y["train"], [Xtr, Xdv, Xte], best["C"], cw, cfg["seed"])
    final = {"train": M.evaluate(y["train"], ptr, C.BEAUTY_ASPECTS, probs=prtr),
             "dev": M.evaluate(y["dev"], pdv, C.BEAUTY_ASPECTS, probs=prdv),
             "test": M.evaluate(y["test"], pte, C.BEAUTY_ASPECTS, probs=prte)}
    C.save_json({"beauty": final["dev"]}, os.path.join(out, "metrics", "dev_metrics.json"))
    C.save_json({"dev": {"beauty": final["dev"]}, "test": {"beauty": final["test"]}, "train": {"beauty": final["train"]}},
                os.path.join(out, "metrics", "final_metrics.json"))
    joblib.dump({"featurizer": f, "classifiers": clfs, "aspects": C.BEAUTY_ASPECTS, "labels": C.LABELS,
                 "preprocessing": PREP_VERSION, "selected": best}, os.path.join(out, "models", "tfidf_logreg.joblib"))
    for split, pred, prob in (("dev", pdv, prdv), ("test", pte, prte)):
        with open(os.path.join(out, "predictions", f"beauty_{split}_predictions.csv"), "w", encoding="utf-8", newline="") as fh:
            w = csv.writer(fh, lineterminator="\n")
            asp = C.BEAUTY_ASPECTS
            w.writerow(["uid", "text", *[f"gold_{a}" for a in asp], *[f"pred_{a}" for a in asp],
                        *[f"prob_{a}_{l}" for a in asp for l in C.LABELS]])
            for i, e in enumerate(data[split]):
                w.writerow([e.uid, e.text, *y[split][i].tolist(), *pred[i].tolist(), *[f"{x:.5f}" for x in prob[i].reshape(-1)]])
    # reload check
    obj = joblib.load(os.path.join(out, "models", "tfidf_logreg.joblib"))
    X2 = obj["featurizer"].transform(texts["test"])
    re_pred = np.stack([c.predict(X2) for c in obj["classifiers"]], axis=1)
    run_info = {"experiment": cfg["experiment"], "config": cfg, "selected": best, "grid_size": len(grid_log),
                "preprocessing": PREP_VERSION, "fit_seconds_total": round(time.time() - t0, 1),
                "reload_predictions_identical": bool((re_pred == pte).all()),
                "counts": {s: len(v) for s, v in data.items()}}
    C.save_json(run_info, os.path.join(out, "metrics", "run_info.json"))
    print("selected:", best)
    for s in ("dev", "test"):
        print(s, {k: round(final[s][k], 4) for k in ("macro_e2e_f1", "micro_e2e_f1", "macro_f1_4class",
                                                      "accuracy_mean_over_aspects", "macro_sentiment_f1_gold_aspect")})
    print("reload identical:", run_info["reload_predictions_identical"])


if __name__ == "__main__":
    main()
