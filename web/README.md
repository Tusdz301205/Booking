# GlowMe Web

Giao diện React + Vite cho khách hàng, chủ cơ sở, lễ tân và quản trị viên. Backend nằm trong repository `beauty-booking-api`; không cần Docker để chạy Web/API local.

## Cài và chạy

Cần Node.js 24 LTS và npm. Chạy tại thư mục Web:

```powershell
npm ci
if (!(Test-Path .env)) { Copy-Item .env.example .env }
npm run dev
```

Mở `http://127.0.0.1:5173`. API phải chạy riêng tại `http://127.0.0.1:3000`; [hướng dẫn API và dữ liệu](../api/docs/CLONE_AND_RUN.md) nằm tại `docs/CLONE_AND_RUN.md` trong bản backend bàn giao. Dùng các phiên bản API/Web/Mobile được bàn giao cùng nhau.

## Cấu hình `.env`

```dotenv
VITE_API_BASE=/api/v1
```

Đây là biến ứng dụng duy nhất Web đang đọc. Với cấu hình mặc định, Vite chuyển `/api` tới `http://127.0.0.1:3000` theo `vite.config.js`. Nếu đổi cổng API, sửa proxy tương ứng; thay đổi `.env` cần khởi động lại Vite.

Đăng nhập Google lấy client ID từ API, không cần thêm biến Google vào Web. JWT secret, SMTP password, R2 key, SePay secret và Firebase Admin JSON chỉ đặt ở backend; mọi biến `VITE_*` đều có thể xuất hiện trong mã trình duyệt.

Khi truy cập từ máy khác trong LAN, dùng `npm run dev -- --host 0.0.0.0`, mở địa chỉ LAN cổng 5173 và thêm đúng origin đó vào `WEB_ALLOWED_ORIGINS` của API. Giữ `VITE_API_BASE=/api/v1` để dùng proxy.

## Build và kiểm tra

```powershell
npm run build
npm test
```

`build` tạo `dist/`. Proxy trong `vite.config.js` chỉ dành cho development: khi phục vụ `dist/`, cấu hình reverse proxy `/api` về backend. Nếu dùng URL API tuyệt đối, đặt `VITE_API_BASE` **trước khi build**, cấu hình CORS tại API và dùng cùng site để refresh cookie hoạt động. Biến môi trường không tự thay đổi bundle đã build.

`npm test` dùng runner và bộ test dùng chung trong repository API; cần dependencies của cả API, Web và Mobile. Runner tự tìm API theo bố cục `api/web/mobile` hoặc `Backend/beauty-booking-api`, `Web/beauty-booking-web`, `Mobile/beauty-booking-mobile`. Với bố cục khác, đặt trong shell:

```powershell
$env:GLOWME_API_ROOT = 'D:/path/to/beauty-booking-api'
$env:GLOWME_WEB_ROOT = (Get-Location).Path
$env:GLOWME_MOBILE_ROOT = 'D:/path/to/beauty-booking-mobile'
npm test
```

Các biến `GLOWME_*_ROOT` dùng cho công cụ test, không phải biến Vite. Suite tích hợp PostgreSQL/browser cần bước chuẩn bị DB test tại backend; xem README của API trước khi chạy `test:browser`.

## Dữ liệu và tích hợp

Web dùng dữ liệu từ API, không kèm database hoặc mật khẩu demo mặc định. Snapshot Prisma hiện tại được mô tả trong `prisma/seed/README.md` của backend; các tài khoản thuộc snapshot tháng 10 trong báo cáo cũ không được coi là tài khoản của dữ liệu mới.

Ảnh được phục vụ qua API từ R2 private. SMTP, SePay nạp ví, FCM và AI được cấu hình tại backend. Nạp ví nhận giao dịch từ SePay Test Mode; cọc và quyết toán nội bộ là mô phỏng. AI cần dịch vụ Python và worker đang chạy, không chỉ Web.

Không đưa `.env` thật, `node_modules/`, `dist/`, `.local/` hoặc credential vào gói mã nguồn. Giữ `.env.example`, package/lockfile, `src/`, `public/`, scripts và tài liệu cần thiết. Báo cáo trong `docs/` ghi phạm vi kiểm thử tại thời điểm lập, không chứng minh mọi tính năng hoặc thiết bị hiện tại đã được nghiệm thu.
