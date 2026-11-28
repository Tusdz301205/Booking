// Synthetic fixture annotations are not customer-facing appointment notes.
// Keep real reasons (including cancellations/rejections) unchanged.
const fixtureNotes = new Set([
  'DỮ LIỆU TEST: check-in rồi xác nhận hoàn thành dịch vụ.',
  'DỮ LIỆU TEST: đã hoàn thành, chưa đánh giá spa và nhân viên.',
]);
export function bookingDisplayNote(value) {
  if (typeof value !== 'string') return '';
  const text = value.trim();
  return /^MANUAL_SPA_COMPLETION_REVIEW_\d{8}:/.test(text) || fixtureNotes.has(text) ? '' : value;
}
