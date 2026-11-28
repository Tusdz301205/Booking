"""Dev-only fine-tuning. This module never loads Test labels or evaluates Test."""
from __future__ import annotations
import argparse
import csv
import json
import math
import platform
import random
import time
from pathlib import Path
import numpy as np
import torch
from transformers import AutoTokenizer, get_linear_schedule_with_warmup
from .data import ASPECTS, MODEL_CACHE, ROOT, RUN_ROOT, SOURCE, load_data, sha256, write_json
from .metrics import evaluate
from .model import MultiAspectPhoBERT, aspect_loss, optimizer_groups


class Encoded:
    def __init__(self, examples, tokenizer, segments, max_length=256):
        self.examples = examples
        self.ids, self.lengths = [], []
        for example in examples:
            ids = tokenizer(segments[example.uid], add_special_tokens=True, truncation=False)['input_ids']
            self.lengths.append(len(ids))
            if len(ids) > max_length:
                ids = ids[:max_length - 1] + [tokenizer.sep_token_id]
            self.ids.append(ids)
        self.labels = np.array([e.labels for e in examples], dtype=np.int64)
        self.truncated = sum(n > max_length for n in self.lengths)

    def __len__(self):
        return len(self.ids)


def batches(enc, batch_size, pad_id, shuffle=False, rng=None):
    order = list(range(len(enc)))
    if shuffle:
        rng.shuffle(order)
    for start in range(0, len(order), batch_size):
        idx = order[start:start + batch_size]
        length = max(len(enc.ids[i]) for i in idx)
        ids = torch.full((len(idx), length), pad_id, dtype=torch.long)
        mask = torch.zeros((len(idx), length), dtype=torch.long)
        for j, i in enumerate(idx):
            ids[j, :len(enc.ids[i])] = torch.tensor(enc.ids[i])
            mask[j, :len(enc.ids[i])] = 1
        yield idx, ids, mask, torch.from_numpy(enc.labels[idx])


@torch.no_grad()
def predict(model, enc, pad_id, device, batch_size=64, amp_dtype=None):
    model.eval()
    logits_all = np.zeros((len(enc), 4, 4), dtype=np.float32)
    loss_sum = 0.0
    for idx, ids, mask, labels in batches(enc, batch_size, pad_id):
        ids, mask, labels = ids.to(device), mask.to(device), labels.to(device)
        with torch.autocast(device_type=device.type, dtype=amp_dtype or torch.bfloat16, enabled=amp_dtype is not None):
            logits = model(ids, mask)
        loss_sum += aspect_loss(logits, labels).item() * len(idx)
        logits_all[idx] = logits.float().cpu().numpy()
    probs = torch.softmax(torch.from_numpy(logits_all), dim=-1).numpy()
    result = evaluate(enc.labels, probs.argmax(-1), ASPECTS, probs)
    result['loss'] = loss_sum / len(enc)
    return result, probs


def load_encoded(splits, max_length=256):
    prepared = json.loads((RUN_ROOT / 'prepared_segments.json').read_text(encoding='utf-8'))
    if prepared['source_sha256'] != sha256(SOURCE):
        raise RuntimeError('source changed since verification')
    tokenizer = AutoTokenizer.from_pretrained(str(MODEL_CACHE), local_files_only=True)
    enc = {s: Encoded(ex, tokenizer, prepared['texts'], max_length) for s, ex in load_data(splits).items()}
    return tokenizer, enc


def save_predictions(path, enc, probs):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(path.with_suffix('.npz'), ids=np.array([e.uid for e in enc.examples]),
                        gold=enc.labels, pred=probs.argmax(-1), probs=probs)
    with path.with_suffix('.csv').open('w', encoding='utf-8', newline='') as f:
        writer = csv.writer(f, lineterminator='\n')
        writer.writerow(['id', 'Review'] + ['gold_' + a for a in ASPECTS] + ['pred_' + a for a in ASPECTS])
        for e, pred in zip(enc.examples, probs.argmax(-1)):
            writer.writerow([e.uid, e.text, *e.labels, *pred.tolist()])


def train(seed, config_path=None):
    cfg = json.loads(Path(config_path or ROOT / 'ml/configs/e1_phobert.json').read_text(encoding='utf-8'))
    if seed not in cfg['seeds']:
        raise ValueError('seed not preregistered')
    gate = json.loads((RUN_ROOT / 'verification/m_gate.json').read_text(encoding='utf-8'))
    if not gate['pass']:
        raise RuntimeError('M gates not satisfied')
    out = RUN_ROOT / f'e1_seed{seed}'
    if (out / 'run_info.json').exists() or (RUN_ROOT / 'selection_lock.json').exists():
        raise RuntimeError('completed run is immutable; refusing retraining')
    out.mkdir(parents=True, exist_ok=True)
    cfg['seed'] = seed
    write_json(out / 'config.json', cfg)
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    torch.cuda.manual_seed_all(seed)
    torch.backends.cudnn.benchmark = False
    torch.set_num_threads(4)
    if not torch.cuda.is_available() or not torch.cuda.is_bf16_supported():
        raise RuntimeError('required CUDA bf16 unavailable')
    device = torch.device('cuda')
    tokenizer, enc = load_encoded(('train', 'dev'), cfg['max_length'])
    model = MultiAspectPhoBERT(dropout=cfg['dropout']).to(device)
    optimizer = torch.optim.AdamW(optimizer_groups(model, cfg['weight_decay']), lr=cfg['learning_rate'])
    steps = math.ceil(len(enc['train']) / cfg['batch_size']) * cfg['epochs']
    schedule = get_linear_schedule_with_warmup(optimizer, int(cfg['warmup_ratio'] * steps), steps)
    rng = random.Random(seed)
    log, best, best_epoch, bad = [], -1.0, -1, 0
    checkpoint = out / 'best_model.pt'
    started = time.perf_counter()
    for epoch in range(1, cfg['epochs'] + 1):
        model.train()
        torch.cuda.reset_peak_memory_stats()
        begin = time.perf_counter()
        # Preserve both old shuffles, even with a single domain.
        plan = list(batches(enc['train'], cfg['batch_size'], tokenizer.pad_token_id, True, rng))
        rng.shuffle(plan)
        running_loss, count = 0.0, 0
        optimizer.zero_grad(set_to_none=True)
        for idx, ids, mask, labels in plan:
            ids, mask, labels = ids.to(device), mask.to(device), labels.to(device)
            with torch.autocast(device_type='cuda', dtype=torch.bfloat16):
                logits = model(ids, mask)
            loss = aspect_loss(logits, labels)
            loss.backward()
            running_loss += loss.item() * len(idx)
            count += len(idx)
            torch.nn.utils.clip_grad_norm_(model.parameters(), cfg['max_grad_norm'])
            optimizer.step()
            schedule.step()
            optimizer.zero_grad(set_to_none=True)
        train_time = time.perf_counter() - begin
        begin = time.perf_counter()
        tr, _ = predict(model, enc['train'], tokenizer.pad_token_id, device, cfg['eval_batch_size'], torch.bfloat16)
        dv, dp = predict(model, enc['dev'], tokenizer.pad_token_id, device, cfg['eval_batch_size'], torch.bfloat16)
        improved = dv['macro_e2e_f1'] > best
        row = {'epoch': epoch, 'train_loss_running': running_loss / count, 'train_loss': tr['loss'],
               'val_loss': dv['loss'], 'train_macro_f1': tr['macro_e2e_f1'], 'val_macro_f1': dv['macro_e2e_f1'],
               'train_accuracy': tr['accuracy_mean_over_aspects'], 'val_accuracy': dv['accuracy_mean_over_aspects'],
               'learning_rate': schedule.get_last_lr()[0], 'train_seconds': train_time,
               'evaluation_seconds': time.perf_counter() - begin,
               'gpu_peak_mib': torch.cuda.max_memory_allocated() / 2**20, 'is_best': improved}
        log.append(row)
        if improved:
            best, best_epoch, bad = dv['macro_e2e_f1'], epoch, 0
            torch.save({k: v.detach().cpu() for k, v in model.state_dict().items()}, checkpoint)
            write_json(out / 'dev_metrics.json', dv)
            save_predictions(out / 'dev_predictions', enc['dev'], dp)
        else:
            bad += 1
        write_json(out / 'epoch_log.json', log)
        print(json.dumps({'seed': seed, **row}), flush=True)
        if bad >= cfg['early_stopping_patience']:
            break
    digest = sha256(checkpoint)
    (out / 'SHA256SUMS.txt').write_text(f'{digest}  best_model.pt\n', encoding='utf-8')
    info = {'seed': seed, 'best_epoch': best_epoch, 'epochs_run': len(log), 'best_dev_macro_e2e_f1': best,
            'checkpoint_sha256': digest, 'seconds': time.perf_counter() - started,
            'config_sha256': sha256(out / 'config.json'), 'test_evaluations': 0,
            'tokenization': {s: {'n': len(e), 'truncated': e.truncated, 'max_tokens': max(e.lengths)} for s, e in enc.items()},
            'environment': {'python': platform.python_version(), 'torch': torch.__version__,
                            'transformers': __import__('transformers').__version__, 'cuda': torch.version.cuda,
                            'gpu': torch.cuda.get_device_name(0), 'threads': torch.get_num_threads()},
            'optimizer_grouping': 'bias/LayerNorm.weight/LayerNorm.bias excluded; verbatim predicate from original trainer'}
    write_json(out / 'run_info.json', info)
    print(json.dumps(info), flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--seed', type=int, required=True)
    parser.add_argument('--config')
    args = parser.parse_args()
    train(args.seed, args.config)
