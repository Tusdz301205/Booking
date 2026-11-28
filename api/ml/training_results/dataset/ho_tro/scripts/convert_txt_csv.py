#!/usr/bin/env python3
"""Convert between VLSP-style TXT and CSV, and verify lossless round trips.

Taxonomy is given explicitly (hotel | restaurant | beauty); it is never guessed from Entity#Attribute
syntax, so the 4-aspect Beauty taxonomy is handled by the same tested code path.

  python -I ho_tro/scripts/convert_txt_csv.py txt2csv  IN.txt  OUT.csv  --taxonomy beauty
  python -I ho_tro/scripts/convert_txt_csv.py csv2txt  IN.csv  OUT.txt  --taxonomy hotel
  python -I ho_tro/scripts/convert_txt_csv.py roundtrip IN.txt [--csv IN.csv] --taxonomy restaurant

Round trip = TXT -> CSV -> TXT -> parse, comparing review text and the label SET of every record
(TXT label order is not representable in CSV, so order is compared only against canonical order).
Exit code 0 only if nothing is lost.
"""
import argparse
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import absa_format as F  # noqa: E402


def roundtrip(txt_path, aspects, csv_path=None):
    recs, problems, info = F.parse_txt(txt_path, aspects, strict=False)
    issues = [f"TXT parse problem line {ln}: {msg}" for ln, msg in problems
              if "outside canonical" not in msg and "duplicate label" not in msg]
    notes = [f"TXT note line {ln}: {msg}" for ln, msg in problems
             if "outside canonical" in msg or "duplicate label" in msg]
    csv_text = F.format_csv(recs, aspects)
    _, back, cprob, _ = F.parse_csv(csv_text.encode("utf-8"), aspects)
    issues += [f"CSV re-parse problem row {ln}: {m}" for ln, m in cprob]
    txt2 = F.format_txt(back, aspects, start_id=recs[0].rid if recs else 1)
    recs2, p2, _ = F.parse_txt(txt2.encode("utf-8"), aspects, strict=True)
    issues += [f"canonical TXT problem line {ln}: {m}" for ln, m in p2]
    if len(recs2) != len(recs):
        issues.append(f"record count changed {len(recs)} -> {len(recs2)}")
    for a, b in zip(recs, recs2):
        if a.text != b.text:
            issues.append(f"#{a.rid}: text changed")
        if a.label_set() != b.label_set():
            issues.append(f"#{a.rid}: labels changed")
    ids = [r.rid for r in recs]
    if ids and ids != list(range(ids[0], ids[0] + len(ids))):
        issues.append("record ids are not contiguous")
    if len(set(ids)) != len(ids):
        issues.append("duplicate record ids")
    if csv_path:
        _, given, gprob, _ = F.parse_csv(csv_path, aspects)
        issues += [f"given CSV problem row {ln}: {m}" for ln, m in gprob]
        issues += ["given CSV vs TXT: " + m for m in F.compare_txt_csv(recs, given, aspects)]
    return {"records": len(recs), "issues": issues, "notes": notes, "bom": info["bom"],
            "canonical_label_order": sum(r.labels == F.canonical_labels(r.labels, aspects) for r in recs)}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("mode", choices=["txt2csv", "csv2txt", "roundtrip"])
    ap.add_argument("src")
    ap.add_argument("dst", nargs="?")
    ap.add_argument("--csv")
    ap.add_argument("--taxonomy", required=True, choices=sorted(F.TAXONOMIES))
    args = ap.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    aspects = F.TAXONOMIES[args.taxonomy]
    if args.mode == "txt2csv":
        recs, problems, _ = F.parse_txt(args.src, aspects, strict=False)
        F.write_utf8(args.dst, F.format_csv(recs, aspects))
        print(f"wrote {len(recs)} rows to {args.dst} ({len(problems)} parse notes)")
    elif args.mode == "csv2txt":
        header, recs, problems, _ = F.parse_csv(args.src, aspects)
        if problems:
            print("\n".join(f"row {ln}: {m}" for ln, m in problems))
            sys.exit(1)
        F.write_utf8(args.dst, F.format_txt(recs, aspects))
        print(f"wrote {len(recs)} records to {args.dst}")
    else:
        res = roundtrip(args.src, aspects, args.csv)
        for m in res["issues"][:50]:
            print("ISSUE", m)
        for m in res["notes"][:10]:
            print("NOTE ", m)
        print(f"records={res['records']} issues={len(res['issues'])} notes={len(res['notes'])}")
        sys.exit(1 if res["issues"] else 0)


if __name__ == "__main__":
    main()
