import '../../styles/owner-staff.css';
import React, {useState} from 'react';
import {Link} from 'react-router-dom';
import {LayoutGrid, List, Pencil, Plus, Scissors, Search, ShieldX, UserCog, Users} from 'lucide-react';
import {staffApi} from '../../api/apiClient';
import {useAuthStore} from '../../store/authStore';
import {useStaffResource} from '../../hooks/useStaffResource';
import BranchWorkspace,{useBranchWorkspaceLock} from '../../components/layout/BranchWorkspace';
import StaffEditor from '../../components/staff/StaffEditor';
import StaffWarnings from '../../components/staff/StaffWarnings';
import {Badge, Button, Card, Dialog, EmptyState, ErrorState, Field, Input, MetricCard, Page, PageHeader, Skeleton} from '../../components/ui';

function StaffActions({staff, resource, onEdit, onRemove, businessId, branchId}) {
  return <div className="flex flex-wrap gap-2"><Link to={"/salon/staff/"+encodeURIComponent(staff.id)+"?"+new URLSearchParams({businessId,branchId})}><Button size="sm" disabled={resource.busy || !resource.ready}><UserCog size={14}/>Chi tiết</Button></Link><Button size="sm" variant="secondary" disabled={resource.busy || !resource.ready} onClick={() => {if (resource.canEdit()) onEdit(staff);}}><Pencil size={14}/>Hồ sơ</Button><Button size="sm" variant="ghost" className="text-[var(--bb-danger)]" disabled={resource.busy || !resource.ready} onClick={() => {if (resource.canEdit()) onRemove(staff);}}><ShieldX size={14}/>Xóa hồ sơ</Button></div>;
}
function StaffCard({staff, branchName, actions}) {
  return <Card as="article" className="bb-staff-card" aria-label={staff.name}><header className="bb-staff-card__header"><span className="bb-staff-card__avatar" aria-hidden="true">{staff.name.trim().slice(0, 1).toUpperCase()}</span><div className="min-w-0 flex-1"><h2 className="break-words font-bold">{staff.name}</h2><p className="mt-1 break-words text-xs text-[var(--bb-muted)]">{branchName}</p></div></header>
    <div className="flex flex-wrap gap-2"><Badge tone={staff.status === 'ACTIVE' ? 'success' : 'neutral'}>{staff.status === 'ACTIVE' ? 'Hoạt động' : 'Đã ngừng làm việc'}</Badge><Badge tone={staff.isBookable ? 'success' : 'neutral'}>{staff.isBookable ? 'Nhận lịch' : 'Không nhận lịch'}</Badge></div>
    <p className="bb-staff-card__visibility">{staff.publicVisible?'Hồ sơ hiển thị công khai':'Hồ sơ chỉ hiển thị nội bộ'}</p>{staff.bio&&<p className="line-clamp-2 break-words text-sm text-[var(--bb-muted)]">{staff.bio}</p>}
    <footer className="bb-staff-card__actions"><StaffActions staff={staff} {...actions}/></footer>
  </Card>;
}
export function BranchStaff({businessId, branch}) {
  const [query, setQuery] = useState({page: 1, search: ''}), [search, setSearch] = useState(''), [view, setView] = useState('grid'), [draft, setDraft] = useState(null), [removing, setRemoving] = useState(null);
  const resource = useStaffResource({businessId, branchId: branch.id, resourceKey: JSON.stringify(query), read: () => staffApi.list(branch.id, query)});
  const locked = !resource.ready || resource.busy, editing = draft?.key === resource.key && resource.ready ? draft : null, target = removing?.key === resource.key && resource.ready ? removing.item : null, items = resource.ready ? resource.value.items : [];
  useBranchWorkspaceLock(resource.busy||Boolean(editing||target));
  const edit = item => {if (resource.canEdit()) {resource.clearMutationError();setDraft({key: resource.key, item});}};
  const actions = {resource, businessId, branchId:branch.id, onEdit: edit, onRemove: item => {resource.clearMutationError();setRemoving({key: resource.key, item});}};
  const save = async body => {if (editing && resource.canEdit() && await resource.mutate(() => editing.item ? staffApi.update(editing.item.id, body) : staffApi.create(branch.id, body), 'Đã lưu hồ sơ nhân viên')) setDraft(null);};
  const remove = async () => {if (target && resource.canEdit() && await resource.mutate(() => staffApi.remove(target.id), 'Đã xóa hồ sơ; lịch sử được giữ nguyên')) setRemoving(null);};
  return <><PageHeader eyebrow="Vận hành chi nhánh" title="Nhân viên" actions={<Button disabled={locked} onClick={() => edit(null)}><Plus size={17}/>Thêm nhân viên</Button>}/>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><MetricCard icon={Users} label="Tổng nhân viên chi nhánh" value={resource.ready ? resource.value.total : '—'}/><MetricCard icon={UserCog} label="Hoạt động trên trang" value={resource.ready ? items.filter(i => i.status === 'ACTIVE').length : '—'} tone="success"/><MetricCard icon={Scissors} label="Nhận lịch trên trang" value={resource.ready ? items.filter(i => i.status === 'ACTIVE' && i.isBookable).length : '—'} tone="info"/><MetricCard icon={ShieldX} label="Ngừng làm việc trên trang" value={resource.ready ? items.filter(i => i.status === 'INACTIVE').length : '—'} tone="neutral"/></div>
    <StaffWarnings result={resource.lastMutation}/>
    <Card className="p-4"><form onSubmit={event => {event.preventDefault();if (!resource.canEdit()) return;setDraft(null);setRemoving(null);const text = search.trim();if (query.page === 1 && query.search === text) void resource.reload(); else setQuery({page: 1, search: text});}} className="grid gap-3 md:grid-cols-[minmax(220px,1fr)_auto]"><Field label="Tìm nhân viên"><div className="relative"><Search className="pointer-events-none absolute left-3 top-3.5 text-[var(--bb-muted)]" size={16}/><Input aria-label="Tìm nhân viên" className="pl-9" maxLength={160} disabled={locked} value={search} onChange={event => {if (resource.canEdit()) setSearch(event.target.value);}} placeholder="Họ tên"/></div></Field><div className="flex items-center gap-2"><Button type="submit" variant="secondary" disabled={locked}>Tìm nhân viên</Button><div className="flex rounded-xl border border-[var(--bb-border)] p-1"><Button size="icon" aria-label="Xem dạng thẻ" variant={view === 'grid' ? 'primary' : 'ghost'} onClick={() => setView('grid')}><LayoutGrid size={17}/></Button><Button size="icon" aria-label="Xem dạng bảng" variant={view === 'table' ? 'primary' : 'ghost'} onClick={() => setView('table')}><List size={17}/></Button></div></div></form></Card>
    {!resource.allowed ? <EmptyState title="Bạn không có quyền quản lý nhân viên"/> : resource.error ? <Card><ErrorState message={resource.error} onRetry={resource.reload}/></Card> : resource.loading ? <Card className="p-5"><Skeleton rows={7}/></Card> : <>
      {!items.length ? <Card><EmptyState icon={Users} title="Không có nhân viên phù hợp" description="Thử đổi từ khóa hoặc thêm hồ sơ cho chi nhánh đang chọn."/></Card> : view === 'grid' ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{items.map(item => <StaffCard key={item.id} staff={item} branchName={branch.name} actions={actions}/>)}</div> : <Card className="overflow-x-auto"><table className="min-w-[860px] w-full text-left text-sm"><thead className="bg-[var(--bb-surface-subtle)] text-xs uppercase tracking-wide text-[var(--bb-muted)]"><tr>{['Nhân viên', 'Chi nhánh', 'Trạng thái', 'Nhận lịch', 'Công khai', 'Hành động'].map(label => <th key={label} className="px-4 py-3">{label}</th>)}</tr></thead><tbody className="divide-y divide-[var(--bb-border)]">{items.map(item => <tr key={item.id} className="align-top"><td className="px-4 py-4"><p className="font-bold">{item.name}</p></td><td className="px-4 py-4">{branch.name}</td><td className="px-4 py-4"><Badge tone={item.status === 'ACTIVE' ? 'success' : 'danger'}>{item.status === 'ACTIVE' ? 'Hoạt động' : 'Đã ngừng làm việc'}</Badge></td><td className="px-4 py-4">{item.isBookable ? 'Có' : 'Không'}</td><td className="px-4 py-4">{item.publicVisible ? 'Có' : 'Không'}</td><td className="px-4 py-4"><StaffActions staff={item} {...actions}/></td></tr>)}</tbody></table></Card>}
      <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs text-[var(--bb-muted)]">Trang {query.page} · {resource.value.total} nhân viên tại {branch.name}</span><div className="flex gap-2"><Button variant="secondary" disabled={locked || query.page <= 1} onClick={() => {if (resource.canEdit() && query.page > 1) setQuery(s => ({...s, page: s.page - 1}));}}>Trang nhân viên trước</Button><Button variant="secondary" disabled={locked || query.page * resource.value.limit >= resource.value.total} onClick={() => {if (resource.canEdit() && query.page * resource.value.limit < resource.value.total) setQuery(s => ({...s, page: s.page + 1}));}}>Trang nhân viên sau</Button></div></div>
    </>}
    {editing && <StaffEditor key={editing.item?.id ?? 'new'} staff={editing.item} branchName={branch.name} busy={resource.busy} canEdit={resource.canEdit} error={resource.mutationError} onSave={save} onClose={() => setDraft(null)}/>}
    <Dialog open={Boolean(target)} onClose={() => {if (resource.canEdit()) setRemoving(null);}} title="Xóa hồ sơ nhân viên?" description={target?.name} footer={<><Button variant="secondary" disabled={locked} onClick={() => {if (resource.canEdit()) setRemoving(null);}}>Giữ lại</Button><Button variant="danger" disabled={locked} loading={resource.busy} onClick={remove}>Xác nhận xóa hồ sơ</Button></>}><p className="text-sm leading-6 text-[var(--bb-muted)]">Chỉ xóa được khi nhân viên không còn lịch đang hoạt động. Lịch sử đặt lịch được giữ nguyên.</p>{resource.mutationError && <p role="alert" className="mt-3 text-sm text-[var(--bb-danger)]">{resource.mutationError}</p>}</Dialog>
  </>;
}
export function StaffWorkspace({businessId}) {
  return <BranchWorkspace businessId={businessId} permission="staff.manage" title="Nhân viên">{branch=><BranchStaff businessId={businessId} branch={branch}/>}</BranchWorkspace>;
}
export default function SalonStaff() {
  const user = useAuthStore(s => s.user), revision = useAuthStore(s => s.contextRevision ?? 0), businessId = useAuthStore(s => s.activeContext().tenantId);
  if (!businessId || !useAuthStore.getState().can('staff.manage', {businessId})) return <Page><EmptyState title="Chọn doanh nghiệp có quyền quản lý nhân viên"/></Page>;
  return <StaffWorkspace key={JSON.stringify([user?.id, user?.sessionId, revision, businessId])} businessId={businessId}/>;
}
