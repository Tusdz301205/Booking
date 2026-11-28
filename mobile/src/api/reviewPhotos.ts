import { apiRequest, assertApiSessionCurrent, captureApiSession } from './client';
import { catalogId, record } from '../utils/catalogContract';
import { ApiError } from '../utils/requestError';

export type ReviewPhotoFile = Readonly<{ uri: string; name: string; mimeType: string; size?: number }>;
export const reviewPhotoFile = (file: ReviewPhotoFile): ReviewPhotoFile => {
  if (!/^(file|content|blob):/.test(file.uri) || !['image/jpeg', 'image/png', 'image/webp'].includes(file.mimeType)
    || file.size !== undefined && (!Number.isSafeInteger(file.size) || file.size <= 0 || file.size > 8 * 1024 * 1024))
    throw new ApiError('Chọn ảnh JPG, PNG hoặc WebP, tối đa 8 MB mỗi ảnh.', 400);
  return Object.freeze({ ...file, name: 'review.' + ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[file.mimeType]) });
};
export async function uploadReviewPhoto(bookingId: string, file: ReviewPhotoFile, signal: AbortSignal) {
  const id = catalogId(bookingId, 400), value = reviewPhotoFile(file), lease = captureApiSession();
  const form = new FormData();
  // Native FormData streams the local file; do not set a multipart boundary manually.
  form.append('file', { uri: value.uri, name: value.name, type: value.mimeType } as unknown as Blob);
  const raw = await apiRequest<unknown>(`/reviews/booking/${id}/photos`, { method: 'POST', body: form, signal }, 'customer.review');
  assertApiSessionCurrent(lease);
  if (signal.aborted) throw new ApiError('Đã dừng tải ảnh.', 0);
  const row = record(raw);
  if (row.mimeType !== value.mimeType || !Number.isSafeInteger(row.sizeBytes) || (row.sizeBytes as number) < 1 || (row.sizeBytes as number) > 8 * 1024 * 1024 || value.size !== undefined && row.sizeBytes !== value.size) throw new ApiError('Chưa xác minh được ảnh đã tải. Vui lòng thử lại.', 502);
  return Object.freeze({ id: catalogId(row.id), mediaId: catalogId(row.mediaId) });
}
