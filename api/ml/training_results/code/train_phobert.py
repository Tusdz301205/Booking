#!/usr/bin/env python3
"""Fine-tune vinai/phobert-base with per-aspect 4-class heads.

  python code/train_phobert.py --config configs/e1_phobert_beauty.json [--seed 42] [--max-steps N]

Config keys (see configs/*.json): experiment, model_name, dataset_version, seed, learning_rate, batch_size,
gradient_accumulation_steps, epochs, weight_decay, warmup_ratio, max_length, early_stopping_patience,
eval_strategy, checkpoint_strategy, mixed_precision, device, task ("beauty" | "vlsp"), vlsp_variant
("original" | "expanded"), init_encoder (checkpoint path or null), selection_metric, output_dir.

Per epoch it logs: running train loss (dropout on), a separate eval-mode inference pass over the TRAIN set
(loss / macro-F1 / accuracy, same metric code as validation), validation loss / macro-F1 / accuracy,
learning rate, train time, validation time, peak GPU memory. Test data is never used before the best
checkpoint is fixed by the validation metric.
"""
from __future__ import annotations

import argparse
import csv
import json
import math
import os
import platform
import random
import sys
import time

import numpy as np
import torch
from transformers import AutoTokenizer, get_linear_schedule_with_warmup

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import common as C  # noqa: E402
import metrics as M  # noqa: E402
from model import MultiAspectPhoBERT, aspect_loss, encoder_state  # noqa: E402
from preprocess import PREP_VERSION, segment_texts  # noqa: E402


# ----------------------------------------------------------------------------- data
def load_task(cfg):
    """Returns {domain: {"train": [...], "dev": [...], "test": [...]}} of common.Example."""
    if cfg["task"] == "beauty":
        return {"beauty": {s: C.read_csv_examples(p, C.BEAUTY_ASPECTS, f"beauty-{s}") for s, p in C.BEAUTY_FILES.items()}}
    out = {}
    for d in cfg.get("vlsp_domains", ["hotel", "restaurant"]):
        rows = C.load_prepared(f"vlsp_{d}_{cfg['vlsp_variant']}_train_filtered.csv")
        train = [C.Example(r["uid"], r["Review"], [int(r[a]) for a in C.ASPECTS[d]]) for r in rows]
        out[d] = {"train": train, "dev": C.vlsp_official(d, "dev"), "test": C.vlsp_official(d, "test")}
    return out


class Encoded:
    def __init__(self, examples, tokenizer, max_length):
        texts = segment_texts([e.text for e in examples])
        self.examples = examples
        self.segmented = texts
        self.ids, self.n_truncated, self.lengths = [], 0, []
        for t in texts:
            full = tokenizer(t, add_special_tokens=True, truncation=False)["input_ids"]
            self.lengths.append(len(full))
            if len(full) > max_length:
                self.n_truncated += 1
                full = full[: max_length - 1] + [tokenizer.sep_token_id]
            self.ids.append(full)
        self.labels = np.array([e.labels for e in examples], dtype=np.int64)
        self.unk_rate = float(np.mean([np.mean([i == tokenizer.unk_token_id for i in ids]) for ids in self.ids]))

    def __len__(self):
        return len(self.ids)


def batches(enc, batch_size, pad_id, shuffle, rng):
    order = list(range(len(enc)))
    if shuffle:
        rng.shuffle(order)
    for s in range(0, len(order), batch_size):
        idx = order[s:s + batch_size]
        L = max(len(enc.ids[i]) for i in idx)
        ids = torch.full((len(idx), L), pad_id, dtype=torch.long)
        mask = torch.zeros((len(idx), L), dtype=torch.long)
        for r, i in enumerate(idx):
            ids[r, :len(enc.ids[i])] = torch.tensor(enc.ids[i])
            mask[r, :len(enc.ids[i])] = 1
        yield idx, ids, mask, torch.from_numpy(enc.labels[idx])


# ----------------------------------------------------------------------------- eval
@torch.no_grad()
def predict(model, enc, domain, cfg, pad_id, device, amp_dtype):
    model.eval()
    logits_all = np.zeros((len(enc), enc.labels.shape[1], 4), dtype=np.float32)
    losses, n = 0.0, 0
    for idx, ids, mask, lab in batches(enc, cfg["eval_batch_size"], pad_id, False, None):
        ids, mask, lab = ids.to(device), mask.to(device), lab.to(device)
        with torch.autocast(device_type=device.type, dtype=amp_dtype, enabled=amp_dtype is not None):
            logits = model(ids, mask, domain)
        loss = aspect_loss(logits, lab)
        losses += loss.item() * len(idx)
        n += len(idx)
        logits_all[idx] = logits.float().cpu().numpy()
    probs = torch.softmax(torch.from_numpy(logits_all), dim=-1).numpy()
    return losses / n, probs


def eval_split(model, encs, split, cfg, pad_id, device, amp_dtype):
    """Evaluate all domains of a split; returns (loss, selection-metric value, per-domain results, probs)."""
    res, probs_all, tot_loss, tot_n = {}, {}, 0.0, 0
    for d, e in encs.items():
        loss, probs = predict(model, e[split], d, cfg, pad_id, device, amp_dtype)
        pred = probs.argmax(-1)
        m = M.evaluate(e[split].labels, pred, C.ASPECTS[d], probs=probs)
        m["loss"] = loss
        res[d] = m
        probs_all[d] = probs
        tot_loss += loss * len(e[split])
        tot_n += len(e[split])
    key = cfg["selection_metric"]
    sel = float(np.mean([res[d][key] for d in res]))
    return tot_loss / tot_n, sel, res, probs_all


# ----------------------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--config", required=True)
    ap.add_argument("--seed", type=int)
    ap.add_argument("--max-steps", type=int, default=0, help="smoke runs only: stop each epoch after N steps")
    ap.add_argument("--epochs", type=int)
    ap.add_argument("--output-dir")
    args = ap.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    cfg = C.load_json(args.config)
    if args.seed is not None:
        cfg["seed"] = args.seed
    if args.epochs is not None:
        cfg["epochs"] = args.epochs
    out = os.path.join(C.ROOT, args.output_dir or cfg["output_dir"].format(seed=cfg["seed"]))
    for sub in ("checkpoints", "logs", "metrics", "predictions"):
        os.makedirs(os.path.join(out, sub), exist_ok=True)
    C.set_seed(cfg["seed"])
    torch.backends.cudnn.benchmark = False
    device = torch.device(cfg["device"] if torch.cuda.is_available() else "cpu")
    if device.type != "cuda" and not args.max_steps:
        raise SystemExit("No CUDA device: refusing a long Transformer run on CPU (see config rules).")
    amp_dtype = {"bf16": torch.bfloat16, "fp16": torch.float16, "no": None}[cfg["mixed_precision"]]
    if device.type != "cuda":
        amp_dtype = None

    tok = AutoTokenizer.from_pretrained(cfg["model_name"])
    data = load_task(cfg)
    encs = {d: {s: Encoded(ex, tok, cfg["max_length"]) for s, ex in sp.items()} for d, sp in data.items()}
    data_info = {d: {s: {"n": len(e), "truncated": e.n_truncated, "truncated_rate": e.n_truncated / len(e),
                         "tokens_mean": float(np.mean(e.lengths)), "tokens_p95": float(np.percentile(e.lengths, 95)),
                         "tokens_max": int(max(e.lengths)), "unk_token_rate": e.unk_rate}
                     for s, e in sp.items()} for d, sp in encs.items()}
    print(json.dumps(data_info, indent=1))

    model = MultiAspectPhoBERT({d: len(C.ASPECTS[d]) for d in encs}, checkpoint=cfg["model_name"],
                               dropout=cfg.get("dropout", 0.1))
    init_info = None
    if cfg.get("init_encoder"):
        path = os.path.join(C.ROOT, cfg["init_encoder"])
        state = torch.load(path, map_location="cpu", weights_only=True)
        enc_state = {k: v for k, v in state.items() if k.startswith("encoder.")}
        missing, unexpected = model.load_state_dict(enc_state, strict=False)
        assert not unexpected and all(k.startswith("heads.") for k in missing), (missing, unexpected)
        init_info = {"init_encoder": cfg["init_encoder"], "encoder_tensors_loaded": len(enc_state),
                     "heads_newly_initialised": sorted({k.split(".")[1] for k in missing})}
        print("loaded encoder from", path, init_info)
    model.to(device)

    no_decay = ("bias", "LayerNorm.weight", "LayerNorm.bias")
    params = [{"params": [p for n, p in model.named_parameters() if not any(x in n for x in no_decay)],
               "weight_decay": cfg["weight_decay"]},
              {"params": [p for n, p in model.named_parameters() if any(x in n for x in no_decay)], "weight_decay": 0.0}]
    opt = torch.optim.AdamW(params, lr=cfg["learning_rate"])
    bs, ga = cfg["batch_size"], cfg["gradient_accumulation_steps"]
    steps_per_epoch = sum(math.ceil(len(e["train"]) / bs) for e in encs.values()) // ga
    if args.max_steps:
        steps_per_epoch = min(steps_per_epoch, args.max_steps)
    total = steps_per_epoch * cfg["epochs"]
    sched = get_linear_schedule_with_warmup(opt, int(cfg["warmup_ratio"] * total), total)
    rng = random.Random(cfg["seed"])
    pad = tok.pad_token_id

    log, best, best_epoch, bad = [], -1.0, -1, 0
    best_path = os.path.join(out, "checkpoints", "best_model.pt")
    for epoch in range(1, cfg["epochs"] + 1):
        model.train()
        if device.type == "cuda":
            torch.cuda.reset_peak_memory_stats()
        t0 = time.time()
        plan = [(d, b) for d, e in encs.items() for b in batches(e["train"], bs, pad, True, rng)]
        rng.shuffle(plan)                       # interleave domains (VLSP intermediate) batch by batch
        run_loss, run_n, step = 0.0, 0, 0
        opt.zero_grad(set_to_none=True)
        for i, (d, (idx, ids, mask, lab)) in enumerate(plan, start=1):
            ids, mask, lab = ids.to(device), mask.to(device), lab.to(device)
            with torch.autocast(device_type=device.type, dtype=amp_dtype, enabled=amp_dtype is not None):
                logits = model(ids, mask, d)
            loss = aspect_loss(logits, lab)
            (loss / ga).backward()
            run_loss += loss.item() * len(idx)
            run_n += len(idx)
            if i % ga == 0 or i == len(plan):
                torch.nn.utils.clip_grad_norm_(model.parameters(), cfg.get("max_grad_norm", 1.0))
                opt.step()
                sched.step()
                opt.zero_grad(set_to_none=True)
                step += 1
                if args.max_steps and step >= args.max_steps:
                    break
        train_time = time.time() - t0
        lr_now = sched.get_last_lr()[0]
        t1 = time.time()
        tr_loss, tr_sel, tr_res, _ = eval_split(model, encs, "train", cfg, pad, device, amp_dtype)
        train_eval_time = time.time() - t1
        t2 = time.time()
        va_loss, va_sel, va_res, _ = eval_split(model, encs, "dev", cfg, pad, device, amp_dtype)
        val_time = time.time() - t2
        mem = torch.cuda.max_memory_allocated() / 2 ** 20 if device.type == "cuda" else 0.0
        row = {
            "epoch": epoch, "train_loss_running": run_loss / max(run_n, 1), "train_loss": tr_loss, "val_loss": va_loss,
            "train_macro_f1": float(np.mean([r["macro_e2e_f1"] for r in tr_res.values()])),
            "val_macro_f1": float(np.mean([r["macro_e2e_f1"] for r in va_res.values()])),
            "train_micro_f1": float(np.mean([r["micro_e2e_f1"] for r in tr_res.values()])),
            "val_micro_f1": float(np.mean([r["micro_e2e_f1"] for r in va_res.values()])),
            "train_accuracy": float(np.mean([r["accuracy_mean_over_aspects"] for r in tr_res.values()])),
            "val_accuracy": float(np.mean([r["accuracy_mean_over_aspects"] for r in va_res.values()])),
            "train_selection_metric": tr_sel, "val_selection_metric": va_sel,
            "learning_rate": lr_now, "optimizer_steps": step, "train_time_s": round(train_time, 2),
            "train_eval_time_s": round(train_eval_time, 2), "val_time_s": round(val_time, 2), "gpu_peak_mem_mb": round(mem, 1),
        }
        for d in va_res:
            row[f"val_{d}_macro_f1"] = va_res[d]["macro_e2e_f1"]
            row[f"val_{d}_micro_f1"] = va_res[d]["micro_e2e_f1"]
            row[f"val_{d}_loss"] = va_res[d]["loss"]
        improved = va_sel > best
        row["is_best"] = improved
        log.append(row)
        print(json.dumps({k: (round(v, 4) if isinstance(v, float) else v) for k, v in row.items()}))
        if improved:
            best, best_epoch, bad = va_sel, epoch, 0
            torch.save(model.state_dict(), best_path)
        else:
            bad += 1
        with open(os.path.join(out, "logs", "epoch_log.json"), "w", encoding="utf-8") as fh:
            json.dump(log, fh, indent=1)
        with open(os.path.join(out, "logs", "epoch_log.csv"), "w", encoding="utf-8", newline="") as fh:
            w = csv.DictWriter(fh, fieldnames=list(log[0].keys()), lineterminator="\n")
            w.writeheader()
            w.writerows(log)
        if bad >= cfg["early_stopping_patience"]:
            print(f"early stopping after epoch {epoch} (best epoch {best_epoch})")
            break

    # ---- reload the selected checkpoint (also verifies save/load) and evaluate dev + test
    model.load_state_dict(torch.load(best_path, map_location=device, weights_only=True))
    final = {}
    for split in ("dev", "test"):
        loss, sel, res, probs = eval_split(model, encs, split, cfg, pad, device, amp_dtype)
        final[split] = res
        for d, pr in probs.items():
            e = encs[d][split]
            asp = C.ASPECTS[d]
            with open(os.path.join(out, "predictions", f"{d}_{split}_predictions.csv"), "w", encoding="utf-8", newline="") as fh:
                w = csv.writer(fh, lineterminator="\n")
                w.writerow(["uid", "text", *[f"gold_{a}" for a in asp], *[f"pred_{a}" for a in asp],
                            *[f"prob_{a}_{l}" for a in asp for l in C.LABELS]])
                pred = pr.argmax(-1)
                for i, ex in enumerate(e.examples):
                    w.writerow([ex.uid, ex.text, *e.labels[i].tolist(), *pred[i].tolist(),
                                *[f"{x:.5f}" for x in pr[i].reshape(-1)]])
    C.save_json(final, os.path.join(out, "metrics", "final_metrics.json"))
    run_info = {
        "experiment": cfg["experiment"], "config": cfg, "config_file": os.path.relpath(args.config, C.ROOT),
        "best_epoch": best_epoch, "epochs_run": len(log), "best_val_selection_metric": best,
        "selection_metric": cfg["selection_metric"], "checkpoint": os.path.relpath(best_path, C.ROOT),
        "preprocessing": PREP_VERSION, "data": data_info, "init": init_info,
        "env": {"python": platform.python_version(), "torch": torch.__version__,
                "transformers": __import__("transformers").__version__,
                "cuda": torch.version.cuda, "gpu": torch.cuda.get_device_name(0) if device.type == "cuda" else None},
        "smoke_max_steps": args.max_steps or None,
    }
    C.save_json(run_info, os.path.join(out, "logs", "run_info.json"))
    for split in ("dev", "test"):
        for d, r in final[split].items():
            print(f"[{split}] {d}: macro_e2e_f1={r['macro_e2e_f1']:.4f} micro_e2e_f1={r['micro_e2e_f1']:.4f} "
                  f"acc={r['accuracy_mean_over_aspects']:.4f}")


if __name__ == "__main__":
    main()
