# Huấn luyện ABSA cho miền làm đẹp

Mã độc lập cho nhiệm vụ `TECH-ML-REBUILD-20261104`. Một encoder PhoBERT-base
dùng chung cho bốn khía cạnh; E0 TF-IDF + Logistic Regression là đối chứng.
Không huấn luyện trung gian trên miền khách sạn hoặc nhà hàng.

## Dữ liệu và điều kiện chạy

Chỉ đọc `../dataset/nguon/vlsp2018_mo_rong.csv`, lọc `linh_vuc=lam_dep`,
giữ nguyên `tap`. Mã nhãn 0/1/2/3 tương ứng NOT_MENTIONED/POS/NEG/NEU.
Thứ tự: SERVICE_QUALITY, STAFF_ATTITUDE, WAIT_TIME, PRICE. Đây là dữ liệu
tổng hợp của phần mở rộng, chưa đánh giá trên dữ liệu thật.

Các module không import mã cũ trong `code/` hoặc `inference_readiness/`.
`metrics.py` được port nguyên văn; mã băm được ghi cùng kết quả cổng M2.
`tools/VnCoreNLP` và `tools/segmenter` chỉ được đọc. Java thường trực được
biên dịch từ `src/java/SegmentStream.java` vào `.runtime/`.

PhoBERT được nạp bằng `local_files_only=True` từ revision
`01daacda68afe13d83023d16ec647239e344a1e6` trong `.hf_cache/`.
Không có cơ chế tự tải mô hình. Dùng venv hiện có, phiên bản thư viện ghi tại
`requirements.lock.txt` (ảnh chụp môi trường, không cài lại tự động).

## Lệnh từ thư mục api/ml (PowerShell)

```powershell
$mlPython = '.venv/Scripts/python.exe'
& $mlPython -m training_results.ml.src.data
& $mlPython -m training_results.ml.src.verify
& $mlPython -m pytest training_results/ml/tests -q -p no:cacheprovider
# Chỉ khi đã ghi nhận cổng M đạt:
& $mlPython -m training_results.ml.src.baseline_tfidf
& $mlPython -m training_results.ml.src.train_phobert --seed 42
& $mlPython -m training_results.ml.src.train_phobert --seed 43
& $mlPython -m training_results.ml.src.train_phobert --seed 44
& $mlPython -m training_results.ml.src.evaluate lock
& $mlPython -m training_results.ml.src.evaluate test
```

Thư mục hoàn tất không được huấn luyện đè. Muốn tái lập một nhiệm vụ mới,
phải cấp TASK_ID và thư mục đầu ra riêng trước khi chạy; bảo toàn bằng chứng
đã có. Không xóa dấu đánh giá Test để chạy lại.

## Quy tắc thực nghiệm

E0 xét đủ 120 cấu hình; bộ từ vựng và IDF chỉ fit trên Train. Chọn Macro F1
end-to-end trên Dev; nếu bằng nhau, xét Micro F1, sau đó giữ cấu hình xuất
hiện trước trong lưới đã chốt.

E1 huấn luyện và theo dõi Dev bằng bf16 trên GPU. Giữ epoch có Dev Macro F1
cao nhất cho từng seed. Chọn seed cuối trên Dev; nếu bằng nhau, giữ seed
đăng ký trước. `selection_lock.json` ghi cấu hình và SHA trước đánh giá Test.
Đánh giá Test cuối bằng CPU fp32 đã được quy định trong cấu hình trước khi
huấn luyện, phù hợp đường suy luận khi đóng gói. Kiểm tra I1 là đối chiếu
kỹ thuật sau nạp checkpoint, không dùng để điều chỉnh mô hình.

Tập Test đã được sử dụng trong thực nghiệm cũ của nhóm. Quy trình này không
biến nó thành một tập đánh giá hoàn toàn mới. Không cập nhật cấu hình sau
khi xem Test. Khoảng tin cậy bootstrap dùng chung mẫu hàng cho E0 và ba
seed; điểm E1 trong mỗi mẫu là trung bình F1 của ba seed, không bỏ phiếu nhãn.

## Bằng chứng

`../runs/TECH-ML-REBUILD-20261104/`: data card, tương đương, kiểm thử, lưới
E0, log epoch, checkpoint, metrics và dự đoán.
`../reports/rebuild/`: kế hoạch, báo cáo, số liệu khóa luận và manifest cách ly.

Xác suất softmax chưa hiệu chỉnh; bốn nhãn chưa biểu diễn được trường hợp
vừa khen vừa chê cùng một khía cạnh. Bộ kiểm tra do nhóm gán nhãn độc lập
chưa được cung cấp; không tự sinh bộ thay thế.
