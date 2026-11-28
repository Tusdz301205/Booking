import DepositPanel from '../../components/payments/DepositPanel';
import {bookingReference} from '../../utils/humanReference';
import BookingDeadlines from '../../components/appointments/BookingDeadlines';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Link,useLocation,useSearchParams} from 'react-router-dom';
import {CalendarCheck,CalendarClock,CalendarPlus,ChevronLeft,ChevronRight,Check,CheckCheck,Clock3,MapPin,MessageCircle,RefreshCw,Repeat2,Scissors,Star,UserRound,ArrowLeft,ArrowRight,ArrowRightLeft,LogIn,X,TimerOff,UserRoundX} from 'lucide-react';
import {CustomerShell} from '../../components/layout/CustomerShell';
import {DetailState,publicMoney} from '../../components/public/PublicDetailParts';
import {Button,Card,Page,PageHeader,Dialog,Field,Textarea} from '../../components/ui';
import {customerBookingApi} from '../../api/customerBookingApi';
import {useAuthStore} from '../../store/authStore';
import {publicPageEnvelope,publicTarget} from '../../utils/publicCatalog';
import {captureSessionGeneration,isSessionGenerationCurrent} from '../../utils/sessionGeneration';
import CustomerBookingChanges from './CustomerBookingChanges';
import CustomerBookingReview from '../../components/reviews/CustomerBookingReview';
import {bookingDisplayNote} from '../../components/appointments/bookingDisplayNote';
import '../../styles/customer-appointments.css';
import '../../styles/customer-booking-cards.css';
import '../../styles/customer-booking-page.css';
import '../../styles/customer-booking-detail.css';

const labels={PENDING:'Chờ xác nhận',CONFIRMED:'Đã xác nhận',CHECKED_IN:'Đã đến',COMPLETED:'Đã hoàn tất',CANCELLED:'Đã hủy',REJECTED:'Cơ sở từ chối',EXPIRED:'Hết hạn xác nhận',NO_SHOW:'Vắng hẹn'};
const statusIcons={PENDING:Clock3,CONFIRMED:Check,CHECKED_IN:LogIn,COMPLETED:CheckCheck,CANCELLED:X,REJECTED:X,EXPIRED:TimerOff,NO_SHOW:UserRoundX};
function BookingStatus({status}) {const Icon=statusIcons[status];return <span className="bb-customer-booking-status" data-status={status}>{Icon&&<Icon size={13} aria-hidden="true"/>}{labels[status]}</span>;}
const tabs=[['upcoming','Sắp tới'],['overdue','Quá giờ'],['completed','Hoàn tất'],['cancelled','Đã hủy'],['all','Tất cả']];
const tabIcons={upcoming:CalendarClock,overdue:TimerOff,completed:CheckCheck,cancelled:X,all:CalendarCheck};
const tabCopy={upcoming:['Lịch hẹn sắp tới & đang diễn ra','Các cuộc hẹn chưa hết giờ kết thúc dự kiến.'],overdue:['Lịch hẹn đã quá giờ','Đã qua giờ kết thúc nhưng cơ sở chưa cập nhật kết quả. Liên hệ cơ sở để xác nhận.'],completed:['Những lần chăm sóc đã hoàn tất','Xem lại trải nghiệm và chia sẻ đánh giá của bạn.'],cancelled:['Lịch hẹn đã kết thúc','Theo dõi các lịch đã hủy, từ chối, hết hạn hoặc vắng hẹn.'],all:['Tất cả lịch hẹn','Mọi lần chăm sóc, được lưu lại ở cùng một nơi.']};
const when=value=>new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',dateStyle:'medium',timeStyle:'short'}).format(new Date(value));
const time=value=>new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit'}).format(new Date(value));
const datePart=(value,type)=>new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',day:'2-digit',month:'2-digit',year:'numeric'}).formatToParts(new Date(value)).find(part=>part.type===type)?.value;
const weekday=value=>new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',weekday:'long'}).format(new Date(value));
function validBooking(row){publicTarget(row?.id);if(!Object.hasOwn(labels,row.status)||!Number.isSafeInteger(row.version)||row.version<0||!Number.isFinite(Date.parse(row.startAt))||!Array.isArray(row.items)||!row.branch?.name||!/^\d+\.\d{2}$/.test(row.totalEstimatedAmount))throw new Error('Thông tin lịch hẹn chưa hợp lệ.');return row;}
export default function CustomerBookings(){
 const [query,setQuery]=useSearchParams(),user=useAuthStore(s=>s.user),tab=tabs.some(([value])=>value===query.get('tab'))?query.get('tab'):'upcoming',[page,setPage]=useState(1),[reload,setReload]=useState(0),[report,setReport]=useState({}),id=query.get('bookingId');
 const key=JSON.stringify([user?.id,user?.sessionId,tab,page,reload,id]);
 useEffect(()=>{if(id)return;let active=true;void customerBookingApi.mine({tab,page}).then(raw=>{const value=publicPageEnvelope(raw,{page,limit:10});value.items.forEach(validBooking);if(active)setReport({key,value:{...value,serverNow:raw.serverNow}});}).catch(e=>{if(active)setReport({key,error:e.message});});return()=>{active=false;};},[key]);
 const current=report.key===key?report:null;
 const serverNow=current?.value?.serverNow;
 const canReschedule=row=>['PENDING','CONFIRMED'].includes(row.status)&&Date.parse(row.startAt)>(Number.isFinite(Date.parse(serverNow))?Date.parse(serverNow):Date.now());
 const open=(bookingId,action)=>setQuery({tab,bookingId,...(action?{action}:{})});
 if(id)return <CustomerShell><BookingDetail key={JSON.stringify([id,user?.sessionId])} id={id} initialAction={query.get('action')} close={()=>setQuery({tab})} onChanged={()=>setReload(x=>x+1)}/></CustomerShell>;
 return <CustomerShell><Page className="bb-appointments bb-bookings-page max-w-6xl">
 <header className="bb-bookings-page__hero"><div className="bb-bookings-page__hero-copy"><span className="bb-bookings-page__eyebrow"><span aria-hidden="true"/>THỜI GIAN DÀNH CHO BẠN</span><h1>Lịch hẹn của tôi<span>.</span></h1><p>Mỗi cuộc hẹn, một chút chăm sóc cho chính mình.<br/>Theo dõi lịch và xem lại những trải nghiệm của bạn.</p></div><div className="bb-bookings-page__hero-action"><span className="bb-bookings-page__hero-icon" aria-hidden="true"><CalendarCheck size={42} strokeWidth={1.3}/></span><Link className="bb-home-button bb-home-button--primary" to="/explore"><CalendarPlus size={17} aria-hidden="true"/>Đặt lịch mới<ArrowRight size={16} aria-hidden="true"/></Link></div></header>
 <div className="bb-appointments-toolbar bb-bookings-page__toolbar"><div role="group" aria-label="Lọc lịch hẹn" className="bb-appointments-tabs">{tabs.map(([value,label])=>{const Icon=tabIcons[value];return <button type="button" aria-pressed={tab===value} key={value} onClick={()=>{setPage(1);setQuery({tab:value});}}><Icon size={16} aria-hidden="true"/>{label}</button>;})}</div><div className="bb-bookings-page__tools"><Link to="/customer/recurring"><Repeat2 size={15} aria-hidden="true"/>Kế hoạch định kỳ</Link><button type="button" aria-label="Tải lại lịch" title="Tải lại lịch" onClick={()=>setReload(x=>x+1)}><RefreshCw size={15} aria-hidden="true"/><span>Làm mới</span></button></div></div>
 <div className="bb-bookings-page__list-heading" aria-live="polite"><div><h2>{tabCopy[tab][0]}{current?.value&&<span>{current.value.total}</span>}</h2><p>{tabCopy[tab][1]}</p></div><span className="bb-bookings-page__timezone"><Clock3 size={13} aria-hidden="true"/>Giờ TP. Hồ Chí Minh</span></div>
 <DetailState loading={!current} error={current?.error} retry={()=>setReload(x=>x+1)}>{current?.value&&<>
 {!current.value.items.length?<Card className="bb-appointments-empty"><CalendarCheck size={36}/><h2>Chưa có lịch hẹn trong mục này.</h2><p>{tab==='upcoming'?'Chọn dịch vụ và dành thời gian cho lần chăm sóc tiếp theo.':'Bạn có thể đổi bộ lọc để xem các lịch hẹn khác.'}</p><Link className="bb-home-button bb-home-button--primary" to="/explore">Tìm dịch vụ</Link></Card>:<div className="bb-appointments-grid">{current.value.items.map(row=><Card as="article" className="bb-appointment-card" data-status={row.status} key={row.id}>
 <header><div className="bb-appointment-card__venue"><span className="bb-appointment-card__venue-icon" aria-hidden="true"><MapPin size={20}/></span><div><h2>{row.branch.name}</h2><p>{row.branch.address}</p></div></div><BookingStatus status={row.status}/></header>
 <div className="bb-appointment-card__body"><div className="bb-appointment-card__schedule"><div className="bb-appointment-card__date" aria-hidden="true"><span>THÁNG {datePart(row.startAt,'month')}</span><strong>{datePart(row.startAt,'day')}</strong></div><div className="bb-appointment-card__time"><p>{weekday(row.startAt)} · {datePart(row.startAt,'day')}/{datePart(row.startAt,'month')}/{datePart(row.startAt,'year')}</p><strong>{time(row.startAt)}{row.endAt&&<> <span>–</span> {time(row.endAt)}</>}</strong><small><CalendarClock size={12} aria-hidden="true"/>Giờ TP. Hồ Chí Minh</small></div></div>
 <ul className="bb-appointment-units">{row.items.slice(0,3).map(unit=><li key={unit.id}><span className="bb-appointment-card__service-icon" aria-hidden="true"><Scissors size={17}/></span><div><strong>{unit.serviceNameSnapshot}</strong>{unit.variantNameSnapshot&&<small>{unit.variantNameSnapshot}</small>}<small className="bb-appointment-card__staff"><UserRound size={12} aria-hidden="true"/>{unit.staff?.name||'Cơ sở phân công'}</small></div></li>)}</ul>{row.items.length>3&&<p className="bb-appointment-card__extra">+ {row.items.length-3} lượt dịch vụ khác trong chi tiết</p>}
 <div className="bb-appointment-total"><span>Giá dự kiến</span><strong>{publicMoney(row.totalEstimatedAmount)}</strong></div></div>
 <footer>{tab==='overdue'&&<span className="bb-booking-overdue-note">Cơ sở chưa cập nhật kết quả</span>}{row.status==='COMPLETED'&&<Button variant="ghost" className="bb-appointment-card__reschedule" onClick={()=>open(row.id,'review')}><Star size={14}/>Đánh giá</Button>}{canReschedule(row)&&<Button variant="ghost" className="bb-appointment-card__reschedule" onClick={()=>open(row.id,'reschedule')}><ArrowRightLeft size={14}/>Đổi lịch</Button>}<Button variant="secondary" className="bb-appointment-card__view" onClick={()=>open(row.id)}>Xem chi tiết<ArrowRight size={15} aria-hidden="true"/></Button></footer></Card>)}</div>}
 <nav aria-label="Phân trang lịch hẹn" className="bb-appointments-pagination bb-bookings-page__pagination"><p>{current.value.total>0?<>Hiển thị <strong>{(page-1)*10+1}–{Math.min(page*10,current.value.total)}</strong> trong {current.value.total} lịch hẹn</>:'Chưa có lịch hẹn trong mục này'}</p><div><Button variant="ghost" aria-label="Trang trước" disabled={page<=1} onClick={()=>setPage(x=>x-1)}><ChevronLeft size={16} aria-hidden="true"/><span>Trước</span></Button><span className="bb-bookings-page__page-number" aria-label={`Trang ${page} trên ${Math.max(1,Math.ceil(current.value.total/10))}`}>{page}<span>/ {Math.max(1,Math.ceil(current.value.total/10))}</span></span><Button variant="ghost" aria-label="Trang sau" disabled={page*10>=current.value.total} onClick={()=>setPage(x=>x+1)}><span>Sau</span><ChevronRight size={16} aria-hidden="true"/></Button></div></nav></>}</DetailState></Page></CustomerShell>;
}
export function BookingDetail({id,close,onChanged,initialAction}){
 const location=useLocation();
 useLayoutEffect(()=>{window.scrollTo({top:0,left:0,behavior:'instant'});},[id]);
 const [reviewLocked,setReviewLocked]=useState(false);
 const [report,setReport]=useState({loading:true}),[reason,setReason]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[reload,setReload]=useState(0),[cancelOpen,setCancelOpen]=useState(false),[changeLocked,setChangeLocked]=useState(false),life=useRef(null),sending=useRef(false),lease=captureSessionGeneration();
 useEffect(()=>{const owner={active:true};life.current=owner;return()=>{owner.active=false;};},[]);
 useEffect(()=>{let active=true;setReport({loading:true});void(async()=>{try{publicTarget(id);const row=validBooking(await customerBookingApi.detail(id));if(row.id!==id)throw new Error('Thông tin không khớp lịch hẹn.');if(active)setReport({value:row});}catch(e){if(active)setReport({error:e.message});}})();return()=>{active=false;};},[id,reload]);
 async function cancel(e){e.preventDefault();const owner=life.current;if(sending.current||!owner?.active||!report.value||!reason.trim()||!isSessionGenerationCurrent(lease))return;sending.current=true;setBusy(true);setError('');try{await customerBookingApi.cancel(id,{expectedVersion:report.value.version,reason:reason.trim()});if(owner.active&&isSessionGenerationCurrent(lease)){setCancelOpen(false);setReload(x=>x+1);onChanged();}}catch(e){if(owner.active&&isSessionGenerationCurrent(lease)){setError(e.message);setReload(x=>x+1);onChanged();}}finally{sending.current=false;if(owner.active)setBusy(false);}}
 const row=report.value;
 return <Page className="bb-appointments bb-booking-detail-page">
 <button type="button" disabled={busy||changeLocked||reviewLocked} className="bb-appointment-back" onClick={close}><ArrowLeft size={17}/>Lịch hẹn của tôi</button>
 <DetailState loading={report.loading} error={report.error} retry={()=>setReload(x=>x+1)}>{row&&<>
  <header className="bb-visit-heading"><div><p className="bb-home-kicker">LỊCH HẸN CỦA BẠN</p><h1>{row.branch.name}</h1><div className="bb-visit-heading__meta"><BookingStatus status={row.status}/><span>Mã lịch <strong>{bookingReference(row)}</strong></span></div></div><Link aria-disabled={busy||changeLocked||reviewLocked} onClick={event=>{if(busy||changeLocked||reviewLocked)event.preventDefault();}} className="bb-visit-chat" to={"/customer/messages?bookingId="+row.id} state={{bookingReturnTo:location.pathname+location.search}}><MessageCircle size={19} aria-hidden="true"/>Nhắn tin chi nhánh<ArrowRight size={16} aria-hidden="true"/></Link></header>
  <div className="bb-visit-paper">
   <section className="bb-visit-schedule" aria-label="Thời gian và địa điểm">
    <div className="bb-visit-date" aria-hidden="true"><span>THÁNG {datePart(row.startAt,'month')}</span><strong>{datePart(row.startAt,'day')}</strong><small>{datePart(row.startAt,'year')}</small></div>
    <div className="bb-visit-schedule__info"><p>{weekday(row.startAt)} · {datePart(row.startAt,'day')}/{datePart(row.startAt,'month')}/{datePart(row.startAt,'year')}</p><h2>{time(row.startAt)} <span>–</span> {time(row.endAt)}</h2><p className="bb-visit-timezone"><Clock3 size={14} aria-hidden="true"/>Giờ TP. Hồ Chí Minh</p></div>
    <div className="bb-visit-location"><MapPin size={18} aria-hidden="true"/><p>{row.branch.address}</p></div>
   </section>
   <section className="bb-visit-section bb-visit-services" aria-label="Dịch vụ và chuyên viên"><div className="bb-visit-section__heading"><h2>Dịch vụ đã đặt</h2><span>{row.items.length} lượt dịch vụ</span></div>
    <ul>{row.items.map(unit=><li key={unit.id}><span className="bb-visit-service-icon" aria-hidden="true"><Scissors size={20}/></span><div className="bb-visit-service-copy"><h3>{unit.serviceNameSnapshot}</h3>{unit.variantNameSnapshot&&<p>{unit.variantNameSnapshot}</p>}{unit.comboNameSnapshot&&<p>Combo {unit.comboNameSnapshot}</p>}<div className="bb-visit-service-meta"><span><UserRound size={14} aria-hidden="true"/>{unit.staff?.name||'Cơ sở phân công'}</span>{unit.durationSnapshot>0&&<span><Clock3 size={14} aria-hidden="true"/>{unit.durationSnapshot} phút</span>}</div>{unit.promotionNameSnapshot&&<small>Ưu đãi: {unit.promotionNameSnapshot}</small>}</div><strong className="bb-visit-service-price">{publicMoney(unit.priceFinalSnapshot)}</strong></li>)}</ul>
   </section>
   <section className="bb-visit-section bb-visit-payment" aria-label="Thanh toán lịch hẹn"><div className="bb-visit-section__heading"><h2>Thanh toán</h2><span>VND</span></div>
    <dl className="bb-visit-total"><div><dt>Tổng tiền dịch vụ</dt><dd>{publicMoney(row.totalEstimatedAmount)}</dd></div></dl>
    {Number(row.totalDiscountAmount)>0&&<dl className="bb-visit-discount"><div><dt>Giá trước ưu đãi</dt><dd>{publicMoney(row.totalOriginalAmount)}</dd></div><div><dt>Đã giảm</dt><dd>−{publicMoney(row.totalDiscountAmount)}</dd></div></dl>}
    <DepositPanel compact bookingId={row.id} onChanged={()=>setReload(x=>x+1)}/>
   </section>
   {row.status==='COMPLETED'&&<div className="bb-visit-section"><CustomerBookingReview key={'review:'+row.id} booking={row} autoFocus={initialAction==='review'} onLockChange={setReviewLocked}/></div>}
   {(['PENDING','CONFIRMED'].includes(row.status)||row.changeRequestCount>0)&&<section className="bb-visit-section bb-visit-management" aria-label="Quản lý lịch hẹn">
    <BookingDeadlines booking={row}/>
    <CustomerBookingChanges key={row.id+':'+row.version} booking={row} initialOpen={initialAction==='reschedule'} onLockChange={setChangeLocked} onChanged={()=>{setReload(x=>x+1);onChanged();}}/>
    {['PENDING','CONFIRMED'].includes(row.status)&&<div className="bb-visit-cancel"><span>Muốn hủy trực tiếp theo chính sách?</span><Button variant="ghost" disabled={busy||changeLocked||reviewLocked} onClick={()=>{setReason('');setError('');setCancelOpen(true);}}>Hủy lịch hẹn</Button></div>}
   </section>}
   <details className="bb-visit-contact"><summary>Thông tin người đặt<span aria-hidden="true">⌄</span></summary><div><strong>{row.contact?.name}</strong><p>{row.contact?.phone}</p>{row.contact?.email&&<p>{row.contact.email}</p>}{bookingDisplayNote(row.note)&&<div className="bb-visit-contact__note"><strong>Ghi chú</strong><p>{bookingDisplayNote(row.note)}</p></div>}</div></details>
  </div>

 </>}</DetailState>
 <Dialog open={cancelOpen} onClose={()=>{if(!busy)setCancelOpen(false);}} title="Hủy lịch hẹn" description="Cơ sở sẽ nhận được lý do hủy của bạn."><form onSubmit={cancel}>{row&&<BookingDeadlines booking={row}/>}<Field label="Lý do hủy" required><Textarea aria-label="Lý do hủy" required maxLength={1000} value={reason} disabled={busy} onChange={e=>setReason(e.target.value)}/></Field><p className="my-4 text-sm text-[var(--bb-muted)]">Hệ thống kiểm tra thời hạn hủy của cơ sở. Nếu đã quá hạn, hãy gửi đề nghị hủy để cơ sở xem xét.</p>{error&&<p role="alert" className="my-3 text-[var(--bb-danger)]">{error}</p>}<div className="flex flex-wrap justify-end gap-3"><Button variant="secondary" disabled={busy} onClick={()=>setCancelOpen(false)}>Giữ lịch</Button><Button type="submit" variant="danger" disabled={busy||!reason.trim()}>{busy?'Đang kiểm tra…':'Xác nhận hủy lịch'}</Button></div></form></Dialog></Page>;
}
