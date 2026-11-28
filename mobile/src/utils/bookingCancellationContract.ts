import type { BookingCancellationInput, BookingCancellationReceipt } from '../types/bookingCancellation';
import { catalogId, integer, invalidCatalog, record, requiredText } from './catalogContract';
import { ApiError } from './requestError';

export function bookingCancellationInput(value: unknown): BookingCancellationInput {
  try {
    const row = record(value);
    if (Object.keys(row).some(key => key !== 'expectedVersion' && key !== 'reason') || typeof row.reason !== 'string') invalidCatalog(400);
    return Object.freeze({ expectedVersion: integer(row.expectedVersion, 0, 2147483646), reason: requiredText(row.reason.normalize('NFC').trim(), 1000) });
  } catch { throw new ApiError('Thông tin hủy lịch chưa hợp lệ. Vui lòng nhập lý do và tải lại lịch hẹn.', 400); }
}
export function bookingCancellationReceipt(value: unknown, bookingId: string, expectedVersion: number): BookingCancellationReceipt {
  const row = record(value), id = catalogId(row.id), version = integer(row.version, 1, 2147483647);
  if (id !== bookingId || row.status !== 'CANCELLED' || version !== expectedVersion + 1) invalidCatalog();
  return Object.freeze({ id, status: 'CANCELLED', version });
}
