#!/usr/bin/env python3
"""SMOKE TEST ONLY - checks that every training configuration can be loaded and encoded.

Mirrors the ds4v VLSP2018Loader path (CSV -> per-aspect polarity index -> flattened one-hot of
size n_aspects x 4) using the standard library. It trains nothing and says nothing about model
quality on real beauty-service reviews.

  python -I ho_tro/scripts/check_loading.py --root ABSA_Dataset_Expansion --vlsp temp/absa-vlsp-2018-main.zip
"""
import argparse
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import absa_format as F  # noqa: E402
import dataset_utils as G  # noqa: E402

ONEHOT = {0: [1, 0, 0, 0], 1: [0, 1, 0, 0], 2: [0, 0, 1, 0], 3: [0, 0, 0, 1]}


def encode(raw_or_path, aspects):
    header, recs, problems, _ = F.parse_csv(raw_or_path, aspects)
    if problems:
        raise SystemExit(f"CSV problems: {problems[:3]}")
    vecs = [sum((ONEHOT[v] for v in r.vector(aspects)), []) for r in recs]
    assert all(len(v) == 4 * len(aspects) for v in vecs)
    return len(recs), len(vecs[0]) if vecs else 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", required=True)
    ap.add_argument("--vlsp", required=True)
    args = ap.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    with open(os.path.join(args.root, "ho_tro", "metadata", "training_setups.json"), encoding="utf-8") as fh:
        cfg = json.load(fh)
    src = G.VLSPSource(args.vlsp)
    results = {}
    for name, d in cfg["directions"].items():
        for stage in d["stages"]:
            aspects = F.TAXONOMIES[stage["taxonomy"]]
            for part in ("train", "dev", "test"):
                ref = stage[part]
                if ref.startswith("VLSP:"):
                    _, dom, split = ref.split(":")
                    n, width = encode(src.read(dom, split, "csv"), aspects)
                else:
                    n, width = encode(os.path.join(args.root, ref), aspects)
                key = f"{name}/{stage['name']}/{part}"
                results[key] = {"file": ref, "rows": n, "flattened_onehot_width": width}
                print(f"{key:55s} rows={n:5d} width={width:3d}  <- {ref}")
    with open(os.path.join(args.root, "ho_tro", "metadata", "loading_check.json"), "w", encoding="utf-8") as fh:
        json.dump({"note": "SMOKE TEST: loading/encoding only; no training, no model-quality evidence",
                   "results": results}, fh, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
