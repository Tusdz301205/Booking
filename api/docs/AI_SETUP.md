# AI phân tích đánh giá — PhoBERT Beauty v2

Phần AI được lấy có chọn lọc từ `Update`, commit `3ea9b2920663bfcfb7ce1ca917527db8be866e53`. Backend hiện tại tiếp tục làm nền; seed, ví SePay, thông báo, media/cache và yêu cầu xóa tài khoản giữ cách tích hợp đang dùng.

## Luồng xử lý

1. Khách gửi đánh giá cho lịch đã hoàn tất. API lưu review theo quyền và transaction hiện có.
2. Sau commit, review có bình luận được enqueue vào `glowme_ml.review_absa_analyses`, duy nhất theo review + model + checkpoint. Review chỉ có sao không cần AI.
3. `AbsaWorker` lấy job bằng `SKIP LOCKED`, gọi dịch vụ Python nội bộ có token và lưu nhãn/xác suất. Retry có backoff; attempt cũ không ghi đè attempt mới.
4. Chủ cơ sở gọi API thống kê/danh sách của chi nhánh mình. Kết quả model cũ vẫn được giữ trong DB, nhưng không trộn với model đang dùng.

AI phân tích bốn khía cạnh: `SERVICE_QUALITY`, `STAFF_ATTITUDE`, `WAIT_TIME`, `PRICE`; mỗi khía cạnh có nhãn `NOT_MENTIONED`, `POS`, `NEG`, `NEU`. Đây là dự đoán AI, không phải nhãn được con người xác nhận; xác suất chưa được hiệu chỉnh. Model card đi kèm ghi rõ đánh giá mô hình hiện dựa trên dữ liệu tổng hợp.

## Cài đặt lần đầu trên Windows

Cần Node theo `package.json`, Python 3.13, Java/Javac và Git LFS. Chạy từ thư mục backend:

```powershell
npm run ai:install
npm run build
npm run ai:check-build
```

Lệnh cài tạo `ml/.venv` riêng, cài bản CPU của PyTorch và dependency từ `ml/requirements.txt`, tải checkpoint 537.745.752 byte từ Git LFS và kiểm tra SHA-256. Không cài dependency Python vào môi trường toàn máy. Không cần huấn luyện lại hoặc tải PhoBERT từ Hugging Face khi chạy: tokenizer, cấu hình, trọng số và VnCoreNLP đã đóng gói local.

Checkpoint bắt buộc: `6146252c727eb76b966621f3496c422ba2590f782923386e300cf4dbb2f6b7cc`. Dùng Git LFS khi đưa model lên Git; không commit môi trường `.venv`, cache, token hoặc `.env`.

## Cấu hình `.env`

```dotenv
ABSA_SERVICE_URL=http://127.0.0.1:8765
ABSA_SERVICE_HOST=127.0.0.1
ABSA_SERVICE_PORT=8765
ABSA_SERVICE_TOKEN=DIEN_TOKEN_NGAU_NHIEN_IT_NHAT_24_KY_TU
ABSA_WORKER_ENABLED=true
ABSA_BATCH_SIZE=4
ABSA_REQUEST_TIMEOUT_MS=60000
ABSA_LEASE_MS=180000
```

Token thật đã được tạo riêng trong `.env` local trong lần tích hợp; không dùng chuỗi minh họa phía trên. API và Python dùng cùng token. Python chỉ lắng nghe loopback, không mở cổng 8765 bằng ngrok. Lệnh `ai:start` lấy token từ môi trường, không đưa token vào tham số dòng lệnh.

Batch 4 là mặc định cấu hình local để chạy CPU khi demo; worker mặc định polling 5 giây. Thời gian lease phải lớn hơn timeout HTTP. Tắt `ABSA_WORKER_ENABLED` sẽ dừng việc phân tích tự động sau khi khởi động lại API, nhưng API đọc kết quả đã lưu vẫn dùng được.

## Chạy mỗi lần demo

Cách gộp backend và AI trong **một terminal**, chạy từ thư mục backend:

```powershell
npm run start:dev:ai
```

Dừng terminal backend cũ trước để tránh trùng cổng. Lệnh gộp nạp `.env`, khởi động Python, chờ health đúng model/checkpoint (tối đa 180 giây), rồi chạy backend ở chế độ watch. Nhấn `Ctrl+C` để dừng các tiến trình do lệnh này khởi động. Nếu dịch vụ AI hoặc tiến trình watch backend dừng bất thường, tiến trình còn lại cũng được dừng. Lỗi biên dịch trong chế độ watch vẫn được hiển thị để sửa như khi chạy backend riêng. Không cần kích hoạt `.venv` thủ công hoặc chạy lại `install.ps1` mỗi lần.

Nếu AI tương thích đã chạy từ một terminal khác, lệnh dùng lại và không dừng dịch vụ đó khi thoát. Nếu cổng AI đang bận nhưng health không hợp lệ, lệnh báo lỗi thay vì khởi động thêm model. Không tự migrate, seed hoặc backfill. Đây là lệnh phát triển local; web vẫn chạy `npm run dev` trong thư mục web như trước.

Vẫn có thể chạy riêng từng dịch vụ theo cách dưới đây.

Terminal thứ nhất, giữ mở:

```powershell
npm run ai:start
```

Chờ dòng `AI service ready ...`. Terminal thứ hai:

```powershell
npm run ai:check
npm run start:dev
```

Nếu backend đang chạy, khởi động lại để nhận module và `.env` mới. `ai:check` chỉ đọc DB và health của dịch vụ; cần thấy `Store: installed`, service `ready`, model/checkpoint khớp và worker setting `true`. Worker thực sự bắt đầu từ bootstrap của API; health Python sẵn sàng riêng chưa chứng minh API worker đang chạy.

Lần đầu trên DB mới, áp dụng migrations theo quy trình dự án bằng `npx prisma migrate deploy`. Migration `20261106000000_review_absa_snapshot` đã tạo bảng AI. Không reset/seed database hiện tại và không cần chạy lại `tools/absa/setup-store.cjs` nếu bảng đã có. Bảng này được quản lý bằng SQL migration; không cần sửa `schema.prisma` để worker đọc/ghi.

## API cho chủ cơ sở

Cần Bearer access token của chủ cơ sở có phiên còn hiệu lực và role trên đúng business:

```text
GET /api/v1/reviews/manage/absa/summary?branchId=<uuid>
GET /api/v1/reviews/manage/absa/reviews?branchId=<uuid>&page=1&limit=10
```

Hai endpoint nhận thêm `from`, `to` (ngày Việt Nam `YYYY-MM-DD`, `to` bao gồm cả ngày), `rating` 1–5, `visibility` PUBLIC/PRIVATE. Danh sách có thêm `aspect`, `sentiment` POS/NEG/NEU và `status` ANALYZED/PROCESSING/FAILED/NOT_ANALYZED/NO_TEXT. Phân trang tối đa 50 dòng; truy cập chi nhánh khác bị từ chối. API chỉ đọc kết quả trong DB, không gọi mô hình trong request thống kê.

## Review cũ hoặc job lỗi

Kiểm tra trước, chưa ghi:

```powershell
npm run ai:backfill
npm run ai:backfill -- --branch <uuid>
```

Nếu cần enqueue đúng N review còn thiếu do dry run vừa báo:

```powershell
npm run ai:backfill -- --execute --expect N
```

Muốn thử lại job đã lỗi hết số lần retry:

```powershell
npm run ai:backfill -- --retry-failed
npm run ai:backfill -- --retry-failed --execute --expect N
```

Không tự động backfill, không ghi đè kết quả đã hoàn tất. Nếu AI không chạy hoặc sai token/model, review vẫn được lưu; job lỗi được retry tối đa 5 lần rồi chờ xử lý. `ai:check` hiển thị mã lỗi. Sau khi sửa dịch vụ, dùng dry run retry phía trên nếu đã hết số lần thử. Trường hợp enqueue lỗi ngay sau commit, review vẫn còn và có thể enqueue bù bằng backfill.

## Kiểm chứng lần tích hợp

Kết quả thực tế và giới hạn của lần ghép được ghi ở `AI_INTEGRATION_2026-11-07.md`. Test ghi dữ liệu chạy trên DB riêng có marker; không thực hiện backfill hoặc thay dữ liệu ứng dụng trong quá trình kiểm tra.
