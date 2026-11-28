"""Versioned text preprocessing for PhoBERT and the TF-IDF baseline.

PREP_VERSION "prep-v1":
  1. Unicode NFC; tabs/newlines -> space; collapse whitespace.            (no content change)
  2. Conservative teencode -> standard word, whole-token, case-preserving.   (only unambiguous tokens)
     Negations are mapped to the standard negation ("ko"/"k"/"hông" -> "không"), never removed.
     "k" is only replaced as a standalone token, so prices such as "150k" are untouched.
  3. Emoji, punctuation, digits and text without diacritics are kept as-is (no diacritic restoration).
  4. PhoBERT only: word segmentation with VnCoreNLP-1.2 RDRSegmenter (the segmenter used for PhoBERT
     pre-training), via tools/segmenter/SegmentLines (Java). Results are cached by text hash.
The dataset files are never modified; preprocessing is applied in memory / into training_results/data/cache.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import subprocess
import tempfile
import unicodedata

from common import DATA_DIR, TOOLS_DIR

PREP_VERSION = "prep-v1"

TEENCODE = {
    "ko": "không", "k": "không", "hông": "không", "hok": "không", "khum": "không", "kg": "không",
    "đc": "được", "dc": "được", "nv": "nhân viên", "j": "gì", "r": "rồi", "rùi": "rồi", "mn": "mọi người",
    "wá": "quá", "qá": "quá", "lun": "luôn", "thui": "thôi", "mk": "mình", "mik": "mình", "trc": "trước",
    "nhìu": "nhiều", "bít": "biết", "cg": "cũng", "cũg": "cũng", "vs": "với", "thw": "thương", "thươg": "thương",
    "iu": "yêu", "đt": "điện thoại", "bh": "bây giờ", "zậy": "vậy",
}
_TOKEN_RE = re.compile(r"(?<![\w])(" + "|".join(sorted(map(re.escape, TEENCODE), key=len, reverse=True)) + r")(?![\w])",
                       re.IGNORECASE)


def normalize(text: str) -> str:
    t = unicodedata.normalize("NFC", text)
    t = re.sub(r"\s+", " ", t).strip()

    def repl(m):
        src = m.group(0)
        out = TEENCODE[src.lower()]
        return out[0].upper() + out[1:] if src[0].isupper() else out
    return _TOKEN_RE.sub(repl, t)


def _key(text):
    return hashlib.sha1((PREP_VERSION + "\x00" + text).encode("utf-8")).hexdigest()


CACHE_PATH = os.path.join(DATA_DIR, "cache", f"segmented_{PREP_VERSION}.jsonl")


def _load_cache():
    cache = {}
    if os.path.exists(CACHE_PATH):
        with open(CACHE_PATH, encoding="utf-8") as fh:
            for line in fh:
                d = json.loads(line)
                cache[d["k"]] = d["s"]
    return cache


def segment_texts(texts, java="java", xmx="2g"):
    """Normalize + segment a list of raw texts; returns the PhoBERT input strings (same order)."""
    norm = [normalize(t) for t in texts]
    cache = _load_cache()
    todo = sorted({n for n in norm if _key(n) not in cache})
    if todo:
        vdir = os.path.join(TOOLS_DIR, "VnCoreNLP")
        with tempfile.TemporaryDirectory() as td:
            fin, fout = os.path.join(td, "in.txt"), os.path.join(td, "out.txt")
            with open(fin, "w", encoding="utf-8", newline="\n") as fh:
                fh.write("\n".join(todo) + "\n")
            cp = os.pathsep.join(["VnCoreNLP-1.2.jar", os.path.join("..", "segmenter")])
            subprocess.run([java, f"-Xmx{xmx}", "-cp", cp, "SegmentLines", fin, fout], cwd=vdir, check=True,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            with open(fout, encoding="utf-8") as fh:
                out = fh.read().split("\n")
        if len(out) < len(todo):
            raise RuntimeError(f"segmenter returned {len(out)} lines for {len(todo)} inputs")
        os.makedirs(os.path.dirname(CACHE_PATH), exist_ok=True)
        with open(CACHE_PATH, "a", encoding="utf-8") as fh:
            for n, s in zip(todo, out):
                if not s.strip():
                    raise RuntimeError(f"empty segmentation for {n[:60]!r}")
                cache[_key(n)] = s
                fh.write(json.dumps({"k": _key(n), "s": s}, ensure_ascii=False) + "\n")
    return [cache[_key(n)] for n in norm]
