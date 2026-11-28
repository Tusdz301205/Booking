# VLSP 2018 mở rộng cho GlowMe

Bộ dữ liệu của dự án dùng VLSP 2018 làm nền và bổ sung miền dịch vụ làm đẹp Beauty Services. Bản mở rộng gồm ba miền khách sạn, nhà hàng và làm đẹp, với tổng cộng 14.696 đánh giá sau khi lọc mẫu Train chồng lấn Dev/Test.

Tệp chính là [vlsp2018_mo_rong.csv](vlsp2018_mo_rong.csv). CSV có năm cột.

| Cột | Nội dung |
|---|---|
| id | Mã đánh giá để đối chiếu với thông tin nguồn |
| linh_vuc | khach_san, nha_hang hoặc lam_dep |
| tap | train, dev hoặc test |
| Review | Nội dung bình luận |
| nhan | Đối tượng JSON gồm các cặp tên khía cạnh và mã cảm xúc |

Ví dụ ở miền làm đẹp, một ô nhan có thể chứa {"SERVICE_QUALITY":1,"STAFF_ATTITUDE":0,"WAIT_TIME":2,"PRICE":0}. Các mã 0, 1, 2, 3 lần lượt biểu thị không nhắc tới, tích cực, tiêu cực và trung lập. Để đọc bằng Python, dùng json.loads cho giá trị ở cột nhan.

Mỗi miền giữ bộ nhãn tương ứng với dữ liệu nguồn. Miền khách sạn có 34 khía cạnh, nhà hàng có 12 và làm đẹp có 4. Việc gộp giữ nguyên ý nghĩa nhãn của từng miền.

    dataset/
    ├── vlsp2018_mo_rong.csv
    ├── README.md
    ├── nguon/
    │   ├── vlsp2018_khach_san/
    │   ├── vlsp2018_nha_hang/
    │   └── vlsp2018_lam_dep/
    └── ho_tro/
        ├── vlsp2018_mo_rong.jsonl
        ├── metadata/
        ├── scripts/
        ├── reports/
        └── original_reference/

Thư mục nguon lưu các tệp đầu vào theo miền. Trong bản mở rộng của GlowMe, Beauty Services là miền làm đẹp do nhóm xây dựng. Miền này và các bình luận bổ sung cho khách sạn, nhà hàng có nguồn gốc tổng hợp. Chi tiết nguồn, đường dẫn tệp, vị trí bản ghi, cách tạo và tình trạng kiểm duyệt được lưu trong JSONL, đối chiếu bằng id.

| Miền | Train | Dev | Test | Tổng |
|---|---:|---:|---:|---:|
| Khách sạn | 3.715 | 2.000 | 600 | 6.315 |
| Nhà hàng | 3.369 | 1.290 | 500 | 5.159 |
| Làm đẹp – Beauty Services | 2.462 | 385 | 375 | 3.222 |
| Tổng | 9.546 | 3.675 | 1.475 | 14.696 |

Nguồn đầu vào gồm 10.351 đánh giá VLSP chính thức, 1.194 bình luận bổ sung cho hai miền VLSP và 3.222 bình luận Beauty Services. Sau khi gộp, 71 mẫu Train trùng hoặc gần trùng Dev/Test được loại và lưu riêng để truy vết. Kiểm tra cũng ghi nhận 12 mẫu Test khách sạn gần trùng Dev theo tiêu chí Jaccard bigram từ 0,60 hoặc độ chứa từ 0,90 khi câu ngắn hơn có ít nhất 6 bigram. Chi tiết và SHA-256 nằm trong [metadata](ho_tro/metadata/vlsp2018_mo_rong.json).

Ngày 04/11/2026, người dùng xác nhận đã được toàn quyền sử dụng VLSP 2018 và yêu cầu tổ chức Beauty Services như một phần của bản mở rộng. Xác nhận này được ghi trong metadata dự án.

Tạo lại bộ dữ liệu từ thư mục GlowMe bằng lệnh sau.

    api/ml/.venv/Scripts/python.exe -I api/ml/training_results/dataset/ho_tro/scripts/gop_du_lieu.py

Kiểm tra việc đọc các cấu hình huấn luyện bằng lệnh sau.

    api/ml/.venv/Scripts/python.exe -I api/ml/training_results/dataset/ho_tro/scripts/check_loading.py --root api/ml/training_results/dataset --vlsp api/ml/training_results/dataset/ho_tro/original_reference/absa-vlsp-2018-main.zip

Các kết quả F1 đã ghi nhận thuộc những thí nghiệm trước khi gộp. Bộ dữ liệu mở rộng này chưa được dùng để huấn luyện hoặc đánh giá mô hình.

