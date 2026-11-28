"""Shared parser / serializer for VLSP-2018-style ABSA files.

Supports three taxonomies:
  * hotel       - VLSP 2018 Hotel, 34 Entity#Attribute columns (original order)
  * restaurant  - VLSP 2018 Restaurant, 12 Entity#Attribute columns (original order)
  * beauty      - Beauty Services ABSA, 4 flat aspects (NOT a VLSP taxonomy)

TXT record layout (as in the original VLSP files):
    #<id>
    <review text on one line>
    {ASPECT, polarity}, {ASPECT, polarity}, ...
    <blank line>

CSV layout: header ``Review,<aspect columns...>``; values 0 = not mentioned,
1 = positive, 2 = negative, 3 = neutral.

Standard library only.
"""
from __future__ import annotations

import csv
import io
import re
from dataclasses import dataclass, field

HOTEL_ASPECTS = [
    "FACILITIES#CLEANLINESS", "FACILITIES#COMFORT", "FACILITIES#DESIGN&FEATURES",
    "FACILITIES#GENERAL", "FACILITIES#MISCELLANEOUS", "FACILITIES#PRICES",
    "FACILITIES#QUALITY", "FOOD&DRINKS#MISCELLANEOUS", "FOOD&DRINKS#PRICES",
    "FOOD&DRINKS#QUALITY", "FOOD&DRINKS#STYLE&OPTIONS", "HOTEL#CLEANLINESS",
    "HOTEL#COMFORT", "HOTEL#DESIGN&FEATURES", "HOTEL#GENERAL", "HOTEL#MISCELLANEOUS",
    "HOTEL#PRICES", "HOTEL#QUALITY", "LOCATION#GENERAL", "ROOMS#CLEANLINESS",
    "ROOMS#COMFORT", "ROOMS#DESIGN&FEATURES", "ROOMS#GENERAL", "ROOMS#MISCELLANEOUS",
    "ROOMS#PRICES", "ROOMS#QUALITY", "ROOM_AMENITIES#CLEANLINESS",
    "ROOM_AMENITIES#COMFORT", "ROOM_AMENITIES#DESIGN&FEATURES", "ROOM_AMENITIES#GENERAL",
    "ROOM_AMENITIES#MISCELLANEOUS", "ROOM_AMENITIES#PRICES", "ROOM_AMENITIES#QUALITY",
    "SERVICE#GENERAL",
]
RESTAURANT_ASPECTS = [
    "AMBIENCE#GENERAL", "DRINKS#PRICES", "DRINKS#QUALITY", "DRINKS#STYLE&OPTIONS",
    "FOOD#PRICES", "FOOD#QUALITY", "FOOD#STYLE&OPTIONS", "LOCATION#GENERAL",
    "RESTAURANT#GENERAL", "RESTAURANT#MISCELLANEOUS", "RESTAURANT#PRICES",
    "SERVICE#GENERAL",
]
BEAUTY_ASPECTS = ["SERVICE_QUALITY", "STAFF_ATTITUDE", "WAIT_TIME", "PRICE"]

TAXONOMIES = {
    "hotel": HOTEL_ASPECTS,
    "restaurant": RESTAURANT_ASPECTS,
    "beauty": BEAUTY_ASPECTS,
}

INDEX_TO_POLARITY = {0: None, 1: "positive", 2: "negative", 3: "neutral"}
POLARITY_TO_INDEX = {"positive": 1, "negative": 2, "neutral": 3}
# Beauty Services task-level names for the same codes.
INDEX_TO_BEAUTY_NAME = {0: "NOT_MENTIONED", 1: "POS", 2: "NEG", 3: "NEU"}

_ID_RE = re.compile(r"^#(\d+)$")
_LABEL_RE = re.compile(r"\{([^{}]*)\}")
_PAIR_RE = re.compile(r"^\s*([^,{}]+?)\s*,\s*([^,{}]+?)\s*$")


class FormatError(ValueError):
    pass


@dataclass
class Record:
    rid: int | None
    text: str
    labels: list = field(default_factory=list)  # [(aspect, polarity_str)] in file order
    line_no: int = 0

    def vector(self, aspects):
        d = {a: POLARITY_TO_INDEX[p] for a, p in self.labels}
        return [d.get(a, 0) for a in aspects]

    def label_set(self):
        return frozenset(self.labels)


def detect_taxonomy(header):
    for name, aspects in TAXONOMIES.items():
        if header == ["Review", *aspects]:
            return name
    raise FormatError(f"CSV header matches no known taxonomy: {header[:4]}...")


def labels_to_line(labels):
    return ", ".join(f"{{{a}, {p}}}" for a, p in labels)


def canonical_labels(labels, aspects):
    order = {a: i for i, a in enumerate(aspects)}
    return sorted(labels, key=lambda ap: order[ap[0]])


def vector_to_labels(vec, aspects):
    return [(a, INDEX_TO_POLARITY[v]) for a, v in zip(aspects, vec) if v]


def parse_label_line(line, aspects, strict=True):
    """Return [(aspect, polarity)] and a list of problems found."""
    problems = []
    labels = []
    allowed = set(aspects)
    matches = list(_LABEL_RE.finditer(line))
    rebuilt = ", ".join(m.group(0) for m in matches)
    if strict and rebuilt != line.strip():
        problems.append("label line has text outside canonical '{A, p}, {A, p}' layout")
    seen = {}
    for m in matches:
        pm = _PAIR_RE.match(m.group(1))
        if not pm:
            problems.append(f"unparseable label {m.group(0)!r}")
            continue
        aspect, pol = pm.group(1), pm.group(2)
        if aspect not in allowed:
            problems.append(f"aspect outside taxonomy: {aspect!r}")
            continue
        if pol not in POLARITY_TO_INDEX:
            problems.append(f"unknown polarity {pol!r}")
            continue
        if aspect in seen:
            if seen[aspect] != pol:
                problems.append(f"conflicting polarity for {aspect}: {seen[aspect]} vs {pol}")
            else:
                problems.append(f"duplicate label {aspect}")
            continue
        seen[aspect] = pol
        labels.append((aspect, pol))
    return labels, problems


def read_text(path):
    """Accept a filesystem path or raw bytes (e.g. a member read from the VLSP zip)."""
    if isinstance(path, (bytes, bytearray)):
        raw = bytes(path)
    else:
        with open(path, "rb") as fh:
            raw = fh.read()
    info = {
        "bytes": len(raw),
        "bom": raw.startswith(b"\xef\xbb\xbf"),
        "crlf": raw.count(b"\r\n"),
        "cr": raw.count(b"\r"),
        "ends_with_newline": raw.endswith(b"\n"),
    }
    text = raw.decode("utf-8-sig")  # raises on invalid UTF-8
    return text, info


def parse_txt(path, aspects, strict=True):
    """Line-based TXT parser (does not rely on blank-line splitting)."""
    text, info = read_text(path)
    lines = text.split("\n")
    records, problems = [], []
    i, n = 0, len(lines)
    while i < n:
        line = lines[i]
        if line.strip() == "":
            i += 1
            continue
        m = _ID_RE.match(line.strip())
        if not m:
            problems.append((i + 1, f"expected '#<id>' line, got {line[:60]!r}"))
            i += 1
            continue
        rid = int(m.group(1))
        if i + 1 >= n:
            problems.append((i + 1, "record truncated after id"))
            break
        review = lines[i + 1] if i + 1 < n else ""
        label_line = lines[i + 2] if i + 2 < n else ""
        if review.strip() == "":
            problems.append((i + 2, f"#{rid}: empty review text"))
        if _ID_RE.match(label_line.strip() or "x"):
            problems.append((i + 3, f"#{rid}: label line missing"))
        labels, lp = parse_label_line(label_line, aspects, strict=strict)
        for p in lp:
            problems.append((i + 3, f"#{rid}: {p}"))
        nxt = lines[i + 3] if i + 3 < n else ""
        if nxt.strip() != "":
            problems.append((i + 4, f"#{rid}: record not followed by blank line"))
        records.append(Record(rid, review.strip(), labels, i + 1))
        i += 3
    return records, problems, info


def parse_csv(path, expected_aspects=None):
    text, info = read_text(path)
    reader = csv.reader(io.StringIO(text, newline=""))
    rows = list(reader)
    if not rows:
        raise FormatError("empty CSV")
    header = rows[0]
    problems = []
    if expected_aspects is not None and header != ["Review", *expected_aspects]:
        problems.append((1, "header differs from expected taxonomy/order"))
    aspects = header[1:]
    records = []
    for ln, row in enumerate(rows[1:], start=2):
        if len(row) != len(header):
            problems.append((ln, f"expected {len(header)} fields, got {len(row)}"))
            continue
        vals = []
        for a, v in zip(aspects, row[1:]):
            if v not in ("0", "1", "2", "3"):
                problems.append((ln, f"invalid value {v!r} in column {a}"))
                v = "0"
            vals.append(int(v))
        if row[0].strip() == "":
            problems.append((ln, "empty review text"))
        records.append(Record(None, row[0], vector_to_labels(vals, aspects), ln))
    return header, records, problems, info


def format_txt(records, aspects, start_id=1, keep_order=False, bom=True):
    out = io.StringIO()
    if bom:
        out.write("﻿")
    chunks = []
    for k, r in enumerate(records):
        rid = start_id + k
        labels = r.labels if keep_order else canonical_labels(r.labels, aspects)
        if "\n" in r.text or "\r" in r.text:
            raise FormatError(f"review text contains a newline: {r.text[:40]!r}")
        chunks.append(f"#{rid}\n{r.text}\n{labels_to_line(labels)}\n")
    out.write("\n".join(chunks))
    return out.getvalue()


def format_csv(records, aspects):
    out = io.StringIO()
    w = csv.writer(out, lineterminator="\n", quoting=csv.QUOTE_MINIMAL)
    w.writerow(["Review", *aspects])
    for r in records:
        w.writerow([r.text, *r.vector(aspects)])
    return out.getvalue()


def write_utf8(path, content):
    with open(path, "w", encoding="utf-8", newline="") as fh:
        fh.write(content)


def compare_txt_csv(txt_records, csv_records, aspects):
    """Return list of mismatch descriptions (empty = consistent)."""
    issues = []
    if len(txt_records) != len(csv_records):
        issues.append(f"record count differs: txt={len(txt_records)} csv={len(csv_records)}")
    for k, (t, c) in enumerate(zip(txt_records, csv_records)):
        if t.text != c.text.strip():
            issues.append(f"row {k + 1} (#{t.rid}): text differs")
        if t.vector(aspects) != c.vector(aspects):
            issues.append(f"row {k + 1} (#{t.rid}): labels differ")
    return issues
