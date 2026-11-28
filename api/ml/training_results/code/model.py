"""PhoBERT encoder shared by per-aspect 4-class softmax heads, grouped by domain.

For a domain with A aspects the head is A independent Linear(768 -> 4) classifiers. They are stored as one
Linear(768 -> 4A) whose output is reshaped to (batch, A, 4): row block a only reads/writes the weights of
aspect a, so this is mathematically identical to A separate heads (verified in tests). Each aspect gets its
own softmax over {NOT_MENTIONED, POS, NEG, NEU}; loss = mean over aspects of the cross-entropy.
"""
from __future__ import annotations

import torch
from torch import nn
from transformers import AutoModel

CHECKPOINT = "vinai/phobert-base"


class AspectHeads(nn.Module):
    def __init__(self, hidden, n_aspects, n_classes=4, dropout=0.1):
        super().__init__()
        self.n_aspects, self.n_classes = n_aspects, n_classes
        self.dropout = nn.Dropout(dropout)
        self.proj = nn.Linear(hidden, n_aspects * n_classes)

    def forward(self, h):
        return self.proj(self.dropout(h)).view(h.size(0), self.n_aspects, self.n_classes)


class MultiAspectPhoBERT(nn.Module):
    def __init__(self, domains: dict, checkpoint=CHECKPOINT, dropout=0.1, encoder=None):
        """domains: {"beauty": 4} or {"hotel": 34, "restaurant": 12}."""
        super().__init__()
        self.encoder = encoder if encoder is not None else AutoModel.from_pretrained(checkpoint, add_pooling_layer=False)
        hidden = self.encoder.config.hidden_size
        self.heads = nn.ModuleDict({d: AspectHeads(hidden, n, dropout=dropout) for d, n in domains.items()})

    def forward(self, input_ids, attention_mask, domain):
        out = self.encoder(input_ids=input_ids, attention_mask=attention_mask)
        cls = out.last_hidden_state[:, 0]          # <s> token representation
        return self.heads[domain](cls)              # (B, A, 4) logits


def aspect_loss(logits, labels, class_weights=None):
    """Mean over aspects of per-aspect cross-entropy. logits (B, A, 4), labels (B, A)."""
    B, A, K = logits.shape
    return nn.functional.cross_entropy(logits.reshape(B * A, K).float(), labels.reshape(B * A),
                                       weight=class_weights)


def encoder_state(model: MultiAspectPhoBERT):
    return {k: v for k, v in model.state_dict().items() if k.startswith("encoder.")}
