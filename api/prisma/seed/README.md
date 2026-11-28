# Seed dữ liệu demo GlowMe

Seed này chuyển từ `glowme.sql` trong bộ bàn giao ngày 05/11/2026, giữ UUID, password hash, thời gian, giá tiền, trạng thái lịch sử và khóa media gốc.

Schema mới bổ sung `ServiceCategory.coverMediaId`. Với SQL cũ chưa có cột này, converter khởi tạo ảnh đại diện từ ảnh PROMOTIONAL công khai của dịch vụ thuộc chính danh mục, đúng salon/chi nhánh đang công khai. Không thêm bản ghi, không đổi dữ liệu lịch sử và không công khai ảnh riêng tư. Migration dùng cùng thứ tự chọn (sortOrder, serviceId, imageId); chủ salon có thể thay hoặc gỡ ảnh sau đó. SQL mới đã có cột này sẽ giữ nguyên lựa chọn, kể cả `null`.

- 73 bảng ứng dụng + 1 bảng AI = **74 bảng / 37.919 bản ghi**; hai bảng danh sách chờ mới chưa có dữ liệu trong snapshot.
- Không nhập 26 dòng `_prisma_migrations`; Prisma tạo lịch sử migration của database mới.
- Profile hiện tại là `full-snapshot`: giữ toàn bộ dữ liệu nguồn, gồm session, audit log và ví LIVE_LAB. Chưa lọc thành profile demo rút gọn và chưa dịch ngày booking.
- Không cần SQL gốc khi chạy seed. SQL chỉ cần khi chủ động tạo lại fixture.

## Cấu trúc

```text
prisma/
  schema.prisma
  migrations/
    20261106000000_review_absa_snapshot/ # cấu trúc AI, CHECK, FK, index từ SQL
  seed.ts                              # --check / seed / --verify
  seed/
    data/                              # JSON theo bảng, field theo tên Prisma
    manifest.json                      # checksum, số dòng, FK và UNIQUE
    schema.ts                          # đọc scalar mapping từ schema hiện tại
    converters.ts                      # COPY, DateTime, Decimal, BigInt, JSON
    convert.ts                         # chuyển SQL sang JSON, không chạy SQL
    fixture.ts                         # kiểm tra dữ liệu đầu vào
    bootstrap.ts                       # nhận diện danh mục do migration khởi tạo
    load.ts                            # nạp theo lô trong transaction
    verify.ts                          # đối chiếu toàn bộ nội dung và ràng buộc
```

Bảng `glowme_ml.review_absa_analyses` tiếp tục do SQL quản lý, có migration riêng. Seed nạp bằng tham số SQL qua Prisma transaction; 73 bảng ứng dụng dùng Prisma Client `createMany`. Dịch vụ Python và worker phân tích đánh giá được cấu hình riêng theo [hướng dẫn AI](../../docs/AI_SETUP.md), không tự khởi động khi seed.

## Tạo database và nạp dữ liệu

Dùng Node.js theo `package.json`, PostgreSQL có `btree_gist`. Dùng tài khoản phát triển có quyền `SET session_replication_role` (ví dụ superuser PostgreSQL local).

Tạo database **mới**, tên bắt đầu bằng `glowme_seed_` hoặc `mvp48_seed_`. Bạn cũng có thể giữ tên `glowbook_db` khi kết nối local (`localhost`, `127.0.0.1` hoặc `::1`). Trường hợp này vẫn cần đủ hai cờ xác nhận, không chạy trong production và không ghi đè dữ liệu đang có. Ví dụ PowerShell, đổi user/port/mật khẩu cho máy của bạn:

```powershell
createdb -h 127.0.0.1 -p 5432 -U postgres glowme_seed_demo

$env:DATABASE_URL = 'postgresql://postgres:YOUR_PASSWORD@127.0.0.1:5432/glowme_seed_demo'
$env:SEED_ALLOW_DEVELOPMENT = 'yes'
$env:SEED_RESTORE_HISTORY = 'yes'

npx prisma generate
npx prisma migrate deploy
npm run seed:check
npm run seed
npm run seed:verify

# Bỏ opt-in sau khi hoàn tất; không giữ quyền restore trong shell chạy ứng dụng.
Remove-Item Env:SEED_ALLOW_DEVELOPMENT, Env:SEED_RESTORE_HISTORY
```

Nếu mật khẩu có ký tự đặc biệt, mã hóa URL phần mật khẩu. Các lệnh `prisma` đọc `.env` qua `prisma.config.ts`; biến môi trường đang đặt có ưu tiên cao hơn. Khi chạy API, đặt `DATABASE_URL` của API về database vừa seed.

Đây là snapshot lịch sử đầy đủ, có password hash, session và audit log từ nguồn; không coi là dữ liệu demo đã được ẩn danh. Kiểm tra quyền chia sẻ trước khi bàn giao. Mật khẩu không được seed tạo lại: chỉ dùng tài khoản/mật khẩu đã xác nhận cho bộ dữ liệu này, không lấy thông tin đăng nhập từ snapshot tháng 10 trong báo cáo cũ.

`seed:check` chỉ đọc file, không kết nối database. `seed:verify` chỉ đọc database; chạy trong transaction có snapshot nhất quán. Cả seed và verify đều từ chối `NODE_ENV=production` và tên database ngoài danh sách trên. Loader kiểm tra lại tên database và địa chỉ máy chủ thực tế bên trong transaction trước khi ghi.

Migration tự tạo 1 tỉnh và 168 phường với một số UUID ngẫu nhiên. Loader chỉ thay danh mục này khi **mọi bảng khác đều rỗng** và code, tên, quan hệ, timestamp của toàn bộ danh mục khớp trạng thái migration khởi tạo. Thao tác thay danh mục và nạp snapshot nằm trong cùng transaction. Nếu database có dữ liệu khác, loader chỉ chấp nhận trường hợp toàn bộ nội dung đã khớp snapshot; nếu không khớp thì dừng, không merge hoặc ghi đè.

## Vòng tham chiếu và dữ liệu lịch sử

Nguồn có vòng user → avatar → uploader và nhiều guard bảo vệ booking, review, ledger lịch sử. Loader dùng `SET LOCAL session_replication_role=replica` **chỉ trong transaction restore trên database dành riêng**, sau đó trả về `origin`. Không sửa hay xóa định nghĩa trigger; không tự nâng quyền PostgreSQL.

CHECK, UNIQUE và exclusion constraint vẫn hoạt động trong lúc nạp. Vì FK trigger tạm bị bỏ qua, loader kiểm tra lại mọi FK từ catalog PostgreSQL, so sánh fingerprint nội dung từng bảng với fixture, tổng tiền booking, chi nhánh dịch vụ/nhân viên, review và snapshot số dư ví trước khi commit. Lỗi ở bất kỳ bước nào sẽ rollback toàn bộ, kể cả danh mục địa chỉ ban đầu.

Chạy lại ngay sau seed thành công trả `inserted: 0` nếu nội dung khớp hoàn toàn. Nếu ứng dụng đã thêm/sửa dữ liệu, seed dừng để giữ dữ liệu đó; muốn dựng lại snapshot thì tạo database mới.

## Ảnh và file trên Cloudflare R2

Theo vị trí bucket đã cung cấp, cấu hình private của API cần:

```dotenv
R2_ACCOUNT_ID=YOUR_ACCOUNT_ID
R2_ENDPOINT=https://YOUR_ACCOUNT_ID.r2.cloudflarestorage.com
R2_ACCESS_KEY_ID=YOUR_ACCESS_KEY_ID
R2_SECRET_ACCESS_KEY=YOUR_SECRET_ACCESS_KEY
R2_BUCKET_NAME=salon-booking
R2_KEY_PREFIX=glowme/demo-media-v1
```

Giữ nguyên 420 media và 3 attachment chat trong fixture. Backend `src/media/media-storage.ts` ánh xạ, ví dụ:

```text
DB: <uuid>.bin + image/png
R2: glowme/demo-media-v1/images/<uuid>.png

DB: <uuid>.bin + application/pdf
R2: glowme/demo-media-v1/pdf/<uuid>.pdf
```

Backend cũng thử khóa `.bin` cũ khi khóa có phần mở rộng không tồn tại. Bucket có thể giữ Public Access Disabled: API đọc bằng credential S3/R2. Không thay khóa DB thành URL dashboard và không upload lại file khi seed.

Seed kiểm tra metadata, không truy cập R2. Ảnh chụp xác nhận bucket/prefix; chưa xác nhận từng object tồn tại hay bytes/hash khớp. Cần cấu hình credential và thử tải media qua API để kiểm chứng phần này.

## Tạo lại fixture khi nguồn SQL thay đổi

```powershell
npm run seed:convert -- 'D:\path\to\glowme.sql'
npm run seed:check
```

Converter từ chối bảng/cột lạ, thiếu bảng, sai kiểu, trùng khóa và FK không có đích. Các JSON dùng tên field Prisma; Decimal/BigInt lưu dạng chuỗi để giữ chính xác. DateTime lưu ISO UTC. Các trường JSON lưu **chuỗi JSON**, còn SQL NULL lưu `null`, để phân biệt SQL NULL và JSON literal null. Không sửa JSON riêng lẻ rồi bỏ qua việc cập nhật manifest.

Checksum schema và fixture dùng UTF-8, chuẩn hóa CRLF thành LF; checksum SQL nguồn là checksum bytes gốc. Nếu schema đổi, cần xem lại converter và tạo lại fixture từ bộ SQL tương thích. Converter không tự sinh migration AI từ nguồn mới: xem lại DDL khi cấu trúc AI thay đổi.

## Kiểm tra mã và regression

```powershell
npm run seed:typecheck
npm run seed:test
```

Các test PostgreSQL chỉ chạy khi cung cấp `SEED_TEST_URL` và `SEED_TEST_ROLLBACK_URL`, trỏ tới **hai database phát triển riêng** đã chạy migrations và chưa có dữ liệu ứng dụng:

```powershell
$env:SEED_TEST_URL = 'postgresql://postgres:YOUR_PASSWORD@127.0.0.1:5432/glowme_seed_test'
$env:SEED_TEST_ROLLBACK_URL = 'postgresql://postgres:YOUR_PASSWORD@127.0.0.1:5432/glowme_seed_test_rollback'
npm run seed:test
```

Test full restore cần database mới mỗi lần chạy. Test rollback kiểm tra dữ liệu trước/sau không đổi khi một FK bị cố ý làm sai.
