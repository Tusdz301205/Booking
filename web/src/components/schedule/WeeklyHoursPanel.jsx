import React, {useEffect, useState} from 'react';
import {branchScheduleApi} from '../../api/apiClient';
import {useBranchSchedule} from '../../hooks/useBranchSchedule';
import {Button, Card, EmptyState, ErrorState, Input, Skeleton} from '../ui';
import CalendarWarnings from './CalendarWarnings';
import {Clock3,Save} from 'lucide-react';

const labels = ['Chủ nhật', 'Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy'];
export function weeklyDraft(value) {
  return Array.from({length: 7}, (_, dayOfWeek) => {
    const row = value?.days?.find(item => item.dayOfWeek === dayOfWeek);
    return {dayOfWeek, isOff: row?.isOff ?? true, openTime: row?.openTime ?? '', closeTime: row?.closeTime ?? ''};
  });
}
export function weeklyPayload(rows) {
  const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  if (rows.length !== 7 || new Set(rows.map(row => row.dayOfWeek)).size !== 7) throw new Error('Cần đủ bảy ngày trong tuần.');
  return rows.map(row => {
    if (row.isOff) return {dayOfWeek: row.dayOfWeek, isOff: true};
    if (!clock.test(row.openTime) || !(clock.test(row.closeTime) || row.closeTime === '24:00') || row.openTime >= row.closeTime) throw new Error(`Giờ mở và đóng cửa của ${labels[row.dayOfWeek]} chưa hợp lệ.`);
    return {...row};
  });
}
export default function WeeklyHoursPanel({businessId, branchId, disabled = false}) {
  const editor = useBranchSchedule({businessId, branchId, disabled, read: () => branchScheduleApi.getHours(branchId)});
  const [draft, setDraft] = useState({source: null, rows: []}), [validation, setValidation] = useState('');
  useEffect(() => {setDraft({source: editor.value, rows: weeklyDraft(editor.value)}); setValidation('');}, [editor.value]);
  const ready = editor.ready && draft.source === editor.value, locked = disabled || editor.busy || !ready;
  const change = (day, patch) => {if (!locked && editor.canEdit()) setDraft(s => ({...s, rows: s.rows.map(row => row.dayOfWeek === day ? {...row, ...patch} : row)}));};
  const preset = lastDay => {
    if(locked || !editor.canEdit())return;
    setDraft(s=>({...s,rows:s.rows.map(row=>({...row,isOff:lastDay!==7&&(row.dayOfWeek===0||row.dayOfWeek>lastDay),openTime:row.openTime||'09:00',closeTime:row.closeTime||'18:00'}))}));
    setValidation('');
  };
  const save = async event => {
    event.preventDefault(); if (locked || !editor.canEdit()) return;
    let days; try {days = weeklyPayload(draft.rows); setValidation('');} catch (error) {setValidation(error.message); return;}
    await editor.mutate(() => branchScheduleApi.saveHours(branchId, days), 'Đã lưu giờ mở cửa');
  };
  const openingDays=draft.rows.filter(row=>!row.isOff).length;
  return <Card className="bb-weekly-hours p-5"><div className="bb-weekly-hours__heading"><div><h2 className="font-bold">Lịch mở cửa hàng tuần</h2><p className="mt-1 text-sm text-[var(--bb-muted)]">Lịch này lặp lại mỗi tuần. Ngày nghỉ và giờ đặc biệt được ưu tiên áp dụng.</p></div>{ready&&<span>{openingDays} ngày mở · {7-openingDays} ngày nghỉ</span>}</div><div className="mt-4 space-y-4">
    <CalendarWarnings result={editor.lastMutation}/>
    {!editor.allowed ? <EmptyState title="Bạn không có quyền cấu hình chi nhánh"/> : editor.error ? <ErrorState message={editor.error} onRetry={editor.reload}/> : editor.loading || !ready ? <Skeleton rows={7}/> : <form onSubmit={save} className="space-y-4">
      {!editor.value.configured && <p role="status" className="text-sm text-[var(--bb-muted)]">Chưa thiết lập giờ mở cửa. Chọn ngày, nhập giờ và lưu để áp dụng.</p>}
      <div className="bb-weekly-hours__presets"><span>Mở nhanh</span>{[[5,'Thứ 2 – Thứ 6'],[6,'Thứ 2 – Thứ 7'],[7,'Cả tuần']].map(([day,label])=><Button key={day} size="sm" variant="secondary" disabled={locked} onClick={()=>preset(day)}>{label}</Button>)}<small>Ngày chưa có giờ sẽ dùng 09:00 – 18:00. Bấm lưu để áp dụng.</small></div>
      <div className="bb-weekly-hours__rows">{[1,2,3,4,5,6,0].map(day=>draft.rows.find(row=>row.dayOfWeek===day)).filter(Boolean).map(row => <div key={row.dayOfWeek} className={`bb-weekly-hours__row${row.isOff?' is-off':''}`}>
        <strong>{labels[row.dayOfWeek]}</strong><label className="bb-weekly-hours__toggle"><input type="checkbox" aria-label={`Mở cửa ${labels[row.dayOfWeek]}`} checked={!row.isOff} disabled={locked} onChange={event => change(row.dayOfWeek, {isOff: !event.target.checked,openTime:row.openTime||'09:00',closeTime:row.closeTime||'18:00'})}/>{row.isOff?'Nghỉ':'Mở cửa'}</label>
        {row.isOff?<span className="bb-weekly-hours__closed">Không nhận lịch</span>:<div className="bb-weekly-hours__interval"><label><span>Giờ mở</span><Input type="time" aria-label={`Giờ mở ${labels[row.dayOfWeek]}`} disabled={locked} value={row.openTime} onChange={event => change(row.dayOfWeek, {openTime: event.target.value})}/></label><span aria-hidden="true">–</span><label><span>Giờ đóng</span><Input type="time" aria-label={`Giờ đóng ${labels[row.dayOfWeek]}`} disabled={locked || row.closeTime === '24:00'} value={row.closeTime === '24:00' ? '' : row.closeTime} onChange={event => change(row.dayOfWeek, {closeTime: event.target.value})}/></label><label className="bb-weekly-hours__midnight"><input type="checkbox" aria-label={`Đóng lúc 24:00 ${labels[row.dayOfWeek]}`} disabled={locked} checked={row.closeTime === '24:00'} onChange={event => change(row.dayOfWeek, {closeTime: event.target.checked ? '24:00' : '18:00'})}/>Đến 24:00</label></div>}
      </div>)}</div>
      <p className="bb-weekly-hours__hint"><Clock3 size={15} aria-hidden="true"/>Giờ đóng phải sau giờ mở trong cùng ngày. Toàn bộ dịch vụ phải kết thúc trong giờ hoạt động.</p>
      {(validation || editor.mutationError) && <p role="alert" className="text-sm text-[var(--bb-danger)]">{validation || editor.mutationError}</p>}
      <div className="bb-weekly-hours__footer"><span>Thay đổi giờ không tự hủy lịch hẹn đã đặt.</span><Button variant="secondary" disabled={locked} onClick={editor.reload}>Tải lại</Button><Button type="submit" loading={editor.busy} disabled={locked}><Save size={15} aria-hidden="true"/>Lưu giờ hoạt động</Button></div>
    </form>}
  </div></Card>;
}
