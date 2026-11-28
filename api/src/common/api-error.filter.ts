import { ArgumentsHost, BadRequestException, Catch, ConflictException, ExceptionFilter, HttpException, ValidationError } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
const errors: Record<number, { code: string; message: string }> = {
  400: { code: 'BAD_REQUEST', message: 'Invalid request' },
  401: { code: 'UNAUTHORIZED', message: 'Authentication required' },
  402: { code: 'WALLET_BALANCE_INSUFFICIENT', message: 'Số dư khả dụng không đủ để giữ cọc. Vui lòng nạp thêm vào đúng ngăn số dư.' },
  403: { code: 'FORBIDDEN', message: 'Access denied' },
  404: { code: 'NOT_FOUND', message: 'Resource not found' },
  409: { code: 'CONFLICT', message: 'Request conflicts with current state' },
  413: { code: 'PAYLOAD_TOO_LARGE', message: 'Request is too large' },
  415: { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Content-Type must be application/json' },
  429: { code: 'RATE_LIMITED', message: 'Too many requests' },
};
const branchChangeMessages: Readonly<Record<string, string>> = Object.freeze({
  BRANCH_CHANGE_REVIEW_REQUIRED: 'Approved branch information requires a change request',
  BRANCH_CHANGE_PENDING: 'This branch already has a pending change request',
  BRANCH_CHANGE_STALE_BASE: 'Approved branch information changed; reload the request',
  BRANCH_CHANGE_STALE_EVIDENCE: 'Approved branch evidence changed; reload the request',
  BRANCH_CHANGE_ACTIVE_BOOKINGS: 'Resolve affected bookings before applying the location',
  BRANCH_CHANGE_LEGACY_SNAPSHOTS: 'Preserve legacy booking locations before applying the location',
});
const bookingMessages: Readonly<Record<string, string>> = Object.freeze({
  BOOKING_CHECKIN_TOO_EARLY: 'Chưa đến thời gian được check-in. Vui lòng xem mốc check-in trên chi tiết lịch hẹn.',
  BOOKING_NO_SHOW_TOO_EARLY: 'Chưa hết thời gian chờ khách đến muộn. Chỉ được ghi nhận vắng mặt sau giờ hẹn cộng khoảng chờ của chi nhánh.',
  BOOKING_VERSION_CHANGED: 'Lịch hẹn đã được cập nhật. Vui lòng tải lại chi tiết trước khi thao tác.',
  BOOKING_TRANSITION_INVALID: 'Trạng thái hiện tại không cho phép thao tác này. Vui lòng tải lại chi tiết lịch hẹn.',
  PAYMENT_SETUP_REQUIRED: 'Cơ sở chưa cấu hình tài khoản nhận cọc. Vui lòng liên hệ cơ sở.',
  BOOKING_QUOTE_CHANGED: 'Giá, thời lượng hoặc điều khoản đã thay đổi. Vui lòng xem lại trước khi xác nhận.',
  WAITLIST_OFFER_CHANGED: 'Thời lượng của lời mời đã thay đổi. Vui lòng tải lại danh sách chờ.',
  BOOKING_COMMAND_CLOSED: 'Yêu cầu này đã được kiểm tra và chưa tạo lịch. Vui lòng xem lại thông tin trước khi đặt lại.',
});
function branchChangeConflict(exception: unknown, status: number, payload: unknown) {
  if (status !== 409 || !(exception instanceof ConflictException) || !payload || typeof payload !== 'object' || Array.isArray(payload)
    || !('code' in payload) || typeof payload.code !== 'string' || !Object.hasOwn(branchChangeMessages, payload.code)) return null;
  const result: { code: string; message: string; impact?: { changesLocation: true; activeBookings: number; legacyBookingsRequiringSnapshot: number } } = { code: payload.code, message: branchChangeMessages[payload.code] };
  if (['BRANCH_CHANGE_ACTIVE_BOOKINGS', 'BRANCH_CHANGE_LEGACY_SNAPSHOTS'].includes(payload.code) && 'impact' in payload && payload.impact && typeof payload.impact === 'object') {
    const impact = payload.impact as Record<string, unknown>;
    const count = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 2147483647;
    if (impact.changesLocation === true && count(impact.activeBookings) && count(impact.legacyBookingsRequiringSnapshot)) result.impact = { changesLocation: true, activeBookings: impact.activeBookings, legacyBookingsRequiringSnapshot: impact.legacyBookingsRequiringSnapshot };
  }
  return result;
}
export function validationException(input: ValidationError[]) {
  const details: { field: string; rule: string }[] = [];
  const visit = (items: ValidationError[], prefix = '', depth = 0) => {
    if (depth > 10 || details.length >= 100) return;
    for (const item of items) {
      const property = /^[a-zA-Z0-9_]{1,80}$/.test(item.property) ? item.property : 'field';
      const field = prefix ? prefix + '.' + property : property;
      for (const rule of Object.keys(item.constraints ?? {})) { if (details.length >= 100) break; details.push({ field, rule }); }
      if (details.length < 100) visit(item.children ?? [], field, depth + 1);
      if (details.length >= 100) break;
    }
  };
  visit(input);
  return new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Request validation failed', details });
}
@Catch()
export class ApiErrorFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<{ getHeader(name: string): unknown; setHeader(name: string, value: string): void; status(value: number): { json(value: unknown): void } }>();
    const existing = response.getHeader('x-request-id');
    const requestId = typeof existing === 'string' && /^[0-9a-f-]{36}$/.test(existing) ? existing : randomUUID();
    response.setHeader('x-request-id', requestId);
    let status = exception instanceof HttpException ? exception.getStatus() : 500;
    // Express parser errors are not HttpExceptions; never reflect their body or
    // message (JSON parse diagnostics may contain submitted credentials).
    if (!(exception instanceof HttpException) && exception && typeof exception === 'object' && 'type' in exception) {
      if (exception.type === 'entity.parse.failed') status = 400;
      if (exception.type === 'entity.too.large') status = 413;
    }
    // body-parser wraps decompressor errors as HTTP 400 without a `type`.
    // Keep the client error contract while never reflecting compressed bytes,
    // decoder messages, or trusting arbitrary errors' status/code properties.
    if (!(exception instanceof HttpException) && exception instanceof Error
      && 'status' in exception && exception.status === 400 && 'code' in exception
      && (exception.code === 'Z_DATA_ERROR' || exception.code === 'Z_BUF_ERROR')) status = 400;
    const standard = errors[status] ?? { code: status >= 500 ? 'INTERNAL_ERROR' : 'HTTP_ERROR', message: status >= 500 ? 'Internal server error' : 'Request failed' };
    const payload = exception instanceof HttpException ? exception.getResponse() : null;
    const promotion = payload && typeof payload === 'object' && 'code' in payload
      ? status === 400 && exception instanceof BadRequestException && payload.code === 'PROMOTION_CODE_INVALID' ? {code:'PROMOTION_CODE_INVALID',message:'Mã ưu đãi không tồn tại, đã hết hạn hoặc không áp dụng cho lựa chọn này.'}
      : status === 409 && exception instanceof ConflictException && payload.code === 'PROMOTION_CODE_EXISTS' ? {code:'PROMOTION_CODE_EXISTS',message:'Mã ưu đãi đã tồn tại trong doanh nghiệp.'} : null : null;
    const validation = status === 400 && payload && typeof payload === 'object' && 'code' in payload && payload.code === 'VALIDATION_ERROR' && 'details' in payload;
    const booking = status === 409 && exception instanceof ConflictException && payload && typeof payload === 'object' && 'code' in payload
      && typeof payload.code === 'string' && Object.hasOwn(bookingMessages, payload.code) ? { code: payload.code, message: bookingMessages[payload.code] } : null;
    response.status(status).json({ ...(validation ? { code: 'VALIDATION_ERROR', message: 'Request validation failed', details: payload.details } : booking ?? branchChangeConflict(exception, status, payload) ?? promotion ?? standard), requestId });
  }
}
