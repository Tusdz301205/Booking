"""Freeze Dev-only choices, then evaluate each selected configuration on Test once.

The later CPU deployment parity check is a technical verification, not model
selection. Final Test is preregistered as CPU fp32 in e1_phobert.json.
"""
from __future__ import annotations
import argparse
import hashlib
import json
from datetime import datetime, timezone
import joblib
import numpy as np
import torch
from .data import ASPECTS, ROOT, RUN_ROOT, SOURCE, load_data, sha256, write_json
from .metrics import evaluate
from .preprocess import normalize
from .model import MultiAspectPhoBERT
from .train_phobert import load_encoded, predict, save_predictions


def lock_selection():
    target = RUN_ROOT / 'selection_lock.json'
    if target.exists():
        raise RuntimeError('selection already locked')
    configs = ['e0', 'e1_seed42', 'e1_seed43', 'e1_seed44']
    entries = {}
    for name in configs:
        folder = RUN_ROOT / name
        info = json.loads((folder / 'run_info.json').read_text(encoding='utf-8'))
        dev = json.loads((folder / 'dev_metrics.json').read_text(encoding='utf-8'))
        checkpoint = folder / ('best_model.joblib' if name == 'e0' else 'best_model.pt')
        entries[name] = {'dev_macro_e2e_f1': dev['macro_e2e_f1'], 'checkpoint': str(checkpoint.relative_to(ROOT)),
                         'checkpoint_sha256': sha256(checkpoint), 'config_sha256': sha256(folder / 'config.json'),
                         'run_info_sha256': sha256(folder / 'run_info.json')}
    scores = [entries[c]['dev_macro_e2e_f1'] for c in configs[1:]]
    # Deterministic tie: first registered seed wins, without consulting Test.
    final = max(configs[1:], key=lambda c: entries[c]['dev_macro_e2e_f1'])
    gates = {'T1': abs(float(np.mean(scores)) - .891) <= .02, 'T2': entries[final]['dev_macro_e2e_f1'] >= .889}
    selection = {'locked_at_utc': datetime.now(timezone.utc).isoformat(), 'selection_split': 'dev',
                 'source_sha256': sha256(SOURCE), 'entries': entries, 'selected': final,
                 'dev_mean': float(np.mean(scores)), 'dev_sample_sd': float(np.std(scores, ddof=1)),
                 'gates': gates, 'test_evaluation_precision': 'CPU fp32', 'test_evaluations_before_lock': 0}
    write_json(RUN_ROOT / 'verification/t_dev_gate.json', selection)
    if not all(gates.values()):
        raise RuntimeError('T gate failed: stop, retain old model, ask user')
    write_json(target, selection)
    print(json.dumps(selection, ensure_ascii=False), flush=True)
    return selection


def pending_evaluations(lock, root=ROOT, run_root=RUN_ROOT):
    pending = []
    lock_hash = sha256(run_root / 'selection_lock.json')
    for name, item in lock['entries'].items():
        folder = run_root / name
        if sha256(root / item['checkpoint']) != item['checkpoint_sha256'] or sha256(folder / 'config.json') != item['config_sha256']:
            raise RuntimeError('checkpoint or config changed after selection')
        if (folder / 'test_started.json').exists():
            if not (folder / 'test_completed.json').exists():
                raise RuntimeError(f'{name} started Test but did not complete; user review required before any repeat')
            start = json.loads((folder / 'test_started.json').read_text(encoding='utf-8'))
            done = json.loads((folder / 'test_completed.json').read_text(encoding='utf-8'))
            if start['selection_lock_sha256'] != lock_hash or done['evaluations'] != 1 or sha256(folder / 'test_predictions.npz') != done['predictions_sha256']:
                raise RuntimeError('completed Test evidence changed')
            continue
        if (folder / 'test_completed.json').exists():
            raise RuntimeError('Test completion has no start evidence')
        pending.append(name)
    return pending


def evaluate_locked():
    lock = json.loads((RUN_ROOT / 'selection_lock.json').read_text(encoding='utf-8'))
    if not all(lock['gates'].values()) or sha256(SOURCE) != lock['source_sha256']:
        raise RuntimeError('invalid selection lock/source drift')
    pending = pending_evaluations(lock)
    if not pending:
        print('All Test evaluations already completed; no inference repeated.', flush=True)
        return
    torch.set_num_threads(4)
    tok, enc = load_encoded(('test',))
    test = enc['test']
    for name in pending:
        item = lock['entries'][name]
        folder = RUN_ROOT / name
        write_json(folder / 'test_started.json', {'started_utc': datetime.now(timezone.utc).isoformat(),
                    'selection_lock_sha256': sha256(RUN_ROOT / 'selection_lock.json')})
        if name == 'e0':
            bundle = joblib.load(ROOT / item['checkpoint'])
            X = bundle['featurizer'].transform([normalize(e.text) for e in test.examples])
            probs = np.zeros((len(test), 4, 4), dtype=np.float64)
            for j, classifier in enumerate(bundle['classifiers']):
                probs[:, j, classifier.classes_] = classifier.predict_proba(X)
            result = evaluate(test.labels, probs.argmax(-1), ASPECTS, probs)
        else:
            model = MultiAspectPhoBERT()
            model.load_state_dict(torch.load(ROOT / item['checkpoint'], map_location='cpu', weights_only=True))
            result, probs = predict(model, test, tok.pad_token_id, torch.device('cpu'), batch_size=64, amp_dtype=None)
            del model
        save_predictions(folder / 'test_predictions', test, probs)
        write_json(folder / 'test_metrics.json', result)
        write_json(folder / 'test_completed.json', {'evaluations': 1, 'precision': 'CPU fp32' if name != 'e0' else 'sklearn float64',
                    'predictions_sha256': sha256(folder / 'test_predictions.npz'),
                    'completed_utc': datetime.now(timezone.utc).isoformat()})
        print(json.dumps({'model': name, 'macro_e2e_f1': result['macro_e2e_f1'],
                          'accuracy': result['accuracy_mean_over_aspects'], 'exact_match': result['exact_match_accuracy']}), flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=['lock', 'test'])
    action = parser.parse_args().action
    lock_selection() if action == 'lock' else evaluate_locked()
