#!/usr/bin/env python3
"""Batch inference with checkpoint E1 from a CSV or JSONL file; writes JSON and/or CSV.

    python batch_inference.py --input reviews.csv --text-column text --id-column id \
        --output-csv outputs/preds.csv --output-json outputs/preds.json

A bad row (empty text, whitespace only, non-string, control characters, too long) becomes an output row with
status=error and an error code. The other rows are still predicted. File-level problems stop the run with
a clear message:
  exit 2  input file missing/unreadable or required column absent
  exit 3  checkpoint missing or model loading failed
  exit 4  VnCoreNLP segmenter failed (e.g. no Java)
Review text is not printed to the console. The CSV output omits it unless --include-text is given.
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
import inference as I  # noqa: E402


class InputFileError(I.InferenceError):
    code = "INPUT_FILE_ERROR"
    exit_code = 2


def read_rows(path, text_column, id_column=None):
    """Return (texts, ids). CSV (UTF-8, BOM allowed) or JSONL. Missing file/column -> InputFileError."""
    if not os.path.isfile(path):
        raise InputFileError(f"input file not found: {path}")
    ext = os.path.splitext(path)[1].lower()
    try:
        if ext == ".csv":
            with open(path, encoding="utf-8-sig", newline="") as fh:
                reader = csv.DictReader(fh)
                columns = reader.fieldnames or []
                rows = list(reader)
        elif ext in (".jsonl", ".ndjson"):
            rows, columns = [], []
            with open(path, encoding="utf-8") as fh:
                for n, line in enumerate(fh, 1):
                    if not line.strip():
                        continue
                    item = json.loads(line)
                    if not isinstance(item, dict):
                        raise InputFileError(f"JSONL line {n} is not an object")
                    rows.append(item)
                    columns = list(dict.fromkeys([*columns, *item.keys()]))
        else:
            raise InputFileError("input must be .csv or .jsonl")
    except (UnicodeDecodeError, json.JSONDecodeError, csv.Error) as exc:
        raise InputFileError(f"cannot parse {os.path.basename(path)}: {type(exc).__name__}: {exc}") from exc
    if text_column not in columns:
        raise InputFileError(f"text column {text_column!r} not found; available columns: {columns}")
    if id_column is not None and id_column not in columns:
        raise InputFileError(f"id column {id_column!r} not found; available columns: {columns}")
    texts = [row.get(text_column) for row in rows]               # missing key in a JSONL row -> None -> row error
    ids = [row.get(id_column) if id_column else n for n, row in enumerate(rows, 1)]
    return texts, ids


def csv_header(include_text):
    head = ["id", "status", "error_code"] + (["text"] if include_text else [])
    head += [f"{a}_label" for a in I.ASPECTS] + [f"prob_{a}_{lab}" for a in I.ASPECTS for lab in I.LABELS]
    return head + ["n_tokens", "truncated"]


def csv_row(record, include_text=False, text=None):
    row = {"id": record["id"], "status": record["status"],
           "error_code": record["error"]["code"] if record["error"] else "",
           "n_tokens": record["n_tokens"] if record["n_tokens"] is not None else "",
           "truncated": record["truncated"] if record["truncated"] is not None else ""}
    if include_text:
        row["text"] = text if isinstance(text, str) else ""
    for a in I.ASPECTS:
        pred = record["predictions"][a] if record["predictions"] else None
        row[f"{a}_label"] = pred["label"] if pred else ""
        for lab in I.LABELS:
            row[f"prob_{a}_{lab}"] = f"{pred['probabilities'][lab]:.6f}" if pred else ""
    return row


def write_outputs(records, metadata, output_json=None, output_csv=None, include_text=False, texts=None):
    if output_json:
        os.makedirs(os.path.dirname(os.path.abspath(I.guard_output_path(output_json))), exist_ok=True)
        with open(output_json, "w", encoding="utf-8") as fh:
            json.dump({"metadata": metadata, "results": records}, fh, ensure_ascii=False, indent=1)
    if output_csv:
        os.makedirs(os.path.dirname(os.path.abspath(I.guard_output_path(output_csv))), exist_ok=True)
        with open(output_csv, "w", encoding="utf-8", newline="") as fh:
            writer = csv.DictWriter(fh, fieldnames=csv_header(include_text), lineterminator="\n")
            writer.writeheader()
            for i, record in enumerate(records):
                writer.writerow(csv_row(record, include_text, texts[i] if texts else None))


def summarize(records):
    ok = [r for r in records if r["status"] == "ok"]
    errors = {}
    for r in records:
        if r["error"]:
            errors[r["error"]["code"]] = errors.get(r["error"]["code"], 0) + 1
    dist = {a: {lab: sum(r["predictions"][a]["label"] == lab for r in ok) for lab in I.LABELS} for a in I.ASPECTS}
    return {"rows": len(records), "ok": len(ok), "errors": len(records) - len(ok), "error_codes": errors,
            "truncated": sum(bool(r["truncated"]) for r in ok), "label_distribution": dist}


def main(argv=None):
    ap = argparse.ArgumentParser(description="Batch E1 inference from CSV/JSONL.")
    ap.add_argument("--input", required=True)
    ap.add_argument("--text-column", default="text")
    ap.add_argument("--id-column")
    ap.add_argument("--output-json")
    ap.add_argument("--output-csv")
    ap.add_argument("--include-text", action="store_true", help="copy review text into the CSV (avoid for real reviews)")
    ap.add_argument("--seed", type=int, default=I.DEFAULT_SEED, choices=sorted(I.CHECKPOINTS))
    ap.add_argument("--checkpoint")
    ap.add_argument("--expected-sha256")
    ap.add_argument("--device", default="cpu")
    ap.add_argument("--amp", choices=["bf16"])
    ap.add_argument("--batch-size", type=int, default=32)
    ap.add_argument("--cache-dir", help="opt-in segmentation cache inside inference_readiness/ (default: none)")
    args = ap.parse_args(argv)
    if not (args.output_json or args.output_csv):
        ap.error("give --output-json and/or --output-csv")
    try:
        texts, ids = read_rows(args.input, args.text_column, args.id_column)
        t0 = time.perf_counter()
        predictor = I.E1Predictor(seed=args.seed, checkpoint=args.checkpoint, expected_sha256=args.expected_sha256,
                                  device=args.device, amp=args.amp, batch_size=args.batch_size, cache_dir=args.cache_dir)
        load_s = time.perf_counter() - t0
        t0 = time.perf_counter()
        records = predictor.predict_batch(texts, ids)
        infer_s = time.perf_counter() - t0
        write_outputs(records, predictor.metadata, args.output_json, args.output_csv, args.include_text, texts)
    except I.InferenceError as exc:
        print(json.dumps({"status": "error", "error": {"code": exc.code, "message": str(exc)}}, ensure_ascii=False),
              file=sys.stderr)
        return exc.exit_code
    summary = summarize(records)
    summary.update(model_load_s=round(load_s, 2), inference_s=round(infer_s, 2))
    print(json.dumps(summary, ensure_ascii=False), file=sys.stderr)   # counts only, never review text
    return 0


if __name__ == "__main__":
    sys.exit(main())
