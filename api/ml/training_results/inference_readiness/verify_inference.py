#!/usr/bin/env python3
"""A3 — check that the standalone inference reproduces the stored E1 predictions on Beauty Test (synthetic).

    python verify_inference.py                      # seed 42, CPU float32 (primary check)
    python verify_inference.py --also-cuda-bf16     # also replays the training numerics on GPU

Read-only inputs:
  dataset/nguon/vlsp2018_lam_dep/3_kiem_thu.csv   (375 reviews)
  phobert_beauty/seed{S}/predictions/beauty_test_predictions.csv          (stored at training time)
  phobert_beauty/seed{S}/metrics/final_metrics.json                       (stored metrics, same seed)
  phobert_beauty/seed{S}/logs/run_info.json                               (stored token statistics)
  data/cache/segmented_prep-v1.jsonl                                      (training segmentation, read only)
Nothing is changed. The metric implementation is code/metrics.py, unmodified.
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import sys
import time

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import inference as I  # noqa: E402  (sets offline mode and the read-only import path to ../code)
import numpy as np  # noqa: E402
import common as C  # noqa: E402
import metrics as M  # noqa: E402
import preprocess as P  # noqa: E402

LABEL_METRICS = ["macro_e2e_f1", "micro_e2e_f1", "macro_e2e_precision", "macro_e2e_recall", "micro_detection_f1",
                 "macro_detection_f1", "macro_f1_4class", "accuracy_mean_over_aspects", "exact_match_accuracy"]
PROB_METRICS = ["macro_sentiment_f1_gold_aspect", "pooled_sentiment_macro_f1_gold_aspect"]


def read_stored_predictions(path):
    with open(path, encoding="utf-8", newline="") as fh:
        reader = csv.DictReader(fh)
        header = reader.fieldnames
        rows = list(reader)
    expected = (["uid", "text"] + [f"gold_{a}" for a in I.ASPECTS] + [f"pred_{a}" for a in I.ASPECTS]
                + [f"prob_{a}_{lab}" for a in I.ASPECTS for lab in I.LABELS])
    return rows, header == expected


def load_training_segmentation_cache():
    path = os.path.join(I.TRAINING_RESULTS, "data", "cache", f"segmented_{I.PREPROCESSING_VERSION}.jsonl")
    cache = {}
    with open(path, encoding="utf-8") as fh:               # read only; never appended to
        for line in fh:
            item = json.loads(line)
            cache[item["k"]] = item["s"]
    return path, cache


def compare(name, probs, stored_pred, stored_prob, uids):
    pred = probs.argmax(-1)
    match = pred == stored_pred
    diff = np.abs(probs - stored_prob)
    mismatches = [{"uid": uids[i], "aspect": I.ASPECTS[a], "stored": I.LABELS[stored_pred[i, a]],
                   "new": I.LABELS[pred[i, a]], "new_probs": [round(float(x), 5) for x in probs[i, a]],
                   "stored_probs": [float(x) for x in stored_prob[i, a]]}
                  for i, a in zip(*np.nonzero(~match))]
    return pred, {
        "run": name,
        "labels_compared": int(match.size), "labels_matching": int(match.sum()),
        "match_rate": float(match.mean()),
        "per_aspect_matching": {a: int(match[:, j].sum()) for j, a in enumerate(I.ASPECTS)},
        "reviews_fully_matching": int(match.all(axis=1).sum()),
        "probability_abs_diff": {"max": float(diff.max()), "mean": float(diff.mean()),
                                 "p99": float(np.percentile(diff, 99)),
                                 "note": "stored probabilities are rounded to 5 decimals and were produced on GPU with bf16 autocast"},
        "mismatches": mismatches,
    }


def metric_check(gold, pred, probs, stored):
    new = M.evaluate(gold, pred, list(I.ASPECTS), probs=probs)
    rows = {}
    for key in LABEL_METRICS + PROB_METRICS:
        rows[key] = {"stored": stored[key], "recomputed": new[key], "abs_diff": abs(stored[key] - new[key])}
    for a in I.ASPECTS:
        rows[f"{a}.e2e_f1"] = {"stored": stored["per_aspect"][a]["e2e_f1"], "recomputed": new["per_aspect"][a]["e2e_f1"],
                               "abs_diff": abs(stored["per_aspect"][a]["e2e_f1"] - new["per_aspect"][a]["e2e_f1"])}
    label_ok = all(rows[k]["abs_diff"] <= 1e-9 for k in rows if k not in PROB_METRICS)
    return rows, label_ok


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[1])
    ap.add_argument("--seed", type=int, default=I.DEFAULT_SEED, choices=sorted(I.CHECKPOINTS))
    ap.add_argument("--batch-size", type=int, default=64, help="64 = eval_batch_size used at training time")
    ap.add_argument("--also-cuda-bf16", action="store_true")
    ap.add_argument("--output", default=os.path.join(HERE, "outputs", "verification_report.json"))
    args = ap.parse_args(argv)
    sys.stdout.reconfigure(encoding="utf-8")
    run_dir = os.path.join(I.TRAINING_RESULTS, "phobert_beauty", f"seed{args.seed}")
    report = {"task": "A3 prediction verification", "seed": args.seed, "split": "Beauty Test (synthetic, 375 reviews)",
              "scope_note": "Reproducibility check of the software only. Beauty Test is synthetic; this is not real-review performance."}

    # 1-2. checkpoint identity
    t0 = time.perf_counter()
    predictor = I.E1Predictor(seed=args.seed, device="cpu", batch_size=args.batch_size)
    report["model_loading_cpu"] = {**predictor.load_info, "wall_s": round(time.perf_counter() - t0, 3),
                                   "metadata": predictor.metadata}

    # 3. data and stored predictions
    test = C.read_csv_examples(C.BEAUTY_FILES["test"], list(I.ASPECTS), "beauty-test")
    texts, uids = [e.text for e in test], [e.uid for e in test]
    gold = np.array([e.labels for e in test], dtype=np.int64)
    stored_rows, header_ok = read_stored_predictions(os.path.join(run_dir, "predictions", "beauty_test_predictions.csv"))
    stored_pred = np.array([[int(r[f"pred_{a}"]) for a in I.ASPECTS] for r in stored_rows], dtype=np.int64)
    stored_gold = np.array([[int(r[f"gold_{a}"]) for a in I.ASPECTS] for r in stored_rows], dtype=np.int64)
    stored_prob = np.array([[[float(r[f"prob_{a}_{lab}"]) for lab in I.LABELS] for a in I.ASPECTS] for r in stored_rows])
    report["data_consistency"] = {
        "test_reviews": len(test), "stored_rows": len(stored_rows),
        "stored_header_matches_aspect_and_label_order": header_ok,
        "uid_order_identical": [r["uid"] for r in stored_rows] == uids,
        "text_identical": [r["text"] for r in stored_rows] == texts,
        "gold_identical": bool((stored_gold == gold).all()),
        "dataset_csv_sha256": I.sha256_file(C.BEAUTY_FILES["test"]),
    }

    # 7. preprocessing: normalization, fresh VnCoreNLP segmentation vs the training cache, tokenization
    norms = [I.validate_text(t)[0] for t in texts]
    t0 = time.perf_counter()
    fresh = I.Segmenter(cache_dir=None)(norms)
    seg_s = time.perf_counter() - t0
    cache_path, train_cache = load_training_segmentation_cache()
    in_cache = [train_cache.get(P._key(n)) for n in norms]
    encoded = [I.encode(s, predictor.tokenizer) for s in fresh]
    lengths = [n for _, n, _ in encoded]
    unk = predictor.tokenizer.unk_token_id
    stored_info = C.load_json(os.path.join(run_dir, "logs", "run_info.json"))["data"]["beauty"]["test"]
    new_info = {"n": len(encoded), "truncated": int(sum(t for _, _, t in encoded)),
                "tokens_mean": float(np.mean(lengths)), "tokens_p95": float(np.percentile(lengths, 95)),
                "tokens_max": int(max(lengths)),
                "unk_token_rate": float(np.mean([np.mean([i == unk for i in ids]) for ids, _, _ in encoded]))}
    report["preprocessing"] = {
        "version": I.PREPROCESSING_VERSION, "steps": ["NFC", "whitespace collapse", "conservative teencode (code/preprocess.normalize)",
                                                      "VnCoreNLP-1.2 RDRSegmenter (fresh run, no cache)", "PhoBERT tokenizer",
                                                      f"head truncation to {I.MAX_LENGTH} keeping </s>"],
        "fresh_segmentation_seconds": round(seg_s, 2),
        "training_cache_read_only": os.path.relpath(cache_path, I.TRAINING_RESULTS).replace(os.sep, "/"),
        "segmentations_found_in_training_cache": int(sum(s is not None for s in in_cache)),
        "fresh_segmentation_identical_to_training_cache": int(sum(a == b for a, b in zip(fresh, in_cache))),
        "token_statistics_new": new_info, "token_statistics_stored_run_info": stored_info,
        "token_statistics_identical": all(abs(new_info[k] - stored_info[k]) < 1e-9 for k in new_info),
    }

    # 4-6. CPU float32 inference and label comparison
    t0 = time.perf_counter()
    probs, info = predictor.predict_probabilities(texts)
    cpu_s = time.perf_counter() - t0
    errors = [i for i, r in enumerate(info) if r["error"] is not None]
    pred, cpu_cmp = compare("cpu-float32", probs, stored_pred, stored_prob, uids)
    cpu_cmp.update(inference_seconds_incl_segmentation=round(cpu_s, 2), input_errors=len(errors), batch_size=args.batch_size)
    report["prediction_comparison"] = [cpu_cmp]

    # 8. metrics recomputed with the unmodified code/metrics.py, compared with the SAME seed's stored metrics
    stored_metrics = C.load_json(os.path.join(run_dir, "metrics", "final_metrics.json"))["test"]["beauty"]
    rows, label_ok = metric_check(gold, pred, probs, stored_metrics)
    stored_replay = M.evaluate(gold, stored_pred, list(I.ASPECTS), probs=stored_prob)
    report["metric_comparison_cpu"] = {
        "same_seed_only": f"seed {args.seed} stored test metrics; not the 3-seed mean",
        "label_based_metrics_identical": label_ok, "metrics": rows,
        "stored_predictions_replayed_through_metrics_py": {k: stored_replay[k] for k in ("macro_e2e_f1", "micro_e2e_f1")},
        "note": "sentiment-given-gold-aspect metrics use argmax over POS/NEG/NEU probabilities, so they can move "
                "slightly when probabilities differ between CPU float32 and GPU bf16 even if all labels match",
    }

    # optional: replay training numerics (GPU, bf16 autocast, batch 64)
    if args.also_cuda_bf16:
        import torch
        if not torch.cuda.is_available():
            report["prediction_comparison"].append({"run": "cuda-bf16", "status": "SKIPPED", "reason": "CUDA not available"})
        else:
            gpu = I.E1Predictor(seed=args.seed, device="cuda", amp="bf16", batch_size=args.batch_size,
                                segmenter=I.Segmenter(cache_dir=None))
            t0 = time.perf_counter()
            gprobs, _ = gpu.predict_probabilities(texts)
            gpred, gcmp = compare("cuda-bf16", gprobs, stored_pred, stored_prob, uids)
            gcmp.update(inference_seconds_incl_segmentation=round(time.perf_counter() - t0, 2),
                        gpu=torch.cuda.get_device_name(0))
            report["prediction_comparison"].append(gcmp)
            grows, glabel_ok = metric_check(gold, gpred, gprobs, stored_metrics)
            report["metric_comparison_cuda_bf16"] = {"label_based_metrics_identical": glabel_ok, "metrics": grows}

    checks = {
        "375_reviews_processed": len(test) == 375 and not errors,
        "1500_labels_compared": cpu_cmp["labels_compared"] == 1500,
        "100pct_label_match_cpu": cpu_cmp["labels_matching"] == cpu_cmp["labels_compared"],
        "label_metrics_match_same_seed": label_ok,
        "aspect_and_label_order": header_ok and list(I.ASPECTS) == list(C.BEAUTY_ASPECTS) and list(I.LABELS) == C.LABELS,
        "data_identical": all(report["data_consistency"][k] for k in ("uid_order_identical", "text_identical", "gold_identical")),
        "segmentation_identical": report["preprocessing"]["fresh_segmentation_identical_to_training_cache"] == len(test),
        "token_statistics_identical": report["preprocessing"]["token_statistics_identical"],
        "checkpoint_sha256_pinned": predictor.metadata["checkpoint_sha256"] == I.CHECKPOINTS[args.seed][1],
    }
    report["checks"] = checks
    report["status"] = "VERIFIED" if all(checks.values()) else "FAILED"
    os.makedirs(os.path.dirname(I.guard_output_path(args.output)), exist_ok=True)
    with open(args.output, "w", encoding="utf-8") as fh:
        json.dump(report, fh, ensure_ascii=False, indent=1)
    print(json.dumps({"status": report["status"], "checks": checks,
                      "labels": f"{cpu_cmp['labels_matching']}/{cpu_cmp['labels_compared']}",
                      "macro_e2e_f1": {k: round(rows['macro_e2e_f1'][k], 6) for k in ('stored', 'recomputed')},
                      "prob_max_abs_diff": round(cpu_cmp["probability_abs_diff"]["max"], 6),
                      **({"cuda_bf16": f"{report['prediction_comparison'][1].get('labels_matching')}/1500"} if args.also_cuda_bf16 else {})},
                     ensure_ascii=False, indent=1))
    return 0 if report["status"] == "VERIFIED" else 1


if __name__ == "__main__":
    sys.exit(main())
