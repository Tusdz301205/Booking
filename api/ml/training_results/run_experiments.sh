#!/usr/bin/env bash
# Runs the PhoBERT experiments in the required order (E0 baseline is run separately: code/baseline_tfidf.py).
# Usage (from training_results/):  bash run_experiments.sh
set -euo pipefail
cd "$(dirname "$0")"
export HF_HOME="$PWD/.hf_cache" HF_HUB_OFFLINE=1
PY="../.venv/Scripts/python.exe -u"
mkdir -p run_logs

run() {  # $1 = config, $2 = seed
  local name; name="$(basename "$1" .json)_seed$2"
  if [ -f "run_logs/$name.done" ]; then echo "skip $name (done)"; return; fi
  echo "=== $(date '+%F %T') start $name"
  $PY code/train_phobert.py --config "$1" --seed "$2" > "run_logs/$name.log" 2>&1
  touch "run_logs/$name.done"
  echo "=== $(date '+%F %T') end $name"; grep "\[dev\]\|\[test\]" "run_logs/$name.log" || true
}

run configs/e1_phobert_beauty.json 42
run configs/e2_intermediate_vlsp_expanded.json 42
run configs/e2_beauty_from_vlsp_expanded.json 42
run configs/e3_intermediate_vlsp_original.json 42
run configs/e3_beauty_from_vlsp_original.json 42
for s in 43 44; do
  run configs/e1_phobert_beauty.json $s
  run configs/e2_beauty_from_vlsp_expanded.json $s
  run configs/e3_beauty_from_vlsp_original.json $s
done
echo "ALL DONE $(date '+%F %T')"

# ---- supplementary (E2-L / E3-L): intermediate VLSP training up to 20 epochs, same Beauty fine-tuning protocol
if [ "${RUN_SUPPLEMENTARY:-0}" = "1" ]; then
  run configs/e2l_intermediate_vlsp_expanded_20ep.json 42
  run configs/e3l_intermediate_vlsp_original_20ep.json 42
  for s in 42 43 44; do
    run configs/e2l_beauty_from_vlsp_expanded_20ep.json $s
    run configs/e3l_beauty_from_vlsp_original_20ep.json $s
  done
  echo "SUPPLEMENTARY DONE $(date '+%F %T')"
fi
