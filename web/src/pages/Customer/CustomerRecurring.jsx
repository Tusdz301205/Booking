import {useEffect,useRef,useState} from 'react';
import {Link,useSearchParams} from 'react-router-dom';
import {Archive,CalendarClock,CalendarCheck,ChevronRight,Compass,RefreshCw} from 'lucide-react';
import {CustomerShell} from '../../components/layout/CustomerShell';
import {DetailState} from '../../components/public/PublicDetailParts';
import {Badge,Dialog,Button,Input,PageHeader} from '../../components/ui';
import {customerRecurringApi} from '../../api/customerRecurringApi';
import {useAuthStore} from '../../store/authStore';
import {captureSessionGeneration,isSessionGenerationCurrent} from '../../utils/sessionGeneration';
import {bookingTime} from './CustomerBookingForm';
import {statusLabel,statusTone} from '../../utils/displayLabels';
import '../../styles/customer-recurring.css';

const statuses={ACTIVE:'Đang theo dõi',PAUSED:'Tạm ngừng theo dõi',CANCELLED:'Đã lưu trữ'};
const frequencies={WEEKLY:'Hàng tuần',BIWEEKLY:'Hai tuần một lần',MONTHLY:'Hàng tháng'};
const cancellable=row=>['PENDING','CONFIRMED'].includes(row.status)&&Date.parse(row.startAt)>Date.now();
export default function CustomerRecurring(){
 const user=useAuthStore(s=>s.user),[query,setQuery]=useSearchParams(),[page,setPage]=useState(1),[report,setReport]=useState({}),[reload,setReload]=useState(0);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[confirm,setConfirm]=useState(null),[reason,setReason]=useState('');
 const id=query.get('planId'),key=JSON.stringify([user?.id,user?.sessionId,id,page,reload]),currentKey=useRef(key),life=useRef(null),sending=useRef(false),lease=captureSessionGeneration();currentKey.current=key;
 useEffect(()=>{const owner={active:true};life.current=owner;return()=>{owner.active=false;};},[]);
 useEffect(()=>{let active=true;const readLease=captureSessionGeneration();void(async()=>{try{
  const list=await customerRecurringApi.mine(page);if(!active||currentKey.current!==key||!isSessionGenerationCurrent(readLease))return;
  const plan=id?await customerRecurringApi.detail(id):null;
  if(active&&currentKey.current===key&&isSessionGenerationCurrent(readLease))setReport({key,list,plan});
 }catch(e){if(active&&currentKey.current===key&&isSessionGenerationCurrent(readLease))setReport({key,error:e.message});}})();return()=>{active=false;};},[key]);
 const current=report.key===key?report:null,plan=current?.plan;
 const confirmation=confirm&&plan?.id===confirm.id&&plan.status===confirm.status&&user?.sessionId===confirm.sessionId&&confirm.key===key?confirm:null;
 const openConfirmation=(type,booking)=>{setReason('');setError('');setConfirm({type,booking,id:plan.id,status:plan.status,sessionId:user.sessionId,key});};
 async function apply(){
  const owner=life.current,action=confirmation;
  if(sending.current||!owner?.active||!plan||!action||currentKey.current!==key||!isSessionGenerationCurrent(lease))return;
  if(action.type==='cancel'&&!reason.trim()){setError('Nhập lý do hủy lần hẹn này.');return;}
  sending.current=true;setBusy(true);setError('');
  try{
   if(action.type==='cancel')await customerRecurringApi.cancelOccurrence(plan,action.booking.bookingId,reason);
   else await customerRecurringApi.setStatus(plan,'CANCELLED');
   if(owner.active&&life.current===owner&&currentKey.current===key&&isSessionGenerationCurrent(lease)){setConfirm(null);setReload(x=>x+1);}
  }catch(e){if(owner.active&&life.current===owner&&currentKey.current===key&&isSessionGenerationCurrent(lease)){
   setError(e.status===409?'Lịch đã thay đổi hoặc quá hạn hủy. Dữ liệu đã được tải lại; hãy kiểm tra trạng thái mới.':e.message);setConfirm(null);setReload(x=>x+1);
  }}finally{sending.current=false;if(owner.active&&life.current===owner)setBusy(false);}
 }
 return <CustomerShell><div className="bb-recurring-page py-8">
  <PageHeader eyebrow="Lịch hẹn của bạn" title="Kế hoạch định kỳ" description="Theo dõi những lần chăm sóc sắp tới và quản lý từng lần hẹn trong kế hoạch."/>
  <nav className="bb-recurring-actions" aria-label="Thao tác kế hoạch"><Link to="/customer/bookings"><CalendarCheck size={17} aria-hidden="true"/>Lịch hẹn của tôi</Link><Link to="/explore"><Compass size={17} aria-hidden="true"/>Chọn dịch vụ đặt lịch</Link><Button variant="secondary" disabled={busy} onClick={()=>setReload(x=>x+1)}><RefreshCw size={16} aria-hidden="true"/>Tải lại kế hoạch</Button></nav>
  <p className="bb-recurring-note"><CalendarClock size={20} aria-hidden="true"/><span>Mỗi kế hoạch đặt trước toàn bộ số lần hẹn đã chọn và không tự gia hạn. Bạn có thể hủy riêng từng lần theo thời hạn của chi nhánh. Lưu trữ kế hoạch chỉ thay đổi cách theo dõi, không hủy lịch hẹn.</span></p>
  {error&&!confirmation&&<p role="alert" className="my-3 text-red-700">{error}</p>}
  <DetailState loading={!current} error={current?.error} retry={()=>setReload(x=>x+1)}>{current?.list&&<>
   {plan&&<section aria-label="Chi tiết kế hoạch định kỳ" className="bb-recurring-detail">
    <header><div><p className="bb-home-kicker">{frequencies[plan.frequency]} · {plan.occurrenceCount} lần hẹn</p><h2>{plan.branch.name}</h2><Badge tone={plan.status==='ACTIVE'?'brand':'neutral'}>{statuses[plan.status]}</Badge></div><Button variant="ghost" size="sm" disabled={busy} onClick={()=>setQuery({})}>Đóng chi tiết</Button></header>
    <ol className="bb-recurring-occurrences">{plan.occurrences.map(row=><li key={row.bookingId}>
     <span className="bb-recurring-ordinal">{row.ordinal+1}</span><div><strong>{bookingTime(row.startAt)}</strong><Badge tone={statusTone(row.status)}>{statusLabel(row.status)}</Badge></div>
     <div className="bb-recurring-occurrences__actions"><Link className="bb-home-text-link" aria-label={`Xem lần hẹn ${row.ordinal+1}`} to={'/customer/bookings?bookingId='+row.bookingId}>Chi tiết<ChevronRight size={15} aria-hidden="true"/></Link>{cancellable(row)&&<Button size="sm" variant="secondary" disabled={busy} onClick={()=>openConfirmation('cancel',row)}>Hủy lần hẹn {row.ordinal+1}</Button>}</div>
    </li>)}</ol>
    {plan.status!=='CANCELLED'&&<footer><span>Các lịch đã đặt được quản lý độc lập với trạng thái theo dõi.</span><Button size="sm" variant="ghost" disabled={busy} onClick={()=>openConfirmation('archive')}><Archive size={16} aria-hidden="true"/>Lưu trữ kế hoạch</Button></footer>}
   </section>}
   {!current.list.items.length?<section className="bb-recurring-empty" aria-labelledby="recurring-empty-title"><span className="bb-recurring-empty__icon"><CalendarClock size={30} aria-hidden="true"/></span><h2 id="recurring-empty-title">Bạn chưa có kế hoạch định kỳ</h2><p>Chọn dịch vụ và đặt lịch định kỳ để chủ động sắp xếp những lần chăm sóc tiếp theo.</p><Link to="/explore"><Compass size={17} aria-hidden="true"/>Khám phá dịch vụ</Link></section>:<div className="bb-recurring-plans">{current.list.items.map(row=><article key={row.id}>
    <div className="bb-recurring-plans__icon"><CalendarClock size={21}/></div><div><Badge tone={row.status==='ACTIVE'?'brand':'neutral'}>{statuses[row.status]}</Badge><h2>{row.branch.name}</h2><p>{frequencies[row.frequency]} · {row.occurrenceCount} lần hẹn</p></div><Button size="sm" variant="secondary" disabled={busy} onClick={()=>setQuery({planId:row.id})}>Xem kế hoạch<ChevronRight size={15}/></Button>
   </article>)}</div>}
   {current.list.total>10&&<div className="my-5 flex items-center justify-between gap-3"><Button size="sm" variant="secondary" disabled={busy||page<=1} onClick={()=>setPage(x=>x-1)}>Trang trước</Button><span>Trang {page} · {current.list.total} kế hoạch</span><Button size="sm" variant="secondary" disabled={busy||page*10>=current.list.total} onClick={()=>setPage(x=>x+1)}>Trang sau</Button></div>}
  </>}</DetailState>
  <Dialog open={Boolean(confirmation)} onClose={()=>{if(!sending.current){setConfirm(null);setError('');}}} title={confirmation?.type==='cancel'?'Hủy lần hẹn định kỳ':'Lưu trữ kế hoạch định kỳ'} footer={<><Button variant="secondary" disabled={busy} onClick={()=>{setConfirm(null);setError('');}}>Quay lại</Button><Button variant={confirmation?.type==='cancel'?'danger':'primary'} loading={busy} disabled={busy||confirmation?.type==='cancel'&&!reason.trim()} onClick={apply}>{confirmation?.type==='cancel'?'Xác nhận hủy lần hẹn':'Xác nhận lưu trữ'}</Button></>}>
   {confirmation?.type==='cancel'?<><p className="mb-4">Chỉ hủy lần {confirmation.booking.ordinal+1} lúc {bookingTime(confirmation.booking.startAt)}. Các lần hẹn khác được giữ nguyên. Chi nhánh sẽ kiểm tra lại thời hạn hủy trước khi xác nhận.</p><label className="grid gap-2 text-sm font-semibold">Lý do hủy<Input aria-label="Lý do hủy" required maxLength={1000} disabled={busy} value={reason} onChange={e=>setReason(e.target.value)}/></label></>:<p>Kế hoạch sẽ được đánh dấu đã lưu trữ. Các lịch hẹn đã đặt vẫn diễn ra bình thường; thao tác này không hủy bất kỳ lần hẹn nào.</p>}
   {error&&<p role="alert" className="mt-3 text-red-700">{error}</p>}
  </Dialog>
 </div></CustomerShell>;
}
