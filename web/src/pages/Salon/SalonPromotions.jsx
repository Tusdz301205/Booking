import React, {useState} from 'react';
import {Percent, Plus, Search, Tag} from 'lucide-react';
import {branchesApi, promotionsApi} from '../../api/apiClient';
import {useAuthStore} from '../../store/authStore';
import {usePromotionResource} from '../../hooks/usePromotionResource';
import BranchWorkspace,{useBranchWorkspaceLock} from '../../components/layout/BranchWorkspace';
import {formatCatalogPrice} from '../../components/catalog/ServiceEditor';
import PromotionEditor from '../../components/promotions/PromotionEditor';
import PromotionCard from '../../components/promotions/PromotionCard';
import {PromotionSelectedTargets} from '../../components/promotions/PromotionTargets';
import {promotionLocal} from '../../components/promotions/promotionPayload';
import { Button, Card, Dialog, EmptyState, ErrorState, Field, Input, MetricCard, Page, PageHeader, Select, Skeleton } from '../../components/ui';

const discount = item => item.type === 'PERCENT' ? `${item.value}%` : formatCatalogPrice(item.value);
const time = value => promotionLocal(value).replace('T', ' ') ;

export function PromotionList({businessId, branch = null}) {
  const [query, setQuery] = useState({page: 1, search: '', status: 'ALL'}), [search, setSearch] = useState(''), [draft, setDraft] = useState(null), [removing, setRemoving] = useState(null);
  const resource = usePromotionResource({businessId, branchId: branch?.id, resourceKey: JSON.stringify(query), read: async () => {
    const list=await promotionsApi.list(businessId,{...query,branchId:branch?.id});
    if(!resource.isCurrent())return {items:[],total:0,page:query.page,limit:20};
    const names=new Map();
    for(const id of [...new Set(list.items.map(item=>item.branchId).filter(Boolean))]){
      if(!resource.isCurrent())return {items:[],total:0,page:query.page,limit:20};
      // A supplied branch has already been tenant-verified by the resource hook.
      const row=id===branch?.id?branch:await branchesApi.getById(id);
      if(!resource.isCurrent())return {items:[],total:0,page:query.page,limit:20};
      if(row.id!==id||row.businessId!==businessId||typeof row.name!=='string'||!row.name.trim())throw new Error('Chưa xác minh được chi nhánh của khuyến mãi. Vui lòng tải lại.');
      names.set(id,row.name);
    }
    return {...list,items:list.items.map(item=>({...item,branchName:item.branchId?names.get(item.branchId):null}))};
  }});
  const locked = !resource.ready || resource.busy, editing = draft?.key === resource.key && resource.ready ? draft : null, target = removing?.key === resource.key && resource.ready ? removing.item : null;
  useBranchWorkspaceLock(resource.busy||Boolean(editing||target));
  const scope = item => item?.branchId ? item.branchName : 'Toàn doanh nghiệp';
  const open = (kind, item = null) => {if (resource.canEdit() && (!item || item.businessId === businessId && (!branch || !item.branchId || item.branchId === branch.id))) {resource.clearMutationError();setDraft({key: resource.key, kind, item});}};
  const saveMetadata = async (body, targets) => {if (editing?.kind === 'metadata' && resource.canEdit() && await resource.mutate(() => editing.item ? promotionsApi.update(editing.item.id, {...body,targets}) : promotionsApi.create({businessId, branchId: branch?.id ?? null, ...body, ...(body.code === null ? {code:undefined} : {}), targets}), 'Đã lưu khuyến mãi')) setDraft(null);};
  const remove = async () => {if (target && resource.canEdit() && await resource.mutate(() => promotionsApi.remove(target.id), 'Đã lưu trữ khuyến mãi; giá trong lịch đã đặt được giữ nguyên')) setRemoving(null);};
  const filter = event => {event.preventDefault();if (!resource.canEdit()) return;setDraft(null);setRemoving(null);const text = search.trim();if (query.page === 1 && query.search === text) void resource.reload();else setQuery(s => ({...s, page: 1, search: text}));};
  return <><PageHeader eyebrow="Tăng trưởng cơ sở" title="Khuyến mãi" description={branch ? `Ưu đãi tại ${branch.name}.` : 'Tạo và quản lý ưu đãi cho khách đặt lịch.'} actions={<Button disabled={locked} onClick={() => open('metadata')}><Plus size={17}/>Tạo khuyến mãi</Button>}/>
    {resource.ready && <div className="grid gap-3 sm:grid-cols-3"><MetricCard icon={Tag} label="Tổng khớp bộ lọc" value={resource.value.total}/><MetricCard icon={Tag} label="Khuyến mãi trên trang" value={resource.value.items.length} tone="info"/><MetricCard icon={Percent} label="Được bật trên trang" value={resource.value.items.filter(item => item.active).length} tone="success"/></div>}
    <Card className="p-4"><form onSubmit={filter} className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_220px_auto]"><Field label="Tìm ưu đãi"><div className="relative"><Search size={16} className="pointer-events-none absolute left-3 top-3.5 text-[var(--bb-muted)]"/><Input aria-label="Tìm ưu đãi" maxLength={160} className="pl-9" disabled={locked} value={search} onChange={event => {if (resource.canEdit()) setSearch(event.target.value);}} placeholder="Tên khuyến mãi hoặc mã ưu đãi"/></div></Field><Field label="Trạng thái lọc"><Select disabled={locked} value={query.status} onChange={event => {if (resource.canEdit() && ['ALL', 'ACTIVE', 'INACTIVE'].includes(event.target.value)) {setDraft(null);setRemoving(null);setQuery(s => ({...s, page: 1, status: event.target.value}));}}}><option value="ALL">Tất cả</option><option value="ACTIVE">Được bật</option><option value="INACTIVE">Tạm ngưng</option></Select></Field><div className="flex items-center"><Button type="submit" variant="secondary" disabled={locked}>Tìm khuyến mãi</Button></div></form></Card>
    {!resource.allowed ? <EmptyState title="Bạn không có quyền quản lý khuyến mãi"/> : resource.error ? <Card><ErrorState message={resource.error} onRetry={resource.reload}/></Card> : resource.loading ? <Card className="p-5"><Skeleton rows={6}/></Card> : <>
      {!resource.value.items.length ? <Card><EmptyState icon={Tag} title="Chưa có khuyến mãi phù hợp" action={<Button disabled={locked} onClick={() => open('metadata')}>Tạo khuyến mãi</Button>}/></Card> : <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{resource.value.items.map(item => <PromotionCard key={item.id} item={item} scope={scope(item)} disabled={locked} onDetail={()=>open('detail',item)} onEdit={()=>open('metadata',item)} onArchive={()=>{if(resource.canEdit()){resource.clearMutationError();setRemoving({key:resource.key,item});}}}/>)}</div>}
      <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-[var(--bb-muted)]">Trang {query.page} · {resource.value.total} khuyến mãi khớp bộ lọc</p><div className="flex gap-2"><Button variant="secondary" disabled={locked || query.page <= 1} onClick={() => {if (resource.canEdit() && query.page > 1) setQuery(s => ({...s, page: s.page - 1}));}}>Trang khuyến mãi trước</Button><Button variant="secondary" disabled={locked || query.page * resource.value.limit >= resource.value.total} onClick={() => {if (resource.canEdit() && query.page * resource.value.limit < resource.value.total) setQuery(s => ({...s, page: s.page + 1}));}}>Trang khuyến mãi sau</Button></div></div>
    </>}
    {editing?.kind === 'metadata' && <PromotionEditor key={editing.item?.id ?? 'new'} businessId={businessId} branchId={branch?.id} promotion={editing.item} scopeName={editing.item ? scope(editing.item) : branch?.name ?? 'Toàn doanh nghiệp'} busy={resource.busy} canEdit={resource.canEdit} error={resource.mutationError} onClose={() => {if (resource.canEdit()) setDraft(null);}} onSave={saveMetadata}/>}
    <Dialog open={editing?.kind === 'detail'} onClose={() => {if (resource.canEdit()) setDraft(null);}} title={editing?.item?.name ?? 'Chi tiết khuyến mãi'} description="Thông tin khuyến mãi" footer={<Button variant="secondary" disabled={locked} onClick={() => {if (resource.canEdit()) setDraft(null);}}>Đóng</Button>}>{editing?.kind === 'detail' && <><Card className="p-4"><p className="text-xs font-semibold text-[var(--bb-muted)]">Giá trị</p><p className="mt-2 text-2xl font-bold text-[var(--bb-brand-strong)]">{discount(editing.item)}</p></Card><dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2"><div><dt className="text-[var(--bb-muted)]">Mã ưu đãi</dt><dd className="font-semibold">{editing.item.code||'Không sử dụng mã'}</dd></div><div><dt className="text-[var(--bb-muted)]">Áp dụng</dt><dd className="font-semibold">{editing.item.autoApply?'Tự động chọn giá tốt nhất':'Khách chọn hoặc nhập mã'}</dd></div><div><dt className="text-[var(--bb-muted)]">Phạm vi</dt><dd className="break-all font-semibold">{scope(editing.item)}</dd></div><div><dt className="text-[var(--bb-muted)]">Thời gian</dt><dd className="font-semibold">{time(editing.item.startsAt)} – {time(editing.item.endsAt)}</dd></div></dl><details className="mt-4 rounded-lg border border-[var(--bb-border)] p-3"><summary className="cursor-pointer text-sm font-semibold">Dịch vụ áp dụng{editing.item.targets.targetMode==='SELECTED'?` · ${editing.item.targets.serviceCount} dịch vụ, ${editing.item.targets.comboCount} combo`:''}</summary><div className="mt-3">{editing.item.targets.targetMode==='ALL'?<p className="text-sm">Áp dụng cho tất cả dịch vụ và combo.</p>:<PromotionSelectedTargets businessId={businessId} branchId={editing.item.branchId} value={editing.item.targets}/>}</div></details></>}</Dialog>
    <Dialog open={Boolean(target)} onClose={() => {if (resource.canEdit()) setRemoving(null);}} title="Lưu trữ khuyến mãi?" description={target?.name} footer={<><Button variant="secondary" disabled={locked} onClick={() => {if (resource.canEdit()) setRemoving(null);}}>Giữ lại</Button><Button variant="danger" disabled={locked} loading={resource.busy} onClick={remove}>Xác nhận lưu trữ khuyến mãi</Button></>}><p className="text-sm text-[var(--bb-muted)]">Khuyến mãi sẽ ngừng áp dụng cho lịch mới. Giá và mức giảm đã lưu trong các lịch hẹn được giữ nguyên.</p>{resource.mutationError && <p role="alert" className="mt-3 text-sm text-[var(--bb-danger)]">{resource.mutationError}</p>}</Dialog>
  </>;
}

export function PromotionWorkspace({businessId}) {
  return <BranchWorkspace allowAll businessId={businessId} permission="promotion.manage" title="Khuyến mãi" eyebrow="Tăng trưởng cơ sở">{branch=><PromotionList businessId={businessId} branch={branch}/>}</BranchWorkspace>;
}
export default function SalonPromotions() {
  const user = useAuthStore(s => s.user), revision = useAuthStore(s => s.contextRevision ?? 0), businessId = useAuthStore(s => s.activeContext().tenantId);
  if (!businessId || !useAuthStore.getState().can('promotion.manage', {businessId})) return <Page><EmptyState title="Chọn doanh nghiệp có quyền quản lý khuyến mãi"/></Page>;
  return <PromotionWorkspace key={JSON.stringify([user?.id, user?.sessionId, revision, businessId])} businessId={businessId}/>;
}
