import React, {useRef, useState} from 'react';
import {Button, Dialog, Field, Textarea} from '../ui';

export const BOOKING_ACTIONS = {
  CONFIRMED: {label: 'Xác nhận lịch hẹn', permission: 'booking.confirm', method: 'updateStatus'},
  REJECTED: {label: 'Từ chối lịch hẹn', permission: 'booking.reject', method: 'updateStatus', reason: true},
  CHECKED_IN: {label: 'Ghi nhận check-in', permission: 'booking.checkin', method: 'checkIn'},
  COMPLETED: {label: 'Hoàn tất lịch hẹn', permission: 'booking.complete', method: 'updateStatus'},
  CANCELLED: {label: 'Hủy lịch hẹn', permission: 'booking.cancel', method: 'cancel', reason: true},
  NO_SHOW: {label: 'Ghi nhận khách không đến', permission: 'booking.noShow', method: 'noShow', acknowledgement: true},
};
const STATES = {PENDING: ['CONFIRMED','REJECTED'], CONFIRMED: ['CHECKED_IN','CANCELLED','NO_SHOW'], CHECKED_IN: ['COMPLETED','CANCELLED']};
export function bookingActions(booking, can, context) {
  if (booking?.branch?.id !== context.branchId || booking.branch.business.id !== context.businessId) return [];
  return (STATES[booking.status] ?? []).filter(action => can(BOOKING_ACTIONS[action].permission, context));
}
export function bookingDecisionPayload(action, expectedVersion, reason = '', acknowledged = false) {
  const decision = BOOKING_ACTIONS[action], text = reason.normalize('NFC').trim();
  if (!decision || !Number.isInteger(expectedVersion) || expectedVersion < 0 || expectedVersion > 2147483646) throw new Error('Lịch hẹn hoặc phiên bản chưa hợp lệ.');
  if (text.length > 1000 || decision.reason && !text) throw new Error('Nhập lý do hợp lệ, tối đa 1000 ký tự.');
  if (decision.acknowledgement && !acknowledged) throw new Error('Xác nhận đã kiểm tra khách chưa đến trước khi ghi nhận.');
  return {...(decision.method === 'updateStatus' ? {status: action} : {}), expectedVersion, ...(text ? {reason: text} : {})};
}

export default function BookingDecision({action, expectedVersion, busy, stale, tooEarly=false, availableAt, canEdit, error, onClose, onReload, onConfirm}) {
  const [reason, setReason] = useState(''), [acknowledged, setAcknowledged] = useState(false), [validation, setValidation] = useState(''), pending = useRef(busy);pending.current = busy;
  const decision = BOOKING_ACTIONS[action], editable = () => !pending.current && !stale && !tooEarly && canEdit(), close = () => {if (!pending.current && canEdit()) onClose();};
  const save = event => {event.preventDefault();if (!editable()) return;try {const body = bookingDecisionPayload(action, expectedVersion, reason, acknowledged);setValidation('');void onConfirm(body);} catch (problem) {setValidation(problem.message);}};
  return <Dialog open onClose={close} title={decision.label} description="Thao tác áp dụng cho toàn bộ lịch hẹn và được ghi vào lịch sử." footer={<><Button variant="secondary" disabled={busy} onClick={close}>Quay lại</Button><Button type="submit" form="booking-decision-form" variant={action === 'CANCELLED' || action === 'REJECTED' ? 'danger' : 'primary'} loading={busy} disabled={busy || stale || tooEarly}>Xác nhận thao tác</Button></>}><form id="booking-decision-form" onSubmit={save} className="space-y-4">{tooEarly&&availableAt&&<p role="status">Chỉ được ghi nhận khách không đến từ {new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit',day:'2-digit',month:'2-digit',year:'numeric'}).format(new Date(availableAt))}.</p>}<Field label="Lý do" required={decision.reason}><Textarea maxLength={1000} required={decision.reason} disabled={busy || stale} value={reason} onChange={event => {if (editable()) setReason(event.target.value);}}/></Field>{decision.acknowledgement && <label className="flex items-start gap-3 text-sm text-zinc-700"><input type="checkbox" className="mt-1" disabled={busy || stale} checked={acknowledged} onChange={event => {if (editable()) setAcknowledged(event.target.checked);}}/><span>Tôi đã kiểm tra khách chưa đến. Hệ thống sẽ kiểm tra khoảng chờ của chi nhánh trước khi ghi nhận. Nếu đề nghị hủy muộn đã hết hạn, hệ thống giữ điểm hủy muộn và không cộng thêm điểm vắng.</span></label>}{stale && <p role="alert" className="text-sm text-[var(--bb-danger)]">Lịch hẹn đã thay đổi. Quay lại để xem phiên bản mới và chọn lại thao tác.</p>}{validation && <p role="alert" className="text-sm text-[var(--bb-danger)]">{validation}</p>}{error && <p role="alert" className="text-sm text-[var(--bb-danger)]">{error}</p>}<Button variant="ghost" disabled={busy} onClick={() => {if (!pending.current && canEdit()) onReload();}}>Tải lại chi tiết</Button></form></Dialog>;
}
