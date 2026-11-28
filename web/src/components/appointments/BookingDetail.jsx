import DepositPanel from '../payments/DepositPanel';
import {Link} from 'react-router-dom';
import {bookingReference} from '../../utils/humanReference';
import React, {useEffect, useId, useRef, useState} from 'react';
import {ArrowLeft, ArrowRight, CalendarDays, Check, Clock3, Ellipsis, History, MapPin, MessageCircle, Phone, RefreshCw, Scissors, UserRound, UserRoundX, Wallet, XCircle} from 'lucide-react';
import {bookingsApi} from '../../api/apiClient';
import {useAuthStore} from '../../store/authStore';
import {useBookingResource} from '../../hooks/useBookingResource';
import {Button, Drawer, ErrorState, Skeleton} from '../ui';
import {formatCatalogPrice} from '../catalog/ServiceEditor';
import BookingDecision, {BOOKING_ACTIONS, bookingActions, bookingDecisionPayload} from './BookingDecision';
import {BOOKING_LABELS} from './calendarModel';
import {promotionLocal} from '../promotions/promotionPayload';
import '../../styles/booking-detail.css';
import {bookingDisplayNote} from './bookingDisplayNote';
import {checkInTiming,noShowTiming} from '../../utils/checkInTiming';

const parts = value => promotionLocal(value).split('T');
const clock = value => parts(value)[1]?.slice(0, 5) || '—';
const day = value => {const [year, month, date] = (parts(value)[0] || '').split('-');return date ? `${date}/${month}/${year}` : '—';};
const time = value => `${clock(value)} · ${day(value)}`;
function Detail({icon: Icon, label, value}) {return <div className="bb-booking-detail__fact"><Icon size={16} aria-hidden="true"/><div><dt>{label}</dt><dd>{value || 'Chưa cung cấp'}</dd></div></div>;}
function OtherActions({actions, disabled, onChoose, noShow}) {
  const [open, setOpen] = useState(false), root = useRef(null), trigger = useRef(null), id = useId();
  useEffect(() => {
    if (!open) return;
    const dismiss = event => {if (!root.current?.contains(event.target)) setOpen(false);};
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open]);
  return <div ref={root} className="bb-booking-detail__more" onKeyDown={event => {if (event.key === 'Escape' && open) {event.preventDefault();event.stopPropagation();setOpen(false);trigger.current?.focus();}}} onBlur={event => {if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);}}>
    <Button ref={trigger} variant="secondary" disabled={disabled} aria-label="Thao tác khác" aria-expanded={open && !disabled} aria-controls={id} onClick={() => setOpen(value => !value)}><Ellipsis size={18} aria-hidden="true"/><span>Thao tác khác</span></Button>
    {open && !disabled && <div id={id} className="bb-booking-detail__more-panel" role="group" aria-label="Thao tác bổ sung"><p>THAO TÁC BỔ SUNG</p>{actions.map(action => {
      const destructive = ['CANCELLED', 'REJECTED'].includes(action), Icon = action === 'NO_SHOW' ? UserRoundX : XCircle;
      const tooEarly=action==='NO_SHOW'&&noShow?.tooEarly;
      return <Button key={action} variant="ghost" disabled={tooEarly} title={tooEarly?'Có thể ghi nhận từ '+time(noShow.availableAt):undefined} className={destructive ? 'bb-booking-detail__danger' : ''} onClick={() => {if(tooEarly)return;setOpen(false);onChoose(action);}}><Icon size={16} aria-hidden="true"/><span>{BOOKING_ACTIONS[action].label}{tooEarly&&<small className="bb-booking-detail__action-hint">Từ {time(noShow.availableAt)}</small>}</span></Button>;
    })}</div>}
  </div>;
}
export default function BookingDetail({businessId, branchId, bookingId, onClose, onChanged, onBusyChange}) {
  const scope = JSON.stringify([businessId, branchId, bookingId]), [pageState, setPageState] = useState({scope, page: 1}), [decision, setDecision] = useState(null), pending = useRef(false), historyPage = pageState.scope === scope ? pageState.page : 1;
  if (pageState.scope !== scope) {setPageState({scope, page: 1});setDecision(null);}
  const setHistoryPage = update => setPageState(s => ({scope, page: update(s.scope === scope ? s.page : 1)})), can = (permission, context) => useAuthStore.getState().can(permission, context);
  const resource = useBookingResource({businessId, branchId, bookingId, resourceKey: String(historyPage), read: async booking => ({booking, history: await bookingsApi.history(bookingId, {page: historyPage})})});
  const context = {businessId, branchId}, booking = resource.ready ? resource.value.booking : null, actions = booking ? bookingActions(booking, can, context) : [], locked = !resource.ready || resource.busy;
  const [elapsed,setElapsed]=useState(0);
  useEffect(()=>{
    setElapsed(0);
    if(!booking||booking.status!=='CONFIRMED'||!Number.isFinite(Date.parse(booking.serverNow)))return;
    const started=Date.now(),deadlines=[booking.checkInAvailableAt,booking.noShowAvailableAt].map(value=>Date.parse(value)-Date.parse(booking.serverNow)).filter(Number.isFinite).sort((a,b)=>a-b);let timer;
    const refresh=()=>{clearTimeout(timer);const age=Math.max(0,Date.now()-started);setElapsed(age);const next=deadlines.find(until=>until>age);if(next!==undefined)timer=setTimeout(refresh,Math.min(next-age,2147483647));};
    refresh();globalThis.window?.addEventListener?.('focus',refresh);
    return()=>{clearTimeout(timer);globalThis.window?.removeEventListener?.('focus',refresh);};
  },[booking?.id,booking?.version,booking?.serverNow,booking?.checkInAvailableAt,booking?.noShowAvailableAt]);
  const checkIn=checkInTiming(booking,elapsed);
  const noShow=noShowTiming(booking,elapsed);
  const visibleDecision = decision?.key === resource.key ? decision : null, close = () => {if (!pending.current && !resource.busy && !visibleDecision && resource.isCurrent()) onClose();};
  const canAct = action => !(action==='CHECKED_IN'&&checkIn.tooEarly) && !(action==='NO_SHOW'&&noShow.tooEarly) && !pending.current && resource.canEdit() && bookingActions(resource.value.booking, can, context).includes(action);
  const run = async (action, body) => {
    if (!canAct(action) || body.expectedVersion !== resource.value.booking.version) return;
    const operation = BOOKING_ACTIONS[action];pending.current = true;onBusyChange?.(true);
    try {if (await resource.mutate(() => bookingsApi[operation.method](bookingId, body), 'Đã cập nhật lịch hẹn', operation.permission)) {setDecision(null);onChanged?.();}}
    finally {pending.current = false;if (resource.isCurrent()) onBusyChange?.(false);}
  };
  const choose = action => {if (!canAct(action)) return;resource.clearMutationError();if (['REJECTED','CANCELLED','NO_SHOW'].includes(action)) setDecision({key: resource.key, action, version: resource.value.booking.version});else void run(action, bookingDecisionPayload(action, resource.value.booking.version));};
  const primaryActions = actions.filter(action => ['CONFIRMED', 'CHECKED_IN', 'COMPLETED'].includes(action));
  const secondaryActions = actions.filter(action => !primaryActions.includes(action));
  return <><Drawer open className="bb-booking-detail" onClose={close} title="Chi tiết lịch hẹn" description={booking ? bookingReference(booking) : 'Đang tải lịch hẹn'} footer={<div className="bb-booking-detail__actions">
    <Button variant="ghost" className="bb-booking-detail__close" aria-label="Đóng chi tiết" disabled={resource.busy} onClick={close}><ArrowLeft size={17} aria-hidden="true"/><span>Đóng</span></Button>
    <div className="bb-booking-detail__primary">{checkIn.tooEarly&&actions.includes('CHECKED_IN')&&<span className="bb-booking-detail__checkin-hint">Có thể check-in từ {time(checkIn.availableAt)}</span>}{secondaryActions.length > 0 && <OtherActions key={resource.key} actions={secondaryActions} noShow={noShow} disabled={locked || Boolean(visibleDecision)} onChoose={choose}/>}{primaryActions.map(action => <Button key={action} className="bb-booking-detail__main-action" disabled={locked||(action==='CHECKED_IN'&&checkIn.tooEarly)} title={action==='CHECKED_IN'&&checkIn.tooEarly?'Có thể check-in từ '+time(checkIn.availableAt):undefined} loading={resource.busy} onClick={() => choose(action)}><Check size={17} aria-hidden="true"/>{BOOKING_ACTIONS[action].label}</Button>)}</div>
  </div>}>
    {resource.error ? <>{resource.lastMutation && <p role="status" className="mb-3 text-sm text-zinc-600">Thao tác đã được lưu. Chưa tải lại được chi tiết; thử tải lại để xem trạng thái mới.</p>}<ErrorState message={resource.error} onRetry={resource.reload}/></> : !booking ? <Skeleton rows={8}/> : <div className="bb-booking-detail__content">
      <section className="bb-booking-detail__hero" aria-label="Thời gian và trạng thái lịch hẹn">
        <div className="bb-booking-detail__hero-top"><span className="bb-booking-detail__eyebrow">LỊCH HẸN TẠI CƠ SỞ</span><span className="bb-booking-detail__status" data-status={booking.status}><i aria-hidden="true"/>{BOOKING_LABELS[booking.status]}</span></div>
        <div className="bb-booking-detail__schedule"><span className="bb-booking-detail__calendar-icon"><CalendarDays size={25} aria-hidden="true"/></span><div><h3>{clock(booking.startAt)} <span>–</span> {clock(booking.endAt)}</h3><p>{day(booking.startAt)}{day(booking.startAt) !== day(booking.endAt) ? ` – ${day(booking.endAt)}` : ''}<span>Giờ TP. Hồ Chí Minh</span></p></div></div>
        {booking.pendingExpiresAt && <p className="bb-booking-detail__hold"><Clock3 size={14} aria-hidden="true"/>Giữ chỗ đến {time(booking.pendingExpiresAt)}</p>}
      </section>
      {booking.status==='CONFIRMED'&&checkIn.known&&<p className="bb-booking-detail__notice"><Clock3 size={16} aria-hidden="true"/>Check-in từ <strong>{time(checkIn.availableAt)}</strong> · Chi nhánh cho nhận khách sớm {booking.earlyCheckInMinutes} phút.</p>}
      {booking.status==='CONFIRMED'&&noShow.known&&<p className="bb-booking-detail__notice">Ghi nhận khách không đến từ <strong>{time(noShow.availableAt)}</strong>, sau giờ hẹn {booking.noShowGraceMinutes} phút.</p>}
      {booking.status === 'CHECKED_IN' && +new Date(booking.endAt) <= Date.now() && <p role="status" className="bb-booking-detail__notice">Đã quá giờ hẹn dự kiến; lịch vẫn chờ chủ doanh nghiệp ghi nhận hoàn tất.</p>}
      <div className="bb-booking-detail__overview">
        <section><h3 className="bb-booking-detail__heading">Thông tin khách hàng</h3><dl className="bb-booking-detail__facts"><Detail icon={UserRound} label="Khách hàng" value={booking.contact?.name}/><Detail icon={Phone} label="Số điện thoại" value={booking.contact?.phone}/></dl></section>
        <section><h3 className="bb-booking-detail__heading">Địa điểm phục vụ</h3><dl className="bb-booking-detail__facts"><Detail icon={MapPin} label="Chi nhánh" value={booking.branch.name}/>{booking.branch.address && <div className="bb-booking-detail__address"><dt className="sr-only">Địa chỉ lúc đặt lịch</dt><dd>{booking.branch.address}</dd></div>}</dl></section>
      </div>
      <Link aria-disabled={locked||Boolean(visibleDecision)} onClick={event=>{if(locked||visibleDecision)event.preventDefault();}} className="bb-booking-detail__chat" to={"/salon/messages?businessId="+booking.branch.business.id+"&branchId="+booking.branch.id+"&bookingId="+booking.id}><MessageCircle size={18} aria-hidden="true"/>Nhắn tin khách hàng</Link>
      <section><div className="bb-booking-detail__section-title"><h3>Dịch vụ đã đặt</h3><span>{booking.serviceUnitCount} lượt dịch vụ</span></div><div className="bb-booking-detail__services">{booking.items.map(item => <article key={item.id} className="bb-booking-detail__service">
        <div className="bb-booking-detail__service-top"><span className="bb-booking-detail__service-icon"><Scissors size={18} aria-hidden="true"/></span><div><h4>{item.serviceNameSnapshot}</h4>{item.variantNameSnapshot && <p>{item.variantNameSnapshot}</p>}<span className="bb-booking-detail__category">{item.categoryNameSnapshot}</span></div><strong>{formatCatalogPrice(item.priceFinalSnapshot)}</strong></div>
        <div className="bb-booking-detail__service-meta"><span><UserRound size={14} aria-hidden="true"/>{item.staff?.name ?? 'Hồ sơ chuyên viên không còn hiển thị'}</span><span><Clock3 size={14} aria-hidden="true"/>{clock(item.startAt)} – {clock(item.endAt)} · {item.durationSnapshot} phút</span></div>
        <details className="bb-booking-detail__service-extra"><summary>Chi tiết giá & dịch vụ</summary><dl><div><dt>Ngày thực hiện</dt><dd>{day(item.startAt)}{day(item.startAt) !== day(item.endAt) ? ` – ${day(item.endAt)}` : ''}</dd></div>{item.comboNameSnapshot && <div><dt>Combo đã đặt</dt><dd>{item.comboNameSnapshot}</dd></div>}<div><dt>Giá dịch vụ</dt><dd>{formatCatalogPrice(item.priceOriginalSnapshot)}</dd></div><div><dt>Giảm giá</dt><dd>{formatCatalogPrice(item.discountSnapshot)}</dd></div>{item.promotionNameSnapshot && <div><dt>Khuyến mãi đã áp dụng</dt><dd>{item.promotionNameSnapshot} · {item.promotionTypeSnapshot === 'PERCENT' ? `${item.promotionValueSnapshot}%` : formatCatalogPrice(item.promotionValueSnapshot)}</dd></div>}</dl></details>
      </article>)}</div></section>
      <section className="bb-booking-detail__bill" aria-label="Chi phí dự kiến"><dl><div><dt>Giá dịch vụ</dt><dd>{formatCatalogPrice(booking.totalOriginalAmount)}</dd></div><div><dt>Giảm giá</dt><dd>{formatCatalogPrice(booking.totalDiscountAmount)}</dd></div><div className="bb-booking-detail__total"><dt>Tổng giá dự kiến</dt><dd>{formatCatalogPrice(booking.totalEstimatedAmount)}</dd></div></dl></section>
      {bookingDisplayNote(booking.note)&&<section><h3 className="bb-booking-detail__heading">Ghi chú khách hàng</h3><p className="bb-booking-detail__note">{bookingDisplayNote(booking.note)}</p></section>}
      <details className="bb-booking-detail__disclosure"><summary><Wallet size={18} aria-hidden="true"/><span>Tiền cọc & thanh toán<small>Xem trạng thái cọc và ghi nhận thanh toán</small></span></summary><div><DepositPanel bookingId={booking.id} onChanged={resource.reload} showEmpty/></div></details>
      <section className="bb-booking-detail__history"><div className="bb-booking-detail__section-title"><h3><History size={17} aria-hidden="true"/>Lịch sử trạng thái</h3><Button size="sm" variant="ghost" disabled={locked} onClick={() => {if (resource.canEdit()) void resource.reload();}} aria-label="Tải lại chi tiết" title="Tải lại chi tiết"><RefreshCw size={15} aria-hidden="true"/>Làm mới</Button></div>
        <details className="bb-booking-detail__history-details"><summary>Xem {resource.value.history.total} thay đổi trạng thái</summary>
        <ol className="bb-booking-detail__timeline">{resource.value.history.items.map(entry => <li key={entry.id}><span className="bb-booking-detail__timeline-dot" aria-hidden="true"/><div className="bb-booking-detail__history-event"><strong>{entry.fromStatus && <><span>{BOOKING_LABELS[entry.fromStatus]}</span><ArrowRight size={13} aria-hidden="true"/></>}{BOOKING_LABELS[entry.toStatus]}</strong><time dateTime={entry.occurredAt}>{time(entry.occurredAt)}</time></div>{bookingDisplayNote(entry.reason) && <p>{bookingDisplayNote(entry.reason)}</p>}</li>)}</ol>
        {!resource.value.history.items.length && <p className="bb-booking-detail__empty">Chưa có lịch sử trạng thái.</p>}
        <div className="bb-booking-detail__pagination"><span>Trang {historyPage} · {resource.value.history.total} thay đổi</span><div><Button size="sm" variant="secondary" disabled={locked || historyPage <= 1 || Boolean(visibleDecision)} onClick={() => {if (resource.canEdit() && historyPage > 1 && !visibleDecision) setHistoryPage(p => p - 1);}}>Lịch sử trước</Button><Button size="sm" variant="secondary" disabled={locked || historyPage * resource.value.history.limit >= resource.value.history.total || Boolean(visibleDecision)} onClick={() => {if (resource.canEdit() && historyPage * resource.value.history.limit < resource.value.history.total && !visibleDecision) setHistoryPage(p => p + 1);}}>Lịch sử sau</Button></div></div>
        </details>
      </section>
      {resource.mutationError && !visibleDecision && <p role="alert" className="text-sm text-[var(--bb-danger)]">{resource.mutationError}</p>}
    </div>}
  </Drawer>{visibleDecision && <BookingDecision key={visibleDecision.action + visibleDecision.version} action={visibleDecision.action} expectedVersion={visibleDecision.version} busy={resource.busy} tooEarly={visibleDecision.action==='NO_SHOW'&&noShow.tooEarly} availableAt={noShow.availableAt} stale={!booking || booking.version !== visibleDecision.version || !actions.includes(visibleDecision.action)} canEdit={() => resource.isCurrent() && !pending.current && !resource.busy} error={resource.mutationError} onClose={() => {if (resource.isCurrent() && !pending.current && !resource.busy) setDecision(null);}} onReload={resource.reload} onConfirm={body => run(visibleDecision.action, body)}/>}</>;
}
