"""Dataset loading, label encoding/decoding, prepared splits and preprocessing."""
import csv
import os
import sys

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "code"))
import common as C  # noqa: E402
from preprocess import normalize, segment_texts  # noqa: E402


def test_beauty_files_load_with_expected_counts():
    n = {s: len(C.read_csv_examples(p, C.BEAUTY_ASPECTS, s)) for s, p in C.BEAUTY_FILES.items()}
    assert n == {"train": 2462, "dev": 385, "test": 375}


def test_label_encoding_decoding_roundtrip():
    ex = C.read_csv_examples(C.BEAUTY_FILES["dev"], C.BEAUTY_ASPECTS, "dev")
    for e in ex[:200]:
        labels = C.AF.vector_to_labels(e.labels, C.BEAUTY_ASPECTS)
        rec = C.AF.Record(None, e.text, labels)
        assert rec.vector(C.BEAUTY_ASPECTS) == e.labels
    assert set(np.unique([e.labels for e in ex])) <= {0, 1, 2, 3}


def test_prepared_vlsp_files_exclude_overlap_ids():
    with open(C.OVERLAP_CSV, encoding="utf-8") as fh:
        ov = {(r["domain"], int(r["official_train_id"])) for r in csv.DictReader(fh)}
    for d in ("hotel", "restaurant"):
        for variant in ("original", "expanded"):
            rows = C.load_prepared(f"vlsp_{d}_{variant}_train_filtered.csv")
            ids = {int(r["uid"].split("#")[1]) for r in rows}
            n_off = 3000 if d == "hotel" else 2961
            assert not {(d, i) for i in ids if i <= n_off} & ov
            assert list(rows[0].keys()) == ["uid", "Review", *C.ASPECTS[d]]


def test_normalize_preserves_prices_emoji_and_negation():
    assert normalize("Cắt tóc 150k") == "Cắt tóc 150k"
    assert normalize("ko phải chờ 😍") == "không phải chờ 😍"
    assert normalize("K tốt, nv đc") == "Không tốt, nhân viên được"
    assert normalize("không   hề\tkhó chịu") == "không hề khó chịu"
    assert normalize("toc cat dep") == "toc cat dep"          # no diacritic restoration


def test_segmentation_runs_and_keeps_tokens():
    out = segment_texts(["Nhân viên tư vấn rất nhiệt tình, giá cả hợp lý.", "ko hài lòng 😤"])
    assert out[0].startswith("Nhân_viên tư_vấn")
    assert "không" in out[1] and "😤" in out[1]
