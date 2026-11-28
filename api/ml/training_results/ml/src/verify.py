"""Run D, M1, M2 without fitting or evaluating a new model on Test."""
from __future__ import annotations
import csv
import json
import time
import numpy as np
from transformers import AutoTokenizer
from .data import ASPECTS, MODEL_CACHE, ROOT, RUN_ROOT, load_data, sha256, verify_data, write_json
from .metrics import evaluate
from .segmenter import PersistentSegmenter, legacy_batch


def main():
    card = verify_data()
    examples = [e for split in load_data(("train", "dev", "test")).values() for e in split]
    start = time.perf_counter()
    legacy = legacy_batch([e.text for e in examples], RUN_ROOT / "verification/legacy_batch")
    batch_seconds = time.perf_counter() - start
    start = time.perf_counter()
    with PersistentSegmenter() as worker:
        stream = worker.segment_many([e.text for e in examples])
        restarts = worker.restarts
    stream_seconds = time.perf_counter() - start
    different = [e.uid for e, a, b in zip(examples, legacy, stream) if a != b]
    selected = legacy if different else stream
    tokenizer = AutoTokenizer.from_pretrained(str(MODEL_CACHE), local_files_only=True)
    lengths = [len(tokenizer(t, truncation=False)["input_ids"]) for t in selected]
    prepared = {e.uid: s for e, s in zip(examples, selected)}
    write_json(RUN_ROOT / "prepared_segments.json", {"source_sha256": card["source_sha256"], "texts": prepared})
    m1 = {"n": len(examples), "identical": len(examples) - len(different), "different_ids": different,
          "persistent": not different, "pass": not different, "fallback": "legacy_batch" if different else None,
          "legacy_seconds": batch_seconds, "persistent_seconds": stream_seconds, "restarts": restarts,
          "token_lengths": {"max": max(lengths), "mean": float(np.mean(lengths)),
                            "p95": float(np.percentile(lengths, 95)), "truncated_at_256": sum(v > 256 for v in lengths)}}
    old_predictions = ROOT / "phobert_beauty/seed42/predictions/beauty_test_predictions.csv"
    with old_predictions.open(encoding="utf-8-sig", newline="") as f:
        rows = list(csv.DictReader(f))
    gold = np.array([[int(r['gold_' + a]) for a in ASPECTS] for r in rows])
    pred = np.array([[int(r['pred_' + a]) for a in ASPECTS] for r in rows])
    result = evaluate(gold, pred, ASPECTS)
    original = json.loads((ROOT / "phobert_beauty/seed42/metrics/final_metrics.json").read_text(encoding="utf-8"))["test"]["beauty"]
    expected = {"macro_e2e_f1": .8740, "accuracy_mean_over_aspects": .9147, "exact_match_accuracy": .7387}
    m2 = {"pass": all(round(result[k], 4) == expected[k] == round(original[k], 4) for k in expected),
          "computed": {k: result[k] for k in expected}, "reference": expected,
          "metrics_sha256": sha256(ROOT / "ml/src/metrics.py"),
          "original_metrics_sha256": sha256(ROOT / "code/metrics.py"),
          "predictions_sha256": sha256(old_predictions)}
    write_json(RUN_ROOT / "verification/equivalence.json", {"M1": m1, "M2": m2})
    print(json.dumps({"M1": m1, "M2": m2}, ensure_ascii=False), flush=True)
    if not m2["pass"]:
        raise RuntimeError("metric equivalence failed")


if __name__ == "__main__":
    main()
