# inference_readiness — standalone inference for checkpoint E1 (Phase A)

**Relocation note (07/11/2026):** This directory retains the historical Phase A tools and examples. The application now uses `api/ml/glowme_ml` (Beauty v2); see [the current ML guide](../../README.md). From this directory, the shared Python executable is `../../.venv/Scripts/python.exe`, rather than the `../.venv` path in the historical examples below. The old demo package in `GlowMe/temp` was retired on 07/11/2026. Historical examples below refer to that retired package; `run_demo.py` now requires `--demo-root` pointing to an explicitly restored external copy. The current application dataset is seeded from `api/prisma`, not from these old JSONL inputs.

Python CLI/module that loads checkpoint **E1** (`vinai/phobert-base` fine-tuned on Beauty, seed 42 by default) and predicts the four Beauty aspects of new reviews. No retraining is needed.

> **Important**
> - Beauty train/dev/test are **synthetic**. The 0,879 test F1 is not performance on real customer reviews.
> - Probabilities are **uncalibrated softmax** outputs, not a calibrated confidence.
> - This module is **not integrated** into the API/Web/Mobile and is **not production-ready**.

## Output contract

| Field | Value |
|---|---|
| Aspects (fixed order) | `SERVICE_QUALITY`, `STAFF_ATTITUDE`, `WAIT_TIME`, `PRICE` |
| Labels | `NOT_MENTIONED=0`, `POS=1`, `NEG=2`, `NEU=3` |
| Versions | `model=phobert-beauty-e1`, `taxonomy_version=beauty-4-v1`, `preprocessing_version=prep-v1`, `seed`, `checkpoint_sha256` |
| Per aspect | `label`, `label_id`, `probabilities{NOT_MENTIONED,POS,NEG,NEU}` |
| Per review | `id`, `status` (`ok`/`error`), `error{code,message}`, `n_tokens`, `truncated` |

Input error codes: `EMPTY_TEXT`, `INVALID_TYPE`, `INVALID_ENCODING`, `INVALID_CONTROL_CHARACTER`, `TEXT_TOO_LONG` (>20.000 characters), `SEGMENTATION_EMPTY`.

A bad row never stops the batch. Reviews longer than 256 tokens are truncated exactly as in training (head + `</s>`) and get `truncated=true`.

## Requirements

- Use the **existing** environment `training_results/.venv`; nothing new is installed. Versions are in `requirements.txt`.
- **Java** is required for VnCoreNLP; verified with OpenJDK 17.
- Everything runs **offline** from `training_results/.hf_cache`.

Run every command from this folder (`training_results/inference_readiness/`). `-B` keeps Python from writing `__pycache__` into the research code.

## Usage

One review, printed as JSON (CPU):

```bash
../.venv/Scripts/python.exe -X utf8 -I -B inference.py --text "Thợ làm kỹ nhưng phải chờ gần 1 tiếng"
```

Another seed, or GPU:

```bash
../.venv/Scripts/python.exe -X utf8 -I -B inference.py --text "Giá hơi chát" --seed 43 --device cuda
```

Batch from CSV or JSONL. Review text is not copied into the CSV unless `--include-text` is given:

```bash
../.venv/Scripts/python.exe -X utf8 -I -B batch_inference.py --input reviews.csv --text-column text --id-column id --output-csv outputs/preds.csv --output-json outputs/preds.json
```

From Python:

```python
import sys; sys.path.insert(0, "training_results/inference_readiness")
from inference import E1Predictor
p = E1Predictor(seed=42, device="cpu")
p.predict("Nhân viên dễ thương, tư vấn kỹ")
p.predict_batch(["...", "..."], ids=["a", "b"])
```

Batch exit codes:

| Code | Meaning |
|---|---|
| 0 | Done (individual rows may carry `status=error`) |
| 2 | Input file or column problem |
| 3 | Checkpoint missing, SHA-256 mismatch, or model load failure |
| 4 | VnCoreNLP / Java failure |

## Verification, demo, tests, benchmark

Reproduce the stored E1 seed-42 predictions on Beauty Test (375 reviews, 1,500 labels). The second command also replays GPU bf16:

```bash
../.venv/Scripts/python.exe -X utf8 -I -B verify_inference.py
```

```bash
../.venv/Scripts/python.exe -X utf8 -I -B verify_inference.py --also-cuda-bf16
```

Demo reviews (AI-written, fictional); no accuracy/F1 is computed:

```bash
../.venv/Scripts/python.exe -X utf8 -I -B run_demo.py
```

Unit and integration tests (real checkpoint, CPU):

```bash
PYTHONDONTWRITEBYTECODE=1 ../.venv/Scripts/python.exe -X utf8 -B -m pytest -p no:cacheprovider tests -v --junitxml=outputs/test_results.xml
```

CPU benchmark (about 4 minutes):

```bash
../.venv/Scripts/python.exe -X utf8 -I -B benchmark_cpu.py
```

## Data and privacy

- **No disk cache by default.** VnCoreNLP's temporary input/output files are deleted after each call. A cache is opt-in with `--cache-dir`, and only inside this folder.
- The training cache `training_results/data/cache` is read for verification only and is **never written**. The code refuses it as a cache location.
- Outputs cannot be written inside `training_results/` outside this folder (`guard_output_path`).
- The console shows counts and error codes, never review text.

## Files

| File | Role |
|---|---|
| `inference.py` | Core module: loading, prep-v1 preprocessing, prediction, output schema; single-review CLI |
| `batch_inference.py` | CSV/JSONL batch CLI; JSON/CSV writers |
| `verify_inference.py` | A3 reproduction check, writes `outputs/verification_report.json` |
| `run_demo.py` | A4 demo run, writes `outputs/demo_predictions.csv` and `outputs/demo_summary.json` |
| `benchmark_cpu.py` | Performance measurement, writes `outputs/performance_report.json` |
| `tests/` | 33 pytest tests (unit + integration) |
| `ANNOTATION_GUIDELINE_V1.md` | Annotation guideline v1 for future human gold labelling |
| `INFERENCE_READINESS_REPORT.md` | Phase A report |

**Code reused read-only from `../code`:** `preprocess.normalize`, `_key`, `PREP_VERSION`, `model.MultiAspectPhoBERT`, `common.BEAUTY_ASPECTS`, `LABELS`, `metrics.evaluate`.

**Re-implemented:**
- Segmentation I/O, because the original `segment_texts` appends to the training cache.
- Encoding and padding.

Both are proven equal to the originals by tests and by the 1,500/1,500 verification.
