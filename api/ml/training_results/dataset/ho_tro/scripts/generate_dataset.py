#!/usr/bin/env python3
"""Controlled generation for ABSA_Dataset_Expansion (standard library only).

Produces
  nguon/vlsp2018_khach_san/       1_khach_san_huan_luyen_{bo_sung,day_du}.{txt,csv}
  nguon/vlsp2018_nha_hang/  1_nha_hang_huan_luyen_{bo_sung,day_du}.{txt,csv}
  nguon/vlsp2018_lam_dep/           1_huan_luyen, 2_kiem_dinh, 3_kiem_thu
  ho_tro/metadata/generation_provenance.csv, ho_tro/metadata/review_queue.csv, ho_tro/metadata/generation_stats.json

Rules enforced here
  * VLSP augmentation sources = VLSP TRAIN only (parents, conventions); dev/test are read only to
    reject leaked / near-duplicate candidates. Original files are never written.
  * Labels come from the bank item that produced each clause ("label by construction"); nothing
    is marked human-verified.
  * Beauty splits use disjoint partitions of every bank (fragments, context, whole reviews).

Usage
  python -I ho_tro/scripts/generate_dataset.py --vlsp temp/absa-vlsp-2018-main.zip --out ABSA_Dataset_Expansion
  python -I ho_tro/scripts/generate_dataset.py --vlsp ... --out <scratch dir> --pilot     (100-200 per domain)
"""
from __future__ import annotations

import argparse
import collections
import csv
import glob
import json
import math
import os
import random
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import absa_format as F  # noqa: E402
import dataset_utils as G  # noqa: E402

GENERATOR_VERSION = "generate_dataset.py 1.0"
SEED = 20261101

# ----------------------------------------------------------------------------- configuration
BEAUTY_TARGET = {"train": 2750, "dev": 360, "test": 360}     # composed reviews per split (upper bound)
BEAUTY_CAP = {"train": 12, "dev": 8, "test": 8}               # max uses of one bank item per split
VLSP_CAP = 8
VLSP_MAX = {"hotel": 900, "restaurant": 650}
VLSP_FLOORS = {
    "hotel": {"positive": 60, "negative": 60, "neutral": 25},
    "restaurant": {"positive": 100, "negative": 100, "neutral": 50},
}
RARE_TRAIN_COUNT = 10      # cells with < 10 train examples: label convention is uncertain ...
RARE_FLOOR = 25            # ... so they are only lifted to a modest floor
# Cells of these aspects describe the same thing in practice; combining them produced contradictions in the pilot.
EXCLUSIVE = {"hotel": [{"HOTEL#PRICES", "ROOMS#PRICES"}], "restaurant": [{"RESTAURANT#PRICES", "FOOD#PRICES"}]}
PILOT_N = 150

SUBTYPE_WEIGHTS = {"cut": 15, "dye": 8, "perm": 5, "straight": 3, "treat": 4, "nail": 22,
                   "massage": 9, "wash": 4, "sauna": 2, "acne": 6, "facial": 6, "peel": 2, "pigment": 2,
                   "lash": 4, "brow": 2, "laser": 2, "wax": 2, "makeup": 1.5, "lip": 0.5}
K_WEIGHTS = {0: 6, 1: 27, 2: 33, 3: 21, 4: 13}
ASPECT_W = {"SERVICE_QUALITY": 1.2, "STAFF_ATTITUDE": 1.0, "WAIT_TIME": 0.9, "PRICE": 1.0}
POL_W = {"positive": 1.0, "negative": 0.95, "neutral": 0.55}
STYLE_P = {
    "beauty": {"lowercase": 0.10, "nodiacritics": 0.06, "teencode": 0.08, "typo": 0.06, "emoji": 0.12},
    "hotel": {"lowercase": 0.12, "nodiacritics": 0.05, "teencode": 0.02, "typo": 0.05, "emoji": 0.03},
    "restaurant": {"lowercase": 0.15, "nodiacritics": 0.04, "teencode": 0.08, "typo": 0.06, "emoji": 0.15},
}

SVC = {   # generic names so the slot never contradicts a more specific clause (pilot finding)
    "cut": ["cắt tóc", "cắt tỉa tóc", "cắt tạo kiểu"],
    "dye": ["nhuộm tóc", "nhuộm màu", "nhuộm"],
    "perm": ["uốn tóc", "uốn"],
    "straight": ["duỗi tóc", "duỗi"],
    "treat": ["phục hồi tóc", "ủ phục hồi"],
    "nail": ["làm móng", "làm nail", "làm móng tay", "một bộ nail"],
    "massage": ["massage body", "massage", "liệu trình massage", "massage trị liệu"],
    "wash": ["gội đầu dưỡng sinh", "gội dưỡng sinh"],
    "sauna": ["xông hơi", "liệu trình xông hơi"],
    "acne": ["lấy nhân mụn", "nặn mụn", "trị mụn"],
    "peel": ["peel da", "thay da sinh học"],
    "facial": ["chăm sóc da mặt", "facial", "liệu trình chăm sóc da"],
    "pigment": ["trị thâm", "trị nám"],
    "lash": ["nối mi"],
    "brow": ["phun mày", "điêu khắc chân mày"],
    "laser": ["triệt lông"],
    "wax": ["wax lông", "wax"],
    "makeup": ["trang điểm", "makeup"],
    "lip": ["phun môi"],
}
STAFF = {
    "cut": ["anh thợ", "chị thợ", "bạn stylist", "anh thợ chính", "bạn nhân viên", "chị chủ tiệm"],
    "chem": ["anh thợ", "chị thợ", "bạn stylist", "chị thợ chính", "bạn nhân viên", "chị chủ tiệm"],
    "nail": ["chị làm móng", "bạn thợ nail", "em kỹ thuật viên", "bạn nhân viên", "chị chủ tiệm"],
    "spa": ["chị kỹ thuật viên", "bạn KTV", "em kỹ thuật viên", "bạn nhân viên", "chị quản lý"],
    "skin": ["chị kỹ thuật viên", "bạn KTV", "em kỹ thuật viên", "bạn nhân viên", "chị quản lý"],
    "other": ["chị kỹ thuật viên", "bạn nhân viên", "chị chủ tiệm", "em kỹ thuật viên"],
}
PRICE_RANGE = {"cut": (50, 250), "dye": (350, 1500), "perm": (400, 1500), "straight": (400, 1200),
               "treat": (150, 600), "nail": (80, 450), "massage": (150, 600), "wash": (80, 250),
               "sauna": (100, 300), "acne": (150, 500), "peel": (300, 1000), "facial": (200, 900),
               "pigment": (400, 1500), "lash": (150, 500), "brow": (1000, 3500), "laser": (200, 1500),
               "wax": (150, 600), "makeup": (300, 1500), "lip": (1500, 4000)}
DUR = {"cut": ["20 phút", "nửa tiếng", "40 phút"], "dye": ["2 tiếng", "gần 3 tiếng", "hơn 2 tiếng rưỡi"],
       "perm": ["2 tiếng rưỡi", "gần 3 tiếng", "3 tiếng"], "straight": ["3 tiếng", "gần 4 tiếng"],
       "treat": ["45 phút", "1 tiếng"], "nail": ["1 tiếng", "hơn 1 tiếng", "1 tiếng rưỡi", "45 phút"],
       "massage": ["60 phút", "90 phút", "75 phút"], "wash": ["45 phút", "1 tiếng", "70 phút"],
       "sauna": ["30 phút", "45 phút"], "acne": ["45 phút", "1 tiếng"], "peel": ["40 phút", "1 tiếng"],
       "facial": ["60 phút", "75 phút", "90 phút"], "pigment": ["45 phút", "1 tiếng"],
       "lash": ["90 phút", "2 tiếng", "1 tiếng rưỡi"], "brow": ["2 tiếng", "gần 2 tiếng rưỡi"],
       "laser": ["20 phút", "30 phút"], "wax": ["30 phút", "40 phút"], "makeup": ["45 phút", "1 tiếng"],
       "lip": ["2 tiếng", "1 tiếng rưỡi"]}
WAIT_LONG = ["gần một tiếng", "hơn 45 phút", "cả tiếng đồng hồ", "gần 40 phút", "hơn một tiếng rưỡi",
             "tận 50 phút", "gần 1 tiếng", "hơn 1 tiếng", "tận 70 phút", "cả tiếng"]
WAIT_SHORT = ["chưa tới 5 phút", "tầm 2-3 phút", "chưa đầy 5 phút", "đúng 2 phút", "vài phút", "khoảng 3 phút"]
WAIT_MID = ["khoảng 15 phút", "tầm 10-15 phút", "chừng 20 phút", "khoảng 10 phút", "tầm 15p", "hơn 10 phút"]
LATE = ["30 phút", "nửa tiếng", "40 phút", "gần một tiếng", "45 phút", "hơn nửa tiếng"]
TIMES = ["9h sáng", "10h", "2h chiều", "3 giờ chiều", "5h chiều", "7h tối", "8 giờ tối", "11h trưa", "4h"]

JOIN_SAME = [", ", ", ", " và ", ", lại còn ", ", thêm nữa ", "; "]
JOIN_POS_NEG = [" nhưng ", ", nhưng ", ", tuy nhiên ", ", có điều ", ", mỗi tội ", ", chỉ tiếc là ",
                ". Tuy vậy, ", ". Điểm trừ là "]
JOIN_NEG_POS = [" nhưng ", ", nhưng ", ", tuy nhiên ", ", bù lại ", ", được cái ", ". Bù lại, ",
                ". Điểm cộng là "]
JOIN_NEU = [", ", "; ", ", còn ", ", "]


# ----------------------------------------------------------------------------- helpers
def wchoice(rng, weights):
    items = [(k, w) for k, w in weights.items() if w > 0]
    if not items:
        return None
    tot = sum(w for _, w in items)
    r = rng.random() * tot
    for k, w in items:
        r -= w
        if r <= 0:
            return k
    return items[-1][0]


def fmt_price(rng, k):
    """k = thousand VND."""
    if k >= 1000:
        tr, rest = divmod(k, 1000)
        r100 = rest // 100
        style = rng.random()
        if r100 == 0:
            return rng.choice([f"{tr} triệu", f"{tr}tr", f"{tr}.000.000đ"])
        if style < 0.35:
            return f"{tr}tr{r100}"
        if style < 0.6:
            return f"{tr} triệu {r100}"
        if style < 0.85:
            return f"{tr}.{r100}00.000đ"
        return f"{tr},{r100} triệu"
    return rng.choice([f"{k}k", f"{k}k", f"{k} nghìn", f"{k} ngàn", f"{k}.000đ"])


def rand_price(rng, subtype):
    lo, hi = PRICE_RANGE[subtype]
    step = 5 if hi <= 300 else 10 if hi <= 1000 else 100
    if hi > 1000:
        v = rng.randrange(lo // 100, hi // 100 + 1) * 100
    else:
        v = rng.randrange(lo // step, hi // step + 1) * step
    if v < 1000 and rng.random() < 0.6:
        v = int(round(v / 50.0) * 50) or v
    return v


def fill_slots(rng, text, sv):
    for k, v in sv.items():
        text = text.replace("{" + k + "}", v)
    if "{" in text:
        raise ValueError(f"unfilled slot in {text!r}")
    return text


def beauty_slot_values(rng, subtype):
    fam = G.SUBTYPE_FAMILY[subtype]
    p = rand_price(rng, subtype)
    p2 = int(math.ceil(p * rng.uniform(1.3, 1.8) / 10.0) * 10)
    if p2 > 1000:
        p2 = int(round(p2 / 100.0) * 100)
    return {
        "svc": rng.choice(SVC[subtype]), "staff": rng.choice(STAFF[fam]),
        "price": fmt_price(rng, p), "price2": fmt_price(rng, p2),
        "wl": rng.choice(WAIT_LONG), "ws": rng.choice(WAIT_SHORT), "wm": rng.choice(WAIT_MID),
        "late": rng.choice(LATE), "time": rng.choice(TIMES), "dur": rng.choice(DUR[subtype]),
    }


def sign_of(cells):
    pols = {p for _, p in cells}
    if pols == {"positive"}:
        return 1
    if pols == {"negative"}:
        return -1
    return 0


def assemble(rng, parts):
    """parts: dicts with keys text, sign, kind ('aspect'|'OPEN'|'OFF'|'CLOSE*')."""
    out = G.upper_first(parts[0]["text"])
    used_conn = set()
    for prev, cur in zip(parts, parts[1:]):
        t = cur["text"]
        if prev["kind"] != "aspect" or cur["kind"] != "aspect":
            if cur["kind"].startswith("CLOSE"):
                sep = rng.choice([". ", ". ", ". ", "! "])
            elif prev["kind"] == "OPEN" and rng.random() < 0.3:
                sep = ", "
            else:
                sep = ". "
        elif rng.random() < 0.4:
            sep = ". "
        else:
            ps, cs = prev["sign"], cur["sign"]
            if ps != 0 and ps == cs:
                pool = JOIN_SAME
            elif ps == 1 and cs == -1:
                pool = JOIN_POS_NEG
            elif ps == -1 and cs == 1:
                pool = JOIN_NEG_POS
            else:
                pool = JOIN_NEU
            # never repeat a lexical connector ("và ... và", "còn ... còn") inside one review
            pool = [j for j in pool if j.strip(" ,;.") == "" or j.strip(" ,;.") not in used_conn] or [", "]
            sep = rng.choice(pool)
            if sep.strip(" ,;."):
                used_conn.add(sep.strip(" ,;."))
        t = G.upper_first(t) if sep.rstrip()[-1:] in ".!" else G.lower_first(t)
        out += sep + t
    r = rng.random()
    end = "." if r < 0.62 else "" if r < 0.84 else "!" if r < 0.94 else "..."
    return out + end


def apply_styles(rng, text, domain, tone, family=None, money_neg=False):
    probs = STYLE_P[domain]
    chosen = [s for s, p in probs.items() if rng.random() < p]
    if len(chosen) > 2:
        rng.shuffle(chosen)
        chosen = chosen[:2]
    order = ["teencode", "typo", "nodiacritics", "lowercase", "emoji"]
    applied = []
    for s in order:
        if s not in chosen:
            continue
        if s == "teencode":
            new = G.teencode(text, rng)
        elif s == "typo":
            new, n = G.typo(text, rng)
            if not n:
                new = text
        elif s == "nodiacritics":
            new = G.strip_diacritics(text)
        elif s == "lowercase":
            new = text.lower()
        else:
            new = G.add_emoji(text, rng, tone, family, money_neg)
        if new != text:
            applied.append(s)
            text = new
    return text, applied


def tone_of(labels):
    pols = [p for _, p in labels]
    if not pols:
        return "neutral"
    if all(p == "positive" for p in pols):
        return "positive"
    if all(p == "negative" for p in pols):
        return "negative"
    if pols.count("positive") > pols.count("negative") + 1:
        return "positive"
    if pols.count("negative") > pols.count("positive") + 1:
        return "negative"
    return "neutral"


class Registry:
    """Global duplicate / near-duplicate guard shared by all generated records of one dataset family."""

    def __init__(self):
        self.keys = {}
        self.index = G.ShingleIndex()
        self.sigs = set()

    def check(self, text):
        key = G.norm_key(text)
        if key in self.keys:
            return "exact_duplicate", self.keys[key]
        sh = G.shingles(text)
        hits = self.index.query(sh)
        if hits:
            return "near_duplicate_generated", hits[0][0]
        return None, None

    def add(self, uid, text):
        self.keys[G.norm_key(text)] = uid
        self.index.add(uid, G.shingles(text))


def build_eval_index(src, domain):
    """Index of VLSP dev+test texts (used ONLY to reject leaked candidates)."""
    idx = G.ShingleIndex(max_df=10 ** 9)
    keys = {}
    for split in ("dev", "test"):
        for r in src.records(domain, split):
            uid = f"{split}#{r.rid}"
            idx.add(uid, G.shingles(r.text))
            keys[G.norm_key(r.text)] = uid
    return idx, keys


# ----------------------------------------------------------------------------- Beauty
def load_beauty_banks():
    frags = []
    for path in [os.path.join(G.DATA_DIR, f) for f in G.BEAUTY_CLAUSE_FILES]:
        frags += G.parse_bank(path, "beauty", "BF")
    frags += G.parse_bank(os.path.join(G.DATA_DIR, "beauty_context.txt"), "beauty", "BF")
    for f in frags:
        f.subtypes = G.detect_subtypes(f)
        f.uses = 0
    G.assign_splits(frags, lambda f: (f.kind, f.cells))
    whole = []
    for path in [os.path.join(G.DATA_DIR, "beauty_handwritten_reviews.txt")]:
        whole += G.parse_whole_reviews(path, "BW")
    G.assign_splits([w for w in whole if not w.queue], lambda w: (w.tags[0] if w.tags else ""))
    allow = {}
    path = os.path.join(G.DATA_DIR, "beauty_keyword_exceptions.txt")
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if line and not line.startswith("#"):
                iid, asp = [p.strip() for p in line.split("|")[:2]]
                allow.setdefault(iid, set()).add(asp)
    return frags, whole, allow


def beauty_compose(rng, split, frags_by, cap, k, subtype):
    """Return (parts, labels, used_items, phenomena) or None."""
    fam = G.SUBTYPE_FAMILY[subtype]
    ok = lambda f: f.uses < cap and G.compatible(f, subtype)  # noqa: E731

    def cell_left(cell):
        return sum(cap - f.uses for f in frags_by[("aspect", (cell,))] if ok(f))

    def pick(pool):
        cands = [f for f in pool if ok(f)]
        if not cands:
            return None
        return cands[0] if len(cands) == 1 else \
            G_weighted(rng, cands, [(cap - f.uses) ** 2 + 0.01 for f in cands])

    used, cells, phen = [], [], []
    if k == 0:
        offs = [f for f in frags_by[("OFF", ())] if ok(f)]
        if not offs:
            return None
        n_off = 1 if rng.random() < 0.6 else 2
        chosen = []
        for _ in range(n_off):
            f = pick([o for o in offs if o not in chosen])
            if f:
                chosen.append(f)
        used += chosen
        phen.append("no_aspect")
    else:
        if k >= 2 and rng.random() < 0.13:
            multis = [f for key, fl in frags_by.items() if key[0] == "aspect" and len(key[1]) > 1
                      and len(key[1]) <= k for f in fl if ok(f)]
            if multis:
                m = G_weighted(rng, multis, [(cap - f.uses) + 0.01 for f in multis])
                used.append(m)
                cells += list(m.cells)
                phen.append("multi_aspect_clause")
        while len(cells) < k:
            taken = {a for a, _ in cells}
            aw = {}
            for a in F.BEAUTY_ASPECTS:
                if a in taken:
                    continue
                left = {p: cell_left((a, p)) for p in POL_W}
                if sum(left.values()) > 0:
                    aw[a] = ASPECT_W[a]
            a = wchoice(rng, aw)
            if a is None:
                return None
            pw = {p: POL_W[p] * math.sqrt(cell_left((a, p))) for p in POL_W}
            p = wchoice(rng, pw)
            if p is None:
                return None
            f = pick(frags_by[("aspect", ((a, p),))])
            if f is None:
                return None
            used.append(f)
            cells.append((a, p))
    labels = F.canonical_labels(cells, F.BEAUTY_ASPECTS)
    tone = tone_of(labels)
    parts = [{"text": f.text, "sign": sign_of(f.cells), "kind": f.kind, "frag": f} for f in used]
    rng.shuffle(parts)
    if k > 0 and rng.random() < 0.2:
        off = pick(frags_by[("OFF", ())])
        if off:
            parts.insert(rng.randrange(0, len(parts) + 1), {"text": off.text, "sign": 0, "kind": "OFF", "frag": off})
            used.append(off)
            phen.append("off_aspect_filler")
    if rng.random() < 0.35:
        op = pick(frags_by[("OPEN", ())])
        if op:
            parts.insert(0, {"text": op.text, "sign": 0, "kind": "OPEN", "frag": op})
            used.append(op)
    if rng.random() < 0.3:
        kind = {"positive": "CLOSE+", "negative": "CLOSE-"}.get(tone, "CLOSE~")
        if rng.random() < 0.3:
            kind = "CLOSE~"
        cl = pick(frags_by[(kind, ())])
        if cl:
            parts.append({"text": cl.text, "sign": 0, "kind": kind, "frag": cl})
            used.append(cl)
    if k == 0 and len(parts) == 1 and len(parts[0]["text"].split()) < 6:
        op = pick(frags_by[("OPEN", ())])
        if op and op not in used:
            parts.insert(0, {"text": op.text, "sign": 0, "kind": "OPEN", "frag": op})
            used.append(op)
    if len({a for a, _ in cells}) >= 2 and len({p for _, p in cells} - {"neutral"}) == 2:
        phen.append("mixed_polarity")
    if any(p == "neutral" for _, p in cells):
        phen.append("neutral")
    return parts, labels, used, phen, tone, fam


def G_weighted(rng, items, weights):
    tot = sum(weights)
    r = rng.random() * tot
    for it, w in zip(items, weights):
        r -= w
        if r <= 0:
            return it
    return items[-1]


def generate_beauty(rng, n_target, cap, stats, provenance, queue, registry):
    frags, whole, allow = load_beauty_banks()
    out = {"train": [], "dev": [], "test": []}
    for split in ("train", "dev", "test"):
        frags_by = collections.defaultdict(list)
        for f in frags:
            if f.split == split:
                frags_by[(f.kind, f.cells)].append(f)
        made, fails = 0, 0
        while made < n_target[split] and fails < 4000:
            subtype = wchoice(rng, SUBTYPE_WEIGHTS)
            k = wchoice(rng, K_WEIGHTS)
            res = beauty_compose(rng, split, frags_by, cap[split], k, subtype)
            if res is None:
                stats["beauty"]["rejected"]["no_capacity_for_config"] += 1
                fails += 1
                continue
            parts, labels, used, phen, tone, fam = res
            sv = beauty_slot_values(rng, subtype)
            sig = (split, frozenset(f.fid for f in used))
            if sig in registry.sigs:
                stats["beauty"]["rejected"]["duplicate_item_combination"] += 1
                fails += 1
                continue
            for p in parts:
                p["text"] = fill_slots(rng, p["text"], sv)
            canonical = G.nfc(assemble(rng, parts))
            # semantic sanity: lexical cues of an unlabelled aspect must be explained by an allowlisted item
            labelled = {a for a, _ in labels}
            unexplained = set()
            for p in parts:
                extra = G.cue_hits(p["text"]) - labelled - allow.get(p["frag"].fid, set())
                unexplained |= extra
            text, styles = apply_styles(rng, canonical, "beauty", tone, fam,
                                        money_neg=("PRICE", "negative") in labels)
            text = G.nfc(text)
            uid = f"BS-{split}-{len(out[split]) + 1:05d}"
            if unexplained:
                stats["beauty"]["rejected"]["lexical_cue_flag_to_queue"] += 1
                queue.append({"domain": "beauty_services", "source": "auto_lexical_flag", "text": text,
                              "tentative_labels": labels_str(labels),
                              "reason": "lexical cue for unlabelled aspect(s): " + ",".join(sorted(unexplained))})
                fails += 1
                continue
            why, other = registry.check(text)
            if why:
                stats["beauty"]["rejected"][why] += 1
                fails += 1
                continue
            registry.sigs.add(sig)
            registry.add(uid, text)
            for f in used:
                f.uses += 1
            n_asp = len(labels)
            tags = sorted(set(phen + styles + ([f"{n_asp}_aspect"] if n_asp else [])))
            out[split].append({"uid": uid, "text": text, "labels": labels, "method": "fragment_composition",
                               "parents": "", "items": ";".join(f.fid for f in used), "styles": styles,
                               "tags": tags, "service_subtype": subtype})
            made += 1
        # hand-written whole reviews of this split
        for w in whole:
            if w.queue or w.split != split:
                continue
            why, _ = registry.check(w.text)
            if why:
                stats["beauty"]["rejected"][why] += 1
                continue
            uid = f"BS-{split}-{len(out[split]) + 1:05d}"
            registry.add(uid, w.text)
            out[split].append({"uid": uid, "text": w.text, "labels": F.canonical_labels(w.labels, F.BEAUTY_ASPECTS),
                               "method": "handwritten", "parents": "", "items": w.wid, "styles": [],
                               "tags": w.tags, "service_subtype": ""})
        rng.shuffle(out[split])
    for w in whole:
        if w.queue:
            queue.append({"domain": "beauty_services", "source": "handwritten_ambiguous", "text": w.text,
                          "tentative_labels": w.reason.split(";")[0].replace("tentative=", ""),
                          "reason": w.reason.split(";", 1)[1].strip() if ";" in w.reason else w.reason,
                          "item": w.wid})
    usage = collections.Counter()
    for f in frags:
        usage[(f.split, f.kind)] += 1
    stats["beauty"]["bank_items_per_split"] = {f"{s}:{k}": v for (s, k), v in sorted(usage.items())}
    stats["beauty"]["max_item_uses"] = {s: max([f.uses for f in frags if f.split == s] or [0])
                                        for s in ("train", "dev", "test")}
    stats["beauty"]["bank_items_used"] = sum(1 for f in frags if f.uses)
    stats["beauty"]["bank_items_total"] = len(frags)
    stats["beauty"]["whole_reviews_total"] = len(whole)
    stats["beauty"]["whole_reviews_queue"] = sum(w.queue for w in whole)
    return out


def labels_str(labels):
    return ", ".join(f"{{{a}, {p}}}" for a, p in labels)


# ----------------------------------------------------------------------------- VLSP domains
def generate_vlsp(rng, domain, src, stats, n_max, pilot=False):
    aspects = F.TAXONOMIES[domain]
    train = src.records(domain, "train")
    eval_idx, eval_keys = build_eval_index(src, domain)
    st = stats[domain]
    counts = collections.Counter((a, p) for r in train for a, p in r.labels)
    frags = G.parse_bank(os.path.join(G.DATA_DIR, f"{domain}_clauses.txt"), domain, domain[0].upper() + "F")
    for f in frags:
        f.uses = 0
    by_cell = collections.defaultdict(list)
    multis = []
    for f in frags:
        if len(f.cells) == 1:
            by_cell[f.cells[0]].append(f)
        else:
            multis.append(f)
    deficits = {}
    floors = VLSP_FLOORS[domain]
    for a in aspects:
        for p in ("positive", "negative", "neutral"):
            c = counts[(a, p)]
            floor = floors[p] if c >= RARE_TRAIN_COUNT else min(floors[p], RARE_FLOOR)
            if (a, p) in by_cell and floor > c:
                deficits[(a, p)] = floor - c
    st["initial_deficits"] = {f"{a}|{p}": v for (a, p), v in sorted(deficits.items())}
    st["cells_without_fragments_below_floor"] = sorted(
        f"{a}|{p}" for a in aspects for p in ("positive", "negative", "neutral")
        if (a, p) not in by_cell and counts[(a, p)] < floors[p])
    companion_w = {cell: counts[cell] for cell in by_cell}
    reg = Registry()
    out = []
    cap = VLSP_CAP

    def left(cell):
        return sum(cap - f.uses for f in by_cell.get(cell, []) if f.uses < cap)

    def blocked(cells):
        taken = {a for a, _ in cells}
        out_ = set(taken)
        for grp in EXCLUSIVE.get(domain, []):
            if taken & grp:
                out_ |= grp
        return out_

    def pick(pool):
        c = [f for f in pool if f.uses < cap]
        return G_weighted(rng, c, [(cap - f.uses) ** 2 + 0.01 for f in c]) if c else None

    train_keys = {G.norm_key(r.text) for r in train}

    def accept(text, labels, method, parents, items, styles, tags):
        key = G.norm_key(text)
        if key in train_keys:
            st["rejected"]["exact_match_vlsp_train"] += 1
            return False
        if key in eval_keys:
            st["rejected"]["exact_match_vlsp_dev_test"] += 1
            return False
        hits = eval_idx.query(G.shingles(text))
        if hits:
            st["rejected"]["near_duplicate_vlsp_dev_test"] += 1
            st.setdefault("leak_reject_examples", [])
            if len(st["leak_reject_examples"]) < 8:
                st["leak_reject_examples"].append({"text": text, "matched": hits[0][0], "jaccard": hits[0][1]})
            return False
        why, _ = reg.check(text)
        if why:
            st["rejected"][why] += 1
            return False
        uid = f"{domain[0].upper()}A-{len(out) + 1:05d}"
        reg.add(uid, text)
        out.append({"uid": uid, "text": text, "labels": F.canonical_labels(labels, aspects), "method": method,
                    "parents": parents, "items": items, "styles": styles, "tags": tags})
        return True

    limit = PILOT_N if pilot else n_max
    # 1) train-anchored rewrites (counterfactual / paraphrase) - all items
    train_ids = {r.rid for r in train}
    for rw in G.parse_parent_rewrites(os.path.join(G.DATA_DIR, "vlsp_train_rewrites.txt")):
        if rw.domain != domain:
            continue
        if rw.parent_id not in train_ids:
            raise ValueError(f"parent {rw.parent_id} is not a {domain} train id")
        cap_name = "Hotel" if domain == "hotel" else "Restaurant"
        if accept(rw.text, rw.labels, rw.method, f"VLSP2018-{cap_name}-train#{rw.parent_id}", "", [],
                  [rw.method, f"{len(rw.labels)}_aspect"]):
            for cell in rw.labels:
                if cell in deficits:
                    deficits[cell] = max(0, deficits[cell] - 1)
    # 2) deficit-driven fragment composition
    fails = 0
    while len(out) < limit and fails < 4000 and sum(deficits.values()) > 0:
        targets = {c: d for c, d in deficits.items() if d > 0 and left(c) > 0}
        if not targets:
            break
        cells, used = [], []
        if rng.random() < 0.1:
            ms = [f for f in multis if f.uses < cap and any(deficits.get(c, 0) > 0 for c in f.cells)]
            if ms:
                m = rng.choice(ms)
                used.append(m)
                cells += list(m.cells)
        n_t = 1 if rng.random() < 0.65 else 2
        while sum(1 for c in cells if c in targets) < n_t:
            avail = {c: d for c, d in targets.items() if c[0] not in blocked(cells)}
            c = wchoice(rng, avail)
            if c is None:
                break
            f = pick(by_cell[c])
            if f is None:
                break
            used.append(f)
            cells.append(c)
        if not cells:
            fails += 1
            continue
        n_comp_cells = wchoice(rng, {0: 25, 1: 35, 2: 25, 3: 15})
        for _ in range(n_comp_cells):
            avail = {c: w for c, w in companion_w.items() if c[0] not in blocked(cells) and left(c) > 0}
            c = wchoice(rng, avail)
            if c is None:
                break
            f = pick(by_cell[c])
            if f is None:
                break
            used.append(f)
            cells.append(c)
        sig = frozenset(f.fid for f in used)
        if sig in reg.sigs:
            st["rejected"]["duplicate_item_combination"] += 1
            fails += 1
            continue
        parts = [{"text": f.text, "sign": sign_of(f.cells), "kind": "aspect", "frag": f} for f in used]
        rng.shuffle(parts)
        labels = F.canonical_labels(cells, aspects)
        canonical = G.nfc(assemble(rng, parts))
        text, styles = apply_styles(rng, canonical, domain, tone_of(labels))
        text = G.nfc(text)
        if accept(text, labels, "fragment_composition", "", ";".join(f.fid for f in used), styles,
                  sorted(set(styles + [f"{len(labels)}_aspect"]
                             + (["mixed_polarity"] if len({p for _, p in labels} - {"neutral"}) == 2 else [])
                             + (["neutral"] if any(p == "neutral" for _, p in labels) else [])))):
            reg.sigs.add(sig)
            for f in used:
                f.uses += 1
            for c in cells:
                if c in deficits:
                    deficits[c] = max(0, deficits[c] - 1)
        else:
            fails += 1
    st["remaining_deficits"] = {f"{a}|{p}": v for (a, p), v in sorted(deficits.items()) if v > 0}
    st["fragments_total"] = len(frags)
    st["fragments_used"] = sum(1 for f in frags if f.uses)
    st["max_fragment_uses"] = max([f.uses for f in frags] or [0])
    rng.shuffle(out)
    return out


# ----------------------------------------------------------------------------- writing
def to_records(rows):
    return [F.Record(None, r["text"], r["labels"]) for r in rows]


def write_pair(folder, base, rows, aspects):
    recs = to_records(rows)
    F.write_utf8(os.path.join(folder, base + ".txt"), F.format_txt(recs, aspects, start_id=1))
    F.write_utf8(os.path.join(folder, base + ".csv"), F.format_csv(recs, aspects))


def write_expanded(folder, base, src, domain, rows):
    aspects = F.TAXONOMIES[domain]
    orig_txt = src.read(domain, "train", "txt").decode("utf-8-sig").rstrip("\n")
    orig_csv = src.read(domain, "train", "csv").decode("utf-8")
    n_orig = len(src.records(domain, "train"))
    recs = to_records(rows)
    aug_txt = F.format_txt(recs, aspects, start_id=n_orig + 1, bom=False)
    F.write_utf8(os.path.join(folder, base + ".txt"), "﻿" + orig_txt + "\n\n" + aug_txt)
    aug_csv = F.format_csv(recs, aspects).split("\n", 1)[1]       # drop header
    if not orig_csv.endswith("\n"):
        orig_csv += "\n"
    F.write_utf8(os.path.join(folder, base + ".csv"), orig_csv + aug_csv)
    return n_orig


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--vlsp", required=True, help="absa-vlsp-2018-main.zip or its datasets/ folder (read-only)")
    ap.add_argument("--out", required=True)
    ap.add_argument("--pilot", action="store_true")
    args = ap.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    rng = random.Random(SEED + (1 if args.pilot else 0))
    src = G.VLSPSource(args.vlsp)
    out = args.out
    dirs = {k: os.path.join(out, v) for k, v in {
        "hotel": "nguon/vlsp2018_khach_san", "restaurant": "nguon/vlsp2018_nha_hang",
        "beauty": "nguon/vlsp2018_lam_dep", "meta": "ho_tro/metadata"}.items()}
    for d in dirs.values():
        os.makedirs(d, exist_ok=True)
    stats = {d: {"rejected": collections.Counter()} for d in ("hotel", "restaurant", "beauty")}
    stats["generator_version"] = GENERATOR_VERSION
    stats["seed"] = SEED + (1 if args.pilot else 0)
    stats["pilot"] = args.pilot
    provenance, queue = [], []

    produced = {}
    for domain in ("hotel", "restaurant"):
        rows = generate_vlsp(rng, domain, src, stats, VLSP_MAX[domain], pilot=args.pilot)
        domain_name = {"hotel": "khach_san", "restaurant": "nha_hang"}[domain]
        base_aug = f"1_{domain_name}_huan_luyen_bo_sung"
        base_exp = f"1_{domain_name}_huan_luyen_day_du"
        write_pair(dirs[domain], base_aug, rows, F.TAXONOMIES[domain])
        n_orig = write_expanded(dirs[domain], base_exp, src, domain, rows)
        for i, r in enumerate(rows, start=1):
            provenance.append(prov_row(r, os.path.basename(dirs[domain]), domain, "train", base_aug + ".txt", i,
                                       base_exp + ".txt", n_orig + i))
        produced[domain] = len(rows)

    n_target = {k: (PILOT_N * v // sum(BEAUTY_TARGET.values()) if args.pilot else v)
                for k, v in BEAUTY_TARGET.items()}
    beauty = generate_beauty(rng, n_target, BEAUTY_CAP, stats, provenance, queue, Registry())
    names = {"train": "1_huan_luyen", "dev": "2_kiem_dinh",
             "test": "3_kiem_thu"}
    if args.pilot:   # pilot: keep only the composed + whole reviews up to the pilot size
        for s in beauty:
            beauty[s] = beauty[s][: max(n_target[s], 1) + 10]
    for split, rows in beauty.items():
        write_pair(dirs["beauty"], names[split], rows, F.BEAUTY_ASPECTS)
        for i, r in enumerate(rows, start=1):
            provenance.append(prov_row(r, "vlsp2018_lam_dep", "beauty", split, names[split] + ".txt", i, "", ""))
        produced[f"beauty_{split}"] = len(rows)

    with open(os.path.join(dirs["meta"], "generation_provenance.csv"), "w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=list(provenance[0].keys()), lineterminator="\n")
        w.writeheader()
        w.writerows(provenance)
    with open(os.path.join(dirs["meta"], "review_queue.csv"), "w", encoding="utf-8", newline="") as fh:
        fields = ["queue_id", "domain", "source", "text", "tentative_labels", "reason", "item", "status",
                  "included_in_dataset_files"]
        w = csv.DictWriter(fh, fieldnames=fields, lineterminator="\n")
        w.writeheader()
        for i, q in enumerate(queue, start=1):
            w.writerow({"queue_id": f"RQ-{i:04d}", "item": q.get("item", ""), "status": "pending_human_review",
                        "included_in_dataset_files": "false", **{k: q[k] for k in
                                                                 ("domain", "source", "text", "tentative_labels", "reason")}})
    for d in ("hotel", "restaurant", "beauty"):
        stats[d]["rejected"] = dict(stats[d]["rejected"])
        stats[d]["rejected_total"] = sum(stats[d]["rejected"].values())
    stats["produced"] = produced
    stats["review_queue"] = len(queue)
    with open(os.path.join(dirs["meta"], "generation_stats.json"), "w", encoding="utf-8") as fh:
        json.dump(stats, fh, ensure_ascii=False, indent=1)
    print(json.dumps({"produced": produced, "queue": len(queue),
                      "rejected": {d: stats[d]["rejected_total"] for d in ("hotel", "restaurant", "beauty")}},
                     ensure_ascii=False))


def prov_row(r, dataset, domain, split, file, idx, exp_file, exp_idx):
    return {
        "record_uid": r["uid"], "dataset": dataset, "domain": domain, "split": split,
        "file": file, "txt_id": idx, "expanded_file": exp_file, "expanded_txt_id": exp_idx,
        "method": r["method"], "parent_review_ids": r["parents"], "bank_item_ids": r["items"],
        "service_subtype": r.get("service_subtype", ""), "style_transforms": ";".join(r["styles"]),
        "phenomena_tags": ";".join(r["tags"]), "n_aspects": len(r["labels"]),
        "label_source": "ai_generated", "human_verified": "false",
        "qc_status": "passed_auto_checks", "generator_version": GENERATOR_VERSION,
        "seed": SEED, "text_sha1": G.short_hash(r["text"], 40),
    }


if __name__ == "__main__":
    main()
