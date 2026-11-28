"""Build sourced research artifacts only after frozen Test evaluations complete."""
from __future__ import annotations
import json
import shutil
from pathlib import Path
import numpy as np
from .data import ASPECTS, LABELS, MODEL_CACHE, REVISION, ROOT, RUN_ROOT, TASK_ID, sha256, write_json
from .bootstrap import paired_bootstrap, save_bootstrap
from .figures import plot_training_curves, plot_confusion_matrices

REPORTS = ROOT / 'reports/rebuild'
METRICS = ['macro_e2e_f1', 'macro_e2e_precision', 'macro_e2e_recall', 'accuracy_mean_over_aspects', 'exact_match_accuracy']


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def summarize_errors(prediction):
    gold, pred = prediction['gold'], prediction['pred']
    pairs = []
    for j, aspect in enumerate(ASPECTS):
        for a in range(4):
            for b in range(4):
                if a == b:
                    continue
                count = int(((gold[:, j] == a) & (pred[:, j] == b)).sum())
                if count:
                    pairs.append({'aspect': aspect, 'gold': LABELS[a], 'pred': LABELS[b], 'count': count})
    return {'incorrect_labels': int((gold != pred).sum()), 'total_labels': int(gold.size),
            'reviews_with_any_error': int(np.any(gold != pred, axis=1).sum()),
            'total_reviews': len(gold), 'confusion_pairs': sorted(pairs, key=lambda x: -x['count'])}


def main():
    lock = read(RUN_ROOT / 'selection_lock.json')
    if not all(lock['gates'].values()):
        raise RuntimeError('Dev gates failed')
    results, predictions = {}, {}
    for name in lock['entries']:
        folder = RUN_ROOT / name
        done = read(folder / 'test_completed.json')
        if done['evaluations'] != 1 or sha256(folder / 'test_predictions.npz') != done['predictions_sha256']:
            raise RuntimeError('invalid final evaluation evidence')
        predictions[name] = dict(np.load(folder / 'test_predictions.npz', allow_pickle=False))
        results[name] = {split: read(folder / (split + '_metrics.json')) for split in ('dev', 'test')}
        results[name]['sources'] = {split: str((folder / (split + '_metrics.json')).relative_to(ROOT)) for split in ('dev', 'test')}
        results[name]['errors'] = summarize_errors(predictions[name])
    names = ['e1_seed42', 'e1_seed43', 'e1_seed44']
    reference = predictions['e0']
    for prediction in predictions.values():
        if not np.array_equal(prediction['ids'], reference['ids']) or not np.array_equal(prediction['gold'], reference['gold']):
            raise RuntimeError('unaligned predictions')
    bootstrap, arrays = paired_bootstrap(reference['gold'], reference['pred'], np.stack([predictions[name]['pred'] for name in names]))
    save_bootstrap(bootstrap, arrays)
    aggregate = {}
    for split in ('dev', 'test'):
        aggregate[split] = {}
        for metric in METRICS:
            scores = [results[name][split][metric] for name in names]
            aggregate[split][metric] = {'mean': float(np.mean(scores)), 'sample_sd': float(np.std(scores, ddof=1))}
        aggregate[split]['per_aspect_f1'] = {a: {'mean': float(np.mean([results[n][split]['per_aspect'][a]['e2e_f1'] for n in names])),
                                               'sample_sd': float(np.std([results[n][split]['per_aspect'][a]['e2e_f1'] for n in names], ddof=1))} for a in ASPECTS}
    curves = plot_training_curves({name: read(RUN_ROOT / name / 'epoch_log.json') for name in names}, REPORTS / 'figures/training')
    figures = [str(p.relative_to(ROOT)) for p in curves]
    for name, prediction in predictions.items():
        p = plot_confusion_matrices(prediction['gold'], prediction['pred'], REPORTS / 'figures' / name, model_name=name, split='test')
        figures.append(str(Path(p).relative_to(ROOT)))
    selected = lock['selected']
    numbers = {'task_id': TASK_ID, 'status': '[ĐO]', 'data': read(RUN_ROOT / 'data_card.json'),
               'data_source': str((RUN_ROOT / 'data_card.json').relative_to(ROOT)),
               'selection': lock, 'selection_source': str((RUN_ROOT / 'selection_lock.json').relative_to(ROOT)),
               'results': results, 'e1_aggregate': aggregate, 'sd_definition': 'sample standard deviation, ddof=1, three seeds',
               'bootstrap': bootstrap, 'bootstrap_source': str((RUN_ROOT / 'bootstrap/summary.json').relative_to(ROOT)),
               'figures': figures, 'group_test': {'status': '[CHƯA CÓ DỮ LIỆU]'},
               'performance': {'status': '[CHƯA CHẠY]'}, 'integration': {'status': '[CHƯA CHẠY]'},
               'backfill': {'status': '[CHƯA CHẠY]'}, 'cleanup': {'status': '[CHƯA CHẠY]'},
               'test_set_previously_used': True, 'final_test_precision': 'CPU fp32',
               'limitations': ['dữ liệu tổng hợp', 'chưa đánh giá trên dữ liệu thật', 'xác suất chưa được hiệu chỉnh',
                               'chưa biểu diễn vừa khen vừa chê trong cùng một khía cạnh']}
    write_json(REPORTS / 'thesis_numbers.json', numbers)
    release = ROOT / 'release/phobert-beauty-v2'
    release.mkdir(parents=True, exist_ok=False)
    shutil.copy2(ROOT / lock['entries'][selected]['checkpoint'], release / 'best_model.pt')
    for name in ['config.json', 'vocab.txt', 'bpe.codes']:
        shutil.copy2(MODEL_CACHE / name, release / name)
    digest = sha256(release / 'best_model.pt')
    if digest != lock['entries'][selected]['checkpoint_sha256']:
        raise RuntimeError('release checksum mismatch')
    identity = {'model': 'phobert-beauty-v2', 'seed': int(selected.removeprefix('e1_seed')), 'checkpoint_sha256': digest,
                'taxonomy_version': 'beauty-4-v1', 'preprocessing_version': 'prep-v1', 'base_model_revision': REVISION,
                'aspects': ASPECTS, 'labels': LABELS, 'device': 'cpu', 'precision': 'float32', 'max_length': 256,
                'probability_note': 'uncalibrated softmax output; not calibrated confidence',
                'segmenter': 'persistent' if read(RUN_ROOT / 'verification/equivalence.json')['M1']['pass'] else 'legacy_batch',
                'source_sha256': numbers['data']['source_sha256'],
                'config': read(RUN_ROOT / selected / 'config.json'), 'results': results[selected],
                'selection_lock_sha256': sha256(RUN_ROOT / 'selection_lock.json')}
    write_json(release / 'manifest.json', identity)
    hashes = {p.name: sha256(p) for p in release.iterdir() if p.is_file()}
    (release / 'SHA256SUMS.txt').write_text(''.join(f'{value}  {name}\n' for name, value in sorted(hashes.items())), encoding='utf-8')
    dev, test = results[selected]['dev'], results[selected]['test']
    text = f'''# Thẻ mô hình phobert-beauty-v2

[ĐO] Một PhoBERT-base dùng chung cho bốn khía cạnh, dropout 0,1 và Linear(768,16).
Revision nền: `{REVISION}`. Không huấn luyện trung gian trên miền VLSP khác.

[ĐO] Seed {identity['seed']} được chọn trên Dev: Macro F1 end-to-end {dev['macro_e2e_f1']:.6f}.
Test CPU fp32: F1 {test['macro_e2e_f1']:.6f}, Accuracy {test['accuracy_mean_over_aspects']:.6f},
Exact Match {test['exact_match_accuracy']:.6f}. Nguồn: `manifest.json` và
`../../{results[selected]['sources']['test']}`.

[ĐO] SHA-256 checkpoint: `{digest}`. Dữ liệu: lọc miền `lam_dep` của CSV
`dataset/nguon/vlsp2018_mo_rong.csv`, SHA-256 `{identity['source_sha256']}`.
Train 2.462, Dev 385, Test 375. Mã băm từng tập, nguồn và đối chiếu dòng:
`../../runs/{TASK_ID}/data_card.json`.

[ĐO] Nhãn theo thứ tự NOT_MENTIONED/POS/NEG/NEU = 0/1/2/3; khía cạnh
SERVICE_QUALITY, STAFF_ATTITUDE, WAIT_TIME, PRICE. Các siêu tham số và cấu hình
AdamW/lịch học/bf16 được ghi đầy đủ trong `manifest.json`.

[ĐO] Tiền xử lý prep-v1, VnCoreNLP 1.2; giới hạn 256 token. Cổng M1 và M2:
`../../runs/{TASK_ID}/verification/equivalence.json`.

[CHƯA CÓ DỮ LIỆU] Mô hình chưa đánh giá trên dữ liệu thật. Beauty Services
là dữ liệu tổng hợp của phần mở rộng do nhóm xây dựng, không phải miền chính
thức của VLSP 2018. Tập Test đã từng được dùng trong thực nghiệm trước.
Xác suất chưa hiệu chỉnh; không biểu diễn nhãn hỗn hợp vừa khen vừa chê trên
một khía cạnh. Kết quả chỉ hỗ trợ đọc đánh giá và cần con người xác nhận.

[CHƯA CHẠY] Kiểm tra đóng gói CPU, HTTP, API/Web, DB bản sao và hiệu năng
được cập nhật riêng trong báo cáo rebuild sau khi thực hiện.
'''
    (release / 'model_card.md').write_text(text, encoding='utf-8')
    print(json.dumps({'selected': selected, 'checkpoint_sha256': digest, 'bootstrap': bootstrap}, ensure_ascii=False))


if __name__ == '__main__':
    main()
