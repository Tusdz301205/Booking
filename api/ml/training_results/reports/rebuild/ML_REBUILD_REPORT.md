# Báo cáo huấn luyện lại và tích hợp ABSA cho GlowMe

Nhiệm vụ: TECH-ML-REBUILD-20261104. Ngày 04/11/2026.

## 1. Tóm tắt trạng thái

[ĐO] Đã huấn luyện, đóng gói và kiểm chứng tích hợp PhoBERT v2 trên DB bản
sao. Luồng tạo đánh giá, phục hồi khi service gián đoạn, phân quyền Owner
và backfill đều đạt trong kiểm thử. [THẤT BẠI] Cổng I2 tổng thể chưa đạt:
bộ Web còn 7 lỗi ngoài ML trong 5 tệp. Sau khi được thông báo điểm dừng,
người dùng yêu cầu “tập trung vào tích hợp ML”; phần ngoài ML được giữ lại
trong báo cáo. Chưa nghiệm thu toàn bộ nhiệm vụ. [ĐO] Theo yêu cầu tiếp theo của người dùng,
đã kích hoạt v2 trên DB cục bộ ứng dụng; xem bằng chứng bổ sung ở mục 7.

| Cổng | Kết quả | Bằng chứng |
|---|---|---|
| D1–D4 | [ĐO] ĐẠT | [Thẻ dữ liệu](../../runs/TECH-ML-REBUILD-20261104/data_card.json) |
| M1–M2 | [ĐO] ĐẠT, 3.222/3.222 câu tách từ khớp; chỉ số khớp bốn chữ số thập phân | [Đối chiếu](../../runs/TECH-ML-REBUILD-20261104/verification/equivalence.json) |
| M3 | [ĐO] ĐẠT, 13/13 | [JUnit ML](../../runs/TECH-ML-REBUILD-20261104/verification/ml_pytest_final.xml) |
| T1–T2 | [ĐO] ĐẠT; Dev trung bình 0,890885; seed 42 đạt 0,898657 | [Khóa lựa chọn](../../runs/TECH-ML-REBUILD-20261104/selection_lock.json) |
| T3 | [ĐO] Số liệu có nguồn; phần chưa chạy ghi rõ | [Số liệu](thesis_numbers.json) |
| I1 | [ĐO] ĐẠT, CPU khớp 1.500/1.500 nhãn | [Đối chiếu release](release_verification.json) |
| I2 | [THẤT BẠI] Web 503/510 qua; các kiểm tra thuộc ML qua | [Kết quả Web](web_tests_after_review_fix/results.json) |
| I3 | [ĐO] ĐẠT trên DB bản sao, 8 kịch bản và kiểm tra lại bản build cuối | [E2E](e2e_result.json), [kiểm tra cuối](e2e_final_smoke.json) |
| I4 | [ĐO] ĐẠT việc đo và đối chiếu CPU | [Hiệu năng](performance_report.json) |
| Cách ly | [CHƯA CHẠY] Chưa di chuyển do điều kiện toàn bộ I2 đạt chưa thỏa | [Manifest](CLEANUP_MANIFEST.csv) |

## 2. Dữ liệu và mã băm

[ĐO] Chỉ sử dụng các dòng `linh_vuc=lam_dep` trong
`dataset/nguon/vlsp2018_mo_rong.csv`, giữ nguyên `tap`. SHA-256 của CSV:
`82b152dd285845ae99ed96d7d65b6ef922acfda55e123692a63833b8202b9f9d`. Số mẫu Train/Dev/Test lần lượt
2.462/385/375; tổng 3.222 câu. Khách sạn, nhà hàng và câu bổ sung của hai
miền đó không tham gia huấn luyện. Nguồn: thẻ dữ liệu trong bảng trên.

| Nhãn | Mã | Số lần xuất hiện trên bốn khía cạnh |
|---|---:|---:|
| NOT_MENTIONED | 0 | 5.805 |
| POS | 1 | 2.805 |
| NEG | 2 | 2.684 |
| NEU | 3 | 1.594 |

[ĐO] Văn bản và nhãn khớp từng dòng với CSV nguồn. CSV nguồn không có ID;
ID được kiểm tra theo `beauty_services.beauty.<tap>.<so_dong_1_based>`.
Không có Review trùng nguyên văn sau NFC giữa các tập. Mã băm:

| Tập | SHA-256 |
|---|---|
| Train | `21fbe28ef539b309ed02795b21cd7a1ea1ebdb72e2f04bc64fe44799571901ec` |
| Dev | `cf3e8e5631a808f2e09410a732b6caf8b518abcda07456af929f9fe4f5fd0289` |
| Test | `cc7a44b17fab7ad37a843679346c5fd1a6fd9459e113abcee8dc153c7cc32f4c` |

[ĐO] Ba mã băm VnCoreNLP khớp yêu cầu, lưu đầy đủ trong thẻ dữ liệu.
64 tệp dưới dataset và schema giữ nguyên mã băm so với trước nhiệm vụ:
[bằng chứng bảo toàn](preservation_check.json). Metadata vẫn mô tả vị trí
CSV cũ ở gốc dataset; tệp ở `nguon/` có đúng mã băm. Không sửa metadata.

[ĐO] Beauty Services là miền dữ liệu tổng hợp do nhóm bổ sung vào bản VLSP
2018 mở rộng cho dự án; không được mô tả là miền chính thức của VLSP 2018.
Nguồn: `dataset/ho_tro/metadata/vlsp2018_mo_rong.json`.

## 3. Mô hình, cấu hình và môi trường

[ĐO] E1 dùng một encoder PhoBERT-base, lấy vectơ `<s>`, qua dropout 0,1 và
Linear(768,16), sau đó chia thành bốn softmax. Loss là trung bình
cross-entropy. Thứ tự khía cạnh là SERVICE_QUALITY, STAFF_ATTITUDE,
WAIT_TIME, PRICE; mỗi khía cạnh dùng bốn nhãn ở mục 2.
Nguồn: [mô hình](../../ml/src/model.py), [cấu hình E1](../../ml/configs/e1_phobert.json).

| Tham số E1 | Giá trị đã chốt |
|---|---|
| Mô hình nền / revision | vinai/phobert-base / 01daacda68afe13d83023d16ec647239e344a1e6 |
| AdamW | lr 2e-5, weight decay 0,01; bias/LayerNorm không decay |
| Lịch học | warmup tuyến tính 10%, sau đó giảm tuyến tính về 0 |
| Batch / eval batch | 16 / 64 |
| Epoch / patience | Tối đa 8 / 2 theo Dev Macro F1 |
| Max length / gradient norm | 256 / 1,0 |
| Seed | 42, 43, 44 |
| Độ chính xác số | Train và Dev bf16; Test cuối CPU fp32 |

[ĐO] E0 dùng prep-v1, không tách từ. Lưới đủ 120 tổ hợp: word 1–2-gram,
char_wb 2–5-gram hoặc ghép hai loại; min_df 1/2; C trong
{0,5; 1; 2; 4; 8; 16; 32; 64; 128; 256}; class_weight none/balanced.
Mỗi khía cạnh có một Logistic Regression, max_iter=3000. Từ vựng và IDF
chỉ fit trên Train. Cấu hình được chọn: word, min_df=1, C=256, balanced.
Nguồn: [lưới E0](../../runs/TECH-ML-REBUILD-20261104/e0/grid_search_dev.csv).

[ĐO] Dùng cache cục bộ, không tải mô hình. Môi trường: Python 3.13.14,
torch 2.14.1+cu126, transformers 4.57.6, scikit-learn 1.9.1, GPU RTX 4050
Laptop. Phiên bản đầy đủ tại [requirements.lock.txt](../../ml/requirements.lock.txt).
Nguồn phần cứng và thư viện: `e1_seed42/run_info.json` trong thư mục chạy.

## 4. Quy trình và lựa chọn mô hình

[ĐO] Chuẩn hóa prep-v1 giữ phủ định, giá như 150k, emoji và câu không dấu.
Java thường trực dùng đúng logic RDRSegmenter cũ, có timeout, khởi động lại
khi lỗi và đóng tiến trình. Kết quả tách từ khớp cả 3.222 câu; token dài
nhất 110, không có câu bị cắt ở giới hạn 256. Nguồn: tệp đối chiếu M1/M2.

[ĐO] Định nghĩa chỉ số được port nguyên văn từ mã cũ, SHA-256
`97305ef5413ab63405135b30511177faa2c466370781320ea8f44a3293405b68`.
Sai cực tính được tính một FP và một FN; NOT_MENTIONED đúng không là TP.
Accuracy lấy trung bình trên bốn khía cạnh; Exact Match yêu cầu đúng cả bốn.

[ĐO] Mỗi seed chọn epoch có Dev Macro F1 cao nhất; các epoch được chọn
là 8/6/7 tương ứng seed 42/43/44. Seed 42 có Dev cao nhất được chọn cuối.
`selection_lock.json` được ghi trước khi chạy Test. E0 và ba seed đã có
mỗi mô hình một biên nhận `test_completed.json` với `evaluations=1`.
Kiểm tra I1 là đối chiếu kỹ thuật khi nạp release, không dùng chọn mô hình.

[ĐO] Tập Test đã từng được nhóm sử dụng ở lần chạy trước; không coi là
bộ hoàn toàn mới. Đánh giá cuối CPU fp32 được quy định trước huấn luyện.
Sau khi có kết quả Test, không sửa dữ liệu, siêu tham số hoặc checkpoint.

## 5. Kết quả, khoảng tin cậy và lỗi

[ĐO] Bảng dưới lấy trực tiếp từ `dev_metrics.json`, `test_metrics.json`
của từng mô hình tại `runs/TECH-ML-REBUILD-20261104/`. Đường dẫn từng nguồn
được lưu trong [thesis_numbers.json](thesis_numbers.json). SD là độ lệch
chuẩn mẫu với ddof=1 của ba seed; E1 trung bình không phải mô hình bỏ phiếu.

| Mô hình | Dev F1 | Test F1 | Precision | Recall | Accuracy | Exact Match |
|---|---:|---:|---:|---:|---:|---:|
| E0 | 0.6513 | 0.6198 | 0.6277 | 0.6132 | 0.7580 | 0.3493 |
| E1 seed 42 (được chọn) | 0.8987 | 0.8740 | 0.8751 | 0.8732 | 0.9147 | 0.7387 |
| E1 seed 43 | 0.8949 | 0.8817 | 0.8970 | 0.8671 | 0.9193 | 0.7547 |
| E1 seed 44 | 0.8791 | 0.8788 | 0.8883 | 0.8698 | 0.9180 | 0.7520 |
| E1 trung bình ± SD | 0.8909 ± 0.0104 | 0.8782 ± 0.0039 | 0.8868 ± 0.0110 | 0.8700 ± 0.0031 | 0.9173 ± 0.0024 | 0.7484 ± 0.0086 |

| Khía cạnh | E0 Test F1 | Seed 42 Test F1 | E1 trung bình ± SD |
|---|---:|---:|---:|
| SERVICE_QUALITY | 0.5340 | 0.8529 | 0.8665 ± 0.0120 |
| STAFF_ATTITUDE | 0.6138 | 0.9118 | 0.9061 ± 0.0070 |
| WAIT_TIME | 0.7243 | 0.8610 | 0.8631 ± 0.0018 |
| PRICE | 0.6069 | 0.8705 | 0.8771 ± 0.0060 |

[ĐO] Paired bootstrap 2.000 lần, mỗi lần dùng cùng chỉ số hàng cho E0 và
ba seed. Điểm E1 là trung bình F1 của ba seed trong chính mẫu đó.
Chênh lệch E1−E0 = 0.258429; khoảng tin cậy
95% [0.224120; 0.293138].
Nguồn: [phân phối và biên nhận](../../runs/TECH-ML-REBUILD-20261104/bootstrap/summary.json).
Khoảng này phản ánh lấy mẫu lại trên Test tổng hợp, không chứng minh chất
lượng đối với đánh giá thật.

[ĐO] Seed 42 có 128/1.500 nhãn sai và 98/375 câu có ít nhất một khía cạnh
sai. Một số cặp nhầm có số lượng cao nhất:

| Khía cạnh | Gold → dự đoán | Số nhãn |
|---|---|---:|
| SERVICE_QUALITY | POS → NOT_MENTIONED | 9 |
| PRICE | NEG → NEU | 9 |
| WAIT_TIME | POS → NEU | 8 |
| PRICE | NEU → NEG | 8 |

[ĐO] Các bảng nhầm lẫn và đồ thị được dựng từ dự đoán/log đã lưu:
[loss](figures/training/training_loss.png), [F1](figures/training/dev_f1.png),
[ma trận seed 42](figures/e1_seed42/confusion_matrices.png). Có ma trận riêng
cho E0 và hai seed còn lại trong `figures/`.

[ĐO] Dev của cả ba seed khớp lần chạy cũ. Mốc cũ theo yêu cầu: E1 Dev
0,891 ± 0,010 và Test 0,879 ± 0,005; E0 Dev/Test 0,651/0,620.
Test mới của E1 là 0.8782 ± 0.0039. Lần cũ đánh giá
bf16; lần này dùng CPU fp32 theo cấu hình chốt trước. Không điều chỉnh mô
hình theo chênh lệch Test. Nguồn số cũ được ghi trong
`thesis_numbers.json → historical_comparison` và `phobert_beauty/seed*/metrics/final_metrics.json`.

## 6. Bộ kiểm tra của nhóm

[CHƯA CÓ DỮ LIỆU] Chưa được cung cấp BO_KIEM_TRA_NHOM. Không sinh dữ
liệu thay thế, không báo chỉ số hoặc Cohen's kappa khi thiếu nhãn độc lập.

## 7. Tích hợp, kiểm thử và hiệu năng

[ĐO] Release `phobert-beauty-v2` dùng checkpoint
`6146252c727eb76b966621f3496c422ba2590f782923386e300cf4dbb2f6b7cc`,
taxonomy `beauty-4-v1`, tiền xử lý `prep-v1`. Service nạp mô hình một lần,
suy luận CPU fp32, nghe tại 127.0.0.1 và yêu cầu X-ABSA-Token cho mọi
endpoint, kể cả health. Java được giữ thường trực. API ghi kết quả qua
hàng đợi SQL, dùng SKIP LOCKED, lease và retry; khóa
(review_id, model_id, checkpoint_sha256) giữ riêng kết quả từng phiên bản.
Owner chỉ đọc kết quả đúng chi nhánh và danh tính mô hình hiện hành.
Nguồn: [manifest](../../release/phobert-beauty-v2/manifest.json),
`service/`, `api/src/reviews/absa/` và bằng chứng E2E dưới đây.

[ĐO] I1 khớp 1.500/1.500 nhãn Test đã lưu; sai khác xác suất lớn nhất
3,9935112e-6. Đây là kiểm tra đóng gói, không dùng để chọn lại mô hình.
Nguồn: [release_verification.json](release_verification.json).

| Kiểm tra | Kết quả | Nguồn |
|---|---|---|
| Mã ML | [ĐO] 13/13 qua | JUnit M3 ở mục 1 |
| Service với checkpoint thật | [ĐO] 40/40 qua | [JUnit service](../../runs/TECH-ML-REBUILD-20261104/verification/service_pytest.xml) |
| API ABSA qua runner chính thức | [ĐO] 12/12 qua, DB kiểm thử riêng | [Kết quả API](api_tests_final/results.json) |
| ReviewList theo luồng hiện tại | [ĐO] 7/7 qua, nằm trong bộ Web | [Kết quả riêng](review_list_tests/results.json) |
| Hợp đồng và hiển thị ABSA Web | [ĐO] 9/9 qua | [Log](review_absa_tests.tap) |
| Build API | [ĐO] Qua, đầu ra riêng; chưa thay `api/dist` | [Biên nhận build](api_build_final_receipt.json) |
| Build Web | [ĐO] Qua, đầu ra riêng | [Log build](web_build_elevated.log) |
| Toàn bộ Web | [THẤT BẠI] 503/510 qua, 7 lỗi, 0 bỏ qua | [Kết quả cuối](web_tests_after_review_fix/results.json) |
| MVP48 | [ĐO] Controls qua; schema MAINTENANCE như trước | [Log controls](mvp48_check_final.log) |

[ĐO] ReviewList trước đó còn kiểm thử hook đã bị thay thế. Bộ kiểm thử mới
đối chiếu luồng ABSA hiện tại: quyền Owner và tenant, phản hồi cũ khi đổi
phiên, bộ lọc/phân trang, lỗi và thử lại độc lập, dữ liệu đánh giá gốc và
ghi chú “AI dự đoán, chưa được con người xác nhận”. Không sửa các chức năng
ngoài ML. Kết quả trước sửa là 496/507 qua, 11 lỗi:
[bằng chứng ban đầu](web_tests/results.json). Số kiểm thử tăng do bổ sung
các tình huống của luồng hiện tại, không bỏ qua kiểm thử để tạo kết quả qua.

[THẤT BẠI] Năm tệp còn lỗi thuộc lịch hẹn, tài khoản ngân hàng, combo,
đăng nhập và chi tiết cơ sở:

| Tệp | Lỗi quan sát được |
|---|---|
| booking-calendar.test.cjs | Không tìm được phần tử/cấu trúc lịch mà kiểm thử yêu cầu |
| business-bank-refresh.test.cjs | Đọc props từ phần tử null |
| combo-editor.test.cjs | Phần thập phân của định dạng tiền khác kỳ vọng |
| login-support.test.cjs | Assertion baseline theme.css không đạt |
| public-branch-detail.test.cjs | Thiếu lần từ chối mà kiểm thử kỳ vọng |

[ĐO] TAP và tổng số lỗi được lưu tại `web_tests_after_review_fix/`. Chưa kết
luận từng lỗi là lỗi sản phẩm hay kỳ vọng kiểm thử đã lỗi thời; không xử
lý các miền này theo chỉ dẫn tập trung vào tích hợp ML.

[ĐO] Rà soát đã bổ sung kiểm tra tương thích trước khi launcher khởi động
hoặc dừng thành phần để restart. API build và release phải khớp ID, SHA đầy
đủ, taxonomy và phiên bản tiền xử lý. Bản `api/dist` cũ bị từ chối trong
chế độ CheckOnly; bản build riêng v2 được chấp nhận. Status phân biệt service
sẵn sàng với service trả HTTP thành công nhưng sai danh tính. Thời hạn gọi
ML bao gồm cả việc đọc nội dung phản hồi; kiểm thử HTTP thật gửi header
rồi giữ thân phản hồi đã xác nhận lỗi SERVICE_TIMEOUT cho health và predict.
Nguồn: [kiểm tra launcher](launcher_preflight.log), [tương thích build](build_compatibility.json),
[API tests](api_tests_final/results.json).

[ĐO] DB `glowme_complete_demo_20261102` được pg_dump/pg_restore sang
`glowme_absa_v2_e2e_20261104`; bản sao ban đầu có 391 đánh giá, 381 có nội
dung và 381 kết quả E1 cũ, số lượng và fingerprint khớp. Hai bình luận kỹ
thuật được tạo qua API trên các booking đã COMPLETED của bản sao; không
coi đây là dữ liệu đánh giá chất lượng mô hình. Kết quả:

| Tình huống I3 | Bằng chứng đo |
|---|---|
| Tạo đánh giá mới | HTTP 201; nhãn được lưu ở trạng thái COMPLETED |
| Tắt ML | HTTP 201 vẫn lưu đánh giá; tác vụ FAILED/SERVICE_UNAVAILABLE, cho phép thử lại; chưa có nhãn giả |
| Bật lại ML | Tác vụ COMPLETED ở lần thử thứ hai |
| Phân quyền | Owner đọc được; khách và Owner khác bị từ chối 404; không đăng nhập bị từ chối 401 |
| Backfill | 381 đánh giá cũ được xếp hàng; tổng 383/383 có nội dung COMPLETED, gồm 2 đánh giá kỹ thuật |
| Chạy lại backfill | 0 đánh giá được xếp thêm |
| Dữ liệu hiển thị | Tổng hợp và bộ lọc Owner khớp truy vấn SQL độc lập |
| Bảo toàn | 381 kết quả E1 cũ và dữ liệu đánh giá ở DB demo giữ nguyên fingerprint |

[ĐO] Nguồn: [E2E](e2e_result.json), [biên nhận clone](clone_receipt.json).
Sau sửa timeout, bản build cuối được kiểm tra lại với service thật: health,
predict, đọc tổng hợp/danh sách Owner, công cụ status và 383 hàng COMPLETED
đều qua; không tạo thêm đánh giá. Các tiến trình API/ML dùng trong kiểm thử
đã đóng. Nguồn: [kiểm tra cuối](e2e_final_smoke.json). Bản sao lưu vẫn giữ
ở `api/.local/absa-v2-e2e-20261104/source-before.custom`.

[ĐO] Đo CPU trên i7-13620H, 10 luồng Torch như lần cũ. Workload giữ nguyên:
3 tiến trình khởi động; 30 lần một đánh giá sau warmup; 200 lần chỉ mô hình;
375 đánh giá cho các batch 1/8/16/32, mỗi cấu hình lặp 3 lần. Các số dưới
đây lấy từ [performance_report.json](performance_report.json); mốc cũ
lấy từ tệp lịch sử có SHA được ghi trong báo cáo đo, không đo lại lần cũ.

| Chỉ số | Mốc cũ | Lần đo mới |
|---|---:|---:|
| Một đánh giá, p50 (ms) | 421,44 | 41,02 |
| Một đánh giá, p95 (ms) | 443,10 | 75,22 |
| Tách từ một câu, p50 (ms) | 335,17 | 0,70 |
| Chỉ mô hình, p50 (ms) | 27,64 | 32,14 |
| Toàn luồng batch 32 (đánh giá/giây) | 33,2 | 32,3 |
| Khởi động tiến trình, trung bình (giây) | 12,355 | 15,517 |
| RAM Python đỉnh theo hệ điều hành (MiB) | 1.777,2 | 1.766,5 |

[ĐO] Tách từ bằng Java thường trực giảm phần thời gian khởi tạo JVM trong
mỗi yêu cầu đơn. Lần đo này không cho thấy cải thiện throughput batch hoặc
thời gian khởi động. Java có đỉnh working set riêng 206,0 MiB; đỉnh tổng
Python+Java lấy mẫu đồng thời mỗi 50 ms là 1.898,8 MiB. Đỉnh lấy mẫu có thể
bỏ lỡ biến động ngắn và không đồng nhất với đỉnh Python do hệ điều hành
ghi nhận. Phép đo tại máy này không đại diện tải nhiều người dùng hoặc
độ trễ HTTP/DB của cả ứng dụng.

[ĐO] Bổ sung theo yêu cầu “t muốn tích hợp vào và chạy thật”: v2 đã được
kích hoạt trên DB cục bộ `glowme_complete_demo_20261102` mà Web đang dùng.
381/381 đánh giá có nội dung COMPLETED, không còn missing/failed; chạy lại
backfill xếp thêm 0. API Owner của Mái Hiên · Thủ Đức trả HTTP 200 với
24/24 đã phân tích, 21 đánh giá có lời khen và 7 có phàn nàn. Hai nhóm này
có thể giao nhau. Chi nhánh Xuân Hòa có 49/49 đánh giá có nội dung đã phân
tích. API build hiện hành đã khớp service v2. Nguồn:
[biên nhận kích hoạt](demo_activation.json).

[ĐO] Đã lưu before.custom và after.custom trong
`api/.local/absa-v2-activation-20261104-233649/`; mã băm/dung lượng và kiểm
tra đọc catalog có trong biên nhận. 391 đánh giá gốc và 381 kết quả E1 giữ
nguyên fingerprint. Lần xác minh API đầu dùng sai tên email trong script
kiểm tra; đã sửa theo tài khoản Mái Hiên trong DB rồi kiểm tra lại đạt,
không chạy lại huấn luyện hoặc sửa dữ liệu đánh giá. Log xác minh đầu được
giữ trong thư mục riêng. Build E1 trước khởi động được giữ ở
`api/.local/project-start-20261104-233234/previous-dist`; checkpoint E1 còn
nguyên. Quay lại bằng cách dừng API/ML v2, dùng đồng bộ build E1 và service
E1 rồi khởi động lại. Kết quả của cả hai phiên bản vẫn ở store.

[THẤT BẠI] Bảy lỗi Web ngoài ML vẫn còn theo phạm vi đã ghi. Việc chạy ML
trên DB ứng dụng không thay thế nghiệm thu toàn bộ I2 hoặc đánh giá chất
lượng trên dữ liệu khách hàng thật.

## 8. Dọn dẹp và khôi phục

[ĐO] Manifest dự kiến gồm 113 mục, 11.381.563.429 byte;
[kiểm kê có mã băm](cleanup_inventory.json). [CHƯA CHẠY] Chưa di chuyển
mục nào; dung lượng đã loại khỏi repo bằng 0. Chưa tạo hoặc sử dụng thư
mục cách ly. Dữ liệu mới, dữ liệu gốc, các checkpoint cũ đều được giữ.

[ĐO] Manifest ghi đích archive/quarantine và cách khôi phục từng mục.
Chuyển sang thư mục cách ly trên cùng ổ C không giải phóng dung lượng ổ
đĩa. Chỉ thực hiện khi điều kiện kiểm thử cho phép và đã kiểm tra các tham chiếu.
Theo yêu cầu, sau di chuyển toàn bộ I2 phải vẫn đạt; hiện còn 7 lỗi ngoài
ML nên giữ các tệp cũ tại chỗ, tránh cách ly rồi phải khôi phục.

## 9. Hạn chế

[CHƯA CÓ DỮ LIỆU] Mô hình chưa đánh giá trên dữ liệu thật. Dữ liệu tổng hợp
và Test đã sử dụng trước giới hạn khả năng suy rộng. Xác suất chưa được
hiệu chỉnh; không biểu diễn trạng thái vừa khen vừa chê cùng khía cạnh.
[THẤT BẠI] Toàn bộ I2 chưa đạt dù các luồng ML đã qua trên DB bản sao.
[CHƯA CHẠY] Chưa kiểm chứng vận hành nhiều người dùng; không coi đây là
bản production. [ĐO] Đã kích hoạt trên DB cục bộ ứng dụng theo mục 7.

## 10. Phụ lục: tái lập và tệp thay đổi

[ĐO] Lệnh, cấu hình và thứ tự cổng tại [README ML](../../ml/README.md).
Các lần huấn luyện hoàn tất bị chặn ghi đè. Dấu đánh giá Test không được
xóa để chạy lại. Lưu toàn bộ checkpoint, log, metrics, dự đoán, bootstrap
và thẻ dữ liệu dưới `runs/TECH-ML-REBUILD-20261104/`.

[ĐO] Kiểm thử ML từng phát hiện stdout khởi tạo VnCoreNLP làm nhiễu giao
thức dòng; đã chuyển log thư viện sang stderr. Fixture pytest mode 0700
bị sandbox Windows từ chối; dùng thư mục fixture có ACL kế thừa, giữ nguyên
assertion, sau sửa 13/13 qua. Sandbox cũng chặn tiến trình con Node/pg_dump;
chạy lại với quyền thực thi phù hợp mới thu được kết quả Web/clone nêu trên.
Không có yêu cầu nào bị automatic approval review từ chối.

[ĐO] Tệp thuộc nhiệm vụ: `training_results/ml/**`, `runs/TECH-ML-REBUILD-20261104/**`,
`release/phobert-beauty-v2/**`, `service/**`, `reports/rebuild/**`;
API contract/client, kiểm thử ABSA, launcher, status, check-build và ba công cụ
kiểm tra dataset; Web `reviewAbsa.js`, kiểm thử ABSA và
`api/tests/web/review-list.test.cjs`; TASK_BOARD/EXECUTION_LEDGER/TRACEABILITY.
Tệp hỗ trợ DB bản sao và build nằm trong `api/.local/absa-v2-e2e-20261104/`.
Working tree có nhiều thay đổi khác từ trước; không gom stage chúng.

[ĐO] Schema SHA-256 giữ nguyên
`7fa7375b1d7f3760840029de193ac8f242717562a21f373bc2db68fb4fdb6eaa`.
Không sửa mobile, migration, khóa luận DOCX, temp hoặc dữ liệu dataset.
QUYEN_COMMIT chưa được chọn; chưa commit/push/PR.

[ĐO] Người dùng đã yêu cầu tiếp tục tập trung vào ML. Các cổng I3/I4 và
kiểm tra riêng của tích hợp đã hoàn tất theo chỉ dẫn đó. [CHƯA CHẠY] Cách
ly và commit còn để lại theo các điều kiện nêu trên; kích hoạt DB cục bộ
đã thực hiện theo yêu cầu tiếp theo của người dùng.

[ĐO] Lệnh kiểm tra bản build riêng và đo hiệu năng (từ gốc repo):

```powershell
node api/tools/absa/check-build.cjs api/.local/absa-v2-e2e-20261104/api-dist
& training_results/.venv/Scripts/python.exe -B -m training_results.service.benchmark_cpu
```

[ĐO] Lệnh API build và tham số runner có trong biên nhận build/log. E2E dùng
cấu hình bí mật trong thư mục `.local`; không đưa token/mật khẩu vào báo
cáo. Tệp `e2e.cjs` từ chối ghi đè biên nhận đã có; chỉ tái lập trên DB bản
sao được chuẩn bị riêng. Không dùng các lệnh huấn luyện để chạy lại nhiệm
vụ đã hoàn tất hoặc xóa dấu đánh giá Test.
