import React, {useState} from 'react';
import {staffApi} from '../../api/apiClient';
import {useStaffResource} from '../../hooks/useStaffResource';
import StaffWarnings from './StaffWarnings';
import {Button, Card, EmptyState, ErrorState, Input, Skeleton} from '../ui';

const days = ['Chủ nhật', 'Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy'];
const blank = () => ({startTime: '', endTime: ''});
export function staffHoursDraft(value) {
  return days.map((_, dayOfWeek) => {
    const day = value?.days?.find(item => item.dayOfWeek === dayOfWeek);
    return {dayOfWeek, isOff: day?.isOff ?? true, intervals: day?.intervals?.map(item => ({startTime: item.startTime, endTime: item.endTime})) ?? []};
  });
}
export function staffHoursPayload(rows) {
  if (!Array.isArray(rows) || rows.length !== 7 || new Set(rows.map(d => d.dayOfWeek)).size !== 7) throw new Error('Cần cấu hình đủ bảy ngày trong tuần.');
  const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  return rows.map(day => {
    if (!Number.isInteger(day.dayOfWeek) || day.dayOfWeek < 0 || day.dayOfWeek > 6 || typeof day.isOff !== 'boolean' || !Array.isArray(day.intervals)) throw new Error('Ngày làm việc chưa hợp lệ.');
    if (day.isOff) return {dayOfWeek: day.dayOfWeek, isOff: true, intervals: []};
    if (!day.intervals.length || day.intervals.length > 24) throw new Error(`${days[day.dayOfWeek]} cần từ 1 đến 24 khoảng giờ.`);
    const intervals = day.intervals.map(item => {
      if (!clock.test(item.startTime) || !(clock.test(item.endTime) || item.endTime === '24:00') || item.startTime >= item.endTime) throw new Error(`Khoảng giờ ${days[day.dayOfWeek]} chưa hợp lệ.`);
      return {startTime: item.startTime, endTime: item.endTime};
    }).sort((a, b) => a.startTime.localeCompare(b.startTime));
    if (intervals.some((item, index) => index > 0 && item.startTime < intervals[index - 1].endTime)) throw new Error(`Các khoảng giờ ${days[day.dayOfWeek]} bị chồng lấn.`);
    return {dayOfWeek: day.dayOfWeek, isOff: false, intervals};
  });
}
export default function StaffHoursPanel({businessId, branchId, staffId, onBusyChange}) {
  const [draft, setDraft] = useState(null), [validation, setValidation] = useState('');
  const resource = useStaffResource({businessId, branchId, staffId, read: () => staffApi.getHours(staffId)});
  const rows = draft?.key === resource.key ? draft.rows : staffHoursDraft(resource.value), locked = !resource.ready || resource.busy;
  const change = (dayOfWeek, update) => {if (resource.canEdit()) setDraft(s => ({key: resource.key, rows: (s?.key === resource.key ? s.rows : staffHoursDraft(resource.value)).map(day => day.dayOfWeek === dayOfWeek ? update(day) : day)}));};
  const clockChange = (day, index, field, value) => change(day, item => ({...item, intervals: item.intervals.map((interval, n) => n === index ? {...interval, [field]: value} : interval)}));
  const save = async event => {
    event.preventDefault();if (!resource.canEdit()) return;
    let body;try {body = staffHoursPayload(rows);setValidation('');} catch (error) {setValidation(error.message);return;}
    onBusyChange?.(true);try {if (await resource.mutate(() => staffApi.saveHours(staffId, body), 'Đã lưu giờ làm nhân viên')) setDraft(null);} finally {onBusyChange?.(false);}
  };
  return <Card className="p-5"><h2 className="font-bold">Giờ làm nhân viên</h2><p className="mt-1 text-sm text-[var(--bb-muted)]">Theo giờ TP. Hồ Chí Minh. Có thể thêm nhiều khoảng giờ trong một ngày; lịch đã đặt được giữ nguyên.</p><div className="mt-4 space-y-4"><StaffWarnings result={resource.lastMutation}/>
    {!resource.allowed ? <EmptyState title="Bạn không có quyền quản lý giờ làm"/> : resource.error ? <ErrorState message={resource.error} onRetry={resource.reload}/> : resource.loading ? <Skeleton rows={7}/> : <>
      <p role="status" className="text-sm text-[var(--bb-muted)]">{resource.value.configured ? 'Đã thiết lập giờ làm.' : 'Chưa thiết lập giờ làm. Các ô trống bên dưới là bản nháp chưa lưu.'}</p>
      <form onSubmit={save} className="space-y-3">{rows.map(day => <div key={day.dayOfWeek} className="grid gap-3 rounded-xl border border-[var(--bb-border)] p-4 sm:grid-cols-[140px_1fr]"><label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" aria-label={`Làm việc ${days[day.dayOfWeek]}`} disabled={locked} checked={!day.isOff} onChange={event => change(day.dayOfWeek, item => ({...item, isOff: !event.target.checked, intervals: event.target.checked ? item.intervals.length ? item.intervals : [blank()] : []}))}/>{days[day.dayOfWeek]}</label>
        {day.isOff ? <p className="text-sm text-[var(--bb-muted)]">Nghỉ</p> : <div className="space-y-3">{day.intervals.map((interval, index) => <div key={index} className="flex flex-wrap items-center gap-2"><Input type="time" aria-label={`Bắt đầu ${days[day.dayOfWeek]} ${index + 1}`} required disabled={locked} className="max-w-36" value={interval.startTime} onChange={event => clockChange(day.dayOfWeek, index, 'startTime', event.target.value)}/><span>–</span><Input type="time" aria-label={`Kết thúc ${days[day.dayOfWeek]} ${index + 1}`} required={interval.endTime !== '24:00'} disabled={locked || interval.endTime === '24:00'} className="max-w-36" value={interval.endTime === '24:00' ? '' : interval.endTime} onChange={event => clockChange(day.dayOfWeek, index, 'endTime', event.target.value)}/><label className="flex items-center gap-2 text-xs"><input type="checkbox" aria-label={`Kết thúc lúc 24:00 ${days[day.dayOfWeek]} ${index + 1}`} disabled={locked} checked={interval.endTime === '24:00'} onChange={event => clockChange(day.dayOfWeek, index, 'endTime', event.target.checked ? '24:00' : '')}/>24:00</label><Button variant="ghost" size="sm" disabled={locked} onClick={() => change(day.dayOfWeek, item => ({...item, intervals: item.intervals.filter((_, n) => n !== index)}))}>Gỡ khoảng {index + 1}</Button></div>)}<Button variant="secondary" size="sm" disabled={locked || day.intervals.length >= 24} onClick={() => change(day.dayOfWeek, item => item.intervals.length < 24 ? {...item, intervals: [...item.intervals, blank()]} : item)}>Thêm khoảng {days[day.dayOfWeek]}</Button></div>}
      </div>)}{validation && <p role="alert" className="text-sm text-[var(--bb-danger)]">{validation}</p>}{resource.mutationError && <p role="alert" className="text-sm text-[var(--bb-danger)]">{resource.mutationError}</p>}<div className="flex justify-end gap-2"><Button variant="secondary" disabled={locked} onClick={() => {if (resource.canEdit()) {setDraft(null);setValidation('');}}}>Bỏ bản nháp giờ làm</Button><Button type="submit" disabled={locked} loading={resource.busy}>Lưu giờ làm nhân viên</Button></div></form>
    </>}
  </div></Card>;
}
