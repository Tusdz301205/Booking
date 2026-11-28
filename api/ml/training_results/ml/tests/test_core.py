import json
import queue
import unicodedata
from types import SimpleNamespace
from unittest.mock import patch
import numpy as np
import pytest
import torch
from torch import nn
from training_results.ml.src.data import ASPECTS, ROOT, RUN_ROOT, load_data, sha256, write_json
from training_results.ml.src.metrics import evaluate
from training_results.ml.src.model import MultiAspectPhoBERT, aspect_loss, optimizer_groups
from training_results.ml.src.preprocess import normalize
from training_results.ml.src.segmenter import PersistentSegmenter


def test_normalization_keeps_price_negation_and_emoji():
    assert normalize('  Ko\tđc\n150k 😢 ') == 'Không được 150k 😢'
    assert normalize('khong dau, salon OK') == 'khong dau, salon OK'
    assert normalize(unicodedata.normalize('NFD', 'không đẹp')) == 'không đẹp'


def test_data_default_excludes_test_and_preserves_order():
    data = load_data()
    assert set(data) == {'train', 'dev'}
    assert [len(data[s]) for s in data] == [2462, 385]
    assert data['train'][0].uid == 'beauty_services.beauty.train.1'
    assert data['train'][0].labels == [0, 3, 1, 0]


def test_write_guard():
    with pytest.raises(ValueError, match='read-only'):
        write_json(ROOT / 'dataset/forbidden.json', {})


def test_metric_wrong_polarity_counts_fp_and_fn_and_not_zero_tp():
    m = evaluate([[1, 0, 0, 0]], [[2, 0, 0, 0]], ASPECTS)
    a = m['per_aspect'][ASPECTS[0]]
    assert (a['e2e_tp'], a['e2e_fp'], a['e2e_fn']) == (0, 1, 1)
    assert m['aspects_excluded_from_macro'] == ASPECTS[1:]
    assert m['accuracy_mean_over_aspects'] == .75
    assert m['exact_match_accuracy'] == 0


def test_metric_exact_and_accuracy_differ():
    m = evaluate([[1, 2, 0, 3], [1, 2, 0, 3]], [[1, 2, 0, 3], [1, 2, 0, 0]], ASPECTS)
    assert m['exact_match_accuracy'] == .5
    assert m['accuracy_mean_over_aspects'] == .875


def test_metrics_verbatim_and_saved_equivalence():
    # Preserve the port hash even after the old source is archived.
    checks = json.loads((RUN_ROOT / 'verification/equivalence.json').read_text(encoding='utf-8'))
    assert checks['M2']['pass']
    assert sha256(ROOT / 'ml/src/metrics.py') == checks['M2']['original_metrics_sha256']
    assert checks['M1']['identical'] == checks['M1']['n'] == 3222


class Encoder(nn.Module):
    config = SimpleNamespace(hidden_size=768)

    def forward(self, input_ids, attention_mask):
        return SimpleNamespace(last_hidden_state=torch.ones(len(input_ids), input_ids.shape[1], 768))


def test_four_heads_and_mean_loss():
    model = MultiAspectPhoBERT(encoder=Encoder(), dropout=0)
    logits = model(torch.ones(2, 3, dtype=torch.long), torch.ones(2, 3))
    assert logits.shape == (2, 4, 4)
    labels = torch.tensor([[0, 1, 2, 3], [3, 2, 1, 0]])
    separate = torch.stack([nn.functional.cross_entropy(logits[:, j], labels[:, j]) for j in range(4)]).mean()
    assert torch.allclose(aspect_loss(logits, labels), separate)
    groups = optimizer_groups(model, .01)
    assert {id(p) for p in groups[0]['params']} == {id(model.heads['beauty'].proj.weight)}
    assert {id(p) for p in groups[1]['params']} == {id(model.heads['beauty'].proj.bias)}


def test_segmenter_real_restart_and_shutdown():
    with PersistentSegmenter() as worker:
        original = worker.segment('Ko đẹp, giá 150k 😢')
        process = worker.process
        process.kill()
        process.wait(timeout=5)
        assert worker.segment('Ko đẹp, giá 150k 😢') == original
        assert worker.process.pid != process.pid
        running = worker.process
    assert running.poll() is not None
    with pytest.raises(RuntimeError, match='closed'):
        worker.segment('thử')


def test_timeout_is_bounded_and_retried_once():
    worker = PersistentSegmenter(timeout=.01)
    with patch.object(worker, '_start', side_effect=TimeoutError('test timeout')), patch.object(worker, '_stop') as stop:
        with pytest.raises(TimeoutError):
            worker.segment('dịch vụ')
        assert worker.restarts == 1
        assert stop.call_count <= 4
    responses = queue.Queue()
    worker.responses = responses
    with pytest.raises(TimeoutError):
        worker._response()
