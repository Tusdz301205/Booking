"""Paths, label constants and data loading shared by every experiment (read-only access to the datasets)."""
from __future__ import annotations

import csv
import io
import json
import os
import random
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))          # training_results/
WORKSPACE = os.path.dirname(os.path.dirname(os.path.dirname(ROOT)))         # GlowMe/ (package is api/ml/training_results)
DATASET_DIR = os.path.join(ROOT, "dataset")  # formerly GlowMe/ABSA_Dataset_Expansion
VLSP_ZIP = os.path.join(DATASET_DIR, "ho_tro", "original_reference", "absa-vlsp-2018-main.zip")
DATA_DIR = os.path.join(ROOT, "data")
TOOLS_DIR = os.path.join(ROOT, "tools")

sys.path.insert(0, os.path.join(DATASET_DIR, "ho_tro", "scripts"))
import absa_format as AF  # noqa: E402  (parser/serializer of the dataset, used read-only)

BEAUTY_ASPECTS = AF.BEAUTY_ASPECTS            # SERVICE_QUALITY, STAFF_ATTITUDE, WAIT_TIME, PRICE
HOTEL_ASPECTS = AF.HOTEL_ASPECTS              # 34
RESTAURANT_ASPECTS = AF.RESTAURANT_ASPECTS    # 12
ASPECTS = {"beauty": BEAUTY_ASPECTS, "hotel": HOTEL_ASPECTS, "restaurant": RESTAURANT_ASPECTS}

# Class ids follow the dataset CSV codes; this order is used everywhere (heads, metrics, confusion matrices).
LABELS = ["NOT_MENTIONED", "POS", "NEG", "NEU"]   # 0, 1, 2, 3

BEAUTY_FILES = {
    "train": os.path.join(DATASET_DIR, "nguon", "vlsp2018_lam_dep", "1_huan_luyen.csv"),
    "dev": os.path.join(DATASET_DIR, "nguon", "vlsp2018_lam_dep", "2_kiem_dinh.csv"),
    "test": os.path.join(DATASET_DIR, "nguon", "vlsp2018_lam_dep", "3_kiem_thu.csv"),
}
VLSP_EXPANDED = {
    "hotel": os.path.join(DATASET_DIR, "nguon", "vlsp2018_khach_san", "1_khach_san_huan_luyen_day_du.csv"),
    "restaurant": os.path.join(DATASET_DIR, "nguon", "vlsp2018_nha_hang", "1_nha_hang_huan_luyen_day_du.csv"),
}
OVERLAP_CSV = os.path.join(DATASET_DIR, "ho_tro", "metadata", "vlsp_train_overlap_with_dev_test.csv")
PROVENANCE_CSV = os.path.join(DATASET_DIR, "ho_tro", "metadata", "generation_provenance.csv")
REVIEW_QUEUE_CSV = os.path.join(DATASET_DIR, "ho_tro", "metadata", "review_queue.csv")
MANIFEST_JSON = os.path.join(DATASET_DIR, "ho_tro", "metadata", "dataset_manifest.json")
TRAINING_SETUPS_JSON = os.path.join(DATASET_DIR, "ho_tro", "metadata", "training_setups.json")


class Example:
    __slots__ = ("uid", "text", "labels")

    def __init__(self, uid, text, labels):
        self.uid = uid
        self.text = text
        self.labels = labels      # list[int] in aspect column order, values 0..3


def read_csv_examples(raw_or_path, aspects, prefix):
    header, recs, problems, _ = AF.parse_csv(raw_or_path, aspects)
    if problems:
        raise ValueError(f"{prefix}: CSV problems {problems[:3]}")
    if header != ["Review", *aspects]:
        raise ValueError(f"{prefix}: unexpected header")
    return [Example(f"{prefix}#{i}", r.text, r.vector(aspects)) for i, r in enumerate(recs, start=1)]


def vlsp_official(domain, split):
    """Official VLSP CSV read straight from the archive (never copied, never modified)."""
    cap = "Hotel" if domain == "hotel" else "Restaurant"
    num = {"train": "1", "dev": "2", "test": "3"}[split]
    with zipfile.ZipFile(VLSP_ZIP) as z:
        name = [n for n in z.namelist()
                if n.endswith(f"datasets/vlsp2018_{domain}/{num}-VLSP2018-SA-{cap}-{split}.csv")][0]
        raw = z.read(name)
    return read_csv_examples(raw, ASPECTS[domain], f"vlsp-{domain}-{split}")


def load_prepared(name):
    """Prepared (filtered) datasets written by prepare_data.py into training_results/data/."""
    path = os.path.join(DATA_DIR, name)
    with open(path, encoding="utf-8") as fh:
        rows = list(csv.DictReader(fh))
    return rows


def set_seed(seed):
    random.seed(seed)
    try:
        import numpy as np
        np.random.seed(seed)
    except ImportError:
        pass
    try:
        import torch
        torch.manual_seed(seed)
        torch.cuda.manual_seed_all(seed)
    except ImportError:
        pass


def save_json(obj, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(obj, fh, ensure_ascii=False, indent=1)


def load_json(path):
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)
