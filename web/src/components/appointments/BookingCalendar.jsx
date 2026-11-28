import {calendarDisplayHours,loadCalendarBookings} from './dayCalendarModel';
import StableSurface from '../ui/StableSurface';
import {bookingReference} from '../../utils/humanReference';
import React, {useState} from 'react';
import {CalendarDays, ChevronLeft, ChevronRight, LayoutGrid, RefreshCw, Rows3, SlidersHorizontal} from 'lucide-react';
import {bookingsApi,branchScheduleApi} from '../../api/apiClient';
import {useBookingResource} from '../../hooks/useBookingResource';
import {useAuthStore} from '../../store/authStore';
import {Button, ErrorState, Field, Select, Skeleton} from '../ui';
import BookingCalendarGrid from './BookingCalendarGrid';
import BookingDayView from './BookingDayView';
import BookingMonthGrid from './BookingMonthGrid';
import BookingStaffPicker from './BookingStaffPicker';
import DatePicker from '../ui/DatePicker';
import {BOOKING_LABELS, calendarDayLabel, calendarRange, calendarClock, hcmDay, moveCalendarDate, moveCalendarMonth} from './calendarModel';

export function BookingCalendarList({bookings, disabled, onOpen}) {
  return <div className="p-4"><div className="hidden overflow-x-auto md:block"><table className="min-w-full text-left text-sm"><thead className="border-b border-[var(--bb-border)] bg-[var(--bb-surface-subtle)] text-xs text-[var(--bb-muted)]"><tr>{['Mã lịch','Khách hàng','Chi nhánh','Dịch vụ','Thời gian dự kiến','Trạng thái'].map(label => <th key={label} className="p-3">{label}</th>)}</tr></thead><tbody>{bookings.map(booking => <tr key={booking.id} className="cursor-pointer border-b border-[var(--bb-border)] hover:bg-pink-50/40" onClick={() => {if (!disabled) onOpen(booking.id);}}><td className="p-3 font-mono text-xs font-semibold"><button type="button" disabled={disabled} aria-label={`Mở lịch hẹn ${bookingReference(booking)}`} className="text-left font-inherit" onClick={event => {event.stopPropagation();if (!disabled) onOpen(booking.id);}}>{bookingReference(booking)}</button></td><td className="p-3">{booking.contact?.name ?? 'Khách hàng'}<span className="block text-xs text-[var(--bb-muted)]">{booking.contact?.phone}</span></td><td className="p-3">{booking.branch.name}</td><td className="p-3">{booking.items[0]?.serviceNameSnapshot}{booking.items.length > 1 && <span className="block text-xs text-[var(--bb-muted)]">+{booking.items.length-1} lượt dịch vụ</span>}</td><td className="p-3">{calendarDayLabel(hcmDay(booking.startAt))}<span className="block text-xs text-[var(--bb-muted)]">{calendarClock(booking.startAt)} – {hcmDay(booking.startAt) !== hcmDay(booking.endAt) ? hcmDay(booking.endAt) + ' ' : ''}{calendarClock(booking.endAt)}</span></td><td className="p-3">{BOOKING_LABELS[booking.status]}{booking.overrun && <span className="block text-xs font-semibold text-amber-800">Quá giờ dự kiến, chưa hoàn tất</span>}</td></tr>)}</tbody></table></div><div className="space-y-3 md:hidden">{bookings.map(booking => <button key={booking.id} type="button" disabled={disabled} onClick={() => {if (!disabled) onOpen(booking.id);}} className="w-full rounded-[var(--bb-radius-card)] border border-[var(--bb-border)] bg-white p-4 text-left"><div className="flex items-start justify-between gap-2"><code className="font-bold">{bookingReference(booking)}</code><span className="text-xs">{BOOKING_LABELS[booking.status]}</span></div><p className="mt-3 text-sm font-semibold">{booking.contact?.name ?? 'Khách hàng'}</p><p className="mt-2 text-xs text-[var(--bb-muted)]">{calendarDayLabel(hcmDay(booking.startAt))} · {calendarClock(booking.startAt)} (+07:00) · {booking.branch.name}</p>{booking.overrun && <p className="mt-2 text-xs text-amber-800">Quá giờ dự kiến, chưa hoàn tất</p>}</button>)}</div></div>;
}
export default function BookingCalendar({businessId, branchId, presentation = 'calendar', disabled = false, onOpenBooking}) {
  const scope = JSON.stringify([businessId, branchId]), initial = () => ({scope, date: hcmDay(), mode: 'day', status: '', staffId: '', page: 1});
  const [storedQuery, setStoredQuery] = useState(initial), [storedFilter, setStoredFilter] = useState(initial), [storedStaff, setStoredStaff] = useState({scope, name: ''}), [validation, setValidation] = useState('');
  const query = storedQuery.scope === scope ? storedQuery : initial(), filter = storedFilter.scope === scope ? storedFilter : initial(), staffName = storedStaff.scope === scope ? storedStaff.name : '';
  if (storedQuery.scope !== scope) {setStoredQuery(initial());setStoredFilter(initial());setStoredStaff({scope, name: ''});setValidation('');}
  const setQuery = update => setStoredQuery(s => update(s.scope === scope ? s : initial())), setFilter = update => setStoredFilter(s => update(s.scope === scope ? s : initial())), setStaffName = name => setStoredStaff({scope, name});
  const resource = useBookingResource({businessId, branchId, disabled, resourceKey: JSON.stringify({...query,presentation}), read: async () => {
    const {from,to}=calendarRange(query.date,query.mode),params={from,to,status:query.status,staffId:query.staffId};
    if(presentation==='list')return bookingsApi.calendar(branchId,{...params,page:query.page});
    const schedule=query.mode==='day'&&useAuthStore.getState().can('branch.read',{businessId,branchId})?Promise.all([branchScheduleApi.getHours(branchId),branchScheduleApi.getHolidays(branchId,{from:query.date,to:query.date})]).then(([weekly,holidays])=>calendarDisplayHours(query.date,weekly,holidays)).catch(()=>null):Promise.resolve(null);
    const [result,openingHours]=await Promise.all([loadCalendarBookings(options=>bookingsApi.calendar(branchId,options),params),schedule]);
    return {...result,openingHours};
  }});
  const sessionScope=useAuthStore(state=>JSON.stringify([state.user?.id,state.user?.sessionId,state.contextRevision??0,state.activeContext().tenantId,state.activeContext().branchId]));
  const frameScope=JSON.stringify([sessionScope,scope,presentation,resource.allowed]);
  const [settled,setSettled]=useState(null);
  // Only retain a completed frame inside the same authorized workspace.
  // The resource still guards every action while the old frame is read-only.
  if(settled&&settled.scope!==frameScope)setSettled(null);
  if(resource.ready&&(settled?.scope!==frameScope||settled?.value!==resource.value||settled?.query!==query))setSettled({scope:frameScope,value:resource.value,query});
  const frame=resource.ready?{value:resource.value,query}:resource.loading&&resource.allowed&&settled?.scope===frameScope?settled:null;
  const displayedQuery=frame?.query??query,displayedValue=frame?.value,displayedRange=calendarRange(displayedQuery.date,displayedQuery.mode);
  const [showFilters,setShowFilters]=useState(false);
  const locked = disabled || !resource.ready, range = calendarRange(query.date, query.mode);
  const changeDate=date=>{if(!resource.canEdit()||!date)return;try{calendarRange(date,query.mode);setFilter(s=>({...s,date}));setQuery(s=>({...s,date,page:1}));setValidation('');}catch(problem){setValidation(problem.message);}};
  const move = direction => {if (resource.canEdit()) {try {const date = query.mode === 'month' ? moveCalendarMonth(query.date, direction) : moveCalendarDate(query.date, direction * (query.mode !== 'day' ? 7 : 1));calendarRange(date, query.mode);setFilter(s => ({...s, date}));setQuery(s => ({...s, date, page: 1}));setValidation('');} catch (problem) {setValidation(problem.message);}}};
  const apply = event => {event.preventDefault();if (!resource.canEdit()) return;try {calendarRange(filter.date, query.mode);setValidation('');if (query.page === 1 && filter.date === query.date && filter.status === query.status && filter.staffId === query.staffId) void resource.reload();else setQuery(s => ({...s, date: filter.date, status: filter.status, staffId: filter.staffId, page: 1}));} catch (problem) {setValidation(problem.message);}};
  return <StableSurface key={JSON.stringify([sessionScope,scope,presentation])} as="div" className="bb-appointment-calendar" preserveHeight aria-busy={resource.loading} data-updating={Boolean(resource.loading&&frame)}>
    <div className="bb-appointment-toolbar">
      <div className="bb-appointment-toolbar__top">
        <div className="bb-appointment-period">
          <div className="bb-appointment-date-nav" role="group" aria-label="Chọn ngày xem lịch">
            <Button size="sm" variant="ghost" disabled={locked} aria-label="Khoảng lịch trước" onClick={() => move(-1)}><ChevronLeft size={18}/></Button>
            <DatePicker className="bb-appointment-date-input" aria-label="Ngày xem lịch" required disabled={locked} value={query.date} onChange={event=>changeDate(event.target.value)}/>
            <Button size="sm" variant="ghost" disabled={locked} aria-label="Khoảng lịch sau" onClick={() => move(1)}><ChevronRight size={18}/></Button>
          </div>
          <Button size="sm" variant="secondary" className="bb-appointment-today" disabled={locked} onClick={()=>changeDate(hcmDay())}>Hôm nay</Button>
          <Button size="icon" variant="ghost" className="bb-appointment-refresh" disabled={locked} aria-label="Làm mới lịch" title="Làm mới lịch" onClick={() => {if (resource.canEdit()) void resource.reload();}}><RefreshCw size={17}/></Button>
        </div>
        <div className="bb-appointment-view-switch" role="group" aria-label="Chế độ xem lịch">{[{id:'day',label:'Ngày',Icon:Rows3},{id:'week',label:'Tuần',Icon:LayoutGrid},{id:'month',label:'Tháng',Icon:CalendarDays}].map(({id,label,Icon}) => <Button key={id} size="sm" variant="ghost" disabled={locked} aria-pressed={query.mode === id} onClick={() => {if (resource.canEdit()) {try {calendarRange(query.date, id);setQuery(s => ({...s, mode: id, page: 1}));setValidation('');} catch (problem) {setValidation(problem.message);}}}}><Icon size={15}/>{label}</Button>)}</div>
      </div>
      <p className="bb-appointment-range" aria-live="polite">{query.mode==='day'?`Lịch ngày ${calendarDayLabel(query.date)}`:query.mode==='week'?`Tuần ${calendarDayLabel(range.days[0])} – ${calendarDayLabel(range.days.at(-1))}`:`Tháng ${Number(query.date.slice(5,7))}/${query.date.slice(0,4)}`}<span>Giờ TP. Hồ Chí Minh</span></p>
      <button type="button" className="bb-calendar-filter-toggle" aria-expanded={showFilters} onClick={()=>setShowFilters(value=>!value)}><SlidersHorizontal size={15}/><span>{showFilters?'Thu gọn bộ lọc':'Bộ lọc lịch hẹn'}{query.status||query.staffId?' · Đang áp dụng':''}</span></button>
      <div className="bb-calendar-filter-panel" data-open={showFilters}>
      <form onSubmit={apply} className="bb-appointment-filters">
        <Field label="Trạng thái lịch"><Select disabled={locked} value={filter.status} onChange={event => {if (resource.canEdit() && (!event.target.value || Object.hasOwn(BOOKING_LABELS, event.target.value))) setFilter(s => ({...s, status: event.target.value}));}}><option value="">Tất cả trạng thái</option>{Object.entries(BOOKING_LABELS).map(([value,label]) => <option key={value} value={value}>{label}</option>)}</Select></Field>
        <BookingStaffPicker businessId={businessId} branchId={branchId} value={filter.staffId} selectedName={staffName} disabled={locked} onSelect={choice => {if (resource.canEdit() && (!choice || choice.branchId === branchId)) {setStaffName(choice?.name ?? '');setFilter(s => ({...s, staffId: choice?.id ?? ''}));}}}/>
        <Field label={<span aria-hidden="true">&nbsp;</span>} className="bb-appointment-filter-action"><Button type="submit" variant="secondary" disabled={locked}>Xem lịch</Button></Field>
      </form>
      </div>
      {validation && <p role="alert" className="bb-appointment-validation">{validation}</p>}
    </div>
    <div className="bb-appointment-content" aria-busy={resource.loading}>
      {resource.loading&&frame&&<p role="status" className="bb-appointment-updating">Đang tải lịch {calendarDayLabel(query.date)}…</p>}
      {resource.error ? <ErrorState message={resource.error} onRetry={resource.reload}/> : !frame ? <div className="p-5"><Skeleton rows={8}/></div> : <>
        {!displayedValue.items.length && (presentation==='list'||displayedQuery.mode!=='day') && <p role="status" className="bb-appointment-no-results">Không có lịch hẹn phù hợp.</p>}
        {presentation === 'list' ? <BookingCalendarList bookings={displayedValue.items} disabled={locked} onOpen={id => {if (resource.canEdit()) onOpenBooking(id);}}/> : displayedQuery.mode === 'month' ? <BookingMonthGrid bookings={displayedValue.items} days={displayedRange.days} date={displayedQuery.date} disabled={locked} onDay={date => {if (resource.canEdit()) {setFilter(s => ({...s, date}));setQuery(s => ({...s, date, mode: 'day', page: 1}));}}}/> : displayedQuery.mode === 'day' ? <BookingDayView key="day" bookings={displayedValue.items} day={displayedQuery.date} openingHours={displayedValue.openingHours} filtered={Boolean(displayedQuery.status||displayedQuery.staffId)} disabled={locked} onOpen={id=>{if(resource.canEdit())onOpenBooking(id);}}/> : <BookingCalendarGrid bookings={displayedValue.items} days={displayedRange.days} mode={displayedQuery.mode} disabled={locked} onOpen={id => {if (resource.canEdit()) onOpenBooking(id);}}/>}
        {(displayedValue.total>0||displayedQuery.page>1)&&<footer className="bb-appointment-pagination"><p>Trang {displayedQuery.page} · {displayedValue.items.length}/{displayedValue.total} lịch hẹn</p>{(displayedValue.total>displayedValue.limit||displayedQuery.page>1)&&<div><Button size="sm" variant="secondary" disabled={locked || query.page <= 1} onClick={() => {if (resource.canEdit() && query.page > 1) setQuery(s => ({...s, page: s.page - 1}));}}>Trang lịch trước</Button><Button size="sm" variant="secondary" disabled={locked || query.page * displayedValue.limit >= displayedValue.total} onClick={() => {if (resource.canEdit() && query.page * displayedValue.limit < displayedValue.total) setQuery(s => ({...s, page: s.page + 1}));}}>Trang lịch sau</Button></div>}</footer>}
      </>}
    </div>
  </StableSurface>;
}
