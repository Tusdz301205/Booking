import '../../styles/owner-staff.css';
import React, {useState} from 'react';
import {staffApi} from '../../api/apiClient';
import {useStaffResource} from '../../hooks/useStaffResource';
import StaffWarnings from './StaffWarnings';
import {Button, Card, Dialog, ErrorState, Field, Input, Skeleton} from '../ui';

export function timeOffInstant(value) {
  const parts = /^(\d{4}-\d{2}-\d{2})T((?:[01]\d|2[0-3]):[0-5]\d)(?::([0-5]\d)(?:\.(\d{1,3}))?)?$/.exec(value);
  if (!parts || Number(value.slice(0, 4)) < 1) throw new Error('Chọn ngày và giờ hợp lệ tại TP. Hồ Chí Minh.');
  const local = `${parts[1]}T${parts[2]}:${parts[3] ?? '00'}.${(parts[4] ?? '').padEnd(3, '0')}`, instant = new Date(local + '+07:00');
  if (!Number.isFinite(+instant) || new Date(+instant + 7 * 3600000).toISOString().slice(0, -1) !== local) throw new Error('Ngày hoặc giờ chưa hợp lệ.');
  return local + '+07:00';
}
export function timeOffLocal(value) {
  const date = new Date(value);
  return Number.isFinite(+date) ? new Date(+date + 7 * 3600000).toISOString().slice(0, -1).replace(/\.000$/, '') : '';
}
export function timeOffRange(form) {
  const from = timeOffInstant(form.from), to = timeOffInstant(form.to), duration = +new Date(to) - +new Date(from);
  if (duration <= 0 || duration > 366 * 86400000) throw new Error('Khoảng xem phải lớn hơn 0 và tối đa 366 ngày.');
  return {from, to};
}
export function timeOffPayload(form) {
  const startsAt = timeOffInstant(form.startsAt), endsAt = timeOffInstant(form.endsAt), duration = +new Date(endsAt) - +new Date(startsAt), reason = form.reason.trim();
  if (duration <= 0 || duration > 366 * 86400000) throw new Error('Khoảng nghỉ phải lớn hơn 0 và tối đa 366 ngày.');
  if (reason.length > 500) throw new Error('Lý do tối đa 500 ký tự.');
  return {startsAt, endsAt, reason};
}
const initialRange = () => {const now = new Date(Date.now() + 7 * 3600000), from = now.toISOString().slice(0, 10) + 'T00:00:00', to = new Date(+new Date(now.toISOString().slice(0, 10)) + 30 * 86400000).toISOString().slice(0, 10) + 'T00:00:00';return {from, to};};
const blank = () => ({startsAt: '', endsAt: '', reason: '', id: null});

export default function StaffTimeOffPanel({businessId, branchId, staffId, onBusyChange}) {
  const [range, setRange] = useState(initialRange), [filter, setFilter] = useState(initialRange), [page, setPage] = useState(1), [draft, setDraft] = useState(null), [validation, setValidation] = useState(''), [removing, setRemoving] = useState(null);
  const resource = useStaffResource({businessId, branchId, staffId, resourceKey: JSON.stringify([range, page]), read: () => staffApi.getTimeOff(staffId, {...timeOffRange(range), page})});
  const form = draft?.key === resource.key ? draft : {...blank(), key: resource.key}, target = removing?.key === resource.key ? removing.item : null, locked = !resource.ready || resource.busy;
  const run = async (operation, message) => {if (!resource.canEdit()) return false;onBusyChange?.(true);try {return await resource.mutate(operation, message);} finally {onBusyChange?.(false);}};
  const change = field => event => {if (resource.canEdit()) setDraft(s => ({...(s?.key === resource.key ? s : {...blank(), key: resource.key}), [field]: event.target.value}));};
  const apply = event => {event.preventDefault();if (!resource.canEdit()) return;try {timeOffRange(filter);setValidation('');setDraft(null);setRemoving(null);if (page === 1 && range.from === filter.from && range.to === filter.to) void resource.reload();else {setRange({...filter});setPage(1);}} catch (error) {setValidation(error.message);}};
  const save = async event => {
    event.preventDefault();if (!resource.canEdit()) return;
    let body;try {body = timeOffPayload(form);setValidation('');} catch (error) {setValidation(error.message);return;}
    if (await run(() => form.id ? staffApi.updateTimeOff(staffId, form.id, body) : staffApi.createTimeOff(staffId, body), 'Đã lưu lịch nghỉ nhân viên')) setDraft(null);
  };
  const remove = async () => {if (target && await run(() => staffApi.removeTimeOff(staffId, target.id), 'Đã gỡ lịch nghỉ nhân viên')) {setRemoving(null);if (form.id === target.id) setDraft(null);}};
  const editing=draft?.key===resource.key;
  const dateLabel=value=>new Date(value).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});
  const closeEditor=()=>{if(resource.canEdit()){setDraft(null);setValidation('');resource.clearMutationError();}};
  return <Card className="bb-staff-time-off p-4 sm:p-5">
    <header className="bb-staff-panel-heading"><div><h2 className="font-bold">Lịch nghỉ nhân viên</h2><p className="mt-1 text-sm text-[var(--bb-muted)]">Ghi nhận nghỉ phép, nghỉ đột xuất hoặc vắng mặt vài giờ.</p></div><Button disabled={locked} onClick={()=>{if(resource.canEdit()){resource.clearMutationError();setValidation('');setDraft({...blank(),key:resource.key});}}}>Thêm lịch nghỉ</Button></header>
    <div className="bb-staff-time-off__help"><strong>Lịch nghỉ dùng để làm gì?</strong><p>Trong thời gian nghỉ, nhân viên sẽ không nhận lịch hẹn mới, kể cả khi trùng giờ làm việc hằng tuần. Ví dụ: nghỉ ngày mai từ 08:00 đến 12:00.</p><p>Lịch đã đặt không tự hủy hoặc chuyển người. Nếu có lịch bị ảnh hưởng, bạn cần liên hệ khách để xử lý.</p></div>
    <StaffWarnings result={resource.lastMutation}/>
    {!resource.allowed?<p className="text-sm text-[var(--bb-muted)]">Bạn không có quyền quản lý lịch nghỉ.</p>:<>
      <details className="bb-staff-time-off__filter"><summary><span>Khoảng thời gian đang xem</span><span>{dateLabel(timeOffInstant(range.from))} – {dateLabel(timeOffInstant(range.to))}</span></summary><form onSubmit={apply} className="bb-staff-time-off__filter-form"><Field label="Từ ngày, giờ"><Input type="datetime-local" step="any" required disabled={locked} value={filter.from} onChange={event=>{if(resource.canEdit())setFilter(s=>({...s,from:event.target.value}));}}/></Field><Field label="Đến ngày, giờ"><Input type="datetime-local" step="any" required disabled={locked} value={filter.to} onChange={event=>{if(resource.canEdit())setFilter(s=>({...s,to:event.target.value}));}}/></Field><Button type="submit" variant="secondary" disabled={locked}>Áp dụng bộ lọc</Button></form></details>
      {validation&&!editing&&<p role="alert" className="text-sm text-[var(--bb-danger)]">{validation}</p>}
      {resource.error?<ErrorState message={resource.error} onRetry={resource.reload}/>:resource.loading?<Skeleton rows={4}/>:<section className="bb-staff-service-group"><header><h3>Lịch nghỉ đã ghi nhận</h3><span>{resource.value.total} khoảng nghỉ · Trang {page}</span></header>
        {!resource.value.items.length?<p className="bb-staff-compact-empty">Chưa có lịch nghỉ trong khoảng đang xem. Dùng “Thêm lịch nghỉ” khi nhân viên cần vắng mặt.</p>:<div className="space-y-2">{resource.value.items.map(item=><article key={item.id} className="bb-staff-time-off__item"><div className="min-w-0 flex-1"><dl className="bb-staff-time-off__dates"><div><dt>Bắt đầu nghỉ</dt><dd>{dateLabel(item.startsAt)}</dd></div><div><dt>Đi làm lại</dt><dd>{dateLabel(item.endsAt)}</dd></div></dl>{item.reason&&<p className="mt-2 break-words text-sm text-[var(--bb-muted)]">{item.reason}</p>}</div><div className="flex flex-wrap gap-2"><Button size="sm" variant="secondary" disabled={locked} onClick={()=>{if(resource.canEdit()){resource.clearMutationError();setValidation('');setDraft({key:resource.key,id:item.id,startsAt:timeOffLocal(item.startsAt),endsAt:timeOffLocal(item.endsAt),reason:item.reason??''});}}}>Chỉnh sửa</Button><Button size="sm" variant="ghost" className="text-[var(--bb-danger)]" disabled={locked} onClick={()=>{if(resource.canEdit()){resource.clearMutationError();setRemoving({key:resource.key,item});}}}>Gỡ lịch nghỉ</Button></div></article>)}</div>}
        {resource.value.total>resource.value.limit&&<div className="bb-staff-pagination"><Button variant="ghost" size="sm" disabled={locked||page<=1} onClick={()=>{if(resource.canEdit()&&page>1){setDraft(null);setRemoving(null);setPage(p=>p-1);}}}>Lịch nghỉ trước</Button><Button variant="ghost" size="sm" disabled={locked||page*resource.value.limit>=resource.value.total} onClick={()=>{if(resource.canEdit()&&page*resource.value.limit<resource.value.total){setDraft(null);setRemoving(null);setPage(p=>p+1);}}}>Lịch nghỉ sau</Button></div>}
      </section>}
    </>}
    <Dialog open={editing&&resource.ready} onClose={closeEditor} title={form.id?'Chỉnh sửa lịch nghỉ':'Thêm lịch nghỉ'} description="Chọn khoảng thời gian nhân viên không thể nhận lịch. Giờ Việt Nam (UTC+7)." footer={<><Button variant="secondary" disabled={locked} onClick={closeEditor}>Hủy</Button><Button type="submit" form="staff-time-off-form" loading={resource.busy} disabled={locked}>{form.id?'Lưu thay đổi':'Lưu lịch nghỉ'}</Button></>}>
      <form id="staff-time-off-form" onSubmit={save} className="grid gap-4 sm:grid-cols-2"><Field label="Bắt đầu nghỉ" required><Input type="datetime-local" step="any" required disabled={locked} value={form.startsAt} onChange={change('startsAt')}/></Field><Field label="Đi làm lại" required><Input type="datetime-local" step="any" required disabled={locked} value={form.endsAt} onChange={change('endsAt')}/></Field><Field label="Lý do nghỉ" className="sm:col-span-2"><Input maxLength={500} disabled={locked} value={form.reason} onChange={change('reason')} placeholder="Ví dụ: Nghỉ phép, đi khám…"/></Field>{validation&&<p role="alert" className="text-sm text-[var(--bb-danger)] sm:col-span-2">{validation}</p>}{resource.mutationError&&<p role="alert" className="text-sm text-[var(--bb-danger)] sm:col-span-2">{resource.mutationError}</p>}</form>
    </Dialog>
    <Dialog open={Boolean(target)&&resource.ready} onClose={()=>{if(resource.canEdit())setRemoving(null);}} title="Gỡ lịch nghỉ nhân viên?" description={target&&resource.ready?`${dateLabel(target.startsAt)} – ${dateLabel(target.endsAt)}`:''} footer={<><Button variant="secondary" disabled={locked} onClick={()=>{if(resource.canEdit())setRemoving(null);}}>Giữ lại</Button><Button variant="danger" disabled={locked} loading={resource.busy} onClick={remove}>Xác nhận gỡ lịch nghỉ</Button></>}><p className="text-sm leading-6 text-[var(--bb-muted)]">Nhân viên có thể nhận lịch trở lại theo giờ làm hằng tuần trong khoảng này. Lịch hẹn đã đặt được giữ nguyên.</p>{resource.mutationError&&<p role="alert" className="mt-3 text-sm text-[var(--bb-danger)]">{resource.mutationError}</p>}</Dialog>
  </Card>;
}
