# Chạy regression Backend, Web và Mobile

Runner hiện hành: `tools/testing/run.cjs`. Yêu cầu Node theo engines của ba repo, PostgreSQL có quyền tạo/xóa DB test cho các suite Backend/SQL, dependencies đã cài từ lockfile. Web browser integration cần Chrome hoặc Playwright Chromium. Bộ Mobile là Node/VM, không khởi động emulator.

Root được xác định từ vị trí runner, cấu trúc sibling `api/web/mobile`, hoặc cấu trúc `Backend/Web/Mobile` hiện tại. Với layout khác, đặt `GLOWME_WEB_ROOT`, `GLOWME_MOBILE_ROOT` và khi gọi từ companion repo đặt `GLOWME_API_ROOT` bằng đường dẫn thật. Không đặt credential vào Git.

## Suite không cần PostgreSQL

Tại repo API:

```powershell
npm run test:harness
npm run test:web
npm run test:mobile
npm run test:controls
```

Web và Mobile có thể dùng `npm test` ngay tại repo tương ứng; launcher chuyển đến cùng runner API. Web suite gồm test API/tests/web và hai utility test trong Web/src/utils. Controls gồm các `tools/mvp48/*.test.cjs/mjs`, vẫn trả exit khác 0 nếu gate lịch sử không khớp source hiện tại.

## Backend/SQL trên DB riêng

Chuẩn bị dùng cấu hình DB đang có chỉ để xác định kết nối quản trị và lấy fingerprint **đọc**; không ghi vào DB nguồn. Có thể đặt `GLOWME_TEST_SOURCE_URL` trỏ PostgreSQL test riêng để hoàn toàn không đọc `.env`. DB nguồn phải có tên khác DB test và không phải `postgres`. Root thử được tạo từ template trống, không sao chép dữ liệu thật. Mỗi file test chạy trên một clone riêng của root/template thử.

```powershell
$prepared = node tools/testing/logic010-postgres.mjs --prepare | ConvertFrom-Json
try {
  npm test -- --manifest $prepared.manifest
  npm run test:db -- --manifest $prepared.manifest
} finally {
  node tools/testing/logic010-postgres.mjs --cleanup $prepared.manifest
}
```

Nếu prepare báo lỗi sau khi tạo manifest, đọc đường dẫn `manifest` trong JSON lỗi và chạy cleanup đúng manifest đó. Không tự DROP DB theo prefix. Test runner kiểm tra manifest/prepared/nonce/comment DB, chặn child load `.env`, kết nối DB khác, cloud S3 và fetch ra ngoài loopback. Root cleanup kiểm tra fingerprint DB nguồn trước/sau. Nếu bị ngắt cưỡng bức, giữ journal để xử lý từng DB đúng nonce; không chạy xóa hàng loạt.

Chạy một file hoặc chạy lại các file lỗi:

```powershell
node tools/testing/run.cjs --suite web --file promotion-ux.test.cjs
node tools/testing/run.cjs --suite backend --manifest $prepared.manifest --file mutation-authority-postgres.test.cjs
node tools/testing/run.cjs --suite web --failed-from .local/test-results/<run>/results.json
```

`--file` nhận **một basename**. Không lặp option hoặc dùng đồng thời `--file`/`--failed-from`. `--concurrency` từ 1 đến 8. `--output` phải nằm dưới API/.local. Không truyền lại manifest đã cleanup.

Mỗi lần chạy ghi `results.json`, TAP theo file và journal DB; kết quả trả nonzero khi FAIL, cancelled, BLOCKED hoặc cleanup chưa thành công. Không cộng dồn lượt rerun thành số test mới. Cần đọc `selectedFiles` để biết chính xác phạm vi.

## Compile và CI

API dùng `npm run typecheck`; build bằng lệnh build hiện có hoặc TypeScript ra thư mục `.local` để giữ nguyên dist. Web dùng build hiện có với output riêng khi cần. Mobile dùng `npm run typecheck`; bundle Android offline khi được phép, với `EXPO_NO_DOTENV=1` và `EXPO_OFFLINE=1`. Không chạy thiết bị để thay thế kiểm thử native nếu chưa được yêu cầu.

`npm run test:ci` điều phối các suite và tự cleanup root trong finally; `node tools/testing/ci.cjs --suites harness` là smoke không DB. Lệnh này điều phối test; compile là bước riêng trong workflow.

Workflow `.github/workflows/regression.yml` tạo PostgreSQL 18 service riêng, checkout ba repo, cài dependencies từ lockfile, compile, cài Chromium và chạy toàn bộ suite. Cấu hình repository variables `GLOWME_WEB_REPOSITORY`, `GLOWME_MOBILE_REPOSITORY`, tùy chọn `GLOWME_WEB_REF`, `GLOWME_MOBILE_REF`; repo private cần token có quyền đọc qua secret `GLOWME_COMPANION_TOKEN`. Không dùng credential deployment trong job. Workflow chưa được chạy trên GitHub trong đợt này và hiện sẽ đỏ với các FAIL đã ghi nhận.

## Công cụ lịch sử

`tools/mvp48/backend-check.cjs` và `db-harness.cjs` là compatibility launcher yêu cầu manifest; lệnh DB/default container cũ bị từ chối. Assertions SQL gốc vẫn được chạy bởi suite `db` thông qua `sql-case.cjs`. Clean install/build chuyển sang workflow hiện hành, không còn symlink `/app/node_modules`.

`db-acceptance.cjs`, `final-prisma-check.cjs`, `first-registration.check.cjs` và các browser/live harness thủ công không phải entrypoint regression mặc định. Chúng gắn với schema frozen 48 model, môi trường/server hoặc bộ evidence lịch sử; chưa chạy lại toàn bộ trong đợt này. Dependency resolution của hai công cụ đầu đã bỏ `/app`, nhưng không đổi gate 48 thành gate 55 để tạo kết quả nghiệm thu giả. Các script tạo slide/diagram lịch sử vẫn có đường dẫn runtime máy cũ và không thuộc runner kiểm thử. Báo cáo rõ giới hạn này thay vì tuyên bố mọi công cụ lưu trữ đều portable.
