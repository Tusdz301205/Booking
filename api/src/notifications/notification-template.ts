import { isUUID } from 'class-validator';
export class InvalidNotificationEvent extends Error { constructor() { super('Invalid notification event'); } }
export interface NotificationEvent { eventType: string; aggregateId: string; userId: string; dedupeKey: string; bookingId: string | null; changeRequestId: string | null; payload: unknown }
const messages: Readonly<Record<string, readonly [string, string]>> = Object.freeze({
  WAITLIST_OFFERED: ['Có giờ trống phù hợp với yêu cầu chờ', 'Mở danh sách chờ để xem giờ hẹn và thời hạn phản hồi. Chưa có lịch hoặc tiền cọc được giữ; hệ thống kiểm tra lại khi bạn xác nhận.'],
  BUSINESS_WITHDRAWAL_UPDATED: ['Yêu cầu quyết toán được cập nhật', 'Mở mục Tài chính và quyết toán để xem trạng thái và lịch sử xử lý yêu cầu.'],
  LIVE_LAB_TOPUP_SUCCESS: ['Đã nạp tiền vào ví', 'Giao dịch ngân hàng đã được đối soát. Số dư ví đã cập nhật; quyết toán salon vẫn mô phỏng.'],
  LIVE_LAB_TOPUP_PENDING: ['Đã tạo yêu cầu nạp ví', 'Mở ví để kiểm tra tài khoản nhận, mã tham chiếu và thời hạn trước khi tự chuyển khoản.'],
  LIVE_LAB_TOPUP_EXPIRED: ['Yêu cầu nạp ví đã hết hạn', 'Không chuyển thêm vào mã hết hạn. Nếu đã chuyển khoản, hãy kiểm tra mục đối soát thay vì chuyển lại.'],
  SIMULATED_SETTLEMENT_CREATED: ['Có kỳ quyết toán mô phỏng', 'Một kỳ quyết toán đã được tạo từ khoản phải trả nội bộ. Chưa có chuyển khoản ngân hàng cho doanh nghiệp.'],
  LIVE_LAB_TOPUP_REVIEW: ['Giao dịch nạp cần đối soát', 'Có giao dịch chưa đủ điều kiện cấp số dư. Mở ví để xem trạng thái; không chuyển thêm tiền trước khi kiểm tra.'],
  BOOKING_LIVE_LAB_REFUNDED: ['Đã hoàn cọc về số dư nội bộ', 'Khoản cọc đã hoàn về số dư nội bộ. Không có chuyển khoản hoàn về ngân hàng.'],
  SIMULATED_WALLET_TOPUP: ['Đã nạp số dư mô phỏng', 'Yêu cầu nạp ví mô phỏng đã hoàn tất. Mở Ví GlowMe để xem lịch sử.'],
  BOOKING_WALLET_REFUNDED: ['Đã hoàn cọc vào ví mô phỏng', 'Khoản cọc đã được hoàn về số dư khả dụng của ví mô phỏng.'],
  SIMULATED_SETTLEMENT_COMPLETED: ['Đã quyết toán mô phỏng', 'Kỳ quyết toán đã được ghi nhận hoàn tất mô phỏng. Không có lệnh chuyển tiền ngân hàng thật.'],
  CHAT_MESSAGE: ['Bạn có tin nhắn mới', 'Mở hộp thư để xem và trả lời tin nhắn của bạn.'],
  BOOKING_CREATED: ['Có lịch hẹn mới', 'Một khách hàng vừa đặt lịch. Mở chi tiết để xem lịch hẹn.'],
  BOOKING_CONFIRMED: ['Lịch hẹn đã được xác nhận', 'Salon đã xác nhận lịch hẹn của bạn.'],
  BOOKING_REMINDER: ['Sắp đến giờ hẹn tại GlowMe', 'Bạn có lịch hẹn trong vòng một giờ tới. Mở chi tiết để kiểm tra thời gian và địa điểm.'],
  BOOKING_REJECTED: ['Lịch hẹn không được xác nhận', 'Salon đã từ chối lịch hẹn. Mở chi tiết để xem thông tin.'],
  BOOKING_CANCELLED: ['Lịch hẹn đã hủy', 'Lịch hẹn đã được hủy. Mở chi tiết để xem thông tin.'],
  BOOKING_CHECKED_IN: ['Đã check-in lịch hẹn', 'Salon đã ghi nhận check-in cho lịch hẹn của bạn.'],
  BOOKING_COMPLETED: ['Lịch hẹn đã hoàn tất', 'Salon đã ghi nhận hoàn tất lịch hẹn. Bạn có thể gửi đánh giá.'],
  BOOKING_NO_SHOW: ['Lịch hẹn được ghi nhận vắng mặt', 'Salon đã ghi nhận vắng mặt. Mở chi tiết để xem thông tin.'],
  BOOKING_EXPIRED: ['Lịch hẹn đã hết hạn giữ chỗ', 'Lịch hẹn chờ xác nhận đã hết hạn giữ chỗ.'],
  BOOKING_CHANGE_REQUESTED: ['Có yêu cầu thay đổi lịch', 'Khách hàng gửi yêu cầu thay đổi lịch hẹn. Mở yêu cầu để xem xét.'],
  BOOKING_CHANGE_APPROVED: ['Yêu cầu thay đổi lịch được duyệt', 'Salon đã duyệt yêu cầu thay đổi lịch. Mở lịch hẹn để xem kết quả.'],
  BOOKING_CHANGE_REJECTED: ['Yêu cầu thay đổi lịch bị từ chối', 'Salon đã từ chối yêu cầu thay đổi lịch. Mở yêu cầu để xem kết quả.'],
  BOOKING_CHANGE_EXPIRED: ['Yêu cầu thay đổi lịch đã hết hạn', 'Yêu cầu thay đổi lịch đã hết hạn. Mở lịch hẹn để xem trạng thái hiện tại.'],
  BUSINESS_REVIEWED: ['Hồ sơ salon đã được xét duyệt', 'Hồ sơ salon đã có kết quả xét duyệt. Mở hồ sơ để xem kết quả.'],
  BRANCH_REVIEWED: ['Hồ sơ chi nhánh đã được xét duyệt', 'Hồ sơ chi nhánh đã có kết quả xét duyệt. Mở hồ sơ để xem kết quả.'],
  BRANCH_CHANGE_SUBMITTED: ['Đã gửi đề nghị thay đổi chi nhánh', 'Chi nhánh tiếp tục dùng thông tin đã duyệt. Mở hồ sơ để theo dõi đề nghị và các lịch cần xử lý.'],
  BRANCH_CHANGE_REVIEWED: ['Đề nghị thay đổi chi nhánh đã được xét duyệt', 'Đề nghị đã có kết quả xét duyệt. Mở hồ sơ chi nhánh để xem thông tin đang áp dụng.'],
  BRANCH_CHANGE_WITHDRAWN: ['Đã rút đề nghị thay đổi chi nhánh', 'Đề nghị đã được rút. Thông tin chi nhánh đang sử dụng được giữ nguyên.'],
});
export function notificationTemplate(event: NotificationEvent) {
  if (!Object.hasOwn(messages, event.eventType) || !isUUID(event.userId) || !isUUID(event.aggregateId) || typeof event.dedupeKey !== 'string' || event.dedupeKey.length < 1 || event.dedupeKey.length > 512) throw new InvalidNotificationEvent();
  const change = event.eventType.startsWith('BOOKING_CHANGE_'), booking = event.eventType.startsWith('BOOKING_');
  if (booking && (!event.bookingId || !isUUID(event.bookingId))) throw new InvalidNotificationEvent();
  if (change ? !event.changeRequestId || !isUUID(event.changeRequestId) || event.aggregateId.toLowerCase() !== event.changeRequestId.toLowerCase()
    : event.changeRequestId !== null || (booking ? event.aggregateId.toLowerCase() !== event.bookingId!.toLowerCase() : event.bookingId !== null)) throw new InvalidNotificationEvent();
  // All text is server-owned. In particular, never copy payload titles, notes,
  // names, contacts, legal documents, consent references, or URLs into inbox.
  const [title, body] = messages[event.eventType];
  return { type: event.eventType, title, body };
}
