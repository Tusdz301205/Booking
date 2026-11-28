"""Step 2: re-validate the prepared datasets and write overlap-filtered VLSP training files.

Writes (training_results/data/):
  vlsp_{hotel,restaurant}_{original,expanded}_train_filtered.csv   (uid, Review, <aspect columns>)
  data_validation.json                                              (all checks + counts)
Nothing in dataset/ or the VLSP archive is modified.
"""
from __future__ import annotations

import collections
import csv
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import common as C  # noqa: E402
import dataset_utils as DU  # noqa: E402  (dataset/scripts, read-only)


def label_dist(examples, aspects):
    out = {}
    for j, a in enumerate(aspects):
        c = collections.Counter(e.labels[j] for e in examples)
        out[a] = {C.LABELS[k]: c.get(k, 0) for k in range(4)}
    return out


def cross_dups(a, b):
    keys_b = {DU.norm_key(e.text): e.uid for e in b}
    idx = DU.ShingleIndex(max_df=10 ** 9)
    for e in b:
        idx.add(e.uid, DU.shingles(e.text))
    exact, near = [], []
    for e in a:
        k = DU.norm_key(e.text)
        if k in keys_b:
            exact.append((e.uid, keys_b[k]))
            continue
        hits = idx.query(DU.shingles(e.text))
        if hits:
            near.append((e.uid, hits[0][0], hits[0][1]))
    return exact, near


def write_examples(path, examples, aspects):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="") as fh:
        w = csv.writer(fh, lineterminator="\n")
        w.writerow(["uid", "Review", *aspects])
        for e in examples:
            w.writerow([e.uid, e.text, *e.labels])


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    report = {"checks": {}, "counts": {}, "filtering": {}, "distributions": {}}
    manifest = C.load_json(C.MANIFEST_JSON)
    expected = {os.path.basename(d["path_csv"]): d["records"] for d in manifest["datasets"]}

    # 1-7: existence, readability (UTF-8 decode + strict CSV parser), header order, labels in 0..3
    beauty = {}
    for split, path in C.BEAUTY_FILES.items():
        report["checks"][f"beauty_{split}_exists"] = os.path.exists(path)
        beauty[split] = C.read_csv_examples(path, C.BEAUTY_ASPECTS, f"beauty-{split}")
        report["counts"][f"beauty_{split}"] = {"records": len(beauty[split]),
                                               "manifest": expected.get(os.path.basename(path))}
    report["checks"]["beauty_counts_match_manifest"] = all(
        v["records"] == v["manifest"] for k, v in report["counts"].items() if k.startswith("beauty"))
    expanded = {d: C.read_csv_examples(p, C.ASPECTS[d], f"vlsp-{d}-expanded") for d, p in C.VLSP_EXPANDED.items()}
    official = {(d, s): C.vlsp_official(d, s) for d in ("hotel", "restaurant") for s in ("train", "dev", "test")}
    for d in ("hotel", "restaurant"):
        report["counts"][f"vlsp_{d}_expanded"] = {"records": len(expanded[d]),
                                                  "manifest": expected.get(os.path.basename(C.VLSP_EXPANDED[d]))}
        for s in ("train", "dev", "test"):
            report["counts"][f"vlsp_{d}_official_{s}"] = len(official[(d, s)])
    report["checks"]["all_files_parse_utf8_header_labels"] = True   # read_csv_examples raises otherwise

    # expanded = official train (same ids, same text/labels) + augmented
    for d in ("hotel", "restaurant"):
        orig = official[(d, "train")]
        same = all(a.text == b.text and a.labels == b.labels for a, b in zip(expanded[d][:len(orig)], orig))
        report["checks"][f"vlsp_{d}_expanded_prefix_is_official_train"] = same

    # 4.1 overlap filtering
    overlap_ids = collections.defaultdict(set)
    with open(C.OVERLAP_CSV, encoding="utf-8") as fh:
        for row in csv.DictReader(fh):
            overlap_ids[row["domain"]].add(int(row["official_train_id"]))
    prov_parent = {}
    with open(C.PROVENANCE_CSV, encoding="utf-8") as fh:
        for row in csv.DictReader(fh):
            if row["expanded_file"]:
                prov_parent[(row["domain"], int(row["expanded_txt_id"]))] = row
    for d in ("hotel", "restaurant"):
        n_orig = len(official[(d, "train")])
        cap = "Hotel" if d == "hotel" else "Restaurant"
        orig_f = [e for i, e in enumerate(official[(d, "train")], start=1) if i not in overlap_ids[d]]
        exp_f, dropped_aug = [], []
        for i, e in enumerate(expanded[d], start=1):
            if i <= n_orig:
                if i in overlap_ids[d]:
                    continue
            else:
                row = prov_parent.get((d, i))
                parents = {int(p.split("#")[1]) for p in row["parent_review_ids"].split(";") if p} if row else set()
                if parents & overlap_ids[d]:
                    dropped_aug.append(i)
                    continue
            exp_f.append(C.Example(f"vlsp-{d}-expanded#{i}", e.text, e.labels))
        for e, i in zip(orig_f, [i for i in range(1, n_orig + 1) if i not in overlap_ids[d]]):
            e.uid = f"vlsp-{d}-train#{i}"
        write_examples(os.path.join(C.DATA_DIR, f"vlsp_{d}_original_train_filtered.csv"), orig_f, C.ASPECTS[d])
        write_examples(os.path.join(C.DATA_DIR, f"vlsp_{d}_expanded_train_filtered.csv"), exp_f, C.ASPECTS[d])
        report["filtering"][d] = {
            "overlap_ids_listed": len(overlap_ids[d]), "overlap_ids": sorted(overlap_ids[d]),
            "original_train_before": n_orig, "original_train_after": len(orig_f),
            "expanded_train_before": len(expanded[d]), "expanded_train_after": len(exp_f),
            "augmented_dropped_because_parent_in_overlap": dropped_aug,
        }
        # re-check: filtered train vs official dev/test
        for s in ("dev", "test"):
            ex, nr = cross_dups(exp_f, official[(d, s)])
            report["checks"][f"vlsp_{d}_expanded_filtered_vs_{s}_exact"] = len(ex)
            report["checks"][f"vlsp_{d}_expanded_filtered_vs_{s}_near"] = len(nr)
        report["distributions"][f"vlsp_{d}_expanded_filtered"] = label_dist(exp_f, C.ASPECTS[d])

    # 8 distributions
    for s, ex in beauty.items():
        report["distributions"][f"beauty_{s}"] = label_dist(ex, C.BEAUTY_ASPECTS)
    # 9-10 duplicates between Beauty splits
    for a, b in (("train", "dev"), ("train", "test"), ("dev", "test")):
        ex, nr = cross_dups(beauty[a], beauty[b])
        report["checks"][f"beauty_{a}_vs_{b}_exact"] = len(ex)
        report["checks"][f"beauty_{a}_vs_{b}_near"] = len(nr)
    # 11 review queue not in any training/eval file
    with open(C.REVIEW_QUEUE_CSV, encoding="utf-8") as fh:
        queue = [r["text"] for r in csv.DictReader(fh)]
    qkeys = {DU.norm_key(t) for t in queue}
    all_files = [e for s in beauty.values() for e in s] + [e for d in expanded.values() for e in d]
    report["checks"]["review_queue_items"] = len(queue)
    report["checks"]["review_queue_items_found_in_data"] = sum(1 for e in all_files if DU.norm_key(e.text) in qkeys)
    # 12 synthetic flagged in metadata
    with open(C.PROVENANCE_CSV, encoding="utf-8") as fh:
        prov = list(csv.DictReader(fh))
    report["checks"]["provenance_rows"] = len(prov)
    report["checks"]["all_generated_rows_human_verified_false"] = all(r["human_verified"] == "false" for r in prov)
    report["checks"]["all_generated_rows_label_source_ai_generated"] = all(r["label_source"] == "ai_generated" for r in prov)
    report["checks"]["manifest_human_verified_false_everywhere"] = all(
        d["status"]["HUMAN_VERIFIED"] is False for d in manifest["datasets"])
    report["note_file_names"] = ("training_directions.json was renamed to training_setups.json in the dataset step; "
                                 "beauty files are 1-/2-/3-BeautyServices-ABSA-*.csv")
    C.save_json(report, os.path.join(C.DATA_DIR, "data_validation.json"))
    for k, v in report["checks"].items():
        print(f"{k}: {v}")
    for d, f in report["filtering"].items():
        print(d, {k: v for k, v in f.items() if k != "overlap_ids"})


if __name__ == "__main__":
    main()
