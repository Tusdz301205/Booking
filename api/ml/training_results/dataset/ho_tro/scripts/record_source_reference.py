#!/usr/bin/env python3
"""Record location and SHA-256 checksums of the original VLSP 2018 source (read-only; nothing is copied).

Writes ho_tro/original_reference/source_checksums.json and ho_tro/original_reference/README.md.

  python -I ho_tro/scripts/record_source_reference.py --vlsp temp/absa-vlsp-2018-main.zip --root ABSA_Dataset_Expansion
"""
import argparse
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import absa_format as F  # noqa: E402
import dataset_utils as G  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--vlsp", required=True)
    ap.add_argument("--root", required=True)
    args = ap.parse_args()
    src = G.VLSPSource(args.vlsp)
    files, rows = {}, []
    for dom in ("hotel", "restaurant"):
        for split in ("train", "dev", "test"):
            n = len(src.records(dom, split))
            for ext in ("txt", "csv"):
                raw = src.read(dom, split, ext)
                h = G.sha256_bytes(raw)
                files[src.member(dom, split, ext)] = h
                rows.append((src.member(dom, split, ext), len(raw), n, h))
    zip_sha = G.sha256_file(args.vlsp) if args.vlsp.lower().endswith(".zip") else None
    out = os.path.join(args.root, "ho_tro", "original_reference")
    os.makedirs(out, exist_ok=True)
    with open(os.path.join(out, "source_checksums.json"), "w", encoding="utf-8") as fh:
        json.dump({"source": os.path.abspath(args.vlsp), "zip_sha256": zip_sha, "files": files}, fh, indent=1)
    lines = [
        "# Original VLSP 2018 reference (not copied)",
        "",
        "This folder only records **where** the original VLSP 2018 ABSA files are and their **SHA-256** checksums.",
        "The original files were read directly from the downloaded archive and were never modified, re-saved or copied here.",
        "",
        f"- Archive: `{os.path.abspath(args.vlsp)}`",
        f"- Archive SHA-256: `{zip_sha}`" if zip_sha else "- Source is a folder, not an archive",
        f"- Members live under `{getattr(src, '_prefix', '')}` inside the archive.",
        "- Distribution: redistributed copy of the VLSP 2018 SA data from the `ds4v/absa-vlsp-2018` repository. VLSP data is",
        "  provided for research; the user stated they hold full rights for this research use. The `*-expanded` files in this",
        "  delivery contain the original train text verbatim and therefore carry the same usage terms as the original.",
        "",
        "| File (inside archive) | Bytes | Records | SHA-256 |",
        "|---|---:|---:|---|",
    ]
    lines += [f"| `{m}` | {b:,} | {n:,} | `{h}` |" for m, b, n, h in rows]
    lines += ["", "`ho_tro/scripts/validate_dataset.py` recomputes these checksums on every run and reports whether they still match."]
    with open(os.path.join(out, "README.md"), "w", encoding="utf-8", newline="\n") as fh:
        fh.write("\n".join(lines) + "\n")
    print("recorded", len(files), "files; zip", zip_sha)


if __name__ == "__main__":
    main()
