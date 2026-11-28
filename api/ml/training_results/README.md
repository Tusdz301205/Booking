# training_results — Vietnamese Beauty Service ABSA

Repository lưu mã huấn luyện và số liệu tổng hợp. Để chạy lại huấn luyện, cần chuẩn bị dữ liệu nguồn theo tài liệu trong `dataset/`. Dịch vụ suy luận chỉ cần checkpoint và tài nguyên trong `../glowme_ml/`.

Thư mục hiện nằm tại `GlowMe/api/ml/training_results`. Môi trường Python dùng chung nằm tại `../.venv`; hướng dẫn chạy hiện hành và bản đồ đường dẫn cũ nằm ở [../README.md](../README.md). Các số liệu, checkpoint và báo cáo lịch sử bên dưới được giữ để đối chiếu thực nghiệm.

Pipeline huấn luyện và đánh giá cho bài toán ABSA dịch vụ làm đẹp với 4 khía cạnh (`SERVICE_QUALITY`, `STAFF_ATTITUDE`, `WAIT_TIME`, `PRICE`), mỗi khía cạnh 4 lớp (`NOT_MENTIONED`, `POS`, `NEG`, `NEU`).

- Mô hình chính: `vinai/phobert-base`.
- Baseline: TF-IDF + Logistic Regression.
- Thêm thí nghiệm transfer learning từ VLSP 2018 sang Beauty.

Dữ liệu đầu vào là `dataset/` (chỉ đọc; trước đây là thư mục `../ABSA_Dataset_Expansion/`) và archive VLSP gốc `dataset/ho_tro/original_reference/absa-vlsp-2018-main.zip` (chỉ đọc, được giữ cùng dataset ML).

> Dev/Test của Beauty là **synthetic** (AI viết và gán nhãn, chưa được người kiểm duyệt). Kết quả ở đây **không** phải hiệu năng trên review salon thật.

## Cấu trúc

| Đường dẫn | Nội dung |
|---|---|
| `configs/` | Cấu hình JSON cho từng thí nghiệm (E0, E1, E2, E3, phần bổ sung E2-L/E3-L) |
| `code/` | `prepare_data.py` (kiểm tra và lọc dữ liệu), `preprocess.py` (`prep-v1`), `metrics.py` (evaluator), `model.py`, `train_phobert.py`, `baseline_tfidf.py`, `plots.py`, `make_figures.py`, `compare.py`, `bootstrap_ci.py`, `verify_checkpoints.py` |
| `tests/` | 19 unit test (pytest) |
| `tools/` | VnCoreNLP 1.2 (RDRSegmenter) và wrapper Java tách từ |
| `data/` | VLSP train đã lọc overlap, `data_validation.json`, cache tách từ |
| `baseline/` | E0: `models/`, `metrics/`, `predictions/`, `figures/` |
| `phobert_beauty/seed{42,43,44}/` | E1: `checkpoints/`, `logs/`, `metrics/`, `predictions/`, `figures/` |
| `phobert_transfer/intermediate_vlsp_{expanded,original}/seed42/` | E2/E3 bước 1 (huấn luyện trung gian trên VLSP) |
| `phobert_transfer/beauty_from_vlsp_{expanded,original}/seed{42,43,44}/` | E2/E3 bước 2 (fine-tune Beauty) |
| `phobert_transfer/*_20ep/` | Phần bổ sung E2-L/E3-L (bước trung gian tối đa 20 epoch) |
| `comparison/` | `model_comparison.{csv,png}`, `per_aspect_comparison.png`, `bootstrap_test_differences.csv`, `vlsp_intermediate_results.csv`, `checkpoint_verification.json`, `experiment_summary.md` |
| `reports/` | `ENVIRONMENT_REPORT.md`, `DATA_VALIDATION.md`, `TRAINING_REPORT.md`, `EVALUATION_REPORT.md`, `FINAL_RESEARCH_SUMMARY.md` |
| `run_logs/`, `smoke_runs/` | Log thô của từng lượt chạy, các lượt smoke test |
| `../.venv/`, `.hf_cache/` | Môi trường Python dùng chung tại api/ml và cache checkpoint nghiên cứu |

## Chạy lại

Chạy từ thư mục `training_results/`:

```bash
python code/prepare_data.py
```

```bash
HF_HOME=.hf_cache ../.venv/Scripts/python.exe -m pytest tests
```

```bash
../.venv/Scripts/python.exe code/baseline_tfidf.py --config configs/e0_baseline_tfidf.json
```

```bash
bash run_experiments.sh
```

```bash
RUN_SUPPLEMENTARY=1 bash run_experiments.sh
```

```bash
../.venv/Scripts/python.exe code/make_figures.py && ../.venv/Scripts/python.exe code/compare.py && ../.venv/Scripts/python.exe code/bootstrap_ci.py
```
