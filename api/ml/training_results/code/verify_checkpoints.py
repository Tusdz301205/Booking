#!/usr/bin/env python3
"""Reload saved best checkpoints in a fresh process and check inference consistency.

For each Beauty run: load checkpoints/best_model.pt into a new MultiAspectPhoBERT, predict the Beauty dev
set, and compare argmax predictions with predictions/beauty_dev_predictions.csv written at training time.
Writes comparison/checkpoint_verification.json.
"""
from __future__ import annotations

import csv
import glob
import os
import sys

import numpy as np
import torch
from transformers import AutoTokenizer

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import common as C  # noqa: E402
from model import MultiAspectPhoBERT  # noqa: E402
from train_phobert import Encoded, predict  # noqa: E402


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    tok = AutoTokenizer.from_pretrained("vinai/phobert-base")
    dev = C.read_csv_examples(C.BEAUTY_FILES["dev"], C.BEAUTY_ASPECTS, "beauty-dev")
    enc = Encoded(dev, tok, 256)
    cfg = {"eval_batch_size": 64}
    results = {}
    for ckpt in sorted(glob.glob(os.path.join(C.ROOT, "phobert_*", "**", "checkpoints", "best_model.pt"), recursive=True)):
        run = os.path.dirname(os.path.dirname(ckpt))
        pred_csv = os.path.join(run, "predictions", "beauty_dev_predictions.csv")
        if not os.path.exists(pred_csv):
            continue                                   # VLSP intermediate checkpoints have no Beauty head
        model = MultiAspectPhoBERT({"beauty": 4})
        model.load_state_dict(torch.load(ckpt, map_location="cpu", weights_only=True))
        model.to(device)
        _, probs = predict(model, enc, "beauty", cfg, tok.pad_token_id, device, torch.bfloat16 if device.type == "cuda" else None)
        pred = probs.argmax(-1)
        with open(pred_csv, encoding="utf-8") as fh:
            rows = list(csv.DictReader(fh))
        saved = np.array([[int(r[f"pred_{a}"]) for a in C.BEAUTY_ASPECTS] for r in rows])
        agree = float((saved == pred).mean())
        results[os.path.relpath(run, C.ROOT)] = {"checkpoint_bytes": os.path.getsize(ckpt), "label_agreement": agree,
                                                 "rows_differing": int((saved != pred).any(axis=1).sum())}
        print(os.path.relpath(run, C.ROOT), agree)
        del model
        torch.cuda.empty_cache()
    C.save_json(results, os.path.join(C.ROOT, "comparison", "checkpoint_verification.json"))


if __name__ == "__main__":
    main()
