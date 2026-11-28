# Tải ảnh công khai

Ảnh gốc và metadata SHA-256 trong database được giữ nguyên. Không cần migration hoặc seed lại để bật tối ưu ảnh.

## Luồng đọc

Web/mobile dùng GET `/api/v1/media/public/:id/thumbnail?width=320|640|960`. Web dùng srcSet theo kích thước hiển thị; ảnh gốc vẫn có tại URL public cũ để xem đầy đủ. Ảnh giới thiệu và gallery công khai trên mobile dùng bản 640 px. Ảnh nhỏ trong đánh giá dùng bản thu nhỏ, còn xem ảnh đánh giá đầy đủ vẫn dùng bản gốc. Các tệp riêng tư tiếp tục dùng endpoint có xác thực.

API kiểm tra quyền bằng transaction ngắn, trả kết nối về pool rồi mới đọc R2 hoặc tạo WebP. Sau thao tác I/O, API kiểm tra lại quyền công khai trước khi trả nội dung. Ảnh bị gỡ/chuyển riêng tư, salon ẩn, đồng ý công khai RESULT hết hiệu lực đều bị từ chối ngay cả khi đã có cache.

Sharp 0.35.5 tạo WebP chất lượng 78, tự xoay theo hướng ảnh, bỏ metadata ảnh, giữ tỉ lệ, không phóng to, tối đa rộng 960 px/cao 1440 px. Giới hạn đầu vào 24 triệu pixel. Có tối đa hai tác vụ tạo ảnh chạy cùng lúc, các request cùng ảnh/kích thước dùng chung kết quả.

## Cache

- Bộ nhớ: LRU tối đa 128 MiB cho nội dung ảnh đã xác minh, TTL 5 phút; không cache quyền truy cập. Request lỗi không được cache.
- Disk: chỉ các bản WebP thu nhỏ, mặc định `.local/media-image-cache`; tùy chọn `MEDIA_IMAGE_CACHE_DIR` phải trỏ vào thư mục riêng, ngoài mọi static/web root. Nếu chạy container, mount volume cho thư mục này để giữ ảnh qua các lần tạo lại container.
- Tên cache chứa hash của nguồn, MIME, kích thước và phiên bản xử lý. JSON đi kèm ghi hash nguồn/hash bản nhỏ và kích thước bytes; khi đọc lại từ disk phải khớp hash/size. Cache hỏng hoặc mất được tạo lại; disk đầy/không ghi được vẫn cho phép trả ảnh đã tạo.
- Thu dọn chỉ các file cache do API đặt tên: mục tiêu 512 MiB và 7 ngày, kiểm tra định kỳ tối đa mỗi phút hoặc sau 16 MiB ghi mới; trong lúc có request ghi đồng thời có thể vượt ngưỡng tạm thời. Thư mục cache không được công khai trực tiếp qua Nginx/static/CDN.

GET public gốc/thumbnail có ETag và `Cache-Control: private, no-cache, max-age=0, must-revalidate`. Browser được giữ bytes nhưng phải hỏi lại API trước khi dùng. API chỉ trả 304 khi đã kiểm tra quyền hiện tại. Không trả 304 chỉ dựa trên việc có file cache. Tài liệu và nội dung riêng tư giữ `no-store`, không có ETag.

## API danh sách

Danh sách dịch vụ công khai trả `imageUrl`, thông tin chi nhánh/doanh nghiệp/danh mục ngay trong cùng snapshot. Danh sách chi nhánh công khai trả `coverUrl`. Chỉ chọn ảnh PROMOTIONAL đang PUBLIC, chưa xóa; RESULT và tài liệu riêng tư không dùng làm ảnh quảng bá. Web dùng các trường này thay cho request gallery trên từng thẻ; tên salon của danh mục cũng có sẵn trong API danh mục. Frontend vẫn hỗ trợ response cũ khi backend chưa có các trường bổ sung.

## Chuẩn bị cache

Sau khi build, chạy thủ công khi muốn tạo trước ảnh cho dữ liệu hiện có:

```powershell
npm run build
npm run media:warm
# Hoặc xử lý giới hạn số media đầu tiên:
npm run media:warm -- --limit 100
```

Job chỉ đọc database/R2 và tạo cache local, không khởi động app/worker, không gửi email, không sửa file gốc hay database. Media có visibility PUBLIC nhưng không còn liên kết đủ điều kiện công khai được bỏ qua. Các ảnh mới chưa có cache sẽ được tạo khi request đầu tiên tới; những lần sau dùng cache. Không tự chạy job ở thời điểm khởi động API.

## Kiểm chứng với dữ liệu hiện tại

Đã kiểm tra 374 metadata ảnh PUBLIC: tạo đủ ba kích thước cho 363 ảnh được phép phân phối; 11 ảnh thiếu điều kiện công khai được bỏ qua, không có lỗi xử lý. Tổng nguồn của 363 ảnh là 496.897.903 bytes, bản 640 px là 10.829.436 bytes (giảm 97,82% dung lượng; không phải số đo thời gian tải trang).

Riêng 26 ảnh đại diện danh mục: 30.295.376 → 657.276 bytes (640 px, giảm 97,83%). Kiểm tra bằng instance mới đọc 26 bản thu nhỏ từ disk, không gọi R2; trung vị thời gian xử lý ở server local khoảng 28 ms mỗi ảnh. Số đo này không gồm mạng/trình duyệt và sẽ phụ thuộc máy chạy.

Các kiểm thử bao gồm kích thước/định dạng ảnh, cache qua lần khởi tạo mới, cache hỏng, giới hạn/TTL, request đồng thời, ETag/304, thu hồi quyền và không giữ transaction khi chờ R2; cùng regression API danh sách, web và mobile. Không chạy emulator/Metro trong quá trình kiểm chứng.
