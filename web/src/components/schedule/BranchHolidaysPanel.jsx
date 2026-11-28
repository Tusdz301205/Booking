import {useAuthStore} from '../../store/authStore';
import {calendarDayLabel} from '../appointments/calendarModel';
import React, {useState} from 'react';
import {branchScheduleApi} from '../../api/apiClient';
import {useBranchSchedule} from '../../hooks/useBranchSchedule';
import {Button, Card, Dialog, EmptyState, ErrorState, Field, Input, Select, Skeleton} from '../ui';
import CalendarWarnings from './CalendarWarnings';

export function validCalendarDate(value) {
  const date = new Date(value + 'T00:00:00Z');
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number(value.slice(0, 4)) > 0 && Number.isFinite(+date) && date.toISOString().slice(0, 10) === value;
}
export function validateHolidayRange({from, to}) {
  if (!validCalendarDate(from) || !validCalendarDate(to) || to < from || +new Date(to) - +new Date(from) > 366 * 86400000) throw new Error('Chọn khoảng ngày hợp lệ, tối đa 366 ngày.');
}
export function holidayPayload(form, range) {
  if (!validCalendarDate(form.date) || form.date < range.from || form.date > range.to) throw new Error('Ngày cần lưu phải hợp lệ và nằm trong khoảng đang xem.');
  if (!['CLOSED', 'OVERRIDE'].includes(form.mode)) throw new Error('Chọn hình thức nghỉ hoặc giờ đặc biệt.');
  if (form.reason.trim().length > 500) throw new Error('Lý do không quá 500 ký tự.');
  if (form.mode === 'CLOSED') return {mode: 'CLOSED', reason: form.reason.trim()};
  const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  if (!clock.test(form.openTime) || !(clock.test(form.closeTime) || form.closeTime === '24:00') || form.openTime >= form.closeTime) throw new Error('Giờ mở và đóng cửa chưa hợp lệ.');
  return {mode: 'OVERRIDE', openTime: form.openTime, closeTime: form.closeTime, reason: form.reason.trim()};
}
const initialRange = () => {const today = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);return {from: today, to: new Date(+new Date(today) + 30 * 86400000).toISOString().slice(0, 10)};};
const blank = () => ({date: '', mode: 'CLOSED', openTime: '', closeTime: '', reason: '', editing: false});

export default function BranchHolidaysPanel({businessId, branchId, disabled = false}) {
  const [range, setRange] = useState(initialRange), [filter, setFilter] = useState(initialRange), [form, setForm] = useState(blank), [validation, setValidation] = useState(''), [removing, setRemoving] = useState(null);
  const editor = useBranchSchedule({businessId, branchId, disabled, resourceKey: `${range.from}:${range.to}`, read: () => branchScheduleApi.getHolidays(branchId, range)});
  const sessionScope=useAuthStore(state=>JSON.stringify([state.user?.id,state.user?.sessionId,state.contextRevision??0,state.activeContext().tenantId]));
  const frameScope=JSON.stringify([sessionScope,businessId,branchId,editor.allowed]);
  const [settled,setSettled]=useState(null);
  if(settled&&settled.scope!==frameScope)setSettled(null);
  if(editor.ready&&(settled?.scope!==frameScope||settled?.value!==editor.value||settled?.range!==range))setSettled({scope:frameScope,value:editor.value,range});
  const frame=editor.ready?{value:editor.value,range}:editor.loading&&editor.allowed&&settled?.scope===frameScope?settled:null;
  const shown=frame?.value,shownRange=frame?.range??range;
  const locked = disabled || editor.busy || !editor.ready;
  const change = field => event => {if (!locked && editor.canEdit()) setForm(s => ({...s, [field]: event.target.value}));};
  const search = event => {
    event.preventDefault(); if (locked || !editor.canEdit()) return;
    try {validateHolidayRange(filter); setValidation(''); setRemoving(null); if (range.from === filter.from && range.to === filter.to) void editor.reload(); else {setForm(blank());setRange({...filter});}} catch (error) {setValidation(error.message);}
  };
  const save = async event => {
    event.preventDefault(); if (locked || !editor.canEdit()) return;
    let body; try {body = holidayPayload(form, range); setValidation('');} catch (error) {setValidation(error.message); return;}
    if (await editor.mutate(() => branchScheduleApi.saveHoliday(branchId, form.date, body), 'Đã lưu ngày nghỉ / giờ đặc biệt')) setForm(blank());
  };
  const remove = async () => {
    if (locked || !removing || !editor.canEdit()) return;
    if (await editor.mutate(() => branchScheduleApi.removeHoliday(branchId, removing.date), 'Đã gỡ ngày đặc biệt')) {setRemoving(null); setForm(blank());}
  };
  return <Card key={frameScope} preserveHeight className="bb-holiday-panel p-5" aria-busy={editor.loading} data-updating={Boolean(editor.loading&&frame)}><h2 className="font-bold">Ngày nghỉ / giờ đặc biệt</h2><p className="mt-1 text-sm text-[var(--bb-muted)]">Theo ngày tại TP. Hồ Chí Minh. Gỡ ngày đặc biệt sẽ áp dụng lại giờ tuần.</p><div className="mt-4 space-y-4">
    <CalendarWarnings result={editor.lastMutation}/>
    {!editor.allowed ? <EmptyState title="Bạn không có quyền cấu hình chi nhánh"/> : <>
      <form onSubmit={search} className="grid gap-4 sm:grid-cols-[1fr_1fr_auto]"><Field label="Từ ngày"><Input type="date" required disabled={disabled || editor.busy || editor.loading} value={filter.from} onChange={event => {if (!editor.busy && editor.canEdit()) setFilter(s => ({...s, from: event.target.value}));}}/></Field><Field label="Đến ngày"><Input type="date" required min={filter.from} disabled={disabled || editor.busy || editor.loading} value={filter.to} onChange={event => {if (!editor.busy && editor.canEdit()) setFilter(s => ({...s, to: event.target.value}));}}/></Field><Field className="bb-holiday-search-action" label={<span aria-hidden="true">&nbsp;</span>}><Button type="submit" disabled={locked}>Xem ngày đặc biệt</Button></Field></form>
      {validation && <p role="alert" className="text-sm text-[var(--bb-danger)]">{validation}</p>}
      {editor.error ? <ErrorState message={editor.error} onRetry={editor.reload}/> : !frame ? <Skeleton rows={3}/> : <>
        <p className="bb-holiday-summary text-xs text-[var(--bb-muted)]">Tổng {shown.total} ngày trong khoảng {calendarDayLabel(shownRange.from)} – {calendarDayLabel(shownRange.to)}<span role="status">{editor.loading?'Đang cập nhật…':''}</span></p>
        {shown.truncated && <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Chỉ hiển thị {shown.items.length} trong {shown.total} ngày. Thu hẹp khoảng ngày để xem đủ.</p>}
        {!shown.items.length ? <EmptyState title="Chưa có ngày đặc biệt" description="Lịch tuần được áp dụng cho khoảng ngày này."/> : <div className="space-y-3">{shown.items.map(item => <article key={item.date} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--bb-border)] p-4"><div><strong>{calendarDayLabel(item.date)}</strong><p className="mt-1 text-sm">{item.mode === 'CLOSED' ? 'Đóng cửa cả ngày' : `${item.openTime} – ${item.closeTime}`}</p>{item.reason && <p className="mt-1 text-sm text-[var(--bb-muted)]">{item.reason}</p>}</div><div className="flex gap-2"><Button variant="secondary" disabled={locked} onClick={() => {if (editor.canEdit()) {setForm({date: item.date, mode: item.mode, openTime: item.openTime ?? '', closeTime: item.closeTime ?? '', reason: item.reason ?? '', editing: true}); setValidation('');}}}>Sửa ngày</Button><Button variant="danger" disabled={locked} onClick={() => {if (editor.canEdit()) setRemoving(item);}}>Gỡ ngày</Button></div></article>)}</div>}
        <form onSubmit={save} className="grid gap-4 rounded-xl border border-[var(--bb-border)] p-4 sm:grid-cols-2">
          <Field label="Ngày đặc biệt" required><Input type="date" required min={range.from} max={range.to} disabled={locked || form.editing} value={form.date} onChange={change('date')}/></Field>
          <Field label="Hình thức"><Select disabled={locked} value={form.mode} onChange={change('mode')}><option value="CLOSED">Đóng cửa cả ngày</option><option value="OVERRIDE">Giờ mở cửa đặc biệt</option></Select></Field>
          {form.mode === 'OVERRIDE' && <><Field label="Giờ mở đặc biệt" required><Input type="time" required disabled={locked} value={form.openTime} onChange={change('openTime')}/></Field><div><Field label="Giờ đóng đặc biệt"><Input type="time" required={form.closeTime !== '24:00'} disabled={locked || form.closeTime === '24:00'} value={form.closeTime === '24:00' ? '' : form.closeTime} onChange={change('closeTime')}/></Field><label className="flex items-center gap-2 text-xs"><input type="checkbox" disabled={locked} checked={form.closeTime === '24:00'} onChange={event => {if (editor.canEdit()) setForm(s => ({...s, closeTime: event.target.checked ? '24:00' : ''}));}}/>Đóng đặc biệt lúc 24:00</label></div></>}
          <Field label="Lý do" className="sm:col-span-2"><Input maxLength={500} disabled={locked} value={form.reason} onChange={change('reason')}/></Field>
          {editor.mutationError && <p role="alert" className="sm:col-span-2 text-sm text-[var(--bb-danger)]">{editor.mutationError}</p>}
          <div className="flex flex-wrap justify-end gap-2 sm:col-span-2"><Button variant="secondary" disabled={locked} onClick={() => {if (editor.canEdit()) {setForm(blank()); setValidation('');}}}>Nhập ngày khác</Button><Button type="submit" loading={editor.busy} disabled={locked}>Lưu ngày đặc biệt</Button></div>
        </form>
      </>}
    </>}
  </div><Dialog open={Boolean(removing) && editor.ready} onClose={() => {if (editor.canEdit()) setRemoving(null);}} title="Gỡ ngày đặc biệt" description={removing && editor.ready ? `Gỡ cấu hình ngày ${removing.date} và áp dụng lại giờ tuần. Lịch hẹn hiện có được giữ nguyên.` : ''} footer={<><Button variant="secondary" disabled={locked} onClick={() => {if (editor.canEdit()) setRemoving(null);}}>Quay lại</Button><Button variant="danger" loading={editor.busy} disabled={locked} onClick={remove}>Xác nhận gỡ ngày</Button></>}/></Card>;
}
