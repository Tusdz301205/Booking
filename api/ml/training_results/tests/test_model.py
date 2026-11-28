"""Model tests with the real vinai/phobert-base checkpoint (CPU, tiny batches)."""
import os
import sys
import tempfile

import pytest
import torch

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "code"))
from model import CHECKPOINT, MultiAspectPhoBERT, aspect_loss, encoder_state  # noqa: E402
from transformers import AutoTokenizer  # noqa: E402


@pytest.fixture(scope="module")
def tok():
    return AutoTokenizer.from_pretrained(CHECKPOINT)


@pytest.fixture(scope="module")
def batch(tok):
    enc = tok(["Nhân_viên tư_vấn rất nhiệt_tình .", "Chờ gần một tiếng , giá đắt ."], padding=True, return_tensors="pt")
    labels = torch.tensor([[0, 1, 0, 0], [0, 0, 2, 2]])
    return enc["input_ids"], enc["attention_mask"], labels


def test_tokenizer_is_phobert(tok):
    ids = tok("Nhân_viên tư_vấn")["input_ids"]
    assert ids[0] == tok.cls_token_id and ids[-1] == tok.sep_token_id
    assert tok.model_max_length >= 256


def test_forward_shapes_loss_and_backward(batch):
    torch.manual_seed(0)
    model = MultiAspectPhoBERT({"beauty": 4})
    ids, mask, labels = batch
    logits = model(ids, mask, "beauty")
    assert logits.shape == (2, 4, 4)
    loss = aspect_loss(logits, labels)
    manual = torch.stack([torch.nn.functional.cross_entropy(logits[:, a], labels[:, a]) for a in range(4)]).mean()
    assert torch.allclose(loss, manual, atol=1e-6)        # loss = mean of per-aspect cross-entropies
    loss.backward()
    assert model.heads["beauty"].proj.weight.grad.abs().sum() > 0
    assert model.encoder.embeddings.word_embeddings.weight.grad.abs().sum() > 0


def test_heads_are_independent_per_aspect():
    torch.manual_seed(0)
    model = MultiAspectPhoBERT({"beauty": 4})
    h = torch.randn(3, 768)
    head = model.heads["beauty"].eval()
    base = head(h)
    with torch.no_grad():
        head.proj.weight[4:8] += 1.0                         # perturb aspect 1 only
    after = head(h)
    assert torch.allclose(base[:, [0, 2, 3]], after[:, [0, 2, 3]])
    assert not torch.allclose(base[:, 1], after[:, 1])


def test_multi_domain_heads_shapes(batch):
    model = MultiAspectPhoBERT({"hotel": 34, "restaurant": 12})
    ids, mask, _ = batch
    assert model(ids, mask, "hotel").shape == (2, 34, 4)
    assert model(ids, mask, "restaurant").shape == (2, 12, 4)


def test_checkpoint_save_load_and_inference_consistency(batch):
    torch.manual_seed(0)
    model = MultiAspectPhoBERT({"beauty": 4}).eval()
    ids, mask, _ = batch
    with torch.no_grad():
        before = model(ids, mask, "beauty")
    with tempfile.TemporaryDirectory() as td:
        p = os.path.join(td, "m.pt")
        torch.save(model.state_dict(), p)
        m2 = MultiAspectPhoBERT({"beauty": 4})
        m2.load_state_dict(torch.load(p, weights_only=True))
        m2.eval()
        with torch.no_grad():
            after = m2(ids, mask, "beauty")
    assert torch.allclose(before, after, atol=1e-6)


def test_encoder_transfer_loads_encoder_and_new_heads(batch):
    torch.manual_seed(0)
    src = MultiAspectPhoBERT({"hotel": 34, "restaurant": 12})
    with torch.no_grad():
        src.encoder.embeddings.word_embeddings.weight[5] += 0.5      # make the source encoder distinguishable
    dst = MultiAspectPhoBERT({"beauty": 4})
    missing, unexpected = dst.load_state_dict(encoder_state(src), strict=False)
    assert not unexpected and all(k.startswith("heads.beauty") for k in missing)
    assert torch.equal(dst.encoder.embeddings.word_embeddings.weight, src.encoder.embeddings.word_embeddings.weight)
    assert "hotel" not in dst.heads and dst.heads["beauty"].proj.out_features == 16
