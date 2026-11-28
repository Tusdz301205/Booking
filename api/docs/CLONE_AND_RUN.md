# Cài và chạy GlowMe trên máy mới

Xem [hướng dẫn cho repository Booking](../../README.md) để cài trực tiếp theo bố cục `api/web/mobile`. Phần restore bên dưới cần snapshot được bàn giao riêng.

Hướng dẫn development cho bộ API/Web/Mobile hiện tại, dùng Node.js 24 LTS và PostgreSQL 16+; không bắt buộc Docker. Dùng source của cả ba repository thuộc cùng bản bàn giao.

## 1. Bố trí mã nguồn và dependencies

Bố cục sau được các công cụ kiểm thử tự nhận diện:

```text
GlowMe/
  Backend/beauty-booking-api/
  Web/beauty-booking-web/
  Mobile/beauty-booking-mobile/
```

Có thể dùng ba thư mục cạnh nhau tên `api/`, `web/`, `mobile/`. Nếu đặt khác, khai báo `GLOWME_API_ROOT`, `GLOWME_WEB_ROOT`, `GLOWME_MOBILE_ROOT` bằng đường dẫn tuyệt đối trong shell chạy test. Các biến này không phải cấu hình ứng dụng.

Chạy trong **từng** repository:

```powershell
npm ci
if (!(Test-Path .env)) { Copy-Item .env.example .env }
```

Không sao chép `node_modules/` từ máy khác. Các mẫu không chứa credential thật; không ghi đè `.env` đã cấu hình.

## 2. Cấu hình API

Trong `beauty-booking-api/.env`, điền:

- `DATABASE_URL`: PostgreSQL đang chạy, đúng database/user/password. Mật khẩu chứa ký tự đặc biệt cần URL-encode.
- Hai JWT secret ngẫu nhiên, khác nhau, ít nhất 32 byte mỗi secret. Tạo từng giá trị bằng lệnh bên dưới.
- `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_ENDPOINT`: tài khoản/bucket R2 private. Endpoint không chứa tên bucket ở cuối.
- Giữ `R2_KEY_PREFIX=glowme/demo-media-v1` khi dùng object của snapshot hiện tại. Nếu dùng bucket mới, phải có object tương ứng; seed không upload ảnh/PDF.

```powershell
node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))"
```

API mặc định `HOST=0.0.0.0`, `PORT=3000`. `WEB_ALLOWED_ORIGINS` chứa origin Web chính xác (scheme, host, port), mặc định `http://localhost:5173,http://127.0.0.1:5173`; không dùng wildcard.

## 3. Schema và dữ liệu trên database mới

Với database đã có dữ liệu: không làm bước tạo mới/restore này; kiểm tra migration, sao lưu và lập kế hoạch nâng cấp riêng.

Với **database mới, rỗng**, ví dụ giữ tên local `glowbook_db` như mẫu:

```powershell
# createdb cần có trong PATH; nếu không, dùng đường dẫn đầy đủ đến PostgreSQL/bin/createdb.exe.
createdb -h 127.0.0.1 -p 5432 -U postgres glowbook_db
```

Điền `DATABASE_URL` trỏ đúng database này trong `.env`, sau đó chạy tại API:

```powershell
npx prisma generate
npx prisma migrate deploy
npm run seed:check
```

Để nạp fixture hiện tại, đọc [Seed README](../prisma/seed/README.md) và chủ động bật hai opt-in trong shell:

```powershell
$env:SEED_ALLOW_DEVELOPMENT = 'yes'
$env:SEED_RESTORE_HISTORY = 'yes'
try {
  npm run seed
  if ($LASTEXITCODE -ne 0) { throw 'Seed failed; inspect the error before continuing.' }
  npm run seed:verify
  if ($LASTEXITCODE -ne 0) { throw 'Seed verification failed.' }
} finally {
  Remove-Item Env:SEED_ALLOW_DEVELOPMENT, Env:SEED_RESTORE_HISTORY -ErrorAction SilentlyContinue
}
```

Seed chỉ cho phép database development có tên được chấp nhận, gồm `glowbook_db` trên localhost hoặc `glowme_seed_...` / `mvp48_seed_...`. Restore cần PostgreSQL có `btree_gist` và quyền `SET session_replication_role`, ví dụ tài khoản development superuser local. Không dùng guard này để restore production.

Fixture hiện có **74 bảng / 37.919 bản ghi**, profile `full-snapshot` từ nguồn ngày 05/11/2026; seed giữ ID, thời gian, password hash và dữ liệu lịch sử. Seed không ghi đè database đã thay đổi. Không import SQL snapshot tháng 10 trước hoặc sau quy trình này.

**Tài khoản demo:** dùng danh sách email/mật khẩu đã được chủ đồ án xác nhận cho fixture hiện tại. Seed không tạo lại mật khẩu. Các tài khoản `beautybook.test` và mật khẩu trong báo cáo snapshot cũ không phải hướng dẫn đăng nhập cho dữ liệu mới. Khách mới có thể đăng ký qua giao diện; tài khoản quản lý cần được bàn giao riêng.

**Bàn giao dữ liệu:** profile hiện tại còn session, audit log và dữ liệu nguồn; chưa phải bản demo đã ẩn danh. Cần rà soát trước khi đưa fixture vào gói công khai. Lịch hẹn cũ không tự dời sang ngày tương lai.

## 4. Chạy API và Web

Terminal API:

```powershell
npm run start:dev
```

Terminal Web:

```powershell
npm run dev
```

Web: `http://127.0.0.1:5173`. Web dùng `VITE_API_BASE=/api/v1` và Vite proxy tới API `http://127.0.0.1:3000`. Nếu đổi cổng API, sửa proxy trong `vite.config.js`.

Ảnh/PDF được API đọc từ R2 private; không cần bật public bucket. Object trên R2 phải tồn tại đúng storage key/prefix của metadata seed. [Hướng dẫn cache ảnh](MEDIA_PERFORMANCE.md) mô tả thumbnail và làm nóng cache.

## 5. Mobile

Theo README trong repository Mobile. Mẫu `EXPO_PUBLIC_API_URL=http://10.0.2.2:3000/api/v1` dành cho Android Emulator cùng máy. Điện thoại thật dùng IP LAN của máy API, cùng mạng có thể truy cập nhau và mở cổng 3000 phù hợp.

Đặt Android client `google-services.json` đúng package `com.beautybook.mobile` ở gốc Mobile và chép vào `android/app/google-services.json` trước khi build. Gradle hiện áp dụng plugin Google Services nên vẫn cần client JSON dù `EXPO_PUBLIC_PUSH_ENABLED=false`; đây không phải Firebase Admin key.

Sau khi chủ động chuẩn bị Android SDK/JDK và thiết bị, chạy `npm run android` ở Mobile để build/cài native. Bản native đã cài có thể dùng `npm start` để mở Metro. Giữ mã native `android/` được bàn giao; không xóa hoặc tái tạo bằng `prebuild --clean` vì có tích hợp thông báo riêng.

## 6. Tích hợp tùy chọn

Mẫu tắt SePay, cọc ví, push và worker AI cho đến khi cấu hình đủ. Bản `.env` đang dùng không được thay đổi bởi file mẫu.

| Chức năng | Cấu hình và bước cần làm |
|---|---|
| Đăng nhập Google Web | Điền `GOOGLE_CLIENT_ID` OAuth loại Web application ở API; thêm đúng origin Web trong Google Cloud. Web đọc client ID từ API. |
| Quên mật khẩu | Điền `SMTP_*`; Gmail cổng 465 dùng App Password. UI gửi mã qua email, không cần `PASSWORD_RESET_URL`. |
| Nạp ví kiểm thử | Điền `SEPAY_TEST_WALLET_*`, bật `SEPAY_TEST_WALLET_ENABLED=true`; tạo webhook HMAC-SHA256 với secret trùng API. Xem [SePay setup](SEPAY_WALLET_SETUP.md). |
| Cọc booking mô phỏng | Bật `WALLET_BOOKING_DEPOSIT_ENABLED=true` khi demo luồng cọc. Quyết toán salon vẫn là mô phỏng, không chi tiền ngân hàng. |
| Android push | API: Admin JSON tại `.local/`, `GOOGLE_APPLICATION_CREDENTIALS`, `FCM_PROJECT_ID`, `PUSH_ENABLED=true`. Mobile: Android `google-services.json` cùng project, `EXPO_PUBLIC_PUSH_ENABLED=true`, build lại native và cấp quyền. |
| AI đánh giá | Cài Python 3.13, Java/Javac, Git LFS, chạy `npm run ai:install`, build/check-build; điền token và bật worker. Dùng `npm run start:dev:ai` thay cho `start:dev`. Xem [AI setup](AI_SETUP.md). |

Sau khi cấu hình, tại API có thể chạy `npm run sepay:check`, `npm run push:check`, `npm run ai:check`. Các lệnh kiểm tra này không tạo chuyển khoản, gửi push hay backfill; cấu hình hợp lệ chưa chứng minh toàn bộ đường đi của dịch vụ ngoài đã hoạt động.

## 7. Kiểm tra và build

Tại API:

```powershell
npm run typecheck
npm run seed:check
npm run build
npm run test:web
npm run test:mobile
```

Tại Web: `npm run build`. Tại Mobile: `npm run typecheck`. Bộ test dùng chung cần đủ source và dependencies của ba repository.

Kiểm thử backend/database qua `npm run test:ci -- --suites backend,db` yêu cầu PostgreSQL và quyền tạo/xóa DB test riêng; CI chuẩn bị marker, chạy và thu dọn. Dừng API trước khi kiểm tra fingerprint DB nguồn; không chạy build cùng lúc test backend. Không dùng DB đang chạy ứng dụng làm `TEST_DATABASE_URL`.

Bản Web build cần reverse proxy `/api` trên server; Vite dev proxy không đi kèm `dist/`. `npm run start:prod` của API cần môi trường bên ngoài cấp biến; thử local bằng `node --env-file=.env dist/main.js`. Khi triển khai production cần cấu hình HTTPS, quyền truy cập, sao lưu và dịch vụ ngoài riêng.
