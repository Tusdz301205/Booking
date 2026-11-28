import {bookingReference} from '../../utils/humanReference';
import React from 'react';

export default function CalendarWarnings({result}) {
  if (!result || !Number.isInteger(result.conflictCount) || result.conflictCount < 1) return null;
  const format = value => new Intl.DateTimeFormat('vi-VN', {timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short'}).format(new Date(value));
  return <div role="status" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
    <p className="font-semibold">Tại thời điểm lưu thay đổi này, có {result.conflictCount} lịch hẹn bị ảnh hưởng.</p>
    {result.existingBookingsPreserved && <p className="mt-1">Các lịch hẹn được giữ nguyên. Hãy kiểm tra và xử lý theo quy trình lịch hẹn.</p>}
    <ul className="mt-3 space-y-2">{result.conflicts.map(item => <li key={item.id}><strong>{bookingReference(item)}</strong> · {format(item.startAt)} – {format(item.endAt)}</li>)}</ul>
    {result.conflictsTruncated && <p className="mt-2">Chỉ hiển thị {result.conflicts.length} trong {result.conflictCount} lịch bị ảnh hưởng.</p>}
  </div>;
}
