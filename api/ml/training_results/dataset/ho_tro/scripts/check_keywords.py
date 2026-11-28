#!/usr/bin/env python3
"""Lexical audit of the Beauty fragment / context / whole-review banks.

For every bank item, report lexical cues of a Beauty aspect that the item is NOT labelled with.
Each hit must either be fixed in the bank or justified in generator_data/beauty_keyword_exceptions.txt
("<item id> | <ASPECT> | <justification>"). Exit code 1 if unjustified hits remain.

Usage: python -I ho_tro/scripts/check_keywords.py [--write-report <path>]
"""
import argparse
import glob
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import dataset_utils as G  # noqa: E402


def load_allowlist(path):
    allow = {}
    if not os.path.exists(path):
        return allow
    with open(path, encoding="utf-8") as fh:
        for ln, line in enumerate(fh, 1):
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            parts = [p.strip() for p in line.split("|")]
            if len(parts) < 3 or not parts[2]:
                raise ValueError(f"allowlist line {ln} needs id | ASPECT | justification")
            allow.setdefault(parts[0], {})[parts[1]] = parts[2]
    return allow


def beauty_items():
    items = []
    for path in [os.path.join(G.DATA_DIR, f) for f in G.BEAUTY_CLAUSE_FILES] + \
            [os.path.join(G.DATA_DIR, "beauty_context.txt")]:
        for f in G.parse_bank(path, "beauty", "BF"):
            items.append((f.fid, f.kind, {a for a, _ in f.cells}, f.text, f.src))
    for path in [os.path.join(G.DATA_DIR, "beauty_handwritten_reviews.txt")]:
        for w in G.parse_whole_reviews(path, "BW"):
            if w.queue:
                continue
            items.append((w.wid, "whole", {a for a, _ in w.labels}, w.text, w.src))
    return items


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--write-report")
    args = ap.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    allow = load_allowlist(os.path.join(G.DATA_DIR, "beauty_keyword_exceptions.txt"))
    rows, unjustified, justified = [], 0, 0
    for iid, kind, labelled, text, src in beauty_items():
        extra = G.cue_hits(text) - labelled
        for a in sorted(extra):
            ok = a in allow.get(iid, {})
            justified += ok
            unjustified += not ok
            rows.append((iid, kind, a, "allowlisted" if ok else "UNJUSTIFIED", src, text))
    for r in rows:
        if r[3] == "UNJUSTIFIED":
            print(" | ".join(r))
    print(f"items={len(beauty_items())} cue_hits={len(rows)} justified={justified} unjustified={unjustified}")
    if args.write_report:
        import csv
        with open(args.write_report, "w", encoding="utf-8", newline="") as fh:
            w = csv.writer(fh, lineterminator="\n")
            w.writerow(["item_id", "kind", "unlabelled_aspect_with_cue", "status", "source", "text"])
            w.writerows(rows)
    sys.exit(1 if unjustified else 0)


if __name__ == "__main__":
    main()
