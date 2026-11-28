# INFERENCE READINESS REPORT — GlowMe ML Phase A (checkpoint E1)

Ngày: 02/11/2026. Thư mục: `training_results/inference_readiness/`.

Môi trường: `training_results/.venv` có sẵn (Python 3.13.14, torch 2.14.1+cu126, transformers 4.57.6). Không cài thêm gói nào. Không chạy lệnh Git. Không train lại. Không đụng API, Web, Mobile hay PostgreSQL.

---

## A. Executive Summary

**Trạng thái Phase A: `COMPLETE`.** Mô hình đạt mức **Inference Ready**. Mô hình **chưa** được kiểm định trên dữ liệu thật, **chưa** tích hợp API, **chưa** sẵn sàng production.

| Tiêu chí hoàn thành | Kết quả | Bằng chứng |
|---|---|---|
| 1. Annotation Guideline v1, đánh dấu rõ vấn đề chưa chốt | Đạt | `ANNOTATION_GUIDELINE_V1.md` (§13, §17.2) |
| 2. Inference độc lập nạp checkpoint E1 | Đạt | 199/199 tensor nạp strict, SHA-256 khớp bản đã ghi |
| 3. Dự đoán một review và batch | Đạt | CLI `inference.py`, `batch_inference.py`; test integration |
| 4. Preprocessing tương đương training | Đạt | 375/375 kết quả tách từ trùng cache training; thống kê token trùng tuyệt đối |
| 5. Đúng 4 khía cạnh, đúng label mapping | Đạt | Kiểm tra lúc import và trong test unit |
| 6. Verification Beauty Test đạt 100% | **Đạt: 1.500/1.500 nhãn** | `outputs/verification_report.json` |
| 7. Test chức năng và xử lý lỗi | Đạt: **33/33 pass** | `outputs/test_results.xml` |
| 8. Test CPU và benchmark thực tế | Đạt | `outputs/performance_report.json` |
| 9. Báo cáo demo | Đạt: 379/379 review, 0 lỗi | `outputs/demo_predictions.csv`, `outputs/demo_summary.json`, mục F |
| 10. README | Đạt | `README.md` |
| 11. Không sửa file ngoài phạm vi | Đạt | So hash 1.534 file trước và sau: 0 thêm, 0 xóa, 0 đổi (mục G.3) |

**Còn thiếu (ngoài phạm vi Phase A):**
- Chưa có review thật và gold dataset do người gán.
- Chưa hiệu chuẩn xác suất.
- Chưa tích hợp API.
- Bước tách từ đang khởi động một JVM cho mỗi lần gọi, chiếm khoảng 80% độ trễ khi dự đoán một review.

---

## B. Files Created

Tất cả nằm trong `training_results/inference_readiness/`. Không có file nào khác được tạo hay sửa.

| File | Vai trò | SHA-256 (16 ký tự đầu) |
|---|---|---|
| `inference.py` | Module lõi: nạp model, preprocessing `prep-v1`, dự đoán, schema output; CLI cho một review | `400cb8797835db85` |
| `batch_inference.py` | CLI batch cho CSV/JSONL; ghi JSON/CSV; mã thoát lỗi | `026d16b4a019a6e8` |
| `verify_inference.py` | A3: tái lập prediction cũ, tính lại metric | `ef34793438cb6729` |
| `run_demo.py` | A4: chạy demo, thống kê, ví dụ | `6dab13cce5232513` |
| `benchmark_cpu.py` | Đo cold start, độ trễ, throughput, RAM | `80dbf185bd9d9081` |
| `tests/conftest.py`, `tests/test_unit.py`, `tests/test_integration.py` | 33 test pytest | `2ae83352…`, `636a8754…`, `70a51c55…` |
| `ANNOTATION_GUIDELINE_V1.md` | Hướng dẫn gán nhãn v1 (A1) | — |
| `README.md`, `requirements.txt` | Hướng dẫn chạy; phiên bản thư viện thực tế | — |
| `outputs/verification_report.json` | Kết quả A3 | — |
| `outputs/demo_predictions.csv`, `outputs/demo_summary.json` | Kết quả A4 | — |
| `outputs/performance_report.json` | Benchmark CPU | — |
| `outputs/test_results.xml` | JUnit của 33 test | — |
| `INFERENCE_READINESS_REPORT.md` | Báo cáo này | — |

Checkpoint **không bị sao chép**: code tham chiếu trực tiếp tới file gốc, chỉ đọc. Không sao chép `.venv`. Không nhân bản dataset: verification đọc trực tiếp CSV gốc.

---

## C. Model Loading

| Mục | Giá trị |
|---|---|
| Checkpoint | `training_results/phobert_beauty/seed42/checkpoints/best_model.pt` (E1, cấu hình `configs/e1_phobert_beauty.json`) |
| Seed | 42. Mặc định vì có Dev synthetic macro e2e F1 cao nhất trong 3 seed: 0,8987 so với 0,8949 và 0,8791. Không chọn theo Test |
| SHA-256 | `3ef75e6d90ddf73fb382cf8dfaf2e6a12907366763a6cce044ad2c809be80580`, được kiểm tra mỗi lần nạp; sai hash thì từ chối |
| Seed 43 / 44 | Có thể chọn bằng `--seed`. SHA-256: `4256a134…8978494`, `6de7e596…318e2be40` |
| Base model | `vinai/phobert-base` revision `01daacda68afe13d83023d16ec647239e344a1e6`, nạp **offline** từ `training_results/.hf_cache`. Tokenizer là `PhobertTokenizer` |
| Kiến trúc | `MultiAspectPhoBERT({"beauty": 4})` dùng lại nguyên `code/model.py`. Encoder dựng từ config đã cache, attention `sdpa`. Head `Linear(768 → 16)` được reshape thành (4 khía cạnh × 4 lớp) |
| Kiểm tra khi nạp | `torch.load(weights_only=True)`; có head shape (16, 768); không có NaN/Inf; `load_state_dict(strict=True)` nạp đủ 199 tensor, không thiếu, không thừa; `model.eval()`; dự đoán trong `torch.inference_mode()` |
| Thiết bị | CPU mặc định, float32. CUDA khi truyền `--device cuda`; `--amp bf16` tùy chọn, giống lúc training |
| Thời gian nạp (CPU, process đã import xong) | Hash 0,43 s, tokenizer 0,27 s, dựng model và nạp trọng số 3,48 s; tổng 4,18 s |
| Cold start (process mới, trung bình 3 lần) | Import thư viện 7,04 s, khởi tạo predictor 3,39 s, dự đoán đầu tiên 0,58 s; tổng thời gian process 12,36 s |

---

## D. Preprocessing Verification

Pipeline: Raw → NFC → gộp khoảng trắng → teencode (`code/preprocess.normalize`, dùng lại nguyên bản) → VnCoreNLP-1.2 RDRSegmenter (gọi `tools/segmenter/SegmentLines` bằng **đúng** lệnh Java như training) → `PhobertTokenizer` → cắt đầu tới 256 token, giữ `</s>` → dynamic padding + attention mask.

| Kiểm tra | Kết quả |
|---|---|
| Normalization | Gọi trực tiếp `preprocess.normalize`. Test xác nhận: "Nv ko…" → "Nhân viên không…" (phủ định được giữ), "150k" không đổi, NFD → NFC |
| Tách từ | Chạy VnCoreNLP mới (không dùng cache) trên 375 review test: **375/375 trùng từng ký tự** với cache training `data/cache/segmented_prep-v1.jsonl`. Cache này chỉ được đọc |
| Tokenize và cắt | `encode()` cho ra `input_ids` trùng `train_phobert.Encoded`, kể cả review dài hơn 256 token. `pad_batch()` trùng `train_phobert.batches` (test unit) |
| Thống kê token Beauty Test | Mới: n 375, cắt 0, trung bình 29,064, p95 52, max 71, unk 0,010341. Đúng bằng `run_info.json` của seed 42 |
| Thứ tự khía cạnh và nhãn | Header file prediction cũ trùng `ASPECTS × LABELS`. Module tự dừng nếu `common.BEAUTY_ASPECTS`, `LABELS` hoặc `PREP_VERSION` bị đổi |
| Cache | Mặc định không lưu gì ra đĩa. Tạo cache ở `training_results/data/cache` bị từ chối (có test). Hàm gốc `segment_texts` không được dùng, vì nó ghi thêm vào cache training |

---

## E. Prediction Verification (A3)

Dữ liệu: Beauty Test **synthetic**, 375 review. So với `phobert_beauty/seed42/predictions/beauty_test_predictions.csv` và `metrics/final_metrics.json` của **cùng seed 42**. Không so với trung bình 3 seed.

| Lượt chạy | Nhãn khớp | Review khớp đủ 4 nhãn | Sai lệch xác suất so với bản lưu (max / mean / p99) | Thời gian (gồm tách từ) |
|---|---|---|---|---|
| **CPU float32**, batch 64 | **1.500/1.500 (100%)**; mỗi khía cạnh 375/375 | 375/375 | 0,0545 / 0,00045 / 0,0055 | 12,6 s |
| CUDA bf16 autocast, batch 64 (tái hiện số học lúc training) | **1.500/1.500 (100%)** | 375/375 | 5,1×10⁻⁶ / 2,5×10⁻⁶ / 5,0×10⁻⁶ | 1,7 s (RTX 4050 Laptop) |

- **Sai lệch xác suất trên CPU:** do bf16 trên GPU khác float32 trên CPU, không phải lỗi pipeline. Bằng chứng là chạy lại bf16 trên GPU thì sai lệch chỉ còn bằng mức làm tròn 5 chữ số của file lưu.
- **Cảnh báo:** các ô có hai xác suất cao nhất sát nhau có thể đổi nhãn giữa CPU và GPU trên dữ liệu khác. Trên Beauty Test chưa xảy ra trường hợp nào.

Metric tính lại bằng `code/metrics.py` nguyên bản, từ prediction mới trên CPU:

| Metric (seed 42) | Bản lưu | Tính lại | Chênh |
|---|---|---|---|
| macro e2e F1 | 0,874048 | 0,874048 | 0 |
| micro e2e F1 | 0,874437 | 0,874437 | 0 |
| macro detection F1 | 0,961433 | 0,961433 | 0 |
| macro sentiment F1 (biết trước khía cạnh gold) | 0,897150 | 0,897150 | 0 |
| e2e F1: SQ / SA / WT / PR | 0,8529 / 0,9118 / 0,8610 / 0,8705 | trùng | 0 |
| exact match accuracy | 0,738667 | 0,738667 | 0 |

Kết luận A3: **VERIFIED**, đủ 9/9 điều kiện trong `verification_report.json`:
- 375 review được xử lý;
- 1.500 nhãn được so sánh;
- 100% nhãn khớp;
- metric khớp;
- thứ tự khía cạnh và nhãn đúng;
- dữ liệu trùng;
- tách từ trùng;
- thống kê token trùng;
- SHA-256 khớp.

Số 0,874 là F1 của **seed 42 trên dữ liệu synthetic**, không phải hiệu năng thực tế.

---

## F. Demo Results (A4)

**Nguồn dữ liệu.** `temp/GlowMe-Complete-Demo-Dataset/01-data/reviews/reviews.jsonl` và `…/other-modules/ml-absa/inference-input.jsonl`, chỉ đọc. Không kết nối DB.

**Đếm và giải thích 389/379.**
- Có **389** review demo. **10** review chỉ chấm sao (`comment = null`), nên còn **379** review có nội dung.
- `inference-input.jsonl` có đúng 379 dòng. ID và văn bản trùng hoàn toàn với 379 review có nội dung.
- Cả 389 review đều ghi `origin = SYNTHETIC_AUTHORED`, tác giả Claude Opus 5.5, `realCustomerContent = false`, `isHumanGold = false`.

**Chạy trên CPU, seed 42, batch 32:**
- 379/379 review được xử lý, **0 lỗi**.
- Nạp model 2,75 s; suy luận **12,32 s** (32,5 ms/review), gồm một lần gọi VnCoreNLP.

**Phân bố nhãn dự đoán:**

| Khía cạnh | NOT_MENTIONED | POS | NEG | NEU |
|---|---|---|---|---|
| SERVICE_QUALITY | 131 | 189 | 43 | 16 |
| STAFF_ATTITUDE | 268 | 78 | 20 | 13 |
| WAIT_TIME | 325 | 28 | 18 | 8 |
| PRICE | 262 | 85 | 22 | 10 |

- **Số khía cạnh được dự đoán là có nhắc tới, trên mỗi review:**
  - 0 khía cạnh: 42 review
  - 1 khía cạnh: 173
  - 2 khía cạnh: 136
  - 3 khía cạnh: 27
  - 4 khía cạnh: 1
- **Xác suất softmax cao nhất, trung bình theo khía cạnh:** SQ 0,832, SA 0,837, WT 0,906, PR 0,902.
- **Ô có softmax cao nhất dưới 0,6:** 149/1.516 ô.

**Ví dụ minh họa.** Mô tả hành vi của model, **không chấm đúng sai**:
- **Có vẻ hợp lý theo taxonomy:**
  - "đặt 7h tối mà 8h15 vẫn chưa tới, hỏi thì bảo 'ráng đợi tí'…" → WAIT `NEG` (0,990), SA `NEG`.
  - "Đặt lịch app là tới cắt liền" → WAIT `POS` (0,908).
  - "đặt lịch 3 giờ mà 4 giờ rưỡi mới tới lượt… Màu thì ổn" → WAIT `NEG` (0,988), SQ `NEU` (0,376).
- **Đáng nghi theo taxonomy** (cần người xem lại; ghi nhận, không chấm điểm):
  - **Thời gian làm dịch vụ bị gán WAIT_TIME:** "sơn đẹp mà lâu quá, 50p trên app thực tế gần 1 tiếng 20" → WAIT `NEG` (0,595); "Hơi lâu, tầm sáu tiếng" → WAIT `NEU` (0,502). Theo guideline D4, thời gian làm dịch vụ không thuộc WAIT_TIME.
  - **Cảm xúc lan sang khía cạnh khác:** "Buổi làm tốt nhưng cuối buổi được 'tư vấn' liền 15 phút mua combo…" → SA `NEG` (hợp lý: chèo kéo), nhưng SQ `NEG` (0,795) và WAIT `NEG` (0,897).
  - **Cùng khía cạnh trái chiều:** "Chị Uyên làm cẩn thận… sóng uốn lên nhẹ hơn mình tưởng, gội vài lần gần như duỗi lại. Với số tiền này mình kỳ vọng…" → SQ `POS` (0,993), PRICE `POS` (0,329). Đây đúng là loại câu E1 chưa từng thấy khi train (guideline §13).
  - **Không dấu:** "cat dep, chi my de thuong. se quay lai" → SQ `NOT_MENTIONED` với xác suất thấp (0,384), SA `NOT_MENTIONED` (0,983).
  - **Tiếng Anh:** 3 review tiếng Anh, ví dụ "I waited about 15 minutes after my slot started", đều ra cả 4 `NOT_MENTIONED`. E1 chỉ được train trên tiếng Việt.

**Giới hạn của thử nghiệm demo:**
- Văn bản do AI viết, hư cấu.
- **Không** tính Accuracy/F1: nhãn demo NOT-GOLD dùng taxonomy 12 khía cạnh khác và không được đọc.
- Bộ lọc "đáng nghi" chỉ dựa trên từ khóa, dùng để chọn câu cần đọc.
- Phân bố này **không** đại diện cho review thật.

---

## G. Tests

### G.1 Pytest: 33 test, **33 pass / 0 fail** (18,5 s)

| Nhóm | Test | Kết quả |
|---|---|---|
| Unit (21): thứ tự khía cạnh, label mapping, phiên bản, seed lạ | 4 | pass |
| Unit: kiểm tra đầu vào (None, số, rỗng, chỉ khoảng trắng, surrogate, ký tự điều khiển, > 20.000 ký tự) | 7 | pass |
| Unit: normalization dùng đúng hàm training (teencode, phủ định, "150k", NFD, không dấu, emoji) | 1 | pass |
| Unit: encode và padding trùng `train_phobert.Encoded/batches` (gồm review > 256 token) | 2 | pass |
| Unit: schema output, argmax, softmax tổng bằng 1, batch cô lập dòng lỗi và giữ thứ tự, dòng lỗi không gọi model | 3 | pass |
| Unit: từ chối cache training, chặn ghi vào thư mục nghiên cứu, đọc CSV có BOM / JSONL / thiếu cột / thiếu file / sai đuôi, cột CSV output | 4 | pass |
| Integration (12): nạp checkpoint thật trên CPU, một review, batch nhỏ có ca biên (rỗng, khoảng trắng, None, không dấu, emoji, teencode, > 256 token) | 3 | pass |
| Integration: batch trùng single, tách từ trùng cache (24 review), tái lập 40 prediction | 3 | pass |
| Integration: checkpoint không tồn tại, file hỏng, state_dict sai, sai SHA-256, thiết bị không hỗ trợ | 4 | pass |
| Integration: CLI batch đầu-cuối (gồm thiếu cột → mã 2), CLI một review | 2 | pass |

### G.2 Kiểm chứng khác đã chạy

- `verify_inference.py --also-cuda-bf16`: VERIFIED (mục E), chạy 2 lần với cùng kết quả.
- `run_demo.py`: 379/379.
- `benchmark_cpu.py`: hoàn tất.

**Lỗi đã gặp và đã sửa trong phạm vi Phase A:**
- Hàm đo RAM trả về `null` ở lượt benchmark đầu, do khai báo kiểu ctypes trên Windows 64-bit. Đã sửa bằng `K32GetProcessMemoryInfo` có argtypes và chạy lại toàn bộ benchmark.
- Không còn lỗi tồn đọng nào trong các test đã chạy.

### G.3 Không sửa file ngoài phạm vi

- SHA-256 của **1.534 file** trước và sau khi làm việc: 0 thêm, 0 xóa, 0 thay đổi. Phạm vi gồm:
  - `training_results/` (trừ `.venv` và thư mục này, **có** `.hf_cache`, checkpoint, dataset, cache tách từ);
  - `temp/GlowMe-Complete-Demo-Dataset/`;
  - `api/src/`, `api/prisma/`.
- Không có `__pycache__` mới trong `training_results/code` hay `dataset/scripts`: chạy với `-B` và `sys.dont_write_bytecode`.

---

## H. CPU Performance

**Môi trường đo:**
- 13th Gen Intel Core i7-13620H (16 luồng logic), torch dùng 10 luồng.
- RAM 15,7 GB, Windows 11 (10.0.26200), Python 3.13.14, torch 2.14.1+cu126.
- float32, không dùng GPU.
- Laptop vẫn chạy các tiến trình khác.
- Tải đo: 375 review Beauty Test (trung bình 29 token, tối đa 71).

| Phép đo | Số lần | Kết quả |
|---|---|---|
| Cold start (process mới): import / khởi tạo predictor / dự đoán đầu tiên | 3 | 7,04 s / 3,39 s / 0,58 s; tổng 12,36 s |
| 1 review đầu-cuối sau warmup (gồm 1 JVM tách từ) | 30 | mean 418 ms, **p50 421 ms, p95 443 ms** |
| Riêng bước tách từ một review (một lần gọi JVM) | 10 | mean 345 ms, p50 335 ms, p95 381 ms |
| Riêng model (đã tokenize → xác suất), batch 1, sau warmup | 200 | mean 28,3 ms, **p50 27,6 ms, p95 42,1 ms** |
| Throughput model, 375 review | 3 lần mỗi cỡ batch | batch 1: 35,3 review/s; batch 8: 35,9; batch 16: 35,2; batch 32: 35,6 |
| Đầu-cuối 375 review, batch 32 (một lần gọi JVM) | 3 | 11,31 s, tức **33,2 review/s** |
| RAM working set: trước khi nạp / sau khi nạp / cuối phiên / đỉnh | — | 690 MB / 1.540 MB / 1.356 MB / **1.777 MB** |
| Private bytes sau khi nạp | — | 2.848 MB (gồm vùng nhớ của thư viện CUDA trong bản torch cu126) |

Nhận xét:
- Trên CPU này, tăng batch **không** làm tăng throughput (khoảng 35 review/s), vì review ngắn và phép tính đã tận dụng hết các nhân.
- Độ trễ một review chủ yếu nằm ở việc khởi động JVM VnCoreNLP cho mỗi lần gọi. Phase A giữ đúng cách gọi của training để bảo đảm tương đương. Có thể tối ưu sau (mục K).

---

## I. Known Limitations

1. **Chưa kiểm định trên dữ liệu thật.** Train/dev/test đều synthetic, do AI viết và AI gán nhãn. Mọi F1 chỉ có giá trị trong phân phối synthetic.
2. **Xác suất chưa hiệu chuẩn.** Softmax không phải độ tin cậy. Chưa đo ECE, chưa có ngưỡng từ chối.
3. **Khác biệt số học giữa CPU và GPU.** Xác suất lệch tới 0,055 so với bản bf16; nhãn có thể đổi ở những ô mà hai xác suất cao nhất sát nhau.
4. **Hành vi đáng nghi trên demo:** thời gian làm dịch vụ bị gán WAIT_TIME; cảm xúc lan sang khía cạnh khác; câu không dấu có xác suất thấp; tiếng Anh bị bỏ qua; câu cùng khía cạnh trái chiều không được nhận ra. Chỉ là quan sát định tính.
5. **Taxonomy còn vấn đề mở:** cùng khía cạnh trái chiều (O1), "ổn"/"ok" (O2), ranh giới PRICE NEG/NEU (O3), so sánh các lần (O4), ngôn ngữ khác (O5).
6. **Phụ thuộc Java.** VnCoreNLP cần Java. Mỗi lần gọi khởi động JVM (khoảng 0,35 s). Văn bản review được ghi vào file tạm trong lúc tách từ rồi xóa ngay.
7. **Checkpoint không lưu tên khía cạnh.** Module tự kiểm tra thứ tự lúc import, nhưng nếu code training bị đổi thứ tự thì phải cập nhật song song.
8. **Chỉ seed 42 được verify đầy đủ.** Seed 43/44 nạp được và có SHA-256 đã ghi, nhưng chưa chạy kiểm tra 1.500 nhãn.
9. **Benchmark** đo trên một laptop có tải nền; số liệu là tham khảo, không phải SLA.

---

## J. Production Readiness

| Mức | Trạng thái | Căn cứ |
|---|---|---|
| Training Complete | **Đạt** | E0–E3, E2-L/E3-L đã train và đánh giá trên dữ liệu synthetic (`reports/FINAL_RESEARCH_SUMMARY.md`) |
| Inference Ready | **Đạt** (Phase A) | Nạp độc lập, tái lập 1.500/1.500 nhãn, 33/33 test, có benchmark CPU |
| Real-world Validated | **Chưa** | 0 review thật, chưa có gold do người gán (`temp/real_world_evaluation_readiness/`) |
| API Integrated | **Chưa** | API vẫn dùng model `hybrid-absa-synthetic-v2` qua `ml/worker.py`. Thư mục `ml/` đã bị xóa khỏi working tree (xem bên dưới) |
| Production Ready | **Chưa** | Cần dữ liệu thật, hiệu chuẩn, tích hợp, giám sát, tối ưu độ trễ, kế hoạch rollback |

**Ghi nhận về API (không sửa):**
- `api/src/reviews/review-inference.service.ts:39` gọi `new URL('../../../ml/worker.py', import.meta.url)`. Từ `api/src/reviews/` hoặc `api/dist/reviews/`, đường dẫn này trỏ tới `GlowMe/ml/worker.py`.
- Hiện **không tồn tại** cả `GlowMe/ml/` lẫn `api/ml/`.
- Hệ quả có thể xảy ra: tính năng phân tích review của Owner sẽ báo lỗi "unavailable" khi được gọi, nếu môi trường development bật `ABSA_ALLOW_SYNTHETIC`.
- Phase A không khôi phục hay thay thế `worker.py`, đúng ràng buộc.

---

## K. Next Steps

1. **Chủ dự án chốt** các quyết định ở mục cuối báo cáo.
2. **Real-world evaluation** theo `temp/real_world_evaluation_readiness/REAL_WORLD_EVALUATION_READINESS.md`:
   - nguồn review thật có cơ sở pháp lý;
   - luyện người gán nhãn bằng Guideline v1 trên 379 review demo và 25 mục review queue;
   - pilot 150–200 review gán đôi, rồi test ≥ 500 review;
   - chạy `batch_inference.py` **một lần** trên test đã đóng băng;
   - chấm bằng `code/metrics.py` kèm bootstrap CI, so E1 (3 seed) với E0.
3. **Hiệu chuẩn** trên dev thật: ECE, temperature scaling, ngưỡng "không chắc → để người xem".
4. **Verify thêm seed 43/44** bằng `verify_inference.py --seed 43` và `--seed 44`, nếu muốn báo cáo cả 3 seed trên dữ liệu thật.
5. **Tối ưu độ trễ, có kiểm chứng tương đương:** giữ một tiến trình VnCoreNLP chạy thường trực thay vì khởi động JVM mỗi lần. Phải chứng minh kết quả tách từ trùng 100% trên 3.222 review Beauty trước khi dùng.
6. **Thiết kế tích hợp (Phase sau):**
   - Một service inference tách khỏi API, nhận batch có giới hạn, trả đúng schema hiện có.
   - Model registry ghi SHA-256 và taxonomy.
   - Thay hợp đồng `hybrid-absa-synthetic-v2` theo một kế hoạch có review riêng.
   - Không làm trong Phase A.

### Quyết định cần chủ dự án xác nhận

1. Phương án cho **cùng khía cạnh có cảm xúc trái chiều** (guideline §13; đề xuất phương án D).
2. Các vấn đề mở O2–O7 của guideline: "ổn"/"ok", ranh giới PRICE NEG/NEU, so sánh các lần, review ngôn ngữ khác, vệ sinh dụng cụ, spam.
3. Dùng **seed 42** làm checkpoint chính (chọn theo Dev synthetic) hay báo cáo cả 3 seed.
4. Có chấp nhận khác biệt xác suất giữa CPU float32 và GPU bf16 không, hay bắt buộc một chế độ suy luận duy nhất cho đánh giá chính thức.
5. Nguồn và cơ sở pháp lý của review thật; người gán nhãn; ngưỡng κ; ngưỡng chấp nhận để gọi là real-world validated.
6. Khi nào và bằng cách nào xử lý tham chiếu `ml/worker.py` đang hỏng trong API: một nhiệm vụ riêng, ngoài Phase A.
