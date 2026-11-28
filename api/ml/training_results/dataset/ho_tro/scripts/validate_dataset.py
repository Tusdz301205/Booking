#!/usr/bin/env python3
"""Validate ABSA_Dataset_Expansion and write metadata (quality metrics, label distribution, manifest).

Implements the 20 automated checks of the task:
  1 TXT format          2 CSV format            3 label encoding       4 label decoding
  5 domain structure    6 taxonomy-only labels  7 no missing text      8 no missing columns
  9 no duplicate ids   10 no exact duplicates  11 near duplicates     12 no leakage to dev/test
 13 column order       14 TXT<->CSV identical  15 every record parses 16 label coverage
 17 template repetition 18 provenance complete 19 no domain mixing    20 lexical semantic sanity
plus: round trip TXT->CSV->TXT, review-queue exclusion, original VLSP integrity, expanded = original + augmented.

Status levels written to the manifest:
  FORMAT_VALID, TRAINING_READY (true / CONDITIONAL / false), HUMAN_VERIFIED (always false here),
  DOMAIN_VALIDATED (always false here). The script never upgrades HUMAN_VERIFIED or DOMAIN_VALIDATED.

  python -I ho_tro/scripts/validate_dataset.py --root ABSA_Dataset_Expansion --vlsp temp/absa-vlsp-2018-main.zip
"""
import argparse
import collections
import csv
import datetime
import json
import os
import statistics
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import absa_format as F  # noqa: E402
import dataset_utils as G  # noqa: E402
import check_duplicates as CD  # noqa: E402
from convert_txt_csv import roundtrip  # noqa: E402

DATASETS = [
    ("nguon/vlsp2018_khach_san", "1_khach_san_huan_luyen_bo_sung", "hotel", "train", "augmented"),
    ("nguon/vlsp2018_khach_san", "1_khach_san_huan_luyen_day_du", "hotel", "train", "expanded"),
    ("nguon/vlsp2018_nha_hang", "1_nha_hang_huan_luyen_bo_sung", "restaurant", "train", "augmented"),
    ("nguon/vlsp2018_nha_hang", "1_nha_hang_huan_luyen_day_du", "restaurant", "train", "expanded"),
    ("nguon/vlsp2018_lam_dep", "1_huan_luyen", "beauty", "train", "synthetic"),
    ("nguon/vlsp2018_lam_dep", "2_kiem_dinh", "beauty", "dev", "synthetic"),
    ("nguon/vlsp2018_lam_dep", "3_kiem_thu", "beauty", "test", "synthetic"),
]
BEAUTY_MIN = {"train": 50, "dev": 10, "test": 10}      # per aspect x {POS, NEG, NEU, NOT_MENTIONED}
POLS = ("positive", "negative", "neutral")


def ngram_stats(texts, n_values=(1, 2, 3)):
    out = {}
    toks = [G.norm_key(t).split() for t in texts]
    for n in n_values:
        tot, uniq = 0, set()
        for tk in toks:
            grams = [" ".join(tk[i:i + n]) for i in range(len(tk) - n + 1)]
            tot += len(grams)
            uniq.update(grams)
        out[f"distinct_{n}"] = round(len(uniq) / tot, 4) if tot else 0.0
    df = collections.Counter()
    for tk in toks:
        df.update({" ".join(tk[i:i + 5]) for i in range(len(tk) - 4)})
    top = df.most_common(10)
    out["top_5gram_doc_share"] = [(g, round(c / max(len(texts), 1), 4)) for g, c in top]
    out["max_5gram_doc_share"] = round(top[0][1] / len(texts), 4) if top else 0.0
    lens = [len(t) for t in toks]
    out["words_mean"] = round(statistics.mean(lens), 1) if lens else 0
    out["words_median"] = statistics.median(lens) if lens else 0
    out["vocab_size"] = len({w for tk in toks for w in tk})
    return out


def nn_similarity(texts, sample=None):
    """Max word-bigram Jaccard of each text to any other text in the same collection."""
    shs = [G.shingles(t) for t in texts]
    inv = collections.defaultdict(list)
    for i, sh in enumerate(shs):
        for s in sh:
            inv[s].append(i)
    idxs = range(len(texts)) if sample is None else sample
    best = []
    for i in idxs:
        counts = collections.Counter()
        for s in shs[i]:
            for j in inv[s]:
                if j != i:
                    counts[j] += 1
        b = 0.0
        for j, c in counts.items():
            jac = c / (len(shs[i]) + len(shs[j]) - c)
            b = max(b, jac)
        best.append(b)
    best.sort()
    if not best:
        return {}
    return {"mean": round(statistics.mean(best), 4), "median": round(statistics.median(best), 4),
            "p95": round(best[int(0.95 * (len(best) - 1))], 4), "share_ge_0.5": round(sum(b >= 0.5 for b in best) / len(best), 4)}


def label_counts(recs, aspects):
    c = {a: collections.Counter() for a in aspects}
    for r in recs:
        d = dict(r.labels)
        for a in aspects:
            c[a][d.get(a, "not_mentioned")] += 1
    return c


def load_allowlist():
    allow = {}
    with open(os.path.join(G.DATA_DIR, "beauty_keyword_exceptions.txt"), encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if line and not line.startswith("#"):
                iid, asp = [p.strip() for p in line.split("|")[:2]]
                allow.setdefault(iid, set()).add(asp)
    return allow


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", required=True)
    ap.add_argument("--vlsp", required=True)
    args = ap.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    root = args.root
    meta = os.path.join(root, "ho_tro", "metadata")
    src = G.VLSPSource(args.vlsp)
    metrics = {"generated_at": datetime.datetime.now().isoformat(timespec="seconds"),
               "vlsp_source": os.path.abspath(args.vlsp), "datasets": {}}

    # ---------------- original integrity (read-only source must be untouched)
    audit_hashes = {}
    for dom in ("hotel", "restaurant"):
        for split in ("train", "dev", "test"):
            for ext in ("txt", "csv"):
                audit_hashes[src.member(dom, split, ext)] = G.sha256_bytes(src.read(dom, split, ext))
    ref = os.path.join(root, "ho_tro", "original_reference", "source_checksums.json")
    integrity = {"zip_sha256": G.sha256_file(args.vlsp) if args.vlsp.lower().endswith(".zip") else None}
    if os.path.exists(ref):
        with open(ref, encoding="utf-8") as fh:
            recorded = json.load(fh)
        integrity["matches_recorded_checksums"] = recorded.get("files") == audit_hashes and \
            (integrity["zip_sha256"] is None or recorded.get("zip_sha256") == integrity["zip_sha256"])
    else:
        integrity["matches_recorded_checksums"] = None
    integrity["files"] = audit_hashes
    metrics["original_integrity"] = integrity

    # ---------------- provenance
    prov = {}
    with open(os.path.join(meta, "generation_provenance.csv"), encoding="utf-8") as fh:
        for row in csv.DictReader(fh):
            prov[(row["file"], int(row["txt_id"]))] = row
            if row["expanded_file"]:
                prov[(row["expanded_file"], int(row["expanded_txt_id"]))] = row
    queue_keys = set()
    with open(os.path.join(meta, "review_queue.csv"), encoding="utf-8") as fh:
        queue_rows = list(csv.DictReader(fh))
    queue_keys = {G.norm_key(q["text"]) for q in queue_rows}
    allow = load_allowlist()

    # ---------------- duplicates / leakage
    dup_rep, overlap_rows = CD.run(root, args.vlsp)
    with open(os.path.join(meta, "duplicate_report.json"), "w", encoding="utf-8") as fh:
        json.dump(dup_rep, fh, ensure_ascii=False, indent=1)
    with open(os.path.join(meta, "vlsp_train_overlap_with_dev_test.csv"), "w", encoding="utf-8", newline="") as fh:
        w = csv.writer(fh, lineterminator="\n")
        w.writerow(["domain", "official_train_id", "eval_split", "eval_id", "match_type", "jaccard"])
        w.writerows(overlap_rows)
    leak_by = {r["pair"]: r for r in dup_rep["cross"]}
    official_overlap = {d: sorted({int(r[1]) for r in overlap_rows if r[0] == d}) for d in ("hotel", "restaurant")}

    dist_rows = []
    manifest = {"name": "ABSA_Dataset_Expansion", "created": metrics["generated_at"][:10],
                "statement": "VLSP-format expansion for ABSA experiments. All generated text and labels are "
                             "AI-authored (label by construction / author judgement); none is human-annotated.",
                "status_definitions": {
                    "FORMAT_VALID": "correct TXT/CSV structure and label representation",
                    "TRAINING_READY": "technical training can run under the stated configuration",
                    "HUMAN_VERIFIED": "checked by humans under a published procedure (not done)",
                    "DOMAIN_VALIDATED": "performance measured on real beauty-service reviews with trusted labels (not done)"},
                "original_reference": "ho_tro/original_reference/README.md", "datasets": []}

    vlsp_train_cache = {d: src.records(d, "train") for d in ("hotel", "restaurant")}
    vlsp_texts_for_div = {d: [r.text for r in vlsp_train_cache[d]] for d in vlsp_train_cache}

    for folder, base, tax, split, kind in DATASETS:
        aspects = F.TAXONOMIES[tax]
        tpath = os.path.join(root, folder, base + ".txt")
        cpath = os.path.join(root, folder, base + ".csv")
        name = f"{folder}/{base}"
        m = {"txt": base + ".txt", "csv": base + ".csv", "taxonomy": tax, "split": split, "kind": kind}
        trecs, tprob, tinfo = F.parse_txt(tpath, aspects, strict=True)
        header, crecs, cprob, cinfo = F.parse_csv(cpath, aspects)
        n_orig = len(vlsp_train_cache[tax]) if kind == "expanded" else 0
        # problems inside the verbatim original part of expanded files are source properties
        src_notes = [(ln, msg) for ln, msg in tprob if kind == "expanded" and
                     any(r.line_no <= ln <= r.line_no + 3 for r in trecs[:n_orig])] if kind == "expanded" else []
        src_lines = {ln for ln, _ in src_notes}
        new_tprob = [(ln, msg) for ln, msg in tprob if ln not in src_lines]
        checks = {}
        checks["01_txt_format"] = not new_tprob and tinfo["bom"] and tinfo["crlf"] == 0
        checks["02_csv_format"] = not cprob and not cinfo["bom"] and cinfo["crlf"] == 0
        enc_ok = all(F.vector_to_labels(r.vector(aspects), aspects) == F.canonical_labels(r.labels, aspects)
                     for r in trecs)
        checks["03_label_encoding"] = enc_ok
        checks["04_label_decoding"] = all(set(F.vector_to_labels(c.vector(aspects), aspects)) == c.label_set()
                                          for c in crecs)
        checks["05_domain_structure"] = header == ["Review", *aspects] and folder.startswith(
            {"hotel": "vlsp2018_hotel", "restaurant": "vlsp2018_restaurant", "beauty": "beauty_services"}[tax])
        checks["06_taxonomy_only"] = not any("outside taxonomy" in msg for _, msg in tprob)
        checks["07_no_missing_text"] = all(r.text.strip() for r in trecs) and all(c.text.strip() for c in crecs)
        checks["08_no_missing_columns"] = not any("fields" in msg for _, msg in cprob)
        ids = [r.rid for r in trecs]
        checks["09_unique_contiguous_ids"] = ids == list(range(1, len(ids) + 1))
        keys = collections.Counter(G.norm_key(r.text) for r in trecs[n_orig:])
        orig_keys = {G.norm_key(r.text) for r in trecs[:n_orig]}
        new_exact = sum(c - 1 for c in keys.values() if c > 1) + sum(1 for k in keys if k in orig_keys)
        m["exact_duplicates_added"] = new_exact
        if kind == "expanded":
            m["exact_duplicates_in_original_part"] = sum(
                c - 1 for c in collections.Counter(G.norm_key(r.text) for r in trecs[:n_orig]).values() if c > 1)
        checks["10_no_exact_duplicates_added"] = new_exact == 0
        dupkey = {"nguon/vlsp2018_khach_san": "hotel_aug", "nguon/vlsp2018_nha_hang": "restaurant_aug"}.get(folder)
        if tax == "beauty":
            dupkey = f"beauty_{split}"
        wf = dup_rep["within_file"].get(dupkey, {})
        checks["11_no_near_duplicates_in_generated"] = wf.get("near_duplicate_pairs", 0) == 0
        if tax == "beauty":
            leaks = [r for r in dup_rep["cross"] if f"beauty_{split}" in r["pair"]]
        else:
            leaks = [r for r in dup_rep["cross"] if r["pair"].startswith(f"{tax}_augmented")]
        checks["12_no_leakage_to_eval"] = sum(r["exact"] + r["near"] for r in leaks) == 0
        checks["13_column_order"] = header == ["Review", *aspects]
        cmp_issues = F.compare_txt_csv(trecs, crecs, aspects)
        checks["14_txt_csv_identical"] = not cmp_issues
        checks["15_all_records_parse"] = len(trecs) == len(crecs) and len(trecs) == ids[-1] if ids else False
        rt = roundtrip(tpath, aspects, cpath)
        checks["roundtrip_txt_csv_txt"] = not rt["issues"]
        lc = label_counts(trecs, aspects)
        # coverage
        if tax == "beauty":
            short = {f"{a}|{p}": lc[a][p] for a in aspects for p in (*POLS, "not_mentioned") if lc[a][p] < BEAUTY_MIN[split]}
            checks["16_label_coverage"] = not short
            m["coverage_below_minimum"] = short
        else:
            zero = [f"{a}|{p}" for a in aspects for p in POLS if lc[a][p] == 0]
            lt10 = [f"{a}|{p}" for a in aspects for p in POLS if 0 < lc[a][p] < 10]
            m["cells_with_zero_examples"] = zero
            m["cells_with_1_to_9_examples"] = lt10
            checks["16_label_coverage"] = True   # informational for VLSP (the official data also has empty cells)
        # template repetition / diversity
        gen_recs = trecs[n_orig:]
        texts = [r.text for r in gen_recs]
        div = ngram_stats(texts)
        div["nearest_neighbour_bigram_jaccard"] = nn_similarity(texts)
        prov_rows = [prov.get((base + ".txt", r.rid)) for r in gen_recs]
        items = collections.Counter()
        combos = set()
        for row in prov_rows:
            if row and row["bank_item_ids"]:
                its = row["bank_item_ids"].split(";")
                items.update(its)
                combos.add(frozenset(its))
        div["bank_items_used"] = len(items)
        div["max_uses_of_one_bank_item"] = max(items.values()) if items else 0
        div["mean_uses_per_bank_item"] = round(statistics.mean(items.values()), 2) if items else 0
        div["unique_item_combinations_share"] = round(len(combos) / max(1, sum(1 for row in prov_rows if row and row["bank_item_ids"])), 4)
        m["diversity"] = div
        max_share = div["max_5gram_doc_share"]
        checks["17_template_repetition_ok"] = max_share <= 0.05 and div["nearest_neighbour_bigram_jaccard"].get("p95", 0) < G.NEAR_DUP_JACCARD
        # provenance
        bad_prov = 0
        for r, row in zip(gen_recs, prov_rows):
            if row is None or row["text_sha1"] != G.short_hash(r.text, 40) or not row["method"] or \
                    not row["generator_version"] or row["human_verified"] != "false":
                bad_prov += 1
        m["records_without_valid_provenance"] = bad_prov
        checks["18_provenance_complete"] = bad_prov == 0
        mix = [r.rid for r in gen_recs if G.DOMAIN_FORBIDDEN[tax].search(r.text)]
        m["domain_mixing_suspects"] = mix[:20]
        checks["19_no_domain_mixing"] = not mix
        # lexical semantic sanity (Beauty only; texts without diacritics are not checkable lexically)
        if tax == "beauty":
            unexplained, checkable = [], 0
            for r, row in zip(gen_recs, prov_rows):
                if G.strip_diacritics(r.text) == r.text:
                    continue
                checkable += 1
                extra = G.cue_hits(r.text) - {a for a, _ in r.labels}
                its = row["bank_item_ids"].split(";") if row and row["bank_item_ids"] else []
                for it in its:
                    extra -= allow.get(it, set())
                # teencode / typo variants can hide or create cues; only report, never relabel
                if extra:
                    unexplained.append((r.rid, sorted(extra)))
            m["semantic_lexical_check"] = {"checkable_records": checkable, "unexplained_flags": len(unexplained),
                                           "examples": unexplained[:10]}
            checks["20_semantic_lexical_sanity"] = not unexplained
        else:
            m["semantic_lexical_check"] = "labels by construction from audited VLSP-taxonomy fragments; no lexical cue model for 34/12 cells"
            checks["20_semantic_lexical_sanity"] = True
        in_queue = sum(1 for r in gen_recs if G.norm_key(r.text) in queue_keys)
        checks["review_queue_excluded"] = in_queue == 0
        if kind == "expanded":
            orig = vlsp_train_cache[tax]
            same = len(trecs) >= n_orig and all(a.text == b.text and a.label_set() == b.label_set() and a.rid == b.rid
                                                for a, b in zip(trecs[:n_orig], orig))
            raw_csv = open(cpath, encoding="utf-8").read()
            csv_prefix = raw_csv.startswith(src.read(tax, "train", "csv").decode("utf-8"))
            aug = F.parse_txt(os.path.join(root, folder, base.replace("day_du", "bo_sung") + ".txt"), aspects)[0]
            tail_ok = len(trecs) - n_orig == len(aug) and all(
                a.text == b.text and a.label_set() == b.label_set() for a, b in zip(trecs[n_orig:], aug))
            checks["expanded_equals_original_plus_augmented"] = same and csv_prefix and tail_ok
            m["original_records"] = n_orig
            m["augmented_records"] = len(trecs) - n_orig
            m["source_layout_notes_in_original_part"] = [msg for _, msg in src_notes]
            m["official_split_overlap_train_ids"] = official_overlap[tax]
        m["records"] = len(trecs)
        m["txt_sha256"] = G.sha256_file(tpath)
        m["csv_sha256"] = G.sha256_file(cpath)
        m["label_pairs"] = sum(len(r.labels) for r in trecs)
        m["labels_per_review"] = dict(sorted(collections.Counter(len(r.labels) for r in trecs).items()))
        m["methods"] = dict(collections.Counter(row["method"] for row in prov_rows if row))
        m["checks"] = checks
        format_valid = all(checks[k] for k in ("01_txt_format", "02_csv_format", "03_label_encoding",
                                               "04_label_decoding", "05_domain_structure", "06_taxonomy_only",
                                               "07_no_missing_text", "08_no_missing_columns",
                                               "09_unique_contiguous_ids", "13_column_order",
                                               "14_txt_csv_identical", "15_all_records_parse",
                                               "roundtrip_txt_csv_txt"))
        ready_checks = [k for k in checks if not checks[k]]
        caveats = []
        if not ready_checks and format_valid:
            training_ready = True
            if kind == "expanded" and official_overlap[tax]:
                training_ready = "CONDITIONAL"
                caveats.append(f"official VLSP train contains {len(official_overlap[tax])} review(s) that are exact/near "
                               f"duplicates of official dev/test (source property, kept unchanged); drop ids listed in "
                               f"ho_tro/metadata/vlsp_train_overlap_with_dev_test.csv for a leakage-free run")
        else:
            training_ready = False
        if tax == "beauty":
            caveats.append("synthetic AI-authored text and labels; use only for pilot training / research")
        if kind == "augmented":
            caveats.append("augmentation add-on; train together with the official train (use the expanded file)")
        m["status"] = {"FORMAT_VALID": format_valid, "TRAINING_READY": training_ready,
                       "HUMAN_VERIFIED": False, "DOMAIN_VALIDATED": False,
                       "failed_checks": ready_checks, "caveats": caveats}
        metrics["datasets"][name] = m
        for a in aspects:
            dist_rows.append([name, split, a, lc[a]["positive"], lc[a]["negative"], lc[a]["neutral"],
                              lc[a]["not_mentioned"], len(trecs)])
        manifest["datasets"].append({
            "path_txt": f"{folder}/{base}.txt", "path_csv": f"{folder}/{base}.csv", "taxonomy": tax,
            "label_columns": aspects, "split": split, "kind": kind, "records": len(trecs),
            "original_vlsp_records": n_orig, "generated_records": len(trecs) - n_orig,
            "txt_sha256": m["txt_sha256"], "csv_sha256": m["csv_sha256"], "methods": m["methods"],
            "status": m["status"]})
        print(f"{name}: records={len(trecs)} FORMAT_VALID={format_valid} TRAINING_READY={training_ready} "
              f"failed={ready_checks}")

    # reference diversity of the official train (context for the generated numbers)
    metrics["reference_official_train_diversity"] = {}
    for d, texts in vlsp_texts_for_div.items():
        ref_div = ngram_stats(texts)
        ref_div["nearest_neighbour_bigram_jaccard"] = nn_similarity(texts)
        metrics["reference_official_train_diversity"][d] = ref_div
    metrics["review_queue"] = {"records": len(queue_rows),
                               "by_source": dict(collections.Counter(q["source"] for q in queue_rows))}
    metrics["duplicates_and_leakage"] = {"leakage_into_evaluation": dup_rep["leakage_into_evaluation"],
                                         "duplicates_inside_generated_files": dup_rep["duplicates_inside_generated_files"],
                                         "cross": dup_rep["cross"], "source_property": dup_rep["source_property"],
                                         "informational": dup_rep["informational"]}
    manifest["review_queue"] = {"path": "ho_tro/metadata/review_queue.csv", "records": len(queue_rows),
                                "included_in_dataset_files": False}
    manifest["provenance"] = "ho_tro/metadata/generation_provenance.csv"
    with open(os.path.join(meta, "quality_metrics.json"), "w", encoding="utf-8") as fh:
        json.dump(metrics, fh, ensure_ascii=False, indent=1)
    with open(os.path.join(meta, "label_distribution.csv"), "w", encoding="utf-8", newline="") as fh:
        w = csv.writer(fh, lineterminator="\n")
        w.writerow(["dataset", "split", "aspect", "positive", "negative", "neutral", "not_mentioned", "records"])
        w.writerows(dist_rows)
        # official reference rows for comparison
        for d in ("hotel", "restaurant"):
            for sp in ("train", "dev", "test"):
                recs = src.records(d, sp)
                lc = label_counts(recs, F.TAXONOMIES[d])
                for a in F.TAXONOMIES[d]:
                    w.writerow([f"OFFICIAL VLSP2018 {d} (reference, unchanged)", sp, a, lc[a]["positive"],
                                lc[a]["negative"], lc[a]["neutral"], lc[a]["not_mentioned"], len(recs)])
    with open(os.path.join(meta, "dataset_manifest.json"), "w", encoding="utf-8") as fh:
        json.dump(manifest, fh, ensure_ascii=False, indent=1)
    bad = [n for n, m in metrics["datasets"].items() if not m["status"]["FORMAT_VALID"]]
    print("original integrity:", integrity["matches_recorded_checksums"])
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
