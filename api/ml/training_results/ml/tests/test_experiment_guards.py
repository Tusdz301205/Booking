import numpy as np
import pytest
import uuid
from training_results.ml.src.bootstrap import paired_bootstrap
from training_results.ml.src.metrics import evaluate
from training_results.ml.src.data import ASPECTS
from training_results.ml.src.baseline_tfidf import EXPECTED_GRID, validate_config
from training_results.ml.src.data import RUN_ROOT, sha256, write_json
from training_results.ml.src.evaluate import pending_evaluations


def test_bootstrap_shared_draws_match_frozen_evaluator():
    # Test fixtures exercise the metric; these are never reported as research data.
    gold = np.array([[1, 2, 0, 3], [0, 1, 2, 0], [2, 3, 1, 0], [3, 0, 2, 1]])
    baseline = np.zeros_like(gold)
    seeds = np.stack([gold, gold, gold])
    seeds[1, 1, 1] = 0
    summary, arrays = paired_bootstrap(gold, baseline, seeds, iterations=40, seed=2026)
    for i, idx in enumerate(arrays['indices']):
        expected = np.mean([evaluate(gold[idx], p[idx], ASPECTS)['macro_e2e_f1'] for p in seeds])
        expected -= evaluate(gold[idx], baseline[idx], ASPECTS)['macro_e2e_f1']
        assert arrays['difference'][i] == pytest.approx(expected, abs=1e-15)
    assert summary['ci95_low'] <= summary['ci95_high']


def test_grid_change_rejected():
    cfg = {'grid': EXPECTED_GRID, 'seed': 42, 'max_iter': 3000, 'threads': 2}
    validate_config(cfg)
    with pytest.raises(ValueError):
        validate_config({**cfg, 'grid': {**EXPECTED_GRID, 'C': [1]}})


def test_bootstrap_rejects_missing_seed():
    gold = np.zeros((5, 4), dtype=int)
    with pytest.raises(ValueError):
        paired_bootstrap(gold, gold, np.zeros((2, 5, 4), dtype=int))


def test_resume_skips_completed_but_refuses_partial_test():
    # Retain a normal inherited-ACL task directory. Pytest's mode-0700 tmp_path
    # is inaccessible to this Windows sandbox; no test assertion is bypassed.
    tmp_path = RUN_ROOT / 'verification' / ('resume_fixture_' + uuid.uuid4().hex)
    tmp_path.mkdir(parents=True)
    entries = {}
    for name in ['e0', 'e1_seed42']:
        folder = tmp_path / name
        folder.mkdir()
        (folder / 'checkpoint').write_bytes(b'unit-test-placeholder')
        write_json(folder / 'config.json', {})
        entries[name] = {'checkpoint': name + '/checkpoint',
                         'checkpoint_sha256': sha256(folder / 'checkpoint'),
                         'config_sha256': sha256(folder / 'config.json')}
    lock = {'entries': entries}
    write_json(tmp_path / 'selection_lock.json', lock)
    assert pending_evaluations(lock, tmp_path, tmp_path) == ['e0', 'e1_seed42']
    folder = tmp_path / 'e0'
    write_json(folder / 'test_started.json', {'selection_lock_sha256': sha256(tmp_path / 'selection_lock.json')})
    with pytest.raises(RuntimeError, match='did not complete'):
        pending_evaluations(lock, tmp_path, tmp_path)
    (folder / 'test_predictions.npz').write_bytes(b'unit-test-placeholder')
    write_json(folder / 'test_completed.json', {'evaluations': 1, 'predictions_sha256': sha256(folder / 'test_predictions.npz')})
    assert pending_evaluations(lock, tmp_path, tmp_path) == ['e1_seed42']
