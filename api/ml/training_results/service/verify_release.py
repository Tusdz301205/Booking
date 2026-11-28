"""I1: deployment parity on frozen Test predictions; never trains or selects models."""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json

import numpy as np
import torch

from ..ml.src.data import ASPECTS, LABELS, ROOT, RUN_ROOT, SOURCE, load_data, sha256, write_json
from .predictor import CHECKPOINT_SHA256, Predictor

DEFAULT_OUTPUT = ROOT / "reports/rebuild/release_verification.json"
EVIDENCE = RUN_ROOT / "verification"
PROBABILITY_ATOL = 1e-5  # fixed technical tolerance for CPU batch-shape rounding


def verify(output=DEFAULT_OUTPUT):
    torch.set_num_threads(4)  # same CPU thread count as the frozen Test evaluation
    reference_path = RUN_ROOT / "e1_seed42/test_predictions.npz"
    lock_path = RUN_ROOT / "selection_lock.json"
    lock = json.loads(lock_path.read_text(encoding="utf-8"))
    completed = json.loads((RUN_ROOT / "e1_seed42/test_completed.json").read_text(encoding="utf-8"))
    if (lock["selected"] != "e1_seed42" or not all(lock["gates"].values())
            or lock["entries"]["e1_seed42"]["checkpoint_sha256"] != CHECKPOINT_SHA256
            or sha256(SOURCE) != lock["source_sha256"]
            or sha256(reference_path) != completed["predictions_sha256"]):
        raise RuntimeError("frozen reference identity mismatch")
    with np.load(reference_path, allow_pickle=False) as saved:
        reference = {k: saved[k].copy() for k in ("ids", "gold", "pred", "probs")}
    examples = load_data(("test",))["test"]
    ids = np.array([row.uid for row in examples])
    gold = np.array([row.labels for row in examples])
    if (len(examples) != 375 or not np.array_equal(ids, reference["ids"])
            or not np.array_equal(gold, reference["gold"])
            or reference["probs"].shape != (375, 4, 4)
            or reference["pred"].shape != (375, 4)
            or not np.isfinite(reference["probs"]).all()
            or not np.array_equal(reference["pred"], reference["probs"].argmax(-1))):
        raise RuntimeError("Test reference alignment mismatch")
    with Predictor(batch_size=32) as predictor:
        records = predictor.predict_batch([row.text for row in examples], ids.tolist())
        if len(records) != 375 or any(r["status"] != "ok" for r in records):
            raise RuntimeError("release failed one or more parity inputs")
        if [r["id"] for r in records] != ids.tolist():
            raise RuntimeError("release reordered parity inputs")
        probs = np.array([[[r["predictions"][a]["probabilities"][label] for label in LABELS]
                           for a in ASPECTS] for r in records], dtype=np.float32)
        metadata = {k: predictor.metadata[k] for k in ("model", "seed", "checkpoint_sha256",
                    "taxonomy_version", "preprocessing_version", "base_model_revision", "device", "precision")}
        java_process = predictor.segmenter.process
    closed = predictor.segmenter.closed and predictor.segmenter.process is None
    closed = closed and (java_process is None or java_process.poll() is not None)
    pred = probs.argmax(-1)
    mismatches = int(np.count_nonzero(pred != reference["pred"]))
    max_diff = float(np.max(np.abs(probs - reference["probs"])))
    probabilities_pass = bool(np.isfinite(probs).all() and max_diff <= PROBABILITY_ATOL)
    report = {"gate": "I1", "pass": mismatches == 0 and probabilities_pass and closed,
              "purpose": "technical release parity only; no training, tuning or model selection",
              "created_utc": datetime.now(timezone.utc).isoformat(), "model": metadata,
              "reviews": 375, "labels_compared": 1500, "matching_labels": 1500 - mismatches,
              "label_mismatches": mismatches, "max_probability_difference": max_diff,
              "probability_atol": PROBABILITY_ATOL, "probabilities_pass": probabilities_pass,
              "ids_and_gold_aligned": True, "segmenter_closed": closed,
              "torch_threads": torch.get_num_threads(), "batch_size": 32,
              "reference": str(reference_path.relative_to(ROOT)),
              "reference_sha256": sha256(reference_path), "source_sha256": lock["source_sha256"],
              "selection_lock_sha256": sha256(lock_path), "aspects": ASPECTS, "labels": LABELS}
    EVIDENCE.mkdir(parents=True, exist_ok=True)
    evidence_path = EVIDENCE / "release_parity_predictions.npz"
    np.savez_compressed(evidence_path, ids=ids, gold=gold, pred=pred, probs=probs)
    report["evidence"] = str(evidence_path.relative_to(ROOT))
    report["evidence_sha256"] = sha256(evidence_path)
    write_json(EVIDENCE / "release_verification.json", report)
    write_json(output, report)
    return report


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", default=str(DEFAULT_OUTPUT))
    args = parser.parse_args(argv)
    try:
        report = verify(args.output)
    except Exception as exc:
        print(json.dumps({"gate": "I1", "pass": False, "error_type": type(exc).__name__}))
        return 2
    print(json.dumps(report, ensure_ascii=True))
    return 0 if report["pass"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
