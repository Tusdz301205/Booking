# Ngoại lệ đổi lịch muộn

Khách chọn giờ mới và nhập lý do. API giờ trống trả `lateReschedule` và `rescheduleDeadlineAt`; giao diện hiển thị cảnh báo và gửi `allowLateReschedule: true` khi khách xác nhận xin ngoại lệ. Nếu khách xem giờ khi còn hạn nhưng gửi sau hạn, server trả lỗi yêu cầu tải lại để xác nhận đổi muộn, không tự chuyển yêu cầu thành ngoại lệ.

Yêu cầu đổi muộn chỉ được tạo khi lịch chưa bắt đầu, trạng thái PENDING/CONFIRMED còn hiệu lực và cọc SIMULATED_WALLET còn HELD. Chỉ chủ doanh nghiệp có thể phê duyệt; phải gửi `approveLateReschedule: true` và ghi chú đồng ý. Lễ tân vẫn xử lý yêu cầu thông thường và từ chối yêu cầu, nhưng không duyệt ngoại lệ.

Khi duyệt, transaction khóa lịch và yêu cầu, kiểm tra phiên/quyền, hạn xử lý, cọc HELD, giờ mở cửa, dịch vụ, nhân viên, trùng lịch khách và sức chứa. Giờ mới không được giữ khi mới gửi đề nghị. Duyệt thành công chỉ cập nhật giờ và phân công trên cùng booking, giữ nguyên cọc và giá đã mua; không thêm ledger hoặc khoản salon được hưởng. Ghi chú/người duyệt/thời điểm và trước-sau được lưu vào yêu cầu và audit log.

Mốc hạn và việc gửi muộn được lưu bất biến tại lúc gửi. Yêu cầu đúng hạn vẫn được xem xét nếu spa duyệt sau mốc đổi nhưng trước giờ hẹn/hạn xử lý, kể cả khi quy tắc được chỉnh sau đó. Các yêu cầu cũ chưa có snapshot xét thời điểm gửi theo quy tắc hiện tại. Hạn xử lý giữ quy tắc hiện có: tối đa 24 giờ, không vượt giờ hẹn cũ, giờ mới hoặc hạn giữ của lịch PENDING.

Từ chối hoặc hết hạn đổi không tự hủy lịch cũ hay xử lý cọc. Nếu lịch đã hủy, hoàn thành, khách đã đến/không đến, hoặc cọc đã xử lý, không thể duyệt ngoại lệ. Hủy/không đến vẫn áp dụng chính sách riêng.

Migration: `20261125010000_late_reschedule`. Không đổi bản ghi cọc hoặc lịch đã tạo; hai trường mới mặc định false/null cho lịch sử. Đã áp dụng vào database phát triển `glowbook_test`.
