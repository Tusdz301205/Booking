import '../../styles/owner-appointments.css';
import React, {useRef, useState} from 'react';
import {ArrowRightLeft, CalendarDays, List} from 'lucide-react';
import {useAuthStore} from '../../store/authStore';
import {activeScopes} from '../../utils/authScope';
import BranchWorkspace,{useBranchWorkspaceLock} from '../../components/layout/BranchWorkspace';
import BookingCalendar from '../../components/appointments/BookingCalendar';
import BookingDetail from '../../components/appointments/BookingDetail';
import {ChangeRequestList} from './SalonChangeRequests';
import {Card, EmptyState} from '../../components/ui';

function BranchAppointments({businessId,branch,initialTab='calendar',refreshKey=0}) {
  const user = useAuthStore(s => s.user), revision = useAuthStore(s => s.contextRevision ?? 0), owner = activeScopes(user).some(item => item.code === 'BUSINESS_OWNER' && item.businessId === businessId);
  const [tab, setTab] = useState(initialTab), [selected, setSelected] = useState(null), [refresh, setRefresh] = useState(0), [busy, setBusy] = useState(false), pending = useRef(false), identity = JSON.stringify([user?.id,user?.sessionId,revision,businessId]), renderIdentity = useRef(identity);renderIdentity.current = identity;
  useBranchWorkspaceLock(busy||Boolean(selected));
  const current = () => {const state = useAuthStore.getState(), active = state.activeContext();return renderIdentity.current === identity && state.user?.id === user?.id && state.user?.sessionId === user?.sessionId && (state.contextRevision ?? 0) === revision && active.tenantId === businessId && state.can('booking.read', {businessId, ...(branch?.id || active.branchId ? {branchId: branch?.id || active.branchId} : {})});};
  const onBusyChange = value => {if (current()) {pending.current = value;setBusy(value);}};
  const open = id => {if (current() && !pending.current && branch) setSelected({branchId: branch.id, id});};
  return <div className="bb-owner-appointments"><header className="bb-owner-appointments-header"><div><p className="text-xs font-bold uppercase tracking-[0.16em] text-pink-700">{owner ? 'Quản lý cơ sở' : 'Quầy lễ tân'}</p><h1 className="mt-1 text-2xl font-bold tracking-tight text-zinc-950">Lịch hẹn</h1></div><div role="tablist" aria-label="Chế độ quản lý lịch hẹn" className="bb-owner-appointments-tabs">{[{id:'calendar',label:'Lịch hẹn',Icon:CalendarDays},{id:'list',label:'Danh sách',Icon:List},{id:'changes',label:'Yêu cầu đổi lịch',Icon:ArrowRightLeft}].map(({id,label,Icon}) => <button key={id} type="button" role="tab" aria-selected={tab === id} disabled={busy} className={`flex min-h-11 shrink-0 items-center gap-2 border-b-2 px-4 text-sm font-semibold ${tab === id ? 'border-pink-700 text-pink-700' : 'border-transparent text-zinc-500'}`} onClick={() => {if (current() && !pending.current) {setSelected(null);setTab(id);}}}><Icon size={16}/>{label}</button>)}</div></header>
    <div className="bb-owner-appointments-content">{!branch ? <Card><EmptyState icon={CalendarDays} title="Chọn chi nhánh để xem lịch hẹn"/></Card> : tab === 'changes' ? <ChangeRequestList key={'changes:'+branch.id} businessId={businessId} branch={branch} embedded onBusyChange={onBusyChange}/> : <BookingCalendar key={'calendar:'+branch.id+':'+refresh+':'+refreshKey} businessId={businessId} branchId={branch.id} presentation={tab === 'list' ? 'list' : 'calendar'} disabled={busy} onOpenBooking={open}/>}</div>
    {branch && selected?.branchId === branch.id && <BookingDetail key={selected.id} businessId={businessId} branchId={branch.id} bookingId={selected.id} onBusyChange={onBusyChange} onClose={() => {if (current() && !pending.current) setSelected(null);}} onChanged={() => {if (current()) setRefresh(value => value + 1);}}/>}
  </div>;
}
export function AppointmentWorkspace({businessId,initialTab='calendar',refreshKey=0}) {
  return <BranchWorkspace businessId={businessId} permission="booking.read" title="Lịch hẹn">{branch=><BranchAppointments key={initialTab} businessId={businessId} branch={branch} initialTab={initialTab} refreshKey={refreshKey}/>}</BranchWorkspace>;
}
export default function SalonAppointments({initialTab,refreshKey=0}) {
  const user = useAuthStore(s => s.user), revision = useAuthStore(s => s.contextRevision ?? 0), businessId = useAuthStore(s => s.activeContext().tenantId), branchId = useAuthStore(s => s.activeContext().branchId);
  if (!businessId || !useAuthStore.getState().can('booking.read', {businessId, ...(branchId ? {branchId} : {})})) return <Card><EmptyState title="Chọn doanh nghiệp và chi nhánh có quyền xem lịch hẹn"/></Card>;
  return <AppointmentWorkspace key={JSON.stringify([user?.id,user?.sessionId,revision,businessId])} businessId={businessId} initialTab={initialTab} refreshKey={refreshKey}/>;
}
