# GlowMe

GlowMe là hệ thống đặt lịch làm đẹp trên Web và Mobile. Khách tìm cơ sở, chọn dịch vụ, nhân viên và giờ trống, theo dõi lịch hẹn rồi gửi đánh giá. Chủ cơ sở và lễ tân quản lý lịch theo quyền tại từng chi nhánh. Quản trị viên vận hành nền tảng trên Web.

## Cấu trúc repository

| Thư mục | Thành phần |
| --- | --- |
| [api](api/) | NestJS và TypeScript. API dùng chung, Prisma schema, PostgreSQL migrations, worker và kiểm thử. |
| [web](web/) | React và Vite. Giao diện khách hàng, cơ sở, lễ tân và quản trị viên. |
| [mobile](mobile/) | React Native và Expo. Ứng dụng dành cho khách hàng. |
| [api/ml](api/ml/) | Dịch vụ suy luận Python, PhoBERT và mã thực nghiệm. |

Backend kiểm tra trạng thái, quyền và khả năng đặt trước khi ghi lịch vào PostgreSQL. Giao dịch và ràng buộc cơ sở dữ liệu bảo vệ các khung giờ đặt đồng thời. Worker xử lý lịch hết hạn và phân tích đánh giá sau khi lưu bình luận.

## Cài đặt

Yêu cầu Node.js 24, npm, PostgreSQL 16+ và Git. Cài thêm Git LFS nếu chạy AI. Trên máy chưa cài Git LFS, có thể bỏ qua bước tải checkpoint rồi cấu hình AI sau.

```powershell
$env:GIT_LFS_SKIP_SMUDGE = '1'
git clone https://github.com/Tusdz301205/Booking.git
Remove-Item Env:GIT_LFS_SKIP_SMUDGE
cd Booking

npm --prefix api ci
npm --prefix web ci
npm --prefix mobile ci

Copy-Item api/.env.example api/.env
Copy-Item web/.env.example web/.env
Copy-Item mobile/.env.example mobile/.env
```

Chạy ba lệnh `Copy-Item` khi cài lần đầu. Giữ các tệp `.env` đã cấu hình khi cài lại.

### API và PostgreSQL

Tạo một database phát triển mới rồi trỏ `DATABASE_URL` trong `api/.env` vào database đó. Đặt `JWT_ACCESS_SECRET` và `JWT_REFRESH_SECRET` thành hai secret khác nhau. Mỗi lần chạy lệnh dưới đây tạo một giá trị mới.

```powershell
node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))"
```

Tại thư mục `api/`, chạy các lệnh sau để dựng schema rồi khởi động API.

```powershell
npx prisma generate
npx prisma migrate deploy
npm run start:dev
```

API development dùng `http://127.0.0.1:3000/api/v1`. Migrations tạo schema và dữ liệu khởi tạo đi kèm. Bản mã nguồn gồm bộ nạp seed. Restore bộ dữ liệu đầy đủ cần snapshot được bàn giao riêng. Cloudflare R2 cần cấu hình riêng để sử dụng tệp và ảnh lưu ngoài PostgreSQL.

### Web

```powershell
npm --prefix web run dev
```

Mở `http://127.0.0.1:5173`. Web dùng `VITE_API_BASE=/api/v1`. Vite chuyển yêu cầu đến API tại cổng 3000. Khi triển khai bản build tĩnh, cấu hình reverse proxy cho `/api`.

### Mobile

Đặt `EXPO_PUBLIC_API_URL` trong `mobile/.env`. Với Android Emulator trên cùng máy, dùng `http://10.0.2.2:3000/api/v1`. Với thiết bị thật, dùng địa chỉ LAN của máy chạy API và cho thiết bị truy cập cổng 3000.

```powershell
npm --prefix mobile run typecheck
npm --prefix mobile run android
```

Lệnh Android cần Android SDK, JDK và thiết bị sẵn sàng. Repository chứa cấu hình Expo để dựng thư mục native khi cần. Để dùng push, cung cấp Firebase Android client JSON cho package `com.beautybook.mobile` trước khi dựng, bật push ở Mobile và cấu hình tài khoản Firebase Admin riêng phía API.

## AI phân tích đánh giá

GlowMe dùng PhoBERT-base để gán nhãn theo bốn khía cạnh gồm chất lượng dịch vụ, thái độ nhân viên, thời gian chờ và giá cả. Worker lấy đánh giá đã lưu, gọi dịch vụ Python rồi ghi kết quả vào PostgreSQL để chủ cơ sở lọc trên Web. Bản tích hợp là `phobert-beauty-v2`, seed 42, đạt Macro F1 **0,874** trên tập kiểm thử làm đẹp tổng hợp của đề tài.

Để chạy trên Windows, cài Python 3.13, Java/Javac và Git LFS. Tải checkpoint từ thư mục gốc rồi chạy bộ cài AI tại API.

```powershell
git lfs install
git lfs pull --include="api/ml/glowme_ml/release/phobert-beauty-v2/best_model.pt"
cd api
npm run ai:install
npm run build
npm run ai:check-build
```

Đặt `ABSA_SERVICE_TOKEN` và `ABSA_WORKER_ENABLED=true` trong `api/.env`. Chạy `npm run start:dev:ai` để khởi động cả API và AI trong cùng terminal. Xem [hướng dẫn AI](api/docs/AI_SETUP.md), [mã huấn luyện](api/ml/training_results/ml/src/train_phobert.py) và [thẻ mô hình](api/ml/glowme_ml/release/phobert-beauty-v2/model_card.md).

## Kiểm tra và tích hợp

```powershell
npm --prefix api run typecheck
npm --prefix web run build
npm --prefix mobile run typecheck
```

Kiểm thử tích hợp backend cần PostgreSQL và một database test riêng. Xem [hướng dẫn kiểm thử](api/docs/regression-testing.md). Nạp ví dùng [webhook SePay Test Mode](api/docs/SEPAY_WALLET_SETUP.md). Chi trả cho cơ sở trong đồ án dùng luồng mô phỏng.

Chỉ đặt credential trong môi trường cục bộ hoặc hệ thống quản lý secrets. Các tệp `.env.example` ghi những biến cần cấu hình cho từng thành phần.
