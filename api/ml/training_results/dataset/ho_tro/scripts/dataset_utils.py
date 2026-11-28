"""Shared helpers for generation and validation (standard library only).

* VLSPSource      - read original VLSP 2018 files from the downloaded zip or a folder (read-only)
* bank parsing    - fragment / context / whole-review / parent-rewrite banks in generator_data/
* text utilities  - normalisation, shingles, near-duplicate similarity
* style transforms- no-diacritics, teencode, light typos, emoji, lowercase
* cue lexicon     - lexical evidence per Beauty aspect, used for semantic sanity flags
"""
from __future__ import annotations

import hashlib
import io
import os
import re
import unicodedata
import zipfile
from dataclasses import dataclass, field

import absa_format as F

HERE = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(HERE, "generator_data")
BEAUTY_CLAUSE_FILES = ["beauty_service_quality.txt", "beauty_staff_attitude.txt", "beauty_wait_time.txt",
                       "beauty_price.txt", "beauty_multi_aspect.txt"]

DOMAIN_FILES = {
    "hotel": ("vlsp2018_hotel", "Hotel"),
    "restaurant": ("vlsp2018_restaurant", "Restaurant"),
}
SPLIT_NUM = {"train": "1", "dev": "2", "test": "3"}

BEAUTY_CODES = {"SQ": "SERVICE_QUALITY", "SA": "STAFF_ATTITUDE", "WT": "WAIT_TIME", "PR": "PRICE"}
POL_SYM = {"+": "positive", "-": "negative", "~": "neutral"}
SYM_POL = {v: k for k, v in POL_SYM.items()}


# --------------------------------------------------------------------------- VLSP source
class VLSPSource:
    """Read-only access to the original VLSP files (zip or extracted datasets/ folder)."""

    def __init__(self, path):
        self.path = path
        self.is_zip = path.lower().endswith(".zip")
        if self.is_zip:
            self._zip = zipfile.ZipFile(path)
            names = self._zip.namelist()
            pref = [n for n in names if n.endswith("datasets/vlsp2018_hotel/1-VLSP2018-SA-Hotel-train.txt")]
            if not pref:
                raise FileNotFoundError("VLSP hotel train file not found inside zip")
            self._prefix = pref[0][: -len("vlsp2018_hotel/1-VLSP2018-SA-Hotel-train.txt")]

    def member(self, domain, split, ext):
        folder, cap = DOMAIN_FILES[domain]
        name = f"{SPLIT_NUM[split]}-VLSP2018-SA-{cap}-{split}.{ext}"
        return f"{folder}/{name}"

    def read(self, domain, split, ext):
        rel = self.member(domain, split, ext)
        if self.is_zip:
            return self._zip.read(self._prefix + rel)
        with open(os.path.join(self.path, rel), "rb") as fh:
            return fh.read()

    def location(self, domain, split, ext):
        rel = self.member(domain, split, ext)
        if self.is_zip:
            return f"{self.path}!/{self._prefix}{rel}"
        return os.path.join(self.path, rel)

    def records(self, domain, split, ext="txt"):
        aspects = F.TAXONOMIES[domain]
        raw = self.read(domain, split, ext)
        if ext == "txt":
            recs, problems, _ = F.parse_txt(raw, aspects, strict=False)
        else:
            _, recs, problems, _ = F.parse_csv(raw, aspects)
        return recs


def sha256_bytes(b):
    return hashlib.sha256(b).hexdigest()


def sha256_file(path):
    with open(path, "rb") as fh:
        return hashlib.sha256(fh.read()).hexdigest()


def short_hash(text, n=10):
    return hashlib.sha1(text.encode("utf-8")).hexdigest()[:n]


# --------------------------------------------------------------------------- text utils
def nfc(t):
    return unicodedata.normalize("NFC", t)


def strip_diacritics(t):
    t = unicodedata.normalize("NFD", t)
    t = "".join(ch for ch in t if unicodedata.category(ch) != "Mn")
    return t.replace("đ", "d").replace("Đ", "D")


_PUNCT = re.compile(r"[^\w\s]", re.UNICODE)


def norm_key(t):
    """Aggressive key for duplicate detection: NFC, lowercase, no diacritics/punctuation/emoji."""
    t = strip_diacritics(nfc(t)).lower()
    t = _PUNCT.sub(" ", t)
    t = t.replace("_", " ")
    return re.sub(r"\s+", " ", t).strip()


def shingles(t, n=2):
    toks = norm_key(t).split()
    if len(toks) < n:
        return {" ".join(toks)} if toks else set()
    return {" ".join(toks[i:i + n]) for i in range(len(toks) - n + 1)}


def jaccard(a, b):
    if not a or not b:
        return 0.0
    inter = len(a & b)
    return inter / (len(a) + len(b) - inter)


def containment(a, b):
    if not a or not b:
        return 0.0
    return len(a & b) / min(len(a), len(b))


NEAR_DUP_JACCARD = 0.60      # word-bigram Jaccard on norm_key text
NEAR_DUP_CONTAIN = 0.90      # containment of the shorter text ...
NEAR_DUP_CONTAIN_MIN = 6     # ... only when the shorter text has >= 6 bigrams


def is_near_dup(a, b):
    j = jaccard(a, b)
    if j >= NEAR_DUP_JACCARD:
        return True, j
    if min(len(a), len(b)) >= NEAR_DUP_CONTAIN_MIN and containment(a, b) >= NEAR_DUP_CONTAIN:
        return True, j
    return False, j


class ShingleIndex:
    """Inverted index for fast near-duplicate candidate search."""

    def __init__(self, max_df=400):
        self.docs = []
        self.inv = {}
        self.max_df = max_df

    def add(self, key, sh):
        idx = len(self.docs)
        self.docs.append((key, sh))
        for s in sh:
            self.inv.setdefault(s, []).append(idx)
        return idx

    def query(self, sh, exclude=None):
        """Return list of (key, jaccard) for near duplicates of sh."""
        counts = {}
        for s in sh:
            post = self.inv.get(s)
            if not post or len(post) > self.max_df:
                continue
            for i in post:
                counts[i] = counts.get(i, 0) + 1
        hits = []
        for i, c in counts.items():
            key, other = self.docs[i]
            if exclude is not None and key == exclude:
                continue
            # cheap upper bound before exact check
            if c / min(len(sh), len(other)) < 0.5:
                continue
            dup, j = is_near_dup(sh, other)
            if dup:
                hits.append((key, round(j, 3)))
        return hits


# --------------------------------------------------------------------------- banks
@dataclass
class Fragment:
    fid: str
    kind: str                      # "aspect", "OPEN", "CLOSE+", "CLOSE-", "CLOSE~", "OFF"
    cells: tuple                   # ((aspect, polarity), ...)
    scope: str
    text: str
    src: str
    split: str = "train"
    subtypes: frozenset = frozenset()
    uses: dict = field(default_factory=dict)


CONTEXT_KINDS = {"OPEN", "CLOSE+", "CLOSE-", "CLOSE~", "OFF"}


def parse_cell(tok, domain):
    sym = tok[-1]
    if sym not in POL_SYM:
        raise ValueError(f"bad cell {tok!r}")
    name = tok[:-1]
    if domain == "beauty":
        name = BEAUTY_CODES[name]
    if name not in F.TAXONOMIES[domain]:
        raise ValueError(f"{name} not in {domain} taxonomy")
    return (name, POL_SYM[sym])


_LINE = re.compile(r"^\[([^\]]+)\]\s*(.+?)\s*$")


def parse_bank(path, domain, prefix):
    frags = []
    kind, cells = None, ()
    with open(path, encoding="utf-8") as fh:
        for ln, line in enumerate(fh, start=1):
            line = line.rstrip("\n")
            if not line.strip() or line.lstrip().startswith("#"):
                continue
            if line.startswith("@"):
                toks = line[1:].split()
                if len(toks) == 1 and toks[0] in CONTEXT_KINDS:
                    kind, cells = toks[0], ()
                else:
                    kind = "aspect"
                    cells = tuple(parse_cell(t, domain) for t in toks)
                    if len({a for a, _ in cells}) != len(cells):
                        raise ValueError(f"{path}:{ln}: aspect repeated in header")
                continue
            m = _LINE.match(line)
            if not m or kind is None:
                raise ValueError(f"{path}:{ln}: cannot parse {line!r}")
            scope, text = m.group(1).strip(), nfc(m.group(2))
            fid = f"{prefix}-{short_hash(kind + '|' + '|'.join(a + p for a, p in cells) + '|' + text, 8)}"
            frags.append(Fragment(fid, kind, cells, scope, text, f"{os.path.basename(path)}:{ln}"))
    ids = [f.fid for f in frags]
    if len(ids) != len(set(ids)):
        dup = [i for i in ids if ids.count(i) > 1]
        raise ValueError(f"duplicate fragments in {path}: {dup[:3]}")
    return frags


@dataclass
class WholeReview:
    wid: str
    labels: list
    text: str
    tags: list
    queue: bool
    reason: str
    src: str
    split: str = "train"


def parse_whole_reviews(path, prefix):
    out = []
    with open(path, encoding="utf-8") as fh:
        for ln, line in enumerate(fh, start=1):
            line = line.rstrip("\n")
            if not line.strip() or line.lstrip().startswith("#"):
                continue
            queue = line.startswith("?")
            body = line[1:].strip() if queue else line
            parts = [p.strip() for p in body.split(" | ")]
            if queue:
                if len(parts) != 4:
                    raise ValueError(f"{path}:{ln}: queue line needs 4 fields")
                lab, text, tags, reason = parts
                labels = []
            else:
                if len(parts) != 3:
                    raise ValueError(f"{path}:{ln}: needs 3 fields, got {len(parts)}")
                lab, text, tags = parts
                reason = ""
                labels = [] if lab == "NONE" else [parse_cell(t, "beauty") for t in lab.split()]
                if len({a for a, _ in labels}) != len(labels):
                    raise ValueError(f"{path}:{ln}: aspect repeated")
            text = nfc(text)
            wid = f"{prefix}-{short_hash(text, 8)}"
            out.append(WholeReview(wid, labels, text, [t for t in tags.split(",") if t], queue,
                                   reason, f"{os.path.basename(path)}:{ln}") if not queue else
                       WholeReview(wid, [], text, [t for t in tags.split(",") if t], True,
                                   f"tentative={lab}; {reason}", f"{os.path.basename(path)}:{ln}"))
    return out


@dataclass
class ParentRewrite:
    domain: str
    parent_id: int
    labels: list
    text: str
    method: str
    src: str


def parse_parent_rewrites(path):
    out, domain = [], None
    with open(path, encoding="utf-8") as fh:
        for ln, line in enumerate(fh, start=1):
            line = line.rstrip("\n")
            if not line.strip() or line.lstrip().startswith("#"):
                continue
            if line.startswith("@"):
                domain = line[1:].strip()
                continue
            parts = [p.strip() for p in line.split(" | ")]
            if len(parts) != 4 or not parts[0].startswith("P="):
                raise ValueError(f"{path}:{ln}: bad rewrite line")
            labels = [parse_cell(t, domain) for t in parts[1].split()]
            if len({a for a, _ in labels}) != len(labels):
                raise ValueError(f"{path}:{ln}: aspect repeated")
            out.append(ParentRewrite(domain, int(parts[0][2:]), labels, nfc(parts[2]), parts[3],
                                     f"{os.path.basename(path)}:{ln}"))
    return out


SPLIT_PATTERN = "TDTXTTTTTTDTTXTTTDXT"   # 14 train / 3 dev / 3 test per 20 items
SPLIT_NAME = {"T": "train", "D": "dev", "X": "test"}


def assign_splits(items, keyfunc):
    seen = {}
    for it in items:
        k = keyfunc(it)
        i = seen.get(k, 0)
        it.split = SPLIT_NAME[SPLIT_PATTERN[i % len(SPLIT_PATTERN)]]
        seen[k] = i + 1


# --------------------------------------------------------------------------- beauty service subtypes
SUBTYPE_FAMILY = {
    "cut": "cut", "dye": "chem", "perm": "chem", "straight": "chem", "treat": "chem",
    "nail": "nail", "massage": "spa", "wash": "spa", "sauna": "spa",
    "acne": "skin", "peel": "skin", "facial": "skin", "pigment": "skin",
    "lash": "other", "brow": "other", "laser": "other", "wax": "other", "makeup": "other", "lip": "other",
}
SUBTYPE_KEYWORDS = {
    "cut": ["cắt", "tỉa", "mái", "layer", "fade", "undercut", "bob", "tông đơ", "gáy", "cạo"],
    "dye": ["nhuộm", "màu", "highlight", "tẩy", "phủ bạc", "tông", "loang", "phai", "chân tóc", "xỉn"],
    "perm": ["uốn", "xoăn", "lọn", "setting", "cụp"],
    "straight": ["duỗi", "ép tóc", "thẳng"],
    "treat": ["phục hồi", "ủ ", "hấp dầu", "collagen"],
    "massage": ["massage", "huyệt", "đá nóng", "lực tay", "tinh dầu", "động tác"],
    "wash": ["gội"],
    "sauna": ["xông hơi"],
    "acne": ["mụn", "nhân"],
    "peel": ["peel"],
    "facial": ["facial", "mặt nạ", "điện di", "cấp ẩm", "massage mặt", "làm sạch da"],
    "pigment": ["thâm", "nám"],
    "lash": ["mi "],
    "brow": ["mày"],
    "laser": ["triệt"],
    "wax": ["wax"],
    "makeup": ["makeup", "nền", "trang điểm"],
    "lip": ["môi"],
}
SCOPE_FAMILIES = {"cut": {"cut"}, "chem": {"chem"}, "hair": {"cut", "chem"}, "nail": {"nail"},
                  "spa": {"spa"}, "skin": {"skin"}, "other": {"other"}, "*": None}


def detect_subtypes(frag):
    fams = SCOPE_FAMILIES.get(frag.scope)
    if frag.scope not in SCOPE_FAMILIES:
        raise ValueError(f"unknown scope {frag.scope} in {frag.src}")
    if fams is None:
        return frozenset()
    low = " " + frag.text.lower() + " "
    hits = set()
    for st, kws in SUBTYPE_KEYWORDS.items():
        if SUBTYPE_FAMILY[st] not in fams:
            continue
        if any(k in low for k in kws):
            hits.add(st)
    # "màu"/"tông" inside cut-family wording should not force dye; keep detection simple:
    if frag.scope == "hair":
        return frozenset()   # generic hair clauses (gội, sấy) fit every hair subtype
    return frozenset(hits)


def compatible(frag, subtype):
    fams = SCOPE_FAMILIES[frag.scope]
    if fams is None:
        return True
    if SUBTYPE_FAMILY[subtype] not in fams:
        return False
    return not frag.subtypes or subtype in frag.subtypes


# --------------------------------------------------------------------------- cue lexicon (Beauty)
CUES = {
    "STAFF_ATTITUDE": r"nhân viên|\bnv\b|lễ tân|thái độ|tư vấn|phục vụ|chủ tiệm|niềm nở|thân thiện|"
                      r"nhiệt tình|lịch sự|cọc cằn|\bcáu\b|\bgắt\b|chèo kéo|lườm|anh thợ|chị thợ|kỹ thuật viên|"
                      r"\bktv\b|stylist|\{staff\}",
    "WAIT_TIME": r"\bchờ\b|(?<!mong )\bđợi\b|trễ hẹn|đúng giờ|đúng hẹn|xếp hàng|tới lượt|đến lượt|\bdelay\b|"
                 r"lịch hẹn|\{w[lsm]\}|\{late\}",
    "PRICE": r"(?<!đánh )\bgiá\b|\btiền\b|\d+\s?k\b|nghìn|\bngàn\b|triệu|\d+tr\d*|\bđắt\b|\brẻ\b|\bphí\b|"
             r"phụ thu|\bbill\b|hóa đơn|voucher|giảm giá|ưu đãi|\btip\b|\bchát\b|\bmắc\b|\bhời\b(?! hợt)|"
             r"thanh toán|\bcombo\b|\{price2?\}",
    "SERVICE_QUALITY": r"(?<!làm )\bđẹp\b|(?<!nói )\bxấu\b|\bbền\b|\bbong\b|\blem\b|\bhỏng\b|kỹ thuật(?! viên)|"
                       r"tay nghề|kết quả|chất lượng|\bmượt\b|\bxơ\b|\bloang\b|\blệch\b|tỉ mỉ|qua loa|\bẩu\b|"
                       r"\bchuẩn\b(?! bị)",
}
CUE_RE = {a: re.compile(p, re.IGNORECASE | re.UNICODE) for a, p in CUES.items()}


def cue_hits(text):
    return {a for a, r in CUE_RE.items() if r.search(text)}


# Domain words that must not appear in the wrong dataset
DOMAIN_FORBIDDEN = {
    "beauty": re.compile(r"khách sạn|resort|phòng ngủ|nhận phòng|trả phòng|món ăn|nhà hàng|thực đơn món|bữa sáng", re.I),
    "hotel": re.compile(r"\bnail\b|nhuộm tóc|uốn tóc|sơn gel|nặn mụn|nối mi|phun mày", re.I),
    "restaurant": re.compile(r"\bnail\b|nhuộm tóc|uốn tóc|sơn gel|nặn mụn|nối mi|phun mày|nhận phòng|trả phòng", re.I),
}


# --------------------------------------------------------------------------- style transforms
TEENCODE = [
    (r"nhân viên", ["nv"]), (r"điện thoại", ["đt"]), (r"dễ thương", ["dễ thw", "dễ thươg"]),
    (r"không", ["ko", "k", "hông"]), (r"được", ["đc", "dc"]), (r"rồi", ["r", "rùi"]),
    (r"gì", ["j"]), (r"quá", ["wá", "qá"]), (r"biết", ["bít"]), (r"vậy", ["z", "zậy"]),
    (r"mình", ["mk", "mik"]), (r"cũng", ["cg", "cũg"]), (r"trước", ["trc"]), (r"nhiều", ["nhìu"]),
    (r"với", ["vs"]), (r"luôn", ["lun"]), (r"thôi", ["thui"]), (r"người", ["ng"]), (r"nhé", ["nha", "nhoa"]),
    (r"thật", ["thiệt"]), (r"bây giờ", ["bh"]),
]
TEENCODE_RE = [(re.compile(rf"(?<!\w){p}(?!\w)", re.IGNORECASE), reps) for p, reps in TEENCODE]


def teencode(text, rng, p=0.65):
    def repl_factory(reps):
        def repl(m):
            if rng.random() > p:
                return m.group(0)
            r = rng.choice(reps)
            return r[0].upper() + r[1:] if m.group(0)[0].isupper() else r
        return repl
    for rx, reps in TEENCODE_RE:
        text = rx.sub(repl_factory(reps), text)
    text = re.sub(r"(\d+)\s*phút", lambda m: m.group(1) + rng.choice(["p", "ph", "'"]), text)
    return text


_TONES = {"̀", "́", "̃", "̉", "̣"}
_SWAP = {"̉": "̃", "̃": "̉"}


def typo(text, rng, n_max=2):
    words = text.split(" ")
    idxs = [i for i, w in enumerate(words)
            if any(c in _TONES for c in unicodedata.normalize("NFD", w)) and len(w) > 1]
    rng.shuffle(idxs)
    done = 0
    for i in idxs[: rng.randint(1, n_max)]:
        w = unicodedata.normalize("NFD", words[i])
        op = rng.random()
        if op < 0.45:                              # drop the tone mark
            w = "".join(c for c in w if c not in _TONES)
        elif op < 0.75 and any(c in _SWAP for c in w):   # hỏi <-> ngã confusion
            w = "".join(_SWAP.get(c, c) for c in w)
        else:                                      # doubled final consonant (casual typing: "lắmm")
            w2 = unicodedata.normalize("NFC", w)
            if w2[-1].lower() in "mnptcgh":
                w = w2 + w2[-1]
            else:
                w = "".join(c for c in w if c not in _TONES)
        words[i] = unicodedata.normalize("NFC", w)
        done += 1
    return " ".join(words), done


EMOJI = {
    "positive": ["😍", "🥰", "👍", "✨", "💯", "😊", "❤️", "🙌"],
    "negative": ["😤", "😡", "🙄", "😭", "👎", "😒", "😩"],
    "neutral": ["🙂", "😐", "🤔", "😌"],
}
FAMILY_EMOJI = {"cut": "💇", "chem": "💇‍♀️", "nail": "💅", "spa": "💆‍♀️", "skin": "💆‍♀️", "other": "✨"}


def add_emoji(text, rng, tone, family=None, money_negative=False):
    pool = list(EMOJI[tone])
    if money_negative:
        pool.append("💸")
    k = rng.choice([1, 1, 2, 3])
    em = rng.choice(pool) * k if rng.random() < 0.4 else "".join(rng.choice(pool) for _ in range(k))
    if family and rng.random() < 0.3:
        em = FAMILY_EMOJI[family] + em
    sep = rng.choice([" ", " ", ""])
    return text.rstrip(".") + sep + em


def lower_first(t):
    if len(t) >= 2 and t[0].isupper() and (t[1].islower() or not t[1].isalpha()):
        return t[0].lower() + t[1:]
    return t


def upper_first(t):
    return t[0].upper() + t[1:] if t and t[0].islower() else t
