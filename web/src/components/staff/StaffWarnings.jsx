import {bookingReference} from '../../utils/humanReference';
import React from 'react';

export default function StaffWarnings({result}) {
  const total = result?.conflictCount ?? result?.conflicts?.total ?? 0;
  const items = Array.isArray(result?.conflicts) ? result.conflicts : result?.conflicts?.items ?? [];
  const truncated = result?.conflictsTruncated ?? result?.conflicts?.truncated ?? false;
  if (!total) return null;
  return <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950"><strong>{total} lượt dịch vụ đã đặt bị ảnh hưởng</strong><p className="mt-1">Cảnh báo tại thời điểm lưu. Các lịch hẹn hiện có được giữ nguyên; hãy kiểm tra và xử lý từng lịch phù hợp.</p>{items.length > 0 && <ul className="mt-3 space-y-2">{items.map((item, index) => <li key={`${bookingReference(item)}:${index}`} className="break-words"><span className="font-semibold">Lịch {bookingReference(item)}</span>{item.startAt && <span> · {new Date(item.startAt).toLocaleString('vi-VN', {timeZone: 'Asia/Ho_Chi_Minh'})}</span>}</li>)}</ul>}{truncated && <p className="mt-2">Đang hiển thị {items.length} trong {total} lượt bị ảnh hưởng.</p>}</div>;
}
