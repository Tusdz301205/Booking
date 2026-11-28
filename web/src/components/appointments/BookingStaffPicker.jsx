import StableSurface from '../ui/StableSurface';
import React, {useState} from 'react';
import {staffApi} from '../../api/apiClient';
import {useBookingResource} from '../../hooks/useBookingResource';
import {Button, ErrorState, Field, Input, Select} from '../ui';

export default function BookingStaffPicker({businessId, branchId, label = 'Chuyên viên', value = '', selectedName = '', disabled = false, onSelect}) {
  const scope = JSON.stringify([businessId, branchId]);
  const [stored, setStored] = useState({scope, search: '', draft: '', page: 1});
  const query = stored.scope === scope ? stored : {scope, search: '', draft: '', page: 1};
  if (stored.scope !== scope) setStored(query);
  const resource = useBookingResource({businessId, branchId, disabled, resourceKey: JSON.stringify([query.search, query.page]), read: async () => {
    const result = await staffApi.list(branchId, {search: query.search || undefined, page: query.page, limit: 20});
    if (!Array.isArray(result.items) || result.items.some(item => item.branchId !== branchId || typeof item.name !== 'string' || !item.name.trim())) throw new Error('Không tải được danh sách chuyên viên của chi nhánh.');
    return result;
  }});
  const items = resource.ready ? resource.value.items : [], locked = disabled || !resource.ready;
  const search = () => {if (resource.canEdit()) setStored({...query, search: query.draft.trim(), page: 1});};
  return <StableSurface as="div" className="min-w-0 space-y-2">
    <Field label={label}><Select value={value} disabled={locked} onChange={event => {
      if (!resource.canEdit()) return;
      if (!event.target.value) {onSelect(null); return;}
      const choice = items.find(item => item.id === event.target.value);
      if (choice?.branchId === branchId) onSelect(choice);
    }}><option value="">Tất cả chuyên viên</option>{value && !items.some(item => item.id === value) && <option value={value}>{selectedName || 'Chuyên viên đã chọn'}</option>}{items.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</Select></Field>
    {(query.search || resource.ready && resource.value.total > 20) && <details>
      <summary className="cursor-pointer text-xs text-[var(--bb-muted)]">Tìm chuyên viên</summary>
      <div className="mt-2 flex gap-2"><Input aria-label="Tên chuyên viên" placeholder="Tìm theo tên…" maxLength={160} disabled={locked} value={query.draft} onChange={event => {if (resource.canEdit()) setStored({...query, draft: event.target.value});}} onKeyDown={event => {if (event.key === 'Enter') {event.preventDefault();search();}}}/><Button size="sm" variant="secondary" disabled={locked} onClick={search}>Tìm</Button></div>
    </details>}
    {resource.error && <ErrorState message={resource.error} onRetry={resource.reload}/>}
    {resource.ready && query.search && !items.length && <p className="text-xs text-[var(--bb-muted)]">Không có chuyên viên phù hợp.</p>}
    {resource.ready && (query.page > 1 || resource.value.total > 20) && <div className="flex flex-wrap items-center gap-2 text-xs">
      <Button size="sm" variant="ghost" disabled={locked || query.page <= 1} onClick={() => {if (resource.canEdit() && query.page > 1) setStored({...query, page: query.page - 1});}}>Chuyên viên trước</Button>
      <span>Trang {query.page}</span>
      <Button size="sm" variant="ghost" disabled={locked || query.page >= 100000 || query.page * 20 >= resource.value.total} onClick={() => {if (resource.canEdit() && query.page < 100000 && query.page * 20 < resource.value.total) setStored({...query, page: query.page + 1});}}>Chuyên viên sau</Button>
    </div>}
  </StableSurface>;
}
