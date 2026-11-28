#!/usr/bin/env python3
"""A4 — run E1 on the GlowMe demo reviews (AI-written, fictional) and describe the predictions.

    python run_demo.py --demo-root <restored-historical-package>  # CPU, seed 42

Source (read only, never imported into a database by this script):
  <demo-root>/01-data/reviews/reviews.jsonl                    (all demo reviews)
  <demo-root>/01-data/other-modules/ml-absa/inference-input.jsonl (reviews with text)
The author-intent labels (*.NOT-GOLD.*) are NOT read. They use a different 12-category taxonomy and are not
human gold, so no accuracy or F1 is computed here.

Outputs: outputs/demo_predictions.csv, outputs/demo_summary.json
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import inference as I  # noqa: E402
import batch_inference as B  # noqa: E402

WAIT_CUE = re.compile(r"(?<!\w)(chờ|đợi|lượt|trễ|muộn|đúng giờ|xếp hàng|cho lau|doi)(?!\w)", re.IGNORECASE)
HOURS_OR_DURATION = re.compile(r"(?<!\w)(mở cửa|giờ mở|tới \d+ giờ|đến \d+ giờ|tiếng|phút|lâu|nhanh)(?!\w)", re.IGNORECASE)


def load_demo(root):
    reviews_path = os.path.join(root, "01-data", "reviews", "reviews.jsonl")
    input_path = os.path.join(root, "01-data", "other-modules", "ml-absa", "inference-input.jsonl")
    for p in (reviews_path, input_path):
        if not os.path.isfile(p):
            raise B.InputFileError(f"demo file not found: {p}")
    reviews = [json.loads(l) for l in open(reviews_path, encoding="utf-8") if l.strip()]
    inputs = [json.loads(l) for l in open(input_path, encoding="utf-8") if l.strip()]
    with_text = [r for r in reviews if isinstance(r.get("comment"), str) and r["comment"].strip()]
    by_id = {r["id"]: r for r in reviews}
    provenance = {
        "all_synthetic_authored": all(r["provenance"]["origin"] == "SYNTHETIC_AUTHORED" for r in reviews),
        "any_real_customer_content": any(r["provenance"]["realCustomerContent"] for r in reviews),
        "any_human_gold": any(r["provenance"]["isHumanGold"] for r in reviews),
        "authors": sorted({r["provenance"]["author"] for r in reviews}),
    }
    consistency = {
        "reviews_jsonl_total": len(reviews), "reviews_with_text": len(with_text),
        "rating_only_reviews": len(reviews) - len(with_text),
        "inference_input_rows": len(inputs),
        "inference_ids_equal_reviews_with_text": sorted(x["reviewRef"] for x in inputs) == sorted(r["id"] for r in with_text),
        "inference_text_equals_review_comment": all(by_id[x["reviewRef"]]["comment"] == x["text"] for x in inputs),
        "explanation_389_vs_379": "389 demo reviews exist; 10 are star-rating only (comment null), so 379 have text to analyse",
    }
    return inputs, provenance, consistency, {"reviews": reviews_path, "inference_input": input_path}


def describe(records, inputs):
    ok = [(r, x) for r, x in zip(records, inputs) if r["status"] == "ok"]
    maxp = lambda r, a: max(r["predictions"][a]["probabilities"].values())  # noqa: E731
    cells = [(maxp(r, a), r["id"], a, r["predictions"][a]["label"], x["text"]) for r, x in ok for a in I.ASPECTS]
    mentioned = [c for c in cells if c[3] != "NOT_MENTIONED"]
    low = sorted(cells)[:12]
    high_mentioned = sorted(mentioned, reverse=True)[:8]
    all_nm = [(r["id"], x["text"]) for r, x in ok if all(r["predictions"][a]["label"] == "NOT_MENTIONED" for a in I.ASPECTS)]
    wait_suspect = [(r["id"], r["predictions"]["WAIT_TIME"]["label"], round(maxp(r, "WAIT_TIME"), 4), x["text"])
                    for r, x in ok if r["predictions"]["WAIT_TIME"]["label"] != "NOT_MENTIONED"
                    and not WAIT_CUE.search(x["text"]) and HOURS_OR_DURATION.search(x["text"])]
    n_mentioned = {}
    for r, _ in ok:
        k = sum(r["predictions"][a]["label"] != "NOT_MENTIONED" for a in I.ASPECTS)
        n_mentioned[k] = n_mentioned.get(k, 0) + 1
    fmt = lambda c: {"id": c[1], "aspect": c[2], "label": c[3], "max_softmax": round(c[0], 4), "text": c[4]}  # noqa: E731
    return {
        "aspects_predicted_per_review": dict(sorted(n_mentioned.items())),
        "mean_max_softmax_per_aspect": {a: round(sum(maxp(r, a) for r, _ in ok) / len(ok), 4) for a in I.ASPECTS},
        "cells_with_max_softmax_below_0.6": sum(c[0] < 0.6 for c in cells),
        "lowest_max_softmax_cells": [fmt(c) for c in low],
        "highest_max_softmax_mentioned_cells": [fmt(c) for c in high_mentioned],
        "reviews_predicted_all_not_mentioned": [{"id": i, "text": t} for i, t in all_nm],
        "wait_time_predicted_without_wait_cue_but_with_hours_or_duration_words": [
            {"id": i, "label": lab, "max_softmax": p, "text": t} for i, lab, p, t in wait_suspect],
        "heuristic_note": "keyword screens only flag rows to read; they are not labels and do not measure accuracy",
    }


def main(argv=None):
    ap = argparse.ArgumentParser(description="E1 inference on the GlowMe demo reviews (no accuracy/F1).")
    ap.add_argument("--demo-root", required=True, help="Explicit path to an externally restored historical Phase A dataset; the old temp package has been retired")
    ap.add_argument("--seed", type=int, default=I.DEFAULT_SEED, choices=sorted(I.CHECKPOINTS))
    ap.add_argument("--device", default="cpu")
    ap.add_argument("--batch-size", type=int, default=32)
    ap.add_argument("--output-csv", default=os.path.join(HERE, "outputs", "demo_predictions.csv"))
    ap.add_argument("--output-summary", default=os.path.join(HERE, "outputs", "demo_summary.json"))
    args = ap.parse_args(argv)
    sys.stdout.reconfigure(encoding="utf-8")
    try:
        inputs, provenance, consistency, sources = load_demo(args.demo_root)
    except B.InputFileError as exc:
        print(json.dumps({"status": "BLOCKED", "reason": str(exc)}, ensure_ascii=False))
        return 2
    t0 = time.perf_counter()
    predictor = I.E1Predictor(seed=args.seed, device=args.device, batch_size=args.batch_size)
    load_s = time.perf_counter() - t0
    texts, ids = [x["text"] for x in inputs], [x["reviewRef"] for x in inputs]
    t0 = time.perf_counter()
    records = predictor.predict_batch(texts, ids)
    infer_s = time.perf_counter() - t0
    B.write_outputs(records, predictor.metadata, output_csv=args.output_csv, include_text=True, texts=texts)
    summary = {
        "task": "A4 demo inference", "status": "COMPLETED",
        "data_nature": "AI-written fictional demo reviews (Claude Opus 5.5); not real customers, not human gold",
        "not_measured": "accuracy/F1: the demo NOT-GOLD labels use another taxonomy and are not human-verified",
        "sources": {k: os.path.relpath(v, os.path.dirname(I.TRAINING_RESULTS)).replace(os.sep, "/") for k, v in sources.items()},
        "provenance_check": provenance, "count_check": consistency,
        "model": predictor.metadata, "model_load_s": round(load_s, 2),
        "inference": {"reviews_submitted": len(texts), "inference_s_incl_segmentation": round(infer_s, 2),
                      "ms_per_review": round(1000 * infer_s / len(texts), 1), "device": args.device, "batch_size": args.batch_size,
                      "segmenter_calls": predictor.segmenter.calls},
        "summary": B.summarize(records), "observations": describe(records, inputs),
    }
    os.makedirs(os.path.dirname(I.guard_output_path(args.output_summary)), exist_ok=True)
    with open(args.output_summary, "w", encoding="utf-8") as fh:
        json.dump(summary, fh, ensure_ascii=False, indent=1)
    print(json.dumps({"processed": summary["summary"]["ok"], "errors": summary["summary"]["errors"],
                      "inference_s": summary["inference"]["inference_s_incl_segmentation"],
                      "distribution": summary["summary"]["label_distribution"]}, ensure_ascii=False, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())
