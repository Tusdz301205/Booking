# Danh sách chờ

Khách chọn dịch vụ/combo, nhân viên (hoặc tự phân công), ngày và khoảng giờ có thể đến. Hệ thống kiểm tra định kỳ 15 giây để gửi lời mời khi có giờ phù hợp. Đăng ký chờ không tạo booking, khóa nhân viên, giữ cọc hoặc chuyển tiền.

## Sử dụng

- **Web:** Đặt lịch → bước chọn thời gian → “Chưa có giờ phù hợp? Đăng ký chờ”. Theo dõi tại menu tài khoản → Danh sách chờ, hoặc `/customer/waitlist`.
- **Mobile:** màn hình Đặt lịch → mục thời gian → Đăng ký chờ. Theo dõi ở tab Lịch hẹn → Danh sách chờ.
- Lời mời xuất hiện trong thông báo; chạm thông báo/push mở đúng yêu cầu của khách đang đăng nhập.
- Khách xem giá mới nhất, nhập liên hệ, đồng ý thông tin và chính sách rồi xác nhận. Chỉ khi transaction đặt lịch thành công mới giữ cọc theo chế độ ví đang bật.
- Rút yêu cầu hoặc từ chối trên web kết thúc yêu cầu chờ. Sau khi đã tạo booking, hủy lịch bằng chức năng hủy booking thông thường.

## Quy tắc

- Tối đa 5 yêu cầu đang hoạt động cho mỗi khách. Khoảng giờ phải nằm trong giờ mở cửa và đủ thời lượng dịch vụ. Ngày/nhân viên/catalog đều được kiểm tra ở server.
- Quét có giới hạn, ưu tiên lần quét đến hạn và thời điểm đăng ký; các yêu cầu đã quét được lùi lại để hàng dài không chặn các yêu cầu phía sau. Trong cùng đợt, yêu cầu đăng ký trước được xét trước.
- Mỗi yêu cầu chỉ có một lời mời còn hiệu lực. Không đồng thời mời hai yêu cầu vào cùng tài nguyên nhân viên đang được đề xuất; có thể mời các nhân viên/khung giờ khác nhau.
- Lời mời có thời hạn tối đa 10 phút, rút ngắn theo giờ hẹn và lead time. Hết hạn không phản hồi kết thúc yêu cầu, để khách tiếp theo được xét. Khách có thể đăng ký lại nếu vẫn muốn chờ.
- Lời mời **không giữ độc quyền giờ trống**. Khách khác vẫn đặt bình thường. Chấp nhận lời mời chạy cùng transaction đặt lịch: khóa, giá/quote, hạn lời mời, phiên đăng nhập, chính sách khách, lịch nhân viên, trùng lịch khách và số dư được kiểm tra lại. Thất bại rollback cả booking/cọc/việc tiêu thụ lời mời.
- Nếu giờ mời bị khách khác đặt, lời mời chuyển UNAVAILABLE, yêu cầu quay về WAITING để tìm giờ khác trong khoảng đã đăng ký. Catalog/chi nhánh/tài khoản không còn hợp lệ thì kết thúc UNAVAILABLE.
- Idempotency-Key cho đăng ký và chấp nhận; retry thành công trả lại booking cũ, không giữ cọc lần hai. Client giữ nguyên yêu cầu khi chưa rõ kết quả mạng.

## Database và vận hành

Migration: `20261108000000_waitlist`. Thêm đúng `waitlist_entries` và `waitlist_offers`, các FK, CHECK và index; không xóa/reset dữ liệu. Schema Prisma khai báo quan hệ tương ứng. Fixture lịch sử có thêm hai file JSON rỗng, giữ nguyên 37.919 dòng dữ liệu cũ.

Database local `glowbook_db` đã áp dụng migration này ngày 09/11/2026. Đã sao lưu bằng `pg_dump` trước khi chạy và đối chiếu fingerprint của 71 bảng hiện có trước/sau: dữ liệu giữ nguyên; hai bảng mới đều rỗng. Không cần chạy seed lại. Khởi động lại API và tải lại web; cập nhật bản mobile để có màn hình mới. Chức năng dùng cấu hình hiện tại, không yêu cầu thêm biến trong `.env`.

Trên môi trường triển khai mới: generate Prisma, chạy `npx prisma migrate deploy`, build và khởi động API. Không dùng `db push` hoặc `migrate reset` để cài tính năng. Worker bắt đầu từ `main.ts`; `createApp()` dùng trong test không tự chạy worker. Có thể tạm tắt bằng `WAITLIST_WORKER_ENABLED=false` trước khi khởi động lại API.

Thông báo dùng outbox có dedupe, FCM chỉ gửi đến phiên/thiết bị hợp lệ của chủ yêu cầu và TTL không vượt hạn lời mời. Push đã hết hạn/đã xử lý được chặn khi giao. Không thay đổi URL SePay hoặc credential Firebase.

API khách hàng:

```text
POST /api/v1/waitlist                       Idempotency-Key + branchId/selections/date/fromMinute/toMinute
GET  /api/v1/waitlist?page=1&limit=10
GET  /api/v1/waitlist/:id
POST /api/v1/waitlist/:id/cancel
POST /api/v1/waitlist/:id/offers/:offerId/decline
GET  /api/v1/waitlist/offers/:offerId/preview
POST /api/v1/waitlist/offers/:offerId/accept  Idempotency-Key + contact/bookingQuote/depositQuote/violationAcknowledged
POST /api/v1/waitlist/offers/:offerId/resolve Cùng key và body của accept khi chưa rõ kết quả
```

API chỉ trả yêu cầu/lời mời thuộc khách hiện tại. Không nhận customerId, booking status hay số tiền từ client để cấp quyền hoặc cộng/trừ ví.

Preview trả `bookingQuote`; accept mới bắt buộc gửi nguyên quote để khách không bị chốt giá/thời lượng đã thay đổi. Nếu mất phản hồi, client dùng `resolve`: trả receipt cũ khi đã tạo, hoặc đóng key bền vững rồi trả `NOT_BOOKED`. Không tự đổi key và gửi booking mới khi kết quả lệnh cũ chưa rõ. Chi tiết và kiểm chứng sau kiểm toán: [BUSINESS_LOGIC_FIXES_2026-11-09.md](BUSINESS_LOGIC_FIXES_2026-11-09.md).

## Kiểm chứng

Test PostgreSQL/HTTP kiểm tra đăng ký, idempotency, chờ khi kín lịch, lịch hủy tạo lời mời, chuyển lượt khi hết hạn, quyền sở hữu, notification target, push expiry, thiếu số dư rollback, giữ cọc đúng một lần, rút/từ chối và tranh chấp với đặt lịch thường. Test bổ sung thu hồi phiên trong lúc chờ khóa và hai khách tranh cùng tài nguyên.

Chrome dùng tài khoản/DB QA kiểm tra từ màn hình đặt lịch đến inbox, mở lời mời, xem giá, xác nhận và giữ cọc 30%; chụp bố cục 320/390/768/1440px. Mobile có typecheck, kiểm thử parser và mô phỏng notification tap; không tự chạy ADB/emulator theo hướng dẫn repository.

Artifact kiểm tra và migration local nằm trong `.local/waitlist-20261108/` (đã ignore, không commit credential/backup).

Kết quả hồi quy và phạm vi chưa kiểm tra: [WAITLIST_VALIDATION_2026-11-09.md](WAITLIST_VALIDATION_2026-11-09.md).
