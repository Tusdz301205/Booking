# GlowMe API

Xem [README của repository](../README.md) để cài cả API, Web và Mobile. Snapshot để restore dữ liệu đầy đủ được bàn giao riêng.

Backend NestJS, PostgreSQL và Prisma cho hệ thống đặt lịch salon/spa GlowMe. Web phục vụ khách hàng và các vai trò quản lý; Mobile phục vụ khách hàng. API bao gồm đặt lịch theo nhân viên, danh sách chờ, ví, đánh giá và phân tích đánh giá bằng AI.

## Chuẩn bị

- Node.js 24 LTS, npm và PostgreSQL 16+ đang chạy; không bắt buộc Docker.
- Database development riêng. Mã nạp seed nằm trong `prisma/seed/`.
- Cloudflare R2 private để đọc/ghi ảnh và PDF. Seed chỉ chứa metadata, không chứa các object trên R2.
- Nếu chạy AI: Python 3.13, Java/Javac và Git LFS. Xem [AI_SETUP](docs/AI_SETUP.md).

## Cài và chạy

Chạy tại thư mục repository API:

```powershell
npm ci
if (!(Test-Path .env)) { Copy-Item .env.example .env }
```

Điền `.env` theo bảng dưới, sau đó:

```powershell
npx prisma generate
npm run start:dev
```

API: `http://127.0.0.1:3000/api/v1`. `start:dev` đọc `.env`. Database phải có schema trước khi khởi động: với **database mới**, làm theo [hướng dẫn cài đặt và seed](docs/CLONE_AND_RUN.md); với database đang dùng, kiểm tra và sao lưu trước khi nâng cấp migration. Không reset hoặc seed lại database đang có dữ liệu.

| Nhóm trong `.env` | Cần điền / tác dụng |
|---|---|
| `DATABASE_URL` | URL PostgreSQL của máy chạy API; mã hóa URL phần mật khẩu nếu có ký tự đặc biệt. |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | Hai giá trị ngẫu nhiên khác nhau, tối thiểu 32 byte mỗi giá trị. |
| `HOST`, `PORT`, `WEB_ALLOWED_ORIGINS` | Mặc định API cổng 3000; CORS nhận chính xác origin của Web, không dùng `*`. |
| `R2_*` | Credential, bucket và prefix chứa media. Endpoint tài khoản không có tên bucket ở cuối. |
| `GOOGLE_CLIENT_ID` | OAuth Web client ID để đăng nhập Google; Web lấy cấu hình qua API. Có thể để trống nếu chưa dùng. |
| `SMTP_*` | Gửi mã quên mật khẩu qua email. Gmail dùng App Password; không dùng mật khẩu đăng nhập Gmail. |
| `SEPAY_WALLET_*` | [Nạp ví trong môi trường kiểm thử SePay](docs/SEPAY_WALLET_SETUP.md); mẫu tắt cho đến khi cấu hình đủ. |
| `WALLET_BOOKING_DEPOSIT_ENABLED` | Bật cọc booking mô phỏng 30%; độc lập với nạp ví. Quyết toán không chuyển tiền ngân hàng. |
| `PUSH_ENABLED`, `FCM_PROJECT_ID`, `GOOGLE_APPLICATION_CREDENTIALS` | Android push qua FCM. JSON Admin riêng ở `.local/`, cùng Firebase project với Mobile. |
| `ABSA_*` | Dịch vụ AI Python nội bộ và worker; mẫu tắt worker cho đến khi cài AI và điền token. |

Tạo một secret bằng lệnh sau; chạy lại để lấy giá trị khác cho từng khóa JWT, AI hoặc webhook cần cấu hình. Không dùng chung các secret:

```powershell
node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))"
```

Các file `.env.example` chỉ chứa mẫu; không đưa `.env` thật hay Firebase Admin JSON vào gói nộp/Git. Không cần giữ `SEED_ALLOW_DEVELOPMENT` và `SEED_RESTORE_HISTORY` trong `.env` chạy API; chỉ đặt tạm trong shell khi chủ động seed database mới.

## Chạy AI cùng backend

Cài một lần theo [AI_SETUP](docs/AI_SETUP.md):

```powershell
npm run ai:install
npm run build
npm run ai:check-build
```

Điền `ABSA_SERVICE_TOKEN`, bật `ABSA_WORKER_ENABLED=true`, rồi chạy:

```powershell
npm run start:dev:ai
```

Lệnh chờ Python sẵn sàng rồi mở backend watch trong cùng terminal; không chạy thêm `start:dev` trùng cổng. Web vẫn chạy riêng. `npm run ai:check` kiểm tra cấu hình, DB và health; không tự seed hoặc backfill. Nếu không demo AI, dùng `start:dev` với worker tắt.

## Web, Mobile và kiểm tra

Xem README và `.env.example` trong từng repository `beauty-booking-web` và `beauty-booking-mobile`. Bộ test dùng chung đặt tại API, hỗ trợ bố cục `api/web/mobile` hoặc:

```text
Backend/beauty-booking-api
Web/beauty-booking-web
Mobile/beauty-booking-mobile
```

Nếu đặt khác, khai báo `GLOWME_WEB_ROOT` và `GLOWME_MOBILE_ROOT` bằng đường dẫn tuyệt đối trong shell trước khi chạy bộ test của API.

```powershell
npm run typecheck
npm run build
npm run test:web
npm run test:mobile
```

Các suite Web/Mobile cần cài dependencies của cả ba repository. Kiểm thử PostgreSQL cần quyền tạo/xóa **database test riêng**: dùng `npm run test:ci -- --suites backend,db` để runner chuẩn bị và thu dọn DB có marker. `npm test` và `test:db` gọi runner trực tiếp nên cần tham số `--manifest` do bước chuẩn bị tạo ra. Dừng API trước khi chạy CI kiểm tra fingerprint DB và không chạy build đồng thời với test backend. Kết quả test không thay thế kiểm thử thiết bị, gửi email hoặc chuyển khoản thật.

## Dữ liệu, build và tài liệu

Schema hiện có 73 model Prisma; bảng AI được quản lý bằng SQL migration riêng. Fixture hiện có 74 bảng / 37.919 bản ghi. [Seed README](prisma/seed/README.md) mô tả guard, checksum và giới hạn của profile `full-snapshot`; tài khoản và ngày lịch sử được giữ nguyên, không mặc định dùng thông tin đăng nhập của snapshot cũ.

`npm run build` tạo `dist/`. `npm run start:prod` không tự đọc `.env`; môi trường triển khai phải cấp biến môi trường. Để thử bản build local có thể dùng `node --env-file=.env dist/main.js`. Đây là hướng dẫn development; cấu hình HTTPS, reverse proxy và sao lưu cần chuẩn bị riêng khi triển khai.

- [Cài mới và chạy cả ba project](docs/CLONE_AND_RUN.md)
- [SePay và webhook nạp ví](docs/SEPAY_WALLET_SETUP.md)
- [AI PhoBERT](docs/AI_SETUP.md)
- [Cache và tối ưu ảnh](docs/MEDIA_PERFORMANCE.md)

`docs/`, `design/` và các báo cáo nghiệm thu cũ có thể nhắc MVP-48, Docker hoặc snapshot tháng 10; đó là bằng chứng lịch sử, không phải cấu hình khởi chạy hiện tại.
