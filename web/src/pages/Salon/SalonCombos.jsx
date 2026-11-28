import '../../styles/owner-combos.css';
import React, {useEffect, useRef, useState} from 'react';
import {Clock3, Gift, Pencil, Plus, Search, Trash2} from 'lucide-react';
import {combosApi} from '../../api/apiClient';
import {useAuthStore} from '../../store/authStore';
import {useCatalogResource} from '../../hooks/useCatalogResource';
import BranchWorkspace,{useBranchWorkspaceLock} from '../../components/layout/BranchWorkspace';
import ComboEditor from '../../components/catalog/ComboEditor';
import ResourceMediaSection from '../../components/media/ResourceMediaSection';
import {formatCatalogPrice} from '../../components/catalog/ServiceEditor';
import {Badge, Button, Card, Dialog, EmptyState, ErrorState, Field, Input, Page, PageHeader, Skeleton} from '../../components/ui';

export function BranchCombos({businessId, branch}) {
  const [query, setQuery] = useState({page: 1, search: ''}), [search, setSearch] = useState(''), [draft, setDraft] = useState(null), [removing, setRemoving] = useState(null);
  const mediaWrite=useRef(false),[mediaBusy,setMediaBusy]=useState(false);
  const baseResource = useCatalogResource({businessId, branchId: branch.id, resourceKey: JSON.stringify(query), read: () => combosApi.list(branch.id, query)});
  useEffect(()=>{mediaWrite.current=false;setMediaBusy(false);},[baseResource.key]);
  const resource={...baseResource,canEdit:()=>!mediaWrite.current&&baseResource.canEdit()};
  const locked = !resource.ready || resource.busy || mediaBusy, editing = draft?.key === resource.key && resource.ready ? draft : null, target = removing?.key === resource.key && resource.ready ? removing.item : null;
  useBranchWorkspaceLock(resource.busy||mediaBusy||Boolean(editing||target));
  const edit = item => {if (resource.canEdit()) {resource.clearMutationError();setDraft({key: resource.key, item});}};
  const save = async body => {if (editing && resource.canEdit() && await resource.mutate(() => editing.item ? combosApi.update(editing.item.id, body) : combosApi.create(branch.id, body), 'Đã lưu combo')) setDraft(null);};
  const remove = async () => {if (target && resource.canEdit() && await resource.mutate(() => combosApi.remove(target.id), 'Đã lưu trữ combo; lịch đã đặt được giữ nguyên')) setRemoving(null);};
  const filter = event => {event.preventDefault();if (!resource.canEdit()) return;setDraft(null);setRemoving(null);const value = search.trim();if (query.page === 1 && query.search === value) void resource.reload();else setQuery({page: 1, search: value});};
  return <><PageHeader eyebrow="Danh mục kinh doanh" title="Combo dịch vụ" actions={<Button disabled={locked} onClick={() => edit(null)}><Plus size={16}/>Tạo combo</Button>}/>
    <Card className="space-y-4 p-4"><form onSubmit={filter} className="grid gap-3 sm:grid-cols-[1fr_auto]"><Field label="Tìm combo"><div className="relative"><Search size={16} className="pointer-events-none absolute left-3 top-3.5 text-[var(--bb-muted)]"/><Input aria-label="Tìm combo" maxLength={160} disabled={locked} className="pl-9" value={search} onChange={event => {if (resource.canEdit()) setSearch(event.target.value);}} placeholder="Tên combo"/></div></Field><div className="flex items-center"><Button type="submit" variant="secondary" disabled={locked}>Tìm combo</Button></div></form></Card>
    {!resource.allowed ? <EmptyState title="Bạn không có quyền quản lý combo"/> : resource.error ? <Card><ErrorState message={resource.error} onRetry={resource.reload}/></Card> : resource.loading ? <Card className="p-5"><Skeleton rows={6}/></Card> : <>
      {!resource.value.items.length ? <Card><EmptyState icon={Gift} title="Chưa có combo phù hợp" description="Chọn các dịch vụ của chi nhánh và sắp xếp trình tự thực hiện." action={<Button disabled={locked} onClick={() => edit(null)}>Tạo combo</Button>}/></Card> : <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{resource.value.items.map(combo => <Card key={combo.id} as="article" className="bb-combo-card" aria-label={combo.name}>
        <header className="bb-combo-card__header"><span className="bb-combo-card__icon" aria-hidden="true"><Gift size={21} strokeWidth={1.7}/></span><div className="bb-combo-card__identity"><h2>{combo.name}</h2><Badge tone={combo.active ? 'success' : 'neutral'}>{combo.active ? 'Hoạt động' : 'Tạm ngưng'}</Badge></div></header>
        <p className="bb-combo-card__description">{combo.description || 'Chưa có mô tả.'}</p>
        <section className="bb-combo-card__services" aria-label="Dịch vụ trong combo"><div className="bb-combo-card__services-label"><span>Dịch vụ bao gồm</span><span>{combo.totalUnits} lượt</span></div><ol>{combo.members.slice(0, 4).map((item, index) => <li key={item.serviceId}><span className="bb-combo-card__order">{index + 1}</span><span className="bb-combo-card__service-name">{item.service.name}{item.variant ? ` · ${item.variant.name}` : ''}</span><span className="bb-combo-card__quantity">× {item.quantity}</span></li>)}</ol>{combo.members.length > 4 && <p className="bb-combo-card__more">Và {combo.members.length - 4} dịch vụ khác.</p>}</section>
        <dl className="bb-combo-card__metrics"><div><dt>Giá combo</dt><dd className="bb-combo-card__price">{formatCatalogPrice(combo.price)}</dd></div><div><dt>Thời lượng</dt><dd className="bb-combo-card__duration"><Clock3 size={15} aria-hidden="true"/>{combo.durationMinutes} phút</dd></div></dl>
        <div className="bb-combo-card__actions"><Button size="sm" variant="secondary" disabled={locked} onClick={() => edit(combo)}><Pencil size={14}/>Chỉnh sửa</Button><Button size="sm" variant="ghost" className="text-[var(--bb-danger)]" disabled={locked} onClick={() => {if (resource.canEdit()) {resource.clearMutationError();setRemoving({key: resource.key, item: combo});}}}><Trash2 size={14}/>Lưu trữ</Button></div>
        <div className="bb-combo-card__media"><ResourceMediaSection key={resource.key+":"+combo.id} businessId={businessId} branchId={branch.id} targetKind="combo" targetId={combo.id} name={combo.name} canOpen={resource.canEdit} disabled={resource.busy||mediaBusy} onBusyChange={value=>{if(resource.isCurrent()){mediaWrite.current=value;setMediaBusy(value);}}}/></div>
      </Card>)}</div>}
      <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-[var(--bb-muted)]">Trang {query.page} · {resource.value.total} combo tại {branch.name}</p><div className="flex gap-2"><Button variant="secondary" disabled={locked || query.page <= 1} onClick={() => {if (resource.canEdit() && query.page > 1) setQuery(s => ({...s, page: s.page - 1}));}}>Trang combo trước</Button><Button variant="secondary" disabled={locked || query.page * resource.value.limit >= resource.value.total} onClick={() => {if (resource.canEdit() && query.page * resource.value.limit < resource.value.total) setQuery(s => ({...s, page: s.page + 1}));}}>Trang combo sau</Button></div></div>
    </>}
    {editing && <ComboEditor key={editing.item?.id ?? 'new'} businessId={businessId} branchId={branch.id} branchName={branch.name} combo={editing.item} busy={resource.busy} canEdit={resource.canEdit} error={resource.mutationError} onClose={() => setDraft(null)} onSave={save}/>}
    <Dialog open={Boolean(target)} onClose={() => {if (resource.canEdit()) setRemoving(null);}} title="Lưu trữ combo?" description={target?.name} footer={<><Button variant="secondary" disabled={locked} onClick={() => {if (resource.canEdit()) setRemoving(null);}}>Giữ lại</Button><Button variant="danger" disabled={locked} loading={resource.busy} onClick={remove}>Xác nhận lưu trữ combo</Button></>}><p className="text-sm text-[var(--bb-muted)]">Combo sẽ ngừng nhận lịch mới. Các lịch đã đặt vẫn giữ tên, giá, thời lượng và thứ tự dịch vụ tại thời điểm đặt.</p>{resource.mutationError && <p role="alert" className="mt-3 text-sm text-[var(--bb-danger)]">{resource.mutationError}</p>}</Dialog>
  </>;
}
export function ComboWorkspace({businessId}) {
  return <BranchWorkspace businessId={businessId} permission="catalog.manage" title="Combo dịch vụ" eyebrow="Danh mục kinh doanh">{branch=><BranchCombos businessId={businessId} branch={branch}/>}</BranchWorkspace>;
}
export default function SalonCombos() {
  const user = useAuthStore(s => s.user), revision = useAuthStore(s => s.contextRevision ?? 0), businessId = useAuthStore(s => s.activeContext().tenantId);
  if (!businessId || !useAuthStore.getState().can('catalog.manage', {businessId})) return <Page><EmptyState title="Chọn doanh nghiệp có quyền quản lý combo"/></Page>;
  return <ComboWorkspace key={JSON.stringify([user?.id, user?.sessionId, revision, businessId])} businessId={businessId}/>;
}
