import '../../styles/owner-services.css';
import React, {useEffect, useRef, useState} from 'react';
import {Building2, CalendarCheck, CalendarOff, Clock3, Eye, HandHeart, LayoutGrid, List, Pencil, Plus, Search, Sparkles, Trash2} from 'lucide-react';
import {servicesApi} from '../../api/apiClient';
import {useAuthStore} from '../../store/authStore';
import {useCatalogResource} from '../../hooks/useCatalogResource';
import BranchWorkspace,{useBranchWorkspaceLock} from '../../components/layout/BranchWorkspace';
import CategoriesPanel from '../../components/catalog/CategoriesPanel';
import ServiceEditor, {formatCatalogPrice} from '../../components/catalog/ServiceEditor';
import VariantsPanel from '../../components/catalog/VariantsPanel';
import ResourceMediaSection from '../../components/media/ResourceMediaSection';
import {Badge, Button, Card, Dialog, Drawer, EmptyState, ErrorState, Field, Input, MetricCard, Page, PageHeader, Select, Skeleton} from '../../components/ui';

function ServiceActions({service, resource, onEdit, onDetail}) {
  return <div className="bb-service-actions flex flex-wrap gap-2"><Button size="sm" variant="secondary" disabled={!resource.ready || resource.busy} onClick={() => {if (resource.canEdit()) onEdit(service);}}><Pencil size={14}/>Sửa</Button><Button size="sm" variant="ghost" disabled={!resource.ready || resource.busy} onClick={() => {if (resource.canEdit()) onDetail(service);}}><Eye size={14}/>Chi tiết</Button></div>;
}
function ServiceCard({service, actions}) {
  const BookingIcon=service.isBookable?CalendarCheck:CalendarOff;
  return <Card as="article" className="bb-service-card" aria-label={service.name}>
    <div className="bb-service-card__header">
      <span className="bb-service-card__icon" aria-hidden="true"><HandHeart size={21} strokeWidth={1.7}/></span>
      <div className="bb-service-card__identity">
        <h2>{service.name}</h2>
        <Badge tone={service.status==='ACTIVE'?'success':'neutral'}>{service.status==='ACTIVE'?'Hoạt động':'Tạm ngưng'}</Badge>
      </div>
    </div>
    <p className="bb-service-card__description">{service.description||'Chưa có mô tả dịch vụ.'}</p>
    <dl className="bb-service-card__metrics">
      <div><dt>Giá dịch vụ</dt><dd className="bb-service-card__price">{formatCatalogPrice(service.price)}</dd></div>
      <div><dt>Thời lượng</dt><dd className="bb-service-card__duration"><Clock3 size={15} aria-hidden="true"/>{service.durationMinutes} phút</dd></div>
    </dl>
    <div className="bb-service-card__footer">
      <span className={`bb-service-card__booking${service.isBookable?'':' is-paused'}`} title={service.isBookable?'Cho phép nhận lịch mới':'Ngừng nhận lịch mới'}><BookingIcon size={15} aria-hidden="true"/>{service.isBookable?'Nhận lịch':'Ngừng nhận lịch'}</span>
      <ServiceActions service={service} {...actions}/>
    </div>
  </Card>;
}
export function BranchServices({businessId, branch}) {
  const mediaWrite=useRef(false),[mediaBusy,setMediaBusy]=useState(false);
  const variantWrite = useRef(false), categoryWrite = useRef(false), [variantBusy, setVariantBusy] = useState(false);
  const [query, setQuery] = useState({page: 1, search: '', sort: 'name', categoryId: ''}), [search, setSearch] = useState(''), [view, setView] = useState('grid');
  const [draft, setDraft] = useState(null), [detail, setDetail] = useState(null), [removing, setRemoving] = useState(null), [categoriesOpen, setCategoriesOpen] = useState(false), [category, setCategory] = useState(null);
  const baseResource = useCatalogResource({businessId, branchId: branch.id, resourceKey: JSON.stringify(query), read: () => servicesApi.list(branch.id, query)});
  useEffect(()=>{mediaWrite.current=false;setMediaBusy(false);},[baseResource.key]);
  const resource={...baseResource,canEdit:()=>!mediaWrite.current&&baseResource.canEdit()};
  const locked = !resource.ready || resource.busy || variantBusy || mediaBusy, selected = detail?.key === resource.key && resource.ready ? detail.item : null, target = removing?.key === resource.key && resource.ready ? removing.item : null, editing = draft?.key === resource.key && resource.ready ? draft : null;
  useBranchWorkspaceLock(resource.busy||variantBusy||mediaBusy||Boolean(selected||target||editing)||categoriesOpen);
  const edit = item => {if (resource.canEdit() && !variantWrite.current) {resource.clearMutationError(); setDetail(null); setDraft({key: resource.key, item});}};
  const actions = {resource, onEdit: edit, onDetail: item => {if(resource.canEdit()&&!variantWrite.current)setDetail({key: resource.key, item});}};
  const save = async body => {if (editing && resource.canEdit() && !variantWrite.current && await resource.mutate(() => editing.item ? servicesApi.update(editing.item.id, body) : servicesApi.create(branch.id, body), 'Đã lưu dịch vụ')) setDraft(null);};
  const remove = async () => {if (target && resource.canEdit() && !variantWrite.current && await resource.mutate(() => servicesApi.remove(target.id), 'Đã lưu trữ dịch vụ; lịch sử đặt lịch được giữ nguyên')) {setRemoving(null); setDetail(null);}};
  const items = resource.ready ? resource.value.items : [], status = item => item.status === 'ACTIVE' ? 'Hoạt động' : 'Tạm ngưng';
  return <>
    <PageHeader eyebrow="Vận hành dịch vụ" title="Dịch vụ" actions={<><Button variant="secondary" disabled={locked} onClick={() => {if (resource.canEdit()) setCategoriesOpen(true);}}>Danh mục</Button><Button disabled={locked} onClick={() => edit(null)}><Plus size={17}/>Thêm dịch vụ</Button></>}/>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><MetricCard icon={Sparkles} label="Tổng dịch vụ chi nhánh" value={resource.ready ? resource.value.total : '—'}/><MetricCard icon={Building2} label="Hoạt động trên trang" value={resource.ready ? items.filter(i => i.status === 'ACTIVE').length : '—'} tone="success"/><MetricCard icon={Clock3} label="Tạm ngưng trên trang" value={resource.ready ? items.filter(i => i.status === 'INACTIVE').length : '—'} tone="warning"/><MetricCard icon={Building2} label="Cho nhận lịch trên trang" value={resource.ready ? items.filter(i => i.isBookable).length : '—'} tone="neutral"/></div>
    <Card className="p-4"><form onSubmit={event => {event.preventDefault();if (!resource.canEdit()) return;setDraft(null);setDetail(null);const text = search.trim();if (query.page === 1 && query.search === text) void resource.reload(); else setQuery(s => ({...s, page: 1, search: text}));}} className="grid gap-3 lg:grid-cols-[minmax(220px,1fr)_220px_180px_auto]">
      <Field label="Tìm dịch vụ"><div className="relative"><Search className="pointer-events-none absolute left-3 top-3.5 text-[var(--bb-muted)]" size={16}/><Input aria-label="Tìm dịch vụ" className="pl-9" maxLength={160} disabled={locked} value={search} onChange={event => {if (resource.canEdit()) setSearch(event.target.value);}} placeholder="Tên dịch vụ"/></div></Field>
      <Field label="Danh mục đang lọc"><div className="flex min-h-11 items-center gap-2"><span className="text-sm">{category?.name ?? 'Tất cả danh mục'}</span>{category && <Button size="sm" variant="ghost" disabled={locked} onClick={() => {if (resource.canEdit()) {setCategory(null); setQuery(s => ({...s, page: 1, categoryId: ''}));}}}>Bỏ lọc danh mục</Button>}</div></Field>
      <Field label="Sắp xếp"><Select disabled={locked} value={query.sort} onChange={event => {if (resource.canEdit() && ['name', 'price-asc', 'price-desc'].includes(event.target.value)) setQuery(s => ({...s, page: 1, sort: event.target.value}));}}><option value="name">Tên dịch vụ</option><option value="price-asc">Giá tăng dần</option><option value="price-desc">Giá giảm dần</option></Select></Field>
      <div className="flex items-center gap-2"><Button type="submit" variant="secondary" disabled={locked}>Tìm dịch vụ</Button><div className="flex rounded-xl border border-[var(--bb-border)] p-1"><Button size="icon" variant={view === 'grid' ? 'primary' : 'ghost'} aria-label="Xem dạng thẻ" onClick={() => setView('grid')}><LayoutGrid size={17}/></Button><Button size="icon" variant={view === 'table' ? 'primary' : 'ghost'} aria-label="Xem dạng bảng" onClick={() => setView('table')}><List size={17}/></Button></div></div>
    </form></Card>
    {!resource.allowed ? <EmptyState title="Bạn không có quyền quản lý dịch vụ"/> : resource.error ? <Card><ErrorState message={resource.error} onRetry={resource.reload}/></Card> : resource.loading ? <Card className="p-5"><Skeleton rows={7}/></Card> : <>
      {!items.length ? <Card><EmptyState icon={Sparkles} title="Không có dịch vụ phù hợp" description="Thử đổi bộ lọc hoặc thêm dịch vụ cho chi nhánh đang chọn."/></Card> : view === 'grid' ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{items.map(item => <ServiceCard key={item.id} service={item} actions={actions}/>)}</div> : <Card className="overflow-x-auto"><table className="w-full min-w-[900px] text-left text-sm"><thead className="bg-[var(--bb-surface-subtle)] text-xs uppercase tracking-wide text-[var(--bb-muted)]"><tr>{['Dịch vụ', 'Giá', 'Thời lượng', 'Trạng thái tại chi nhánh', 'Nhận lịch mới', 'Hành động'].map(label => <th key={label} className="px-4 py-3">{label}</th>)}</tr></thead><tbody className="divide-y divide-[var(--bb-border)]">{items.map(item => <tr key={item.id} className="align-top"><td className="px-4 py-4 font-bold">{item.name}</td><td className="px-4 py-4 font-semibold tabular-nums">{formatCatalogPrice(item.price)}</td><td className="px-4 py-4">{item.durationMinutes} phút</td><td className="px-4 py-4"><Badge tone={item.status === 'ACTIVE' ? 'success' : 'neutral'}>{status(item)}</Badge></td><td className="px-4 py-4">{item.isBookable ? 'Cho phép' : 'Ngừng nhận'}</td><td className="px-4 py-4"><ServiceActions service={item} {...actions}/></td></tr>)}</tbody></table></Card>}
      <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-[var(--bb-muted)]">Trang {query.page} · {resource.value.total} dịch vụ tại {branch.name}</p><div className="flex gap-2"><Button variant="secondary" disabled={locked || query.page <= 1} onClick={() => {if (resource.canEdit() && query.page > 1) setQuery(s => ({...s, page: s.page - 1}));}}>Trang dịch vụ trước</Button><Button variant="secondary" disabled={locked || query.page * resource.value.limit >= resource.value.total} onClick={() => {if (resource.canEdit() && query.page * resource.value.limit < resource.value.total) setQuery(s => ({...s, page: s.page + 1}));}}>Trang dịch vụ sau</Button></div></div>
    </>}
    {editing && <ServiceEditor key={editing.item?.id ?? 'new'} businessId={businessId} branchName={branch.name} service={editing.item} busy={resource.busy} canEdit={resource.canEdit} error={resource.mutationError} onClose={() => setDraft(null)} onSave={save}/>}
    <Drawer className="bb-service-detail" open={Boolean(selected)} onClose={() => {if (resource.canEdit() && !variantWrite.current) setDetail(null);}} title={selected?.name ?? ''} description={selected ? `Chi nhánh: ${branch.name}` : ''} footer={selected && <><Button className="bb-service-detail__archive" variant="secondary" disabled={locked} onClick={() => {if (resource.canEdit() && !variantWrite.current) {resource.clearMutationError(); setRemoving({key: resource.key, item: selected});setDetail(null);}}}><Trash2 size={15}/>Lưu trữ</Button><Button disabled={locked} onClick={() => edit(selected)}><Pencil size={15}/>Sửa dịch vụ</Button></>}>
      {selected&&<div className="bb-service-detail__content">
        <section className="bb-service-detail__overview" aria-label="Thông tin dịch vụ">
          <div className="bb-service-detail__badges"><Badge tone={selected.status==='ACTIVE'?'success':'neutral'}>{status(selected)}</Badge><Badge tone={selected.isBookable?'brand':'warning'}>{selected.isBookable?'Đang nhận lịch':'Ngừng nhận lịch'}</Badge></div>
          <dl className="bb-service-detail__metrics"><div><dt>Giá cơ sở</dt><dd>{formatCatalogPrice(selected.price)}</dd></div><div><dt>Thời lượng</dt><dd><Clock3 size={18} aria-hidden="true"/>{selected.durationMinutes} phút</dd></div></dl>
          <div className="bb-service-detail__description"><h3>Mô tả dịch vụ</h3><p>{selected.description||'Chưa có mô tả dịch vụ.'}</p></div>
        </section>
        <VariantsPanel key={selected.id} businessId={businessId} branchId={branch.id} serviceId={selected.id} disabled={resource.busy||mediaBusy} onBusyChange={value => {if(resource.isCurrent()){variantWrite.current = value;setVariantBusy(value);}}}/>
        <div className="bb-service-detail__media"><ResourceMediaSection key={resource.key+':'+selected.id+':media'} businessId={businessId} branchId={branch.id} targetKind="service" targetId={selected.id} name={selected.name} canOpen={()=>resource.canEdit()&&!variantWrite.current} disabled={resource.busy||variantBusy} onBusyChange={value=>{if(resource.isCurrent()){mediaWrite.current=value;setMediaBusy(value);}}}/></div>
      </div>}
    </Drawer>
    <Dialog open={Boolean(target)} onClose={() => {if (resource.canEdit()) setRemoving(null);}} title="Lưu trữ dịch vụ?" description={target?.name} footer={<><Button variant="secondary" disabled={locked} onClick={() => {if (resource.canEdit()) setRemoving(null);}}>Giữ lại</Button><Button variant="danger" disabled={locked} loading={resource.busy} onClick={remove}>Xác nhận lưu trữ</Button></>}><p className="text-sm leading-6 text-[var(--bb-muted)]">Dịch vụ sẽ ngừng nhận lịch mới tại chi nhánh. Toàn bộ lịch hẹn và dữ liệu lịch sử vẫn được giữ nguyên.</p>{resource.mutationError && <p role="alert" className="mt-3 text-sm text-[var(--bb-danger)]">{resource.mutationError}</p>}</Dialog>
    <Dialog open={categoriesOpen && resource.ready} onClose={() => {if (resource.canEdit() && !categoryWrite.current) setCategoriesOpen(false);}} title="Danh mục dịch vụ" size="xl"><CategoriesPanel onBusyChange={value => {categoryWrite.current = value;}} businessId={businessId} disabled={resource.busy} selectedId={category?.id} onSelect={item => {if (resource.canEdit()) {setCategory(item);setQuery(s => ({...s, page: 1, categoryId: item.id}));setCategoriesOpen(false);}}}/></Dialog>
  </>;
}
export function CatalogWorkspace({businessId}) {
  return <BranchWorkspace businessId={businessId} permission="catalog.manage" title="Dịch vụ" eyebrow="Vận hành dịch vụ">{branch=><BranchServices businessId={businessId} branch={branch}/>}</BranchWorkspace>;
}
export default function SalonServices() {
  const user = useAuthStore(s => s.user), revision = useAuthStore(s => s.contextRevision ?? 0), businessId = useAuthStore(s => s.activeContext().tenantId);
  if (!businessId || !useAuthStore.getState().can('catalog.manage', {businessId})) return <Page><EmptyState title="Chọn doanh nghiệp có quyền quản lý dịch vụ"/></Page>;
  return <CatalogWorkspace key={JSON.stringify([user?.id, user?.sessionId, revision, businessId])} businessId={businessId}/>;
}
