#!/usr/bin/env python3
"""Standalone inference for checkpoint E1 (vinai/phobert-base fine-tuned on Beauty). CPU by default.

    python inference.py --text "Thợ làm kỹ nhưng phải chờ gần 1 tiếng"
    python inference.py --text "..." --seed 43 --device cuda

The verified research implementation in ../code is reused read-only:
  preprocess.py  normalize(), _key(), PREP_VERSION   prep-v1 steps 1-3 (NFC, whitespace, teencode)
  model.py       MultiAspectPhoBERT                  the exact module tree of training
  common.py      BEAUTY_ASPECTS, LABELS              aspect order and label ids
Only two parts are re-implemented here:
  * segmentation I/O: code/preprocess.segment_texts appends every new text to training_results/data/cache.
    Here a cache is opt-in and must live inside inference_readiness/. The default keeps nothing on disk.
    The Java invocation of tools/segmenter/SegmentLines is identical.
  * encoding and padding, mirroring code/train_phobert.Encoded / batches: head truncation that keeps </s>,
    plus dynamic padding with an attention mask. tests/test_unit.py checks the equivalence.

Probabilities are raw softmax outputs of each aspect head. They are NOT calibrated confidence.
The Beauty training/dev/test data is synthetic; nothing here measures performance on real reviews.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import time

sys.dont_write_bytecode = True        # never create __pycache__ inside training_results/code or dataset/

HERE = os.path.dirname(os.path.abspath(__file__))
TRAINING_RESULTS = os.path.dirname(HERE)
CODE_DIR = os.path.join(TRAINING_RESULTS, "code")
HF_HOME = os.path.join(TRAINING_RESULTS, ".hf_cache")
os.environ["HF_HUB_OFFLINE"] = "1"    # artifacts are already cached; never download
os.environ["TRANSFORMERS_OFFLINE"] = "1"
os.environ.setdefault("HF_HOME", HF_HOME)
if CODE_DIR not in sys.path:
    sys.path.insert(0, CODE_DIR)

import numpy as np  # noqa: E402
import torch  # noqa: E402
from transformers import AutoConfig, AutoModel, AutoTokenizer  # noqa: E402
from transformers.utils import logging as hf_logging  # noqa: E402

import common as C  # noqa: E402
import preprocess as P  # noqa: E402
from model import MultiAspectPhoBERT  # noqa: E402

hf_logging.set_verbosity_error()      # the tokenizer would otherwise print review-length warnings

MODEL_ID = "phobert-beauty-e1"
TAXONOMY_VERSION = "beauty-4-v1"
PREPROCESSING_VERSION = P.PREP_VERSION
ASPECTS = tuple(C.BEAUTY_ASPECTS)
LABELS = tuple(C.LABELS)
EXPECTED_ASPECTS = ("SERVICE_QUALITY", "STAFF_ATTITUDE", "WAIT_TIME", "PRICE")
EXPECTED_LABELS = ("NOT_MENTIONED", "POS", "NEG", "NEU")
if ASPECTS != EXPECTED_ASPECTS or LABELS != EXPECTED_LABELS or PREPROCESSING_VERSION != "prep-v1":
    raise RuntimeError("Research code drift: aspect order, label mapping or preprocessing version changed")

MAX_LENGTH = 256                      # configs/e1_phobert_beauty.json
MAX_CHARS = 20_000                    # input guard only; the model still sees at most 256 tokens
PHOBERT_REVISION = "01daacda68afe13d83023d16ec647239e344a1e6"
PHOBERT_SNAPSHOT = os.path.join(HF_HOME, "hub", "models--vinai--phobert-base", "snapshots", PHOBERT_REVISION)
VNCORENLP_DIR = os.path.join(TRAINING_RESULTS, "tools", "VnCoreNLP")
CHECKPOINTS = {   # E1 = configs/e1_phobert_beauty.json; SHA-256 recorded 2026-11-02, read-only
    42: ("phobert_beauty/seed42/checkpoints/best_model.pt", "3ef75e6d90ddf73fb382cf8dfaf2e6a12907366763a6cce044ad2c809be80580"),
    43: ("phobert_beauty/seed43/checkpoints/best_model.pt", "4256a13487d78278f1df2f1312ec77178972b5dac279d98961381b5af8978494"),
    44: ("phobert_beauty/seed44/checkpoints/best_model.pt", "6de7e59676590ae1d31aa5153226854acb74156ea279920c215b731318e2be40"),
}
DEFAULT_SEED = 42                     # highest synthetic-dev macro e2e F1 of the three E1 seeds
PROBABILITY_NOTE = "uncalibrated softmax output of each aspect head; not a calibrated confidence"
_CONTROL = re.compile(r"[\x00-\x1f\x7f]")


class InferenceError(Exception):
    code = "INFERENCE_ERROR"
    exit_code = 1


class CheckpointNotFoundError(InferenceError):
    code = "CHECKPOINT_NOT_FOUND"
    exit_code = 3


class ModelLoadError(InferenceError):
    code = "MODEL_LOAD_FAILED"
    exit_code = 3


class SegmenterError(InferenceError):
    code = "SEGMENTER_FAILED"
    exit_code = 4


def is_within(path, root):
    path, root = os.path.normcase(os.path.abspath(path)), os.path.normcase(os.path.abspath(root))
    return os.path.commonpath([path, root]) == root


def guard_output_path(path):
    """Refuse to write into training_results/ outside inference_readiness/ (research files stay untouched)."""
    if is_within(path, TRAINING_RESULTS) and not is_within(path, HERE):
        raise InferenceError(f"refusing to write inside the research folder: {path}")
    return path


def sha256_file(path):
    digest = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


# ----------------------------------------------------------------------------- input and preprocessing
def validate_text(text):
    """Return (prep-v1 normalized text, None) or (None, (error_code, message)). Never raises."""
    if not isinstance(text, str):
        return None, ("INVALID_TYPE", "review text must be a string")
    try:
        text.encode("utf-8", errors="strict")
    except UnicodeEncodeError:
        return None, ("INVALID_ENCODING", "review text is not valid Unicode (lone surrogate)")
    if len(text) > MAX_CHARS:
        return None, ("TEXT_TOO_LONG", f"review text has more than {MAX_CHARS} characters")
    norm = P.normalize(text)                  # prep-v1: NFC, whitespace collapse, conservative teencode
    if not norm:
        return None, ("EMPTY_TEXT", "review text is empty or whitespace only")
    if _CONTROL.search(norm):
        return None, ("INVALID_CONTROL_CHARACTER", "review text contains control characters")
    return norm, None


class Segmenter:
    """VnCoreNLP-1.2 RDRSegmenter via tools/segmenter/SegmentLines, invoked exactly like code/preprocess.py.

    cache_dir=None (default): nothing is written to disk except the temporary I/O files of one call,
    which are deleted right after it. With cache_dir, the cache must be inside inference_readiness/.
    """

    def __init__(self, cache_dir=None, java="java", xmx="2g"):
        self.java, self.xmx, self.cache_path, self._cache = java, xmx, None, {}
        self.calls = 0
        if cache_dir is not None:
            if not is_within(cache_dir, HERE):
                raise InferenceError("segmentation cache must be inside inference_readiness/ "
                                     "(the training cache training_results/data/cache is read-only)")
            os.makedirs(cache_dir, exist_ok=True)
            self.cache_path = os.path.join(cache_dir, f"segmented_{PREPROCESSING_VERSION}.jsonl")
            if os.path.exists(self.cache_path):
                with open(self.cache_path, encoding="utf-8") as fh:
                    for line in fh:
                        item = json.loads(line)
                        self._cache[item["k"]] = item["s"]

    def __call__(self, normalized):
        """normalized: list of non-empty prep-v1 strings. Returns segmented strings, or None where the
        segmenter returned an empty line."""
        fresh = {}
        todo = sorted({n for n in normalized if P._key(n) not in self._cache})
        if todo:
            self.calls += 1
            with tempfile.TemporaryDirectory(prefix="e1-seg-") as td:
                fin, fout = os.path.join(td, "in.txt"), os.path.join(td, "out.txt")
                with open(fin, "w", encoding="utf-8", newline="\n") as fh:
                    fh.write("\n".join(todo) + "\n")
                cp = os.pathsep.join(["VnCoreNLP-1.2.jar", os.path.join("..", "segmenter")])
                try:
                    subprocess.run([self.java, f"-Xmx{self.xmx}", "-cp", cp, "SegmentLines", fin, fout],
                                   cwd=VNCORENLP_DIR, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                except FileNotFoundError as exc:
                    raise SegmenterError("Java executable not found; VnCoreNLP needs a Java runtime") from exc
                except subprocess.CalledProcessError as exc:
                    raise SegmenterError(f"VnCoreNLP SegmentLines exited with code {exc.returncode}") from exc
                with open(fout, encoding="utf-8") as fh:
                    out = fh.read().split("\n")
            if len(out) < len(todo):
                raise SegmenterError(f"segmenter returned {len(out)} lines for {len(todo)} inputs")
            for n, s in zip(todo, out):
                fresh[P._key(n)] = s if s.strip() else None
            if self.cache_path is not None:
                with open(self.cache_path, "a", encoding="utf-8") as fh:
                    for n in todo:
                        s = fresh[P._key(n)]
                        if s is not None:
                            self._cache[P._key(n)] = s
                            fh.write(json.dumps({"k": P._key(n), "s": s}, ensure_ascii=False) + "\n")
        return [self._cache.get(P._key(n), fresh.get(P._key(n))) for n in normalized]


def encode(segmented, tokenizer, max_length=MAX_LENGTH):
    """Same as code/train_phobert.Encoded: full encoding, then head truncation keeping </s>."""
    ids = tokenizer(segmented, add_special_tokens=True, truncation=False)["input_ids"]
    n_tokens = len(ids)
    if n_tokens > max_length:
        ids = ids[: max_length - 1] + [tokenizer.sep_token_id]
    return ids, n_tokens, n_tokens > max_length


def pad_batch(id_lists, pad_id):
    """Same as code/train_phobert.batches: pad to the longest sequence, attention mask 1 on real tokens."""
    width = max(len(x) for x in id_lists)
    ids = torch.full((len(id_lists), width), pad_id, dtype=torch.long)
    mask = torch.zeros((len(id_lists), width), dtype=torch.long)
    for r, seq in enumerate(id_lists):
        ids[r, :len(seq)] = torch.tensor(seq, dtype=torch.long)
        mask[r, :len(seq)] = 1
    return ids, mask


# ----------------------------------------------------------------------------- model
def resolve_checkpoint(seed=None, checkpoint=None, expected_sha256=None):
    if checkpoint is None:
        seed = DEFAULT_SEED if seed is None else int(seed)
        if seed not in CHECKPOINTS:
            raise InferenceError(f"no E1 checkpoint for seed {seed}; known seeds: {sorted(CHECKPOINTS)}")
        rel, pinned = CHECKPOINTS[seed]
        return os.path.join(TRAINING_RESULTS, rel), pinned, seed
    return os.path.abspath(checkpoint), expected_sha256, seed


def load_tokenizer():
    if not os.path.isdir(PHOBERT_SNAPSHOT):
        raise ModelLoadError(f"vinai/phobert-base snapshot {PHOBERT_REVISION} not found in {HF_HOME}")
    try:
        return AutoTokenizer.from_pretrained(PHOBERT_SNAPSHOT, local_files_only=True)
    except Exception as exc:                                  # noqa: BLE001 — report as a load failure
        raise ModelLoadError(f"cannot load the PhoBERT tokenizer: {type(exc).__name__}") from exc


def load_model(path, device="cpu"):
    """Rebuild MultiAspectPhoBERT({'beauty': 4}) from the cached config and load the E1 weights strictly."""
    if not os.path.isfile(path):
        raise CheckpointNotFoundError(f"checkpoint not found: {path}")
    try:
        state = torch.load(path, map_location="cpu", weights_only=True)
    except Exception as exc:                                  # noqa: BLE001
        raise ModelLoadError(f"cannot read checkpoint ({type(exc).__name__})") from exc
    if not isinstance(state, dict) or not state:
        raise ModelLoadError("checkpoint is not a state_dict")
    head = state.get("heads.beauty.proj.weight")
    if head is None or tuple(head.shape) != (len(ASPECTS) * len(LABELS), 768):
        raise ModelLoadError("checkpoint has no Beauty head of 4 aspects x 4 classes")
    if any(t.is_floating_point() and not torch.isfinite(t).all() for t in state.values()):
        raise ModelLoadError("checkpoint contains NaN or infinite values")
    try:
        config = AutoConfig.from_pretrained(PHOBERT_SNAPSHOT, local_files_only=True)
        encoder = AutoModel.from_config(config, add_pooling_layer=False)
        model = MultiAspectPhoBERT({"beauty": len(ASPECTS)}, encoder=encoder)
        model.load_state_dict(state, strict=True)             # every tensor present, nothing unexpected
    except Exception as exc:                                  # noqa: BLE001
        raise ModelLoadError(f"checkpoint does not match MultiAspectPhoBERT: {exc}") from exc
    model.eval()
    return model.to(device), len(state)


class E1Predictor:
    """Load once, then call predict() / predict_batch(). Input errors are reported per review."""

    def __init__(self, seed=None, checkpoint=None, expected_sha256=None, device="cpu", amp=None,
                 batch_size=32, cache_dir=None, segmenter=None, verify_sha256=True):
        t_start = time.perf_counter()
        if device.startswith("cuda") and not torch.cuda.is_available():
            raise InferenceError("CUDA was requested but is not available; use --device cpu")
        if device != "cpu" and not device.startswith("cuda"):
            raise InferenceError(f"unsupported device {device!r}; use cpu or cuda")
        if amp not in (None, "bf16"):
            raise InferenceError("amp must be None or 'bf16'")
        if amp and not device.startswith("cuda"):
            raise InferenceError("bf16 autocast is only supported on CUDA here; CPU runs in float32")
        self.device, self.amp, self.batch_size = torch.device(device), amp, int(batch_size)
        path, expected, seed = resolve_checkpoint(seed, checkpoint, expected_sha256)
        if not os.path.isfile(path):
            raise CheckpointNotFoundError(f"checkpoint not found: {path}")
        t0 = time.perf_counter()
        actual = sha256_file(path) if verify_sha256 or expected else None
        t_hash = time.perf_counter() - t0
        if expected and actual != expected:
            raise ModelLoadError(f"checkpoint SHA-256 mismatch for {path}: expected {expected[:12]}…, got {actual[:12]}…")
        t0 = time.perf_counter()
        self.tokenizer = load_tokenizer()
        t_tok = time.perf_counter() - t0
        t0 = time.perf_counter()
        self.model, n_tensors = load_model(path, self.device)
        t_model = time.perf_counter() - t0
        self.segmenter = segmenter if segmenter is not None else Segmenter(cache_dir=cache_dir)
        self.metadata = {
            "model": MODEL_ID, "experiment": "E1 PhoBERT Beauty only", "seed": seed,
            "checkpoint": os.path.relpath(path, TRAINING_RESULTS).replace(os.sep, "/") if is_within(path, TRAINING_RESULTS) else path,
            "checkpoint_sha256": actual, "checkpoint_pinned": bool(expected),
            "base_model": "vinai/phobert-base", "base_model_revision": PHOBERT_REVISION,
            "taxonomy_version": TAXONOMY_VERSION, "aspects": list(ASPECTS),
            "labels": {name: i for i, name in enumerate(LABELS)},
            "preprocessing_version": PREPROCESSING_VERSION, "max_length": MAX_LENGTH,
            "device": str(self.device), "precision": "bf16-autocast" if amp else "float32",
            "probability_note": PROBABILITY_NOTE,
            "training_data_note": "Beauty train/dev/test are synthetic and not human-verified; no real-review validation yet",
        }
        self.load_info = {"state_dict_tensors": n_tensors, "sha256_s": round(t_hash, 3), "tokenizer_s": round(t_tok, 3),
                          "model_build_and_load_s": round(t_model, 3), "total_s": round(time.perf_counter() - t_start, 3)}

    def _forward(self, id_lists):
        pad = self.tokenizer.pad_token_id
        out = []
        with torch.inference_mode():
            for s in range(0, len(id_lists), self.batch_size):
                ids, mask = pad_batch(id_lists[s:s + self.batch_size], pad)
                ids, mask = ids.to(self.device), mask.to(self.device)
                with torch.autocast(device_type=self.device.type, dtype=torch.bfloat16, enabled=self.amp == "bf16"):
                    logits = self.model(ids, mask, "beauty")
                out.append(torch.softmax(logits.float(), dim=-1).cpu().numpy())
        return np.concatenate(out, axis=0) if out else np.zeros((0, len(ASPECTS), len(LABELS)), dtype=np.float32)

    def predict_probabilities(self, texts):
        """Low-level path used by verification: (probs (N,4,4) for valid rows, per-row info list)."""
        info = []
        for text in texts:
            norm, err = validate_text(text)
            info.append({"normalized": norm, "error": err, "segmented": None, "n_tokens": None, "truncated": None})
        valid = [i for i, r in enumerate(info) if r["error"] is None]
        if valid:
            for i, seg in zip(valid, self.segmenter([info[i]["normalized"] for i in valid])):
                if seg is None:
                    info[i]["error"] = ("SEGMENTATION_EMPTY", "VnCoreNLP returned an empty segmentation")
                else:
                    info[i]["segmented"] = seg
        ready = [i for i, r in enumerate(info) if r["error"] is None]
        id_lists = []
        for i in ready:
            ids, n, trunc = encode(info[i]["segmented"], self.tokenizer)
            info[i].update(n_tokens=n, truncated=trunc)
            id_lists.append(ids)
        probs = self._forward(id_lists)
        full = np.full((len(texts), len(ASPECTS), len(LABELS)), np.nan, dtype=np.float32)
        for row, i in enumerate(ready):
            full[i] = probs[row]
        return full, info

    def predict_batch(self, texts, ids=None):
        ids = list(range(1, len(texts) + 1)) if ids is None else list(ids)
        if len(ids) != len(texts):
            raise InferenceError("ids and texts must have the same length")
        probs, info = self.predict_probabilities(texts)
        return [build_record(rid, probs[i] if info[i]["error"] is None else None, info[i]) for i, rid in enumerate(ids)]

    def predict(self, text, review_id=None):
        record = self.predict_batch([text], [review_id])[0]
        return {**self.metadata, **record}


def build_record(review_id, probs, info):
    """One output row: four aspects in the fixed order, argmax label, the four softmax probabilities."""
    if probs is None:
        code, message = info["error"]
        return {"id": review_id, "status": "error", "error": {"code": code, "message": message},
                "predictions": None, "n_tokens": None, "truncated": None}
    predictions = {}
    for a, aspect in enumerate(ASPECTS):
        row = [float(x) for x in probs[a]]
        k = int(np.argmax(probs[a]))
        predictions[aspect] = {"label": LABELS[k], "label_id": k,
                               "probabilities": {LABELS[j]: row[j] for j in range(len(LABELS))}}
    return {"id": review_id, "status": "ok", "error": None, "predictions": predictions,
            "n_tokens": info["n_tokens"], "truncated": info["truncated"]}


def main(argv=None):
    ap = argparse.ArgumentParser(description="Predict the four Beauty aspects of one review with checkpoint E1.")
    ap.add_argument("--text", required=True, help="raw review text")
    ap.add_argument("--seed", type=int, default=DEFAULT_SEED, choices=sorted(CHECKPOINTS))
    ap.add_argument("--checkpoint", help="custom checkpoint path (default: pinned E1 checkpoint of --seed)")
    ap.add_argument("--expected-sha256", help="required SHA-256 of --checkpoint")
    ap.add_argument("--device", default="cpu", help="cpu (default) or cuda")
    ap.add_argument("--amp", choices=["bf16"], help="CUDA only: bf16 autocast as in training")
    ap.add_argument("--output", help="write the JSON here instead of stdout")
    args = ap.parse_args(argv)
    sys.stdout.reconfigure(encoding="utf-8")
    try:
        predictor = E1Predictor(seed=args.seed, checkpoint=args.checkpoint, expected_sha256=args.expected_sha256,
                                device=args.device, amp=args.amp)
        result = predictor.predict(args.text, review_id="input-1")
    except InferenceError as exc:
        print(json.dumps({"status": "error", "error": {"code": exc.code, "message": str(exc)}}, ensure_ascii=False))
        return exc.exit_code
    payload = json.dumps(result, ensure_ascii=False, indent=2)
    if args.output:
        with open(guard_output_path(args.output), "w", encoding="utf-8") as fh:
            fh.write(payload + "\n")
    else:
        print(payload)
    return 0 if result["status"] == "ok" else 2


if __name__ == "__main__":
    sys.exit(main())
