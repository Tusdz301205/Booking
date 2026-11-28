"""Inventory only. Moves are executed separately with explicit literal paths."""
from __future__ import annotations
import csv
from pathlib import Path
from .data import ROOT, WORKSPACE, sha256, write_json


def build_manifest():
    report = ROOT / 'reports/rebuild'
    quarantine = WORKSPACE.parent / 'GlowMe_quarantine_ml_20261104'
    items = []

    def add(path, kind, reason):
        if not path.exists():
            return
        relative = path.relative_to(ROOT)
        if relative.parts[0] in {'dataset', '.venv', 'tools', 'ml', 'runs', 'release', 'service'} or path == report:
            raise ValueError('protected cleanup target')
        destination = (ROOT / 'archive' / relative) if kind == 'archive' else (quarantine / 'training_results' / relative)
        if destination.exists():
            raise FileExistsError(destination)
        files = sorted([p for p in path.rglob('*') if p.is_file()]) if path.is_dir() else [path]
        items.append({'path': str(path.relative_to(WORKSPACE)), 'type': kind,
                      'bytes': sum(p.stat().st_size for p in files), 'file_count': len(files),
                      'reason': reason, 'restore': f'Move {destination} back to {path}; verify recorded file hashes first.',
                      'destination': str(destination),
                      'files': {str(p.relative_to(WORKSPACE)): {'sha256': sha256(p), 'bytes': p.stat().st_size} for p in files}})

    for family in ('phobert_beauty', 'phobert_transfer'):
        for checkpoints in sorted((ROOT / family).rglob('checkpoints')):
            if checkpoints.is_dir():
                add(checkpoints, 'quarantine', 'Old checkpoints retained for rollback, outside the active workspace')
        for name in ('logs', 'metrics', 'predictions', 'figures'):
            for evidence in sorted((ROOT / family).rglob(name)):
                if evidence.is_dir():
                    add(evidence, 'archive', 'Historical research evidence retained, including original thesis references')
    for name in ('baseline', 'comparison', 'code', 'configs'):
        add(ROOT / name, 'archive', 'Historical evidence and reproducible source; new ML is independent')
    for path in sorted((ROOT / 'reports').iterdir()):
        if path != report:
            add(path, 'archive', 'Historical report retained alongside rebuilt evidence')
    for name in ('smoke_runs', 'run_logs', 'data', 'inference_readiness', 'run_experiments.sh', 'tests', 'README.md'):
        add(ROOT / name, 'quarantine', 'Superseded ML runtime/cache; retain unchanged for restoration')
    for path in sorted(ROOT.glob('pip_*.log')):
        add(path, 'quarantine', 'Old installation log')
    report.mkdir(parents=True, exist_ok=True)
    write_json(report / 'cleanup_inventory.json', {'quarantine': str(quarantine), 'items': items,
               'total_bytes': sum(i['bytes'] for i in items), 'status': 'PLANNED_NOT_MOVED'})
    with (report / 'CLEANUP_MANIFEST.csv').open('w', encoding='utf-8-sig', newline='') as f:
        writer = csv.DictWriter(f, fieldnames=['path', 'type', 'bytes', 'file_count', 'reason', 'restore', 'destination'])
        writer.writeheader()
        writer.writerows({k: v for k, v in i.items() if k != 'files'} for i in items)
    print({'items': len(items), 'bytes': sum(i['bytes'] for i in items), 'quarantine': str(quarantine), 'moved': 0})


if __name__ == '__main__':
    build_manifest()
