"""Unit tests: no checkpoint is loaded. A fake model stands in for PhoBERT where only the plumbing is tested."""
import csv
import json
import os
import unicodedata

import numpy as np
import pytest
import torch

import inference as I
import batch_inference as B
import common as C
import preprocess as P
import train_phobert as T          # read-only import of the training implementation for equivalence checks


# ----------------------------------------------------------------------------- taxonomy and labels
def test_aspect_order_is_the_trained_one():
    assert I.ASPECTS == ("SERVICE_QUALITY", "STAFF_ATTITUDE", "WAIT_TIME", "PRICE")
    assert list(I.ASPECTS) == list(C.BEAUTY_ASPECTS)


def test_label_mapping_is_the_trained_one():
    assert {name: i for i, name in enumerate(I.LABELS)} == {"NOT_MENTIONED": 0, "POS": 1, "NEG": 2, "NEU": 3}
    assert list(I.LABELS) == C.LABELS


def test_versions():
    assert (I.TAXONOMY_VERSION, I.PREPROCESSING_VERSION, I.MAX_LENGTH) == ("beauty-4-v1", "prep-v1", 256)


def test_unknown_seed_rejected():
    with pytest.raises(I.InferenceError):
        I.resolve_checkpoint(seed=7)


# ----------------------------------------------------------------------------- input validation
@pytest.mark.parametrize("text, code", [
    (None, "INVALID_TYPE"), (123, "INVALID_TYPE"), ("", "EMPTY_TEXT"), ("   \t\n  ", "EMPTY_TEXT"),
    ("\ud800 lỗi", "INVALID_ENCODING"), ("giá\x00rẻ", "INVALID_CONTROL_CHARACTER"),
    ("a" * (I.MAX_CHARS + 1), "TEXT_TOO_LONG"),
])
def test_invalid_inputs_get_an_error_code(text, code):
    norm, err = I.validate_text(text)
    assert norm is None and err[0] == code


def test_valid_inputs_use_the_training_normalization():
    samples = ["Nv ko nhiệt tình, chờ lâu wá", "Cắt tóc 150k   giá ok", unicodedata.normalize("NFD", "Màu nhuộm đẹp"),
               "nhan vien rat nhiet tinh", "Đẹp lắm 😍😍", "đc cái giá rẻ\tnhưng\nchờ lâu"]
    for s in samples:
        norm, err = I.validate_text(s)
        assert err is None and norm == P.normalize(s)
    assert I.validate_text("Nv ko nhiệt tình")[0] == "Nhân viên không nhiệt tình"   # teencode, negation kept
    assert "150k" in I.validate_text("Cắt tóc 150k")[0]                               # price untouched
    assert I.validate_text(unicodedata.normalize("NFD", "Màu"))[0] == unicodedata.normalize("NFC", "Màu")


# ----------------------------------------------------------------------------- encoding equals training
def _training_encoded(segmented, tokenizer, monkeypatch):
    monkeypatch.setattr(T, "segment_texts", lambda texts: list(segmented))
    examples = [C.Example(str(i), s, [0, 0, 0, 0]) for i, s in enumerate(segmented)]
    return T.Encoded(examples, tokenizer, 256)


def test_encode_matches_training_including_truncation(tokenizer, monkeypatch):
    long_text = " ".join(["Nhân_viên tư_vấn rất nhiệt_tình , giá_cả hợp_lý ."] * 60)
    segmented = ["Nhân_viên tư_vấn rất nhiệt_tình .", "Chờ gần một tiếng , giá đắt 😤", long_text]
    ref = _training_encoded(segmented, tokenizer, monkeypatch)
    for i, s in enumerate(segmented):
        ids, n, truncated = I.encode(s, tokenizer)
        assert ids == ref.ids[i] and n == ref.lengths[i]
    ids, n, truncated = I.encode(long_text, tokenizer)
    assert truncated and n > 256 and len(ids) == 256 and ids[-1] == tokenizer.sep_token_id and ids[0] == tokenizer.cls_token_id


def test_padding_and_mask_match_training_batches(tokenizer, monkeypatch):
    segmented = ["Nhân_viên tư_vấn rất nhiệt_tình .", "Giá đắt", "Chờ gần một tiếng , giá đắt 😤"]
    ref = _training_encoded(segmented, tokenizer, monkeypatch)
    _, ref_ids, ref_mask, _ = next(T.batches(ref, 64, tokenizer.pad_token_id, False, None))
    ids, mask = I.pad_batch(ref.ids, tokenizer.pad_token_id)
    assert torch.equal(ids, ref_ids) and torch.equal(mask, ref_mask)


# ----------------------------------------------------------------------------- output schema, softmax, batching
class FakeModel(torch.nn.Module):
    """Logits depend on sequence length so that row order is observable."""
    def forward(self, ids, mask, domain):
        assert domain == "beauty"
        n = mask.sum(dim=1).float()
        base = torch.arange(16, dtype=torch.float32).view(1, 4, 4)
        return base.repeat(ids.size(0), 1, 1) * 0.1 + n.view(-1, 1, 1) * torch.eye(4).view(1, 4, 4)


def fake_predictor(tokenizer, segmenter=None, batch_size=2):
    p = object.__new__(I.E1Predictor)
    p.tokenizer, p.model, p.device, p.amp, p.batch_size = tokenizer, FakeModel(), torch.device("cpu"), None, batch_size
    p.segmenter = segmenter or (lambda norms: [n.replace(" ", " ") for n in norms])
    p.metadata = {"model": I.MODEL_ID}
    return p


def test_build_record_schema_and_argmax():
    probs = np.array([[0.1, 0.7, 0.1, 0.1], [0.9, 0.05, 0.03, 0.02], [0.2, 0.2, 0.5, 0.1], [0.1, 0.1, 0.1, 0.7]], dtype=np.float32)
    rec = I.build_record("r1", probs, {"n_tokens": 12, "truncated": False})
    assert rec["status"] == "ok" and list(rec["predictions"]) == list(I.ASPECTS)
    assert [rec["predictions"][a]["label"] for a in I.ASPECTS] == ["POS", "NOT_MENTIONED", "NEG", "NEU"]
    for a in I.ASPECTS:
        assert list(rec["predictions"][a]["probabilities"]) == list(I.LABELS)
        assert rec["predictions"][a]["label_id"] == I.LABELS.index(rec["predictions"][a]["label"])
    err = I.build_record("r2", None, {"error": ("EMPTY_TEXT", "x"), "n_tokens": None, "truncated": None})
    assert err["status"] == "error" and err["predictions"] is None and err["error"]["code"] == "EMPTY_TEXT"


def test_batch_isolates_bad_rows_keeps_order_and_softmax_sums_to_one(tokenizer):
    seg = lambda norms: [None if n == "rỗng sau tách từ" else n for n in norms]  # noqa: E731
    p = fake_predictor(tokenizer, seg, batch_size=2)
    texts = ["Giá rẻ", "", "   ", None, "Nhân viên rất nhiệt tình và chu đáo", "rỗng sau tách từ", "Chờ lâu"]
    records = p.predict_batch(texts, ids=list("abcdefg"))
    assert [r["id"] for r in records] == list("abcdefg")
    assert [r["status"] for r in records] == ["ok", "error", "error", "error", "ok", "error", "ok"]
    assert [r["error"]["code"] for r in records if r["error"]] == ["EMPTY_TEXT", "EMPTY_TEXT", "INVALID_TYPE", "SEGMENTATION_EMPTY"]
    ok = [r for r in records if r["status"] == "ok"]
    for r in ok:
        for a in I.ASPECTS:
            assert abs(sum(r["predictions"][a]["probabilities"].values()) - 1.0) < 1e-6
    # order check: the longer review must get its own (length-dependent) logits, not a neighbour's
    single = fake_predictor(tokenizer, seg).predict_batch(["Nhân viên rất nhiệt tình và chu đáo"])[0]
    assert single["predictions"] == records[4]["predictions"]


def test_all_bad_rows_do_not_call_the_model(tokenizer):
    p = fake_predictor(tokenizer)
    records = p.predict_batch(["", None])
    assert all(r["status"] == "error" for r in records)


# ----------------------------------------------------------------------------- caches, outputs, input files
def test_training_cache_is_refused():
    with pytest.raises(I.InferenceError, match="inside inference_readiness"):
        I.Segmenter(cache_dir=os.path.join(I.TRAINING_RESULTS, "data", "cache"))


def test_output_guard_protects_research_folder():
    with pytest.raises(I.InferenceError):
        I.guard_output_path(os.path.join(I.TRAINING_RESULTS, "reports", "x.json"))
    assert I.guard_output_path(os.path.join(I.HERE, "outputs", "x.json"))


def _write(path, text):
    with open(path, "w", encoding="utf-8", newline="") as fh:
        fh.write(text)
    return path


def test_read_rows_csv_bom_jsonl_and_missing_columns(scratch):
    csv_path = _write(os.path.join(scratch, "in.csv"), "﻿id,text\nr1,Giá rẻ\nr2,\n")
    texts, ids = B.read_rows(csv_path, "text", "id")
    assert texts == ["Giá rẻ", ""] and ids == ["r1", "r2"]
    with pytest.raises(B.InputFileError, match="available columns"):
        B.read_rows(csv_path, "Review")
    with pytest.raises(B.InputFileError, match="id column"):
        B.read_rows(csv_path, "text", "uid")
    with pytest.raises(B.InputFileError, match="not found"):
        B.read_rows(os.path.join(scratch, "missing.csv"), "text")
    jsonl = _write(os.path.join(scratch, "in.jsonl"), json.dumps({"id": "a", "text": "Chờ lâu"}) + "\n" + json.dumps({"id": "b"}) + "\n")
    texts, ids = B.read_rows(jsonl, "text", "id")
    assert texts == ["Chờ lâu", None] and ids == ["a", "b"]
    with pytest.raises(B.InputFileError, match="must be .csv or .jsonl"):
        B.read_rows(_write(os.path.join(scratch, "in.txt"), "x"), "text")


def test_csv_output_columns(scratch):
    rec = I.build_record("r1", np.full((4, 4), 0.25, dtype=np.float32), {"n_tokens": 5, "truncated": False})
    err = I.build_record("r2", None, {"error": ("EMPTY_TEXT", "x"), "n_tokens": None, "truncated": None})
    out = os.path.join(scratch, "out.csv")
    B.write_outputs([rec, err], {}, output_csv=out)
    with open(out, encoding="utf-8", newline="") as fh:
        rows = list(csv.DictReader(fh))
    assert list(rows[0])[:3] == ["id", "status", "error_code"] and "text" not in rows[0]
    assert [k for k in rows[0] if k.endswith("_label")] == [f"{a}_label" for a in I.ASPECTS]
    assert rows[1]["status"] == "error" and rows[1]["error_code"] == "EMPTY_TEXT" and rows[1]["PRICE_label"] == ""
