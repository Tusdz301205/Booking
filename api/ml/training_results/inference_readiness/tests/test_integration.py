"""Integration tests with the real E1 checkpoint (seed 42) on CPU and the real VnCoreNLP segmenter.

The full 375-review / 1,500-label reproduction is verify_inference.py; here a subset is re-checked.
"""
import csv
import json
import os

import pytest
import torch

import inference as I
import batch_inference as B
import common as C
import preprocess as P

STORED = os.path.join(I.TRAINING_RESULTS, "phobert_beauty", "seed42", "predictions", "beauty_test_predictions.csv")


@pytest.fixture(scope="module")
def predictor():
    return I.E1Predictor(seed=42, device="cpu", batch_size=8)


def test_checkpoint_loaded_correctly_on_cpu(predictor):
    meta = predictor.metadata
    assert meta["checkpoint_sha256"] == I.CHECKPOINTS[42][1] and meta["checkpoint_pinned"]
    assert predictor.load_info["state_dict_tensors"] == 199
    assert not predictor.model.training
    assert all(p.device.type == "cpu" for p in predictor.model.parameters())
    assert tuple(predictor.model.heads["beauty"].proj.weight.shape) == (16, 768)
    assert meta["aspects"] == list(I.ASPECTS) and meta["labels"] == {"NOT_MENTIONED": 0, "POS": 1, "NEG": 2, "NEU": 3}


def test_single_review_output(predictor):
    out = predictor.predict("Thợ làm kỹ, màu lên đẹp nhưng phải chờ gần 1 tiếng", review_id="x")
    for key in ("model", "seed", "taxonomy_version", "preprocessing_version", "probability_note"):
        assert key in out
    assert out["status"] == "ok" and list(out["predictions"]) == list(I.ASPECTS)
    for a in I.ASPECTS:
        probs = out["predictions"][a]["probabilities"]
        assert abs(sum(probs.values()) - 1) < 1e-5
        assert out["predictions"][a]["label"] == max(probs, key=probs.get)


def test_small_batch_with_edge_cases(predictor):
    long_review = "Nhân viên tư vấn rất nhiệt tình, giá cả hợp lý, chờ không lâu. " * 30
    texts = ["Giá hơi chát nhưng làm kỹ", "", "    ", None, "nhan vien rat nhiet tinh, cho hoi lau",
             "Đẹp xỉu 😍😍😍", "nv ko nhiệt tình, chờ lâu wá, giá 150k", long_review]
    records = predictor.predict_batch(texts)
    assert [r["status"] for r in records] == ["ok", "error", "error", "error", "ok", "ok", "ok", "ok"]
    assert records[-1]["truncated"] is True and records[-1]["n_tokens"] > 256
    assert all(r["truncated"] is False for r in records[:-1] if r["status"] == "ok")


def test_batch_equals_single(predictor):
    texts = ["Giá rẻ mà làm đẹp", "Chờ 30 phút mới tới lượt, nhân viên cộc lốc", "Tạm ổn"]
    batch = predictor.predict_batch(texts)
    for text, rec in zip(texts, batch):
        single = predictor.predict(text)
        for a in I.ASPECTS:
            assert single["predictions"][a]["label"] == rec["predictions"][a]["label"]
            for lab in I.LABELS:
                assert abs(single["predictions"][a]["probabilities"][lab] - rec["predictions"][a]["probabilities"][lab]) < 1e-4


def test_segmentation_equals_training_cache_on_test_subset(predictor):
    test = C.read_csv_examples(C.BEAUTY_FILES["test"], list(I.ASPECTS), "beauty-test")[:24]
    norms = [I.validate_text(e.text)[0] for e in test]
    fresh = I.Segmenter()(norms)
    cache_path = os.path.join(I.TRAINING_RESULTS, "data", "cache", "segmented_prep-v1.jsonl")
    with open(cache_path, encoding="utf-8") as fh:
        cache = {d["k"]: d["s"] for d in map(json.loads, fh)}
    assert fresh == [cache[P._key(n)] for n in norms]


def test_stored_predictions_reproduced_on_subset(predictor):
    with open(STORED, encoding="utf-8", newline="") as fh:
        rows = list(csv.DictReader(fh))[:40]
    records = predictor.predict_batch([r["text"] for r in rows])
    for r, rec in zip(rows, records):
        assert [rec["predictions"][a]["label_id"] for a in I.ASPECTS] == [int(r[f"pred_{a}"]) for a in I.ASPECTS]


def test_missing_checkpoint(scratch):
    with pytest.raises(I.CheckpointNotFoundError):
        I.E1Predictor(checkpoint=os.path.join(scratch, "does_not_exist.pt"))


def test_corrupt_and_wrong_checkpoints(scratch):
    garbage = os.path.join(scratch, "garbage.pt")
    with open(garbage, "wb") as fh:
        fh.write(b"not a torch file")
    with pytest.raises(I.ModelLoadError):
        I.E1Predictor(checkpoint=garbage)
    wrong = os.path.join(scratch, "wrong.pt")
    torch.save({"foo": torch.zeros(2)}, wrong)
    with pytest.raises(I.ModelLoadError, match="Beauty head"):
        I.E1Predictor(checkpoint=wrong)


def test_sha256_mismatch_is_refused():
    with pytest.raises(I.ModelLoadError, match="SHA-256 mismatch"):
        I.E1Predictor(checkpoint=os.path.join(I.TRAINING_RESULTS, I.CHECKPOINTS[42][0]), expected_sha256="0" * 64)


def test_bad_device_requests():
    with pytest.raises(I.InferenceError):
        I.E1Predictor(device="tpu")
    with pytest.raises(I.InferenceError):
        I.E1Predictor(device="cpu", amp="bf16")


def test_batch_cli_end_to_end(scratch):
    src = os.path.join(scratch, "cli_in.csv")
    with open(src, "w", encoding="utf-8", newline="") as fh:
        fh.write("id,text\nr1,Làm móng đẹp giá rẻ\nr2,\nr3,phải chờ 40 phút\n")
    out_csv, out_json = os.path.join(scratch, "cli_out.csv"), os.path.join(scratch, "cli_out.json")
    assert B.main(["--input", src, "--id-column", "id", "--output-csv", out_csv, "--output-json", out_json]) == 0
    with open(out_csv, encoding="utf-8", newline="") as fh:
        rows = list(csv.DictReader(fh))
    assert [r["status"] for r in rows] == ["ok", "error", "ok"]
    with open(out_json, encoding="utf-8") as fh:
        payload = json.load(fh)
    assert payload["metadata"]["taxonomy_version"] == "beauty-4-v1" and len(payload["results"]) == 3
    assert B.main(["--input", src, "--text-column", "Review", "--output-csv", out_csv]) == 2


def test_single_cli(scratch):
    out = os.path.join(scratch, "single.json")
    assert I.main(["--text", "Nhân viên dễ thương, tư vấn kỹ", "--output", out]) == 0
    with open(out, encoding="utf-8") as fh:
        data = json.load(fh)
    assert data["status"] == "ok" and data["seed"] == 42 and list(data["predictions"]) == list(I.ASPECTS)
    assert I.main(["--text", "   "]) == 2
