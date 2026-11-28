import React, {useEffect, useRef, useState} from 'react';
import {Link, useLocation, useParams} from 'react-router-dom';
import {ArrowLeft} from 'lucide-react';
import {staffApi} from '../../api/apiClient';
import {useAuthStore} from '../../store/authStore';
import {useStaffResource} from '../../hooks/useStaffResource';
import StaffServicesPanel from '../../components/staff/StaffServicesPanel';
import StaffHoursPanel from '../../components/staff/StaffHoursPanel';
import StaffTimeOffPanel from '../../components/staff/StaffTimeOffPanel';
import ResourceMediaSection from '../../components/media/ResourceMediaSection';
import {Button, Card, EmptyState, ErrorState, Page, PageHeader, Skeleton} from '../../components/ui';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export function staffDetailContext(staffId, search) {
  const ids = new URLSearchParams(search).getAll('branchId');
  return UUID.test(staffId ?? '') && ids.length === 1 && UUID.test(ids[0]) ? {staffId, branchId: ids[0]} : null;
}
export function StaffDetailContent({businessId, branchId, staffId}) {
  const [tab, setTab] = useState('profile'), [childBusy, setChildBusy] = useState(false), childWrite = useRef(false);
  const resource = useStaffResource({businessId, branchId, staffId, read: () => staffApi.getById(staffId)});
  useEffect(()=>{childWrite.current=false;setChildBusy(false);},[resource.key]);
  const back = '/salon/staff?'+new URLSearchParams({businessId});
  if (!resource.allowed) return <Page><EmptyState title="Bạn không có quyền quản lý nhân viên"/><Link to={back}>Danh sách</Link></Page>;
  if (resource.error) return <Page><ErrorState message={resource.error} onRetry={resource.reload}/><Link to={back}>Danh sách</Link></Page>;
  if (resource.loading) return <Page><Skeleton rows={9}/></Page>;
  const staff = resource.value;
  return <Page><PageHeader eyebrow="Chi tiết nhân viên" title={staff.name} description="Nhân viên" actions={<Link to={back} onClick={event => {if (childWrite.current) event.preventDefault();}}><Button variant="ghost" disabled={childBusy}><ArrowLeft size={16}/>Danh sách</Button></Link>}/>
    <div className="flex gap-1 overflow-x-auto border-b border-[var(--bb-border)]" role="tablist">{[['profile', 'Tổng quan'], ['services', 'Dịch vụ'], ['hours', 'Giờ làm'], ['timeOff', 'Lịch nghỉ']].map(([key, label]) => <button key={key} role="tab" disabled={childBusy} aria-selected={tab === key} onClick={() => {if (resource.canEdit() && !childWrite.current) setTab(key);}} className={`shrink-0 border-b-2 px-4 py-3 text-sm font-semibold ${tab === key ? 'border-[var(--bb-brand)] text-[var(--bb-brand-strong)]' : 'border-transparent text-[var(--bb-muted)]'}`}>{label}</button>)}</div>
    {tab === 'profile' ? <><div className="grid gap-3 sm:grid-cols-2"><Card className="p-4"><p className="text-xs font-bold uppercase text-[var(--bb-muted)]">Họ tên</p><p className="mt-2 font-bold">{staff.name}</p></Card><Card className="p-4"><p className="text-xs font-bold uppercase text-[var(--bb-muted)]">Trạng thái</p><p className="mt-2 font-bold">{staff.status === 'ACTIVE' ? 'Hoạt động' : 'Đã ngừng làm việc'}</p></Card><Card className="p-4"><p className="text-xs font-bold uppercase text-[var(--bb-muted)]">Nhận lịch</p><p className="mt-2 font-bold">{staff.isBookable ? 'Có' : 'Không'}</p></Card><Card className="p-4"><p className="text-xs font-bold uppercase text-[var(--bb-muted)]">Hiển thị công khai</p><p className="mt-2 font-bold">{staff.publicVisible ? 'Có' : 'Không'}</p></Card><Card className="p-4 sm:col-span-2"><p className="text-xs font-bold uppercase text-[var(--bb-muted)]">Giới thiệu</p><p className="mt-2 text-sm leading-6">{staff.bio || 'Chưa cập nhật.'}</p></Card></div><ResourceMediaSection key={resource.key} businessId={businessId} branchId={branchId} targetKind="staff" targetId={staff.id} name={staff.name} canOpen={()=>resource.canEdit()&&!childWrite.current} onBusyChange={value=>{if(resource.isCurrent()){childWrite.current=value;setChildBusy(value);}}}/></> : tab === 'timeOff' ? <StaffTimeOffPanel businessId={businessId} branchId={branchId} staffId={staffId} onBusyChange={value => {childWrite.current = value;setChildBusy(value);}}/> : tab === 'hours' ? <StaffHoursPanel businessId={businessId} branchId={branchId} staffId={staffId} onBusyChange={value => {childWrite.current = value;setChildBusy(value);}}/> : <StaffServicesPanel businessId={businessId} branchId={branchId} staffId={staffId} onBusyChange={value => {childWrite.current = value;setChildBusy(value);}}/>}
  </Page>;
}
export default function StaffDetail() {
  const {staffId} = useParams(), location = useLocation(), user = useAuthStore(s => s.user), businessId = useAuthStore(s => s.activeContext().tenantId), revision = useAuthStore(s => s.contextRevision ?? 0), context = staffDetailContext(staffId, location.search);
  if (!context) return <Page><ErrorState title="Đường dẫn nhân viên không hợp lệ" message="Mở hồ sơ từ danh sách nhân viên để chọn đúng chi nhánh."/><Link to={'/salon/staff?'+new URLSearchParams(businessId ? {businessId} : {})}>Danh sách</Link></Page>;
  return <StaffDetailContent key={JSON.stringify([user?.id, user?.sessionId, revision, businessId, context])} businessId={businessId} {...context}/>;
}
