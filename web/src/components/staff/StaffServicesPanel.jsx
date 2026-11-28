import '../../styles/owner-staff.css';
import React, {useRef, useState} from 'react';
import {Loader2, Search} from 'lucide-react';
import {useAuthStore} from '../../store/authStore';
import {servicesApi, staffApi} from '../../api/apiClient';
import {useStaffResource} from '../../hooks/useStaffResource';
import {formatCatalogPrice} from '../catalog/ServiceEditor';
import StaffWarnings from './StaffWarnings';
import {Button, Card, ErrorState, Field, Input, Skeleton} from '../ui';

export default function StaffServicesPanel({businessId, branchId, staffId, onBusyChange}) {
  const [query, setQuery] = useState({page: 1, search: ''}), [page, setPage] = useState(1), [search, setSearch] = useState('');
  const resource = useStaffResource({businessId, branchId, staffId, resourceKey: JSON.stringify([query, page]), read: async () => {
    const [assigned, candidates] = await Promise.all([staffApi.getServices(staffId, {page}), servicesApi.list(branchId, query)]);
    return {assigned, candidates};
  }});
  const user=useAuthStore(state=>state.user), revision=useAuthStore(state=>state.contextRevision??0);
  const scope=JSON.stringify([user?.id,user?.sessionId,revision,businessId,branchId,staffId,resource.allowed]);
  const previous=useRef(null);
  if(previous.current?.scope!==scope) previous.current=null;
  if(resource.ready) previous.current={scope,value:resource.value};
  const displayed=resource.allowed&&!resource.error?(resource.ready?resource.value:previous.current?.value):null;
  const locked = !resource.ready || resource.busy;
  const change = async (serviceId, active) => {if (!resource.canEdit()) return;onBusyChange?.(true);try {await resource.mutate(() => active ? staffApi.assignService(staffId, serviceId) : staffApi.removeService(staffId, serviceId), active ? 'Đã gán dịch vụ phụ trách' : 'Đã ngừng phụ trách dịch vụ; lịch đã đặt được giữ nguyên');} finally {onBusyChange?.(false);}};
  const filter = event => {event.preventDefault();if (!resource.canEdit()) return;const value = search.trim();if (query.page !== 1 || query.search !== value) setQuery({page: 1, search: value});};
  return <Card className="bb-staff-services p-4 sm:p-5"><h2 className="font-bold">Dịch vụ phụ trách</h2><p className="mt-1 text-sm text-[var(--bb-muted)]">Gán những dịch vụ nhân viên có thể thực hiện tại chi nhánh này.</p><div className="mt-4 space-y-4" aria-busy={resource.loading}><StaffWarnings result={resource.lastMutation}/>
    {!resource.allowed ? <p className="text-sm text-[var(--bb-muted)]">Bạn không có quyền quản lý dịch vụ phụ trách.</p> : resource.error ? <ErrorState message={resource.error} onRetry={resource.reload}/> : !displayed ? <Skeleton rows={5}/> : <>
      <section className="bb-staff-service-group"><header><h3>Đã phân công</h3><span>{displayed.assigned.total} dịch vụ · Trang {page}</span></header>
      {!displayed.assigned.items.length ? <p className="bb-staff-compact-empty">Chưa gán dịch vụ nào. Chọn dịch vụ ở danh sách bên dưới để bắt đầu.</p> : <div className="space-y-2">{displayed.assigned.items.map(item => <article key={item.serviceId} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--bb-border)] p-3"><div className="min-w-0 flex-1"><strong className="block break-words text-sm">{item.service.name}</strong><span className="text-xs text-[var(--bb-muted)]">{formatCatalogPrice(item.service.price)} · {item.service.durationMinutes} phút · {item.active ? 'Đang phụ trách' : 'Đã ngừng phụ trách'}</span></div>{item.active ? <Button size="sm" variant="secondary" disabled={locked} onClick={() => {void change(item.serviceId, false);}}>Ngừng phụ trách</Button> : <span className="text-xs text-[var(--bb-muted)]">Chọn lại dịch vụ ở danh sách bên dưới để kích hoạt.</span>}</article>)}</div>}
      {displayed.assigned.total>displayed.assigned.limit&&<div className="bb-staff-pagination"><Button variant="ghost" size="sm" disabled={locked || page <= 1} onClick={() => {if (resource.canEdit() && page > 1) setPage(p => p - 1);}}>Phân công trước</Button><Button variant="ghost" size="sm" disabled={locked || page * displayed.assigned.limit >= displayed.assigned.total} onClick={() => {if (resource.canEdit() && page * displayed.assigned.limit < displayed.assigned.total) setPage(p => p + 1);}}>Phân công sau</Button></div>}</section>
      <section className="bb-staff-service-group"><header><h3>Thêm dịch vụ phụ trách</h3><span className="inline-flex min-h-5 items-center gap-1.5" role="status">{resource.loading?<><Loader2 size={13} className="animate-spin" aria-hidden="true"/>Đang tìm…</>:`${displayed.candidates.total} dịch vụ của chi nhánh`}</span></header><form onSubmit={filter} className="bb-staff-search"><Field label="Tìm dịch vụ để gán"><Input maxLength={160} disabled={locked} value={search} onChange={event => {if (resource.canEdit()) setSearch(event.target.value);}} placeholder="Nhập tên dịch vụ"/></Field><Button type="submit" variant="secondary" disabled={locked}><Search size={15}/>Tìm dịch vụ</Button></form>
      {!displayed.candidates.items.length ? <p className="bb-staff-compact-empty">Không tìm thấy dịch vụ phù hợp. Thử tìm với tên khác.</p> : <div className="space-y-2">{displayed.candidates.items.map(item => <article key={item.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-[var(--bb-border)] p-3"><div className="min-w-0 flex-1"><strong className="block break-words text-sm">{item.name}</strong><span className="text-xs text-[var(--bb-muted)]">{formatCatalogPrice(item.price)} · {item.durationMinutes} phút</span></div><Button size="sm" variant="secondary" disabled={locked} onClick={() => {void change(item.id, true);}}>Gán dịch vụ</Button></article>)}</div>}
      {displayed.candidates.total>displayed.candidates.limit&&<div className="bb-staff-pagination"><Button variant="ghost" size="sm" disabled={locked || query.page <= 1} onClick={() => {if (resource.canEdit() && query.page > 1) setQuery(s => ({...s, page: s.page - 1}));}}>Dịch vụ trước</Button><Button variant="ghost" size="sm" disabled={locked || query.page * displayed.candidates.limit >= displayed.candidates.total} onClick={() => {if (resource.canEdit() && query.page * displayed.candidates.limit < displayed.candidates.total) setQuery(s => ({...s, page: s.page + 1}));}}>Dịch vụ sau</Button></div>}</section>
      {resource.mutationError && <p role="alert" className="text-sm text-[var(--bb-danger)]">{resource.mutationError}</p>}
    </>}
  </div></Card>;
}
