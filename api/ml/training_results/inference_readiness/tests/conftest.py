"""Shared fixtures. Temporary files live in tests/.tmp (inside inference_readiness/) and are removed afterwards."""
import os
import shutil
import sys

import pytest

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)

import inference as I  # noqa: E402


@pytest.fixture(scope="session")
def scratch():
    path = os.path.join(HERE, ".tmp")
    os.makedirs(path, exist_ok=True)
    yield path
    if I.is_within(path, ROOT):                       # only our own scratch folder
        shutil.rmtree(path, ignore_errors=True)


@pytest.fixture(scope="session")
def tokenizer():
    return I.load_tokenizer()
