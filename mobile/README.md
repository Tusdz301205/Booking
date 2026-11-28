# GlowMe Mobile

Ứng dụng khách hàng dùng Expo SDK 57, React Native 0.86 và React 19. Chủ cơ sở, lễ tân và quản trị viên sử dụng GlowMe Web. Backend nằm trong repository `beauty-booking-api` và phải chạy riêng.

## Cài và cấu hình

Cần Node.js 24 LTS và npm. Android native cần Android SDK/JDK phù hợp với dự án; xem [Expo SDK 57](https://docs.expo.dev/versions/v57.0.0/). Chạy tại thư mục Mobile:

```powershell
npm ci
if (!(Test-Path .env)) { Copy-Item .env.example .env }
npm run typecheck
```

Điền `EXPO_PUBLIC_API_URL` theo thiết bị:

| Nơi chạy | Địa chỉ API development |
|---|---|
| Android Emulator trên cùng máy | `http://10.0.2.2:3000/api/v1` |
| Điện thoại Android thật | `http://<IP-LAN-may-chay-API>:3000/api/v1` |
| iOS Simulator trên macOS / trình duyệt trên máy API | `http://localhost:3000/api/v1` |

Máy thật và máy API cần kết nối mạng có thể truy cập nhau; API dùng `HOST=0.0.0.0` và cho phép cổng 3000 qua firewall. `localhost` trên điện thoại là chính điện thoại. Nếu chạy bản Web của Mobile, thêm origin của nó vào `WEB_ALLOWED_ORIGINS` của API. Khi triển khai dùng URL HTTPS thực tế.

Các giá trị `EXPO_PUBLIC_*` được đóng vào ứng dụng: không đặt mật khẩu, token phiên, SePay/R2 secret hay Firebase Admin key vào đây. Thay `.env` cần nạp lại bundle; bản ứng dụng đã phát hành cần build/cập nhật bundle phù hợp để nhận URL mới.

## Chạy ứng dụng

Nếu sử dụng push, đặt Android client `google-services.json` đúng package tại gốc Mobile trước khi dựng Android từ cấu hình Expo. Dùng Firebase Admin JSON riêng cho backend.

Sau khi chủ động mở thiết bị hoặc emulator, chạy lệnh:

```powershell
# Build/cài Android native và khởi chạy.
npm run android
```

Nếu bản native tương ứng đã được cài, có thể chạy Metro bằng `npm start`. `npm run web` chỉ dùng thử giao diện trên trình duyệt, không xác minh push Android. iOS native cần macOS và chưa có luồng push iOS được triển khai trong code hiện tại.

Expo dựng thư mục `android/` từ cấu hình khi cần. Kiểm tra thay đổi native cục bộ trước khi tạo lại thư mục. Đọc [AGENTS.md](AGENTS.md) trước khi chỉnh mã; công cụ hỗ trợ không tự mở ADB, emulator hoặc Metro khi chưa được yêu cầu.

## Thông báo Android qua Firebase

Mẫu `.env.example` tắt đăng ký push. Cấu hình Android client cho native build vẫn cần như trên. Để bật thông báo:

1. Lấy `google-services.json` của **Android app** có package `com.beautybook.mobile`, đặt ở thư mục gốc Mobile và `android/app/google-services.json`. Có thể đổi đường dẫn đầu vào Expo bằng `GOOGLE_SERVICES_JSON`; thư mục Android đã có sẵn vẫn cần file tại vị trí Gradle đọc.
2. Đặt `EXPO_PUBLIC_PUSH_ENABLED=true` rồi build/cài lại bản Android native. Dùng bản native của dự án; Expo Go không chạy luồng push này.
3. Ở API, cấu hình `PUSH_ENABLED=true`, `FCM_PROJECT_ID` cùng Firebase project, và `GOOGLE_APPLICATION_CREDENTIALS` trỏ đến Firebase Admin service-account JSON riêng trong `.local/`. Khởi động lại API; `npm run push:check` tại API kiểm tra cấu hình mà không gửi thông báo.
4. Đăng nhập app, cấp quyền thông báo và có Internet để đăng ký FCM token. Kiểm tra thực tế cả foreground/background và khi ứng dụng đã đóng.

`google-services.json` của Mobile và Firebase Admin JSON của API là hai file khác nhau. Không đưa Admin JSON vào Mobile hoặc gói nộp. Chế độ force-stop trong Android Settings có thể chặn thông báo cho đến khi mở app lại; không suy ra việc kiểm tra foreground đã chứng minh push khi đóng app.

## Kiểm tra và tài liệu

```powershell
npm run typecheck
npm test
```

`npm test` cần runner và bộ test dùng chung ở API, cùng dependencies của cả ba repository. Bố cục tự tìm: `api/web/mobile` hoặc `Backend/beauty-booking-api`, `Web/beauty-booking-web`, `Mobile/beauty-booking-mobile`. Nếu đặt khác, khai báo trong shell:

```powershell
$env:GLOWME_API_ROOT = 'D:/path/to/beauty-booking-api'
$env:GLOWME_WEB_ROOT = 'D:/path/to/beauty-booking-web'
$env:GLOWME_MOBILE_ROOT = (Get-Location).Path
npm test
```

Hướng dẫn database, seed, media và các tích hợp nằm tại `docs/CLONE_AND_RUN.md` trong backend; có thể xem [bản trên GitHub](../api/docs/CLONE_AND_RUN.md). Dùng cùng bộ phiên bản được bàn giao. Bộ test và TypeScript không thay thế nghiệm thu bản native trên thiết bị.

Không nộp `.env` thật, `node_modules/`, `.expo/`, `.local/`, cache Gradle hoặc credential riêng. Giữ `.env.example`, source/assets, cấu hình Expo, package/lockfile và scripts cần để dựng lại ứng dụng.
