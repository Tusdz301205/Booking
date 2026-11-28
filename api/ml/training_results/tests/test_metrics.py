"""Evaluator tests on hand-made examples whose expected values are known."""
import os
import sys

import numpy as np
import pytest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "code"))
import metrics as M  # noqa: E402

A2 = ["A", "B"]


def test_only_not_mentioned_predictions():
    gold = np.array([[1, 0], [2, 3], [0, 0], [3, 1]])
    pred = np.zeros_like(gold)
    m = M.evaluate(gold, pred, A2)
    assert m["per_aspect"]["A"]["e2e_tp"] == 0 and m["per_aspect"]["A"]["e2e_fn"] == 3 and m["per_aspect"]["A"]["e2e_fp"] == 0
    assert m["macro_e2e_f1"] == 0.0 and m["micro_e2e_f1"] == 0.0
    assert m["micro_detection_recall"] == 0.0
    # accuracy is inflated by NOT_MENTIONED, which is why it is only a secondary metric
    assert m["per_aspect"]["A"]["accuracy"] == pytest.approx(0.25)
    assert m["per_aspect"]["B"]["accuracy"] == pytest.approx(0.5)


def test_missed_aspect_counts_false_negative():
    gold = np.array([[1, 2]])
    pred = np.array([[1, 0]])
    m = M.evaluate(gold, pred, A2)
    assert m["per_aspect"]["A"]["e2e_f1"] == 1.0
    b = m["per_aspect"]["B"]
    assert (b["e2e_tp"], b["e2e_fp"], b["e2e_fn"]) == (0, 0, 1)
    assert m["micro_e2e_precision"] == 1.0 and m["micro_e2e_recall"] == 0.5


def test_spurious_aspect_counts_false_positive():
    gold = np.array([[1, 0]])
    pred = np.array([[1, 3]])
    m = M.evaluate(gold, pred, A2)
    b = m["per_aspect"]["B"]
    assert (b["e2e_tp"], b["e2e_fp"], b["e2e_fn"]) == (0, 1, 0)
    assert b["detection_precision"] == 0.0
    assert m["micro_e2e_precision"] == 0.5 and m["micro_e2e_recall"] == 1.0


def test_right_aspect_wrong_polarity_is_fp_and_fn():
    gold = np.array([[1, 0]])
    pred = np.array([[2, 0]])
    m = M.evaluate(gold, pred, A2)
    a = m["per_aspect"]["A"]
    assert (a["e2e_tp"], a["e2e_fp"], a["e2e_fn"]) == (0, 1, 1)
    assert a["detection_f1"] == 1.0          # the aspect itself was detected
    assert a["e2e_f1"] == 0.0
    assert m["aspects_excluded_from_macro"] == ["B"]   # B: no gold, no prediction -> undefined, excluded


def test_multi_aspect_opposite_sentiments_all_correct():
    gold = np.array([[1, 2], [2, 1], [3, 0]])
    m = M.evaluate(gold, gold.copy(), A2)
    assert m["macro_e2e_f1"] == 1.0 and m["micro_e2e_f1"] == 1.0 and m["exact_match_accuracy"] == 1.0


def test_known_values_mixed_case():
    # A: gold [1,2,0,3] pred [1,1,2,3] -> TP=2 (rows 0,3), FP=2 (row1 wrong pol, row2 spurious), FN=1 (row1)
    gold = np.array([[1], [2], [0], [3]])
    pred = np.array([[1], [1], [2], [3]])
    m = M.evaluate(gold, pred, ["A"])
    a = m["per_aspect"]["A"]
    assert (a["e2e_tp"], a["e2e_fp"], a["e2e_fn"]) == (2, 2, 1)
    assert a["e2e_precision"] == pytest.approx(0.5)
    assert a["e2e_recall"] == pytest.approx(2 / 3)
    assert a["e2e_f1"] == pytest.approx(2 * 0.5 * (2 / 3) / (0.5 + 2 / 3))
    assert a["accuracy"] == pytest.approx(0.5)


def test_confusion_matrix_order_and_counts():
    g = np.array([0, 1, 2, 3, 1])
    p = np.array([0, 2, 2, 3, 1])
    cm = M.confusion(g, p)
    assert cm.shape == (4, 4)
    assert cm[1, 2] == 1 and cm[1, 1] == 1 and cm[0, 0] == 1 and cm[3, 3] == 1 and cm.sum() == 5


def test_sentiment_given_gold_aspect_uses_polarity_probabilities():
    gold = np.array([[1], [2], [0]])
    pred = np.array([[0], [2], [0]])                # row 0 aspect missed by argmax
    probs = np.array([[[0.6, 0.3, 0.05, 0.05]], [[0.1, 0.1, 0.7, 0.1]], [[0.9, 0.05, 0.03, 0.02]]])
    m = M.evaluate(gold, pred, ["A"], probs=probs)
    assert m["per_aspect"]["A"]["sentiment_macro_f1_gold_aspect"] == 1.0   # POS chosen among polarities
    assert m["per_aspect"]["A"]["e2e_f1"] < 1.0                            # but end-to-end is penalised
