"""Train E0 on train only, select on dev only; never load or evaluate test.

Run from training_results: python -m ml.src.baseline_tfidf [--config PATH]
Or from the checkout: python -m training_results.ml.src.baseline_tfidf
Requires RUN_ROOT/verification/m_gate.json with pass=true before any data load
or output creation; also refuses runs after selection_lock.json exists.

Output: RUN_ROOT/e0/{best_model.joblib,config.json,selected_config.json,
dev_metrics.json,dev_predictions.npz,dev_predictions.csv,grid_search_dev.csv,
metadata.json,run_info.json}. run_info.json is the completion marker, written
last; its best_dev_macro_e2e_f1 and checkpoint_sha256 support model selection.
dev_metrics.json is the unwrapped metrics.evaluate result. Existing output
directories (including incomplete runs) are refused, preserving all evidence.

Bundle keys: featurizer (sklearn FeatureUnion), classifiers (aspect order),
aspects, labels, preprocessing, selected. Inference must normalize raw text,
then featurizer.transform; predict_bundle returns (labels[N,A], probs[N,A,4]).
NPZ keys: ids (Unicode), gold, pred, probs. No pickle is needed to read NPZ.
"""
from __future__ import annotations

import argparse
import csv
import itertools
import json
import logging
from pathlib import Path
import time

import joblib
import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import FeatureUnion
from threadpoolctl import threadpool_limits

from .data import ASPECTS, LABELS, ROOT, RUN_ROOT, load_data, sha256, write_json
from .metrics import evaluate
from .preprocess import normalize

LOG = logging.getLogger(__name__)
EXPECTED_GRID = {
    "features": ["word", "char", "word+char"],
    "min_df": [1, 2],
    "C": [0.5, 1, 2, 4, 8, 16, 32, 64, 128, 256],
    "class_weight": ["none", "balanced"],
}


def Featurizer(kind: str, min_df: int) -> FeatureUnion:
    """Same TF-IDF settings as E0; only sklearn objects enter the checkpoint."""
    if kind not in EXPECTED_GRID["features"] or min_df not in (1, 2):
        raise ValueError("Unsupported E0 feature configuration")
    vecs = []
    if kind in ("word", "word+char"):
        vecs.append(("word", TfidfVectorizer(
            analyzer="word", ngram_range=(1, 2), min_df=min_df,
            sublinear_tf=True, token_pattern=r"(?u)\b\w+\b", lowercase=True)))
    if kind in ("char", "word+char"):
        vecs.append(("char", TfidfVectorizer(
            analyzer="char_wb", ngram_range=(2, 5), min_df=min_df,
            sublinear_tf=True, lowercase=True)))
    return FeatureUnion(vecs, n_jobs=1)


def predict_bundle(bundle: dict, normalized_texts) -> tuple[np.ndarray, np.ndarray]:
    """Predict already normalized texts, mapping missing classes to zero mass."""
    features = bundle["featurizer"].transform(normalized_texts)
    probs = np.zeros((features.shape[0], len(bundle["classifiers"]), len(LABELS)))
    for j, clf in enumerate(bundle["classifiers"]):
        probs[:, j, clf.classes_] = clf.predict_proba(features)
    return probs.argmax(-1), probs


def fit_predict(Xtr, ytr, Xs, C_, cw, seed=42):
    """Old E0 fit/predict interface; the caller limits native thread pools."""
    clfs = []
    for j in range(ytr.shape[1]):
        clf = LogisticRegression(C=C_, class_weight=cw, max_iter=3000,
                                 random_state=seed)
        clf.fit(Xtr, ytr[:, j])
        clfs.append(clf)
    preds, probs = [], []
    for X in Xs:
        probability = np.zeros((X.shape[0], ytr.shape[1], len(LABELS)))
        for j, clf in enumerate(clfs):
            probability[:, j, clf.classes_] = clf.predict_proba(X)
        probs.append(probability)
        preds.append(probability.argmax(-1))
    return clfs, preds, probs


def validate_config(cfg: dict) -> None:
    """Lock the exact 120 candidates and their historical iteration order."""
    if cfg.get("grid") != EXPECTED_GRID:
        raise ValueError("E0 requires the exact ordered 120-configuration grid")
    if cfg.get("seed") != 42 or cfg.get("max_iter") != 3000:
        raise ValueError("E0 requires seed=42 and max_iter=3000")
    if cfg.get("threads") not in (2, 4):
        raise ValueError("threads must be 2 or 4")


def run(config_path: Path | str | None = None) -> Path:
    """Execute the full grid after M approval. No test split is accessible here."""
    config_path = Path(config_path or ROOT / "ml/configs/e0_tfidf.json")
    cfg = json.loads(config_path.read_text(encoding="utf-8"))
    validate_config(cfg)
    gate_path = RUN_ROOT / "verification/m_gate.json"
    try:
        gate = json.loads(gate_path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise RuntimeError("M gate evidence is missing or invalid; E0 is blocked") from exc
    if not isinstance(gate, dict) or gate.get("pass") is not True:
        raise RuntimeError("M gate has not passed; E0 is blocked")
    if (RUN_ROOT / "selection_lock.json").exists():
        raise RuntimeError("Model selection is locked; refusing E0 training")
    out = RUN_ROOT / "e0"
    out.mkdir(parents=True, exist_ok=False)
    write_json(out / "config.json", cfg)
    write_json(out / "metadata.json", {"status": "running", "test_evaluated": False})
    start = time.perf_counter()
    data = load_data(splits=("train", "dev"))
    texts = {s: [normalize(e.text) for e in data[s]] for s in ("train", "dev")}
    gold = {s: np.asarray([e.labels for e in data[s]], dtype=np.int64)
            for s in ("train", "dev")}
    for s in ("train", "dev"):
        if gold[s].shape != (len(data[s]), len(ASPECTS)) or not len(data[s]):
            raise ValueError(f"Invalid or empty {s} labels")
        if not np.isin(gold[s], np.arange(len(LABELS))).all():
            raise ValueError(f"Invalid {s} label codes")
        ids = [e.uid for e in data[s]]
        if len(set(ids)) != len(ids):
            raise ValueError(f"Duplicate {s} IDs")
    fields = ["candidate", "features", "min_df", "C", "class_weight", "n_features",
              "dev_macro_e2e_f1", "dev_micro_e2e_f1", "dev_macro_f1_4class",
              "dev_accuracy", "fit_seconds", "elapsed_seconds"]
    best_key, best, bundle, best_metrics = None, None, None, None
    candidate = 0
    with threadpool_limits(limits=cfg["threads"]), (out / "grid_search_dev.csv").open(
            "x", encoding="utf-8", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=fields, lineterminator="\n")
        writer.writeheader()
        fh.flush()
        for kind, min_df in itertools.product(cfg["grid"]["features"], cfg["grid"]["min_df"]):
            LOG.info("Featurizing %s min_df=%s; elapsed=%.1fs", kind, min_df,
                     time.perf_counter() - start)
            f = Featurizer(kind, min_df)
            Xtr = f.fit_transform(texts["train"]).tocsr()
            Xdv = f.transform(texts["dev"]).tocsr()
            for c, cw in itertools.product(cfg["grid"]["C"], cfg["grid"]["class_weight"]):
                candidate += 1
                tick = time.perf_counter()
                clfs, (pred,), (prob,) = fit_predict(
                    Xtr, gold["train"], [Xdv], c, None if cw == "none" else cw, 42)
                m = evaluate(gold["dev"], pred, ASPECTS, probs=prob)
                row = dict(zip(fields[:6], [candidate, kind, min_df, c, cw, Xtr.shape[1]]))
                row.update(dev_macro_e2e_f1=m["macro_e2e_f1"],
                           dev_micro_e2e_f1=m["micro_e2e_f1"],
                           dev_macro_f1_4class=m["macro_f1_4class"],
                           dev_accuracy=m["accuracy_mean_over_aspects"],
                           fit_seconds=time.perf_counter() - tick,
                           elapsed_seconds=time.perf_counter() - start)
                writer.writerow(row)
                fh.flush()
                LOG.info("Grid %d/120 macro=%.6f micro=%.6f elapsed=%.1fs", candidate,
                         m["macro_e2e_f1"], m["micro_e2e_f1"], row["elapsed_seconds"])
                key = (m["macro_e2e_f1"], m["micro_e2e_f1"])
                if not np.isfinite(key).all():
                    raise ValueError("Non-finite dev selection metric")
                # Strict comparison retains the first entry on an exact double tie.
                if best_key is None or key > best_key:
                    best_key, best, best_metrics = key, row, m
                    bundle = {"featurizer": f, "classifiers": clfs, "aspects": ASPECTS,
                              "labels": LABELS, "preprocessing": "prep-v1", "selected": row}
        checkpoint = out / "best_model.joblib"
        joblib.dump(bundle, checkpoint)
        reloaded = joblib.load(checkpoint)
        pred, prob = predict_bundle(bundle, texts["dev"])
        re_pred, re_prob = predict_bundle(reloaded, texts["dev"])
        if not np.array_equal(pred, re_pred) or not np.array_equal(prob, re_prob):
            raise RuntimeError("Checkpoint reload changed dev predictions")
    write_json(out / "selected_config.json", best)
    write_json(out / "dev_metrics.json", best_metrics)
    ids = np.asarray([str(e.uid) for e in data["dev"]], dtype=str)
    np.savez_compressed(out / "dev_predictions.npz", ids=ids, gold=gold["dev"], pred=pred, probs=prob)
    with (out / "dev_predictions.csv").open("x", encoding="utf-8", newline="") as fh:
        writer = csv.writer(fh, lineterminator="\n")
        writer.writerow(["uid", "text", *[f"gold_{a}" for a in ASPECTS],
                         *[f"pred_{a}" for a in ASPECTS],
                         *[f"prob_{a}_{label}" for a in ASPECTS for label in LABELS]])
        for i, example in enumerate(data["dev"]):
            writer.writerow([example.uid, example.text, *gold["dev"][i], *pred[i], *prob[i].ravel()])
    artifacts = {p.name: sha256(p) for p in sorted(out.iterdir()) if p.name != "metadata.json"}
    info = {
        "status": "completed", "experiment": cfg["experiment"], "grid_size": candidate,
        "selected": best, "test_evaluated": False, "counts": {s: len(data[s]) for s in gold},
        "elapsed_seconds": time.perf_counter() - start, "checkpoint_sha256": sha256(checkpoint),
        "config_source_sha256": sha256(config_path), "artifact_sha256": artifacts,
        "reload_predictions_identical": True, "preprocessing": "prep-v1",
        "seed": 42, "best_dev_macro_e2e_f1": best_metrics["macro_e2e_f1"],
        "best_dev_micro_e2e_f1": best_metrics["micro_e2e_f1"],
        "seconds": time.perf_counter() - start, "config_sha256": sha256(out / "config.json"),
        "m_gate_sha256": sha256(gate_path), "test_evaluations": 0,
    }
    write_json(out / "metadata.json", info)
    write_json(out / "run_info.json", info)
    LOG.info("E0 completed in %.1fs: %s", time.perf_counter() - start, out)
    return out


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", type=Path, default=ROOT / "ml/configs/e0_tfidf.json")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    run(args.config)


if __name__ == "__main__":
    main()
