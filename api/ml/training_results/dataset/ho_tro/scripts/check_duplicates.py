#!/usr/bin/env python3
"""Exact / near-duplicate and leakage checks for ABSA_Dataset_Expansion.

Near duplicate = word-bigram Jaccard >= 0.60 on a normalised key (lowercase, no diacritics, no
punctuation/emoji), or >= 0.90 containment when the shorter text has >= 6 bigrams.

Checks
  * exact + near duplicates inside every generated file
  * Beauty: train vs dev vs test (exact + near)                     -> leakage between synthetic splits
  * VLSP: augmented vs official dev/test (exact + near)             -> leakage into the benchmark
  * VLSP: official train vs official dev/test (exact + near)        -> property of the source split (reported)
  * VLSP: augmented vs official train (near, informational: rewrites are expected to be close to parents)

  python -I ho_tro/scripts/check_duplicates.py --root ABSA_Dataset_Expansion --vlsp temp/absa-vlsp-2018-main.zip
"""
import argparse
import collections
import csv
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import absa_format as F  # noqa: E402
import dataset_utils as G  # noqa: E402

FILES = {
    "hotel_aug": ("nguon/vlsp2018_khach_san/1_khach_san_huan_luyen_bo_sung.txt", "hotel"),
    "restaurant_aug": ("nguon/vlsp2018_nha_hang/1_nha_hang_huan_luyen_bo_sung.txt", "restaurant"),
    "beauty_train": ("nguon/vlsp2018_lam_dep/1_huan_luyen.txt", "beauty"),
    "beauty_dev": ("nguon/vlsp2018_lam_dep/2_kiem_dinh.txt", "beauty"),
    "beauty_test": ("nguon/vlsp2018_lam_dep/3_kiem_thu.txt", "beauty"),
}


def load(root, key):
    rel, tax = FILES[key]
    recs, _, _ = F.parse_txt(os.path.join(root, rel), F.TAXONOMIES[tax], strict=False)
    return recs


def within(recs, name):
    keys = collections.defaultdict(list)
    for r in recs:
        keys[G.norm_key(r.text)].append(r.rid)
    exact = [ids for ids in keys.values() if len(ids) > 1]
    idx = G.ShingleIndex(max_df=10 ** 9)
    near = []
    for r in recs:
        sh = G.shingles(r.text)
        for other, j in idx.query(sh):
            near.append((name, other, r.rid, j))
        idx.add(r.rid, sh)
    return exact, near


def cross(a_recs, b_recs, a_name, b_name):
    b_keys = {G.norm_key(r.text): r.rid for r in b_recs}
    idx = G.ShingleIndex(max_df=10 ** 9)
    for r in b_recs:
        idx.add(r.rid, G.shingles(r.text))
    exact, near = [], []
    for r in a_recs:
        k = G.norm_key(r.text)
        if k in b_keys:
            exact.append((r.rid, b_keys[k]))
            continue
        hits = idx.query(G.shingles(r.text))
        if hits:
            near.append((r.rid, hits[0][0], hits[0][1]))
    return {"pair": f"{a_name} vs {b_name}", "exact": len(exact), "near": len(near),
            "exact_examples": exact[:10], "near_examples": near[:10]}, exact, near


def run(root, vlsp):
    src = G.VLSPSource(vlsp)
    rep = {"method": {"normalisation": "NFC, lowercase, diacritics removed, punctuation/emoji removed",
                      "near_duplicate": f"word-bigram Jaccard >= {G.NEAR_DUP_JACCARD} or containment >= "
                                        f"{G.NEAR_DUP_CONTAIN} (shorter text >= {G.NEAR_DUP_CONTAIN_MIN} bigrams)"},
           "within_file": {}, "cross": [], "source_property": [], "informational": []}
    data = {k: load(root, k) for k in FILES}
    for k, recs in data.items():
        exact, near = within(recs, k)
        rep["within_file"][k] = {"records": len(recs), "exact_duplicate_groups": len(exact),
                                 "near_duplicate_pairs": len(near), "near_examples": near[:5]}
    for a, b in (("beauty_train", "beauty_dev"), ("beauty_train", "beauty_test"), ("beauty_dev", "beauty_test")):
        res, _, _ = cross(data[a], data[b], a, b)
        rep["cross"].append(res)
    overlap_rows = []
    for dom in ("hotel", "restaurant"):
        train = src.records(dom, "train")
        for split in ("dev", "test"):
            ev = src.records(dom, split)
            res, _, _ = cross(data[f"{dom}_aug"], ev, f"{dom}_augmented", f"VLSP {dom} {split}")
            rep["cross"].append(res)
            res2, ex2, nr2 = cross(train, ev, f"VLSP {dom} train (official)", f"VLSP {dom} {split}")
            rep["source_property"].append(res2)
            for tid, eid in ex2:
                overlap_rows.append((dom, tid, split, eid, "exact_normalised", 1.0))
            for tid, eid, j in nr2:
                overlap_rows.append((dom, tid, split, eid, "near_duplicate", j))
        res3, _, _ = cross(data[f"{dom}_aug"], train, f"{dom}_augmented", f"VLSP {dom} train (official)")
        rep["informational"].append(res3)
    rep["leakage_into_evaluation"] = sum(r["exact"] + r["near"] for r in rep["cross"])
    rep["duplicates_inside_generated_files"] = sum(v["exact_duplicate_groups"] + v["near_duplicate_pairs"]
                                                   for v in rep["within_file"].values())
    return rep, overlap_rows


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", required=True)
    ap.add_argument("--vlsp", required=True)
    args = ap.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    rep, overlap_rows = run(args.root, args.vlsp)
    meta = os.path.join(args.root, "ho_tro", "metadata")
    with open(os.path.join(meta, "duplicate_report.json"), "w", encoding="utf-8") as fh:
        json.dump(rep, fh, ensure_ascii=False, indent=1)
    with open(os.path.join(meta, "vlsp_train_overlap_with_dev_test.csv"), "w", encoding="utf-8", newline="") as fh:
        w = csv.writer(fh, lineterminator="\n")
        w.writerow(["domain", "official_train_id", "eval_split", "eval_id", "match_type", "jaccard"])
        w.writerows(overlap_rows)
    for r in rep["cross"]:
        print(f"{r['pair']}: exact={r['exact']} near={r['near']}")
    for r in rep["source_property"]:
        print(f"[source] {r['pair']}: exact={r['exact']} near={r['near']}")
    for k, v in rep["within_file"].items():
        print(f"[within] {k}: exact_groups={v['exact_duplicate_groups']} near_pairs={v['near_duplicate_pairs']}")
    print(f"leakage_into_evaluation={rep['leakage_into_evaluation']} "
          f"duplicates_inside_generated_files={rep['duplicates_inside_generated_files']}")
    sys.exit(1 if rep["leakage_into_evaluation"] or rep["duplicates_inside_generated_files"] else 0)


if __name__ == "__main__":
    main()
