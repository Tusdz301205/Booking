import {WalletBudget} from './finance';
import {useEffect,useRef,useState} from 'react';
import {api} from '../../api/apiClient';
import {useAuthStore} from '../../store/authStore';
import {captureSessionGeneration,isSessionGenerationCurrent} from '../../utils/sessionGeneration';
import './payments.css';
const money=v=>new Intl.NumberFormat('vi-VN').format(BigInt(v))+' đ';
const labels={AWAITING_PAYMENT:'Chờ thanh toán cọc',PAID:'Đã nhận cọc',APPLIED:'Đã sử dụng cọc',FORFEITED:'Mất cọc theo chính sách',EXPIRED:'Hết hạn thanh toán',VOIDED:'Đã đóng yêu cầu cọc',REFUND_DUE:'Chờ hoàn cọc',REFUNDED:'Khách đã xác nhận nhận lại cọc'};
export function DepositPreview({deposit,count=1}){
 if(!deposit||deposit.fundingSource!=='SIMULATED_WALLET')return null;
 return BigInt(deposit.depositVnd)===0n?<p>Booking miễn phí · Không cần cọc hoặc số dư ví.</p>:<WalletBudget terms={deposit} count={count}/>;
}
export default function DepositPanel({bookingId,onChanged,showEmpty=false,compact=false}){
 const user=useAuthStore(s=>s.user),revision=useAuthStore(s=>s.contextRevision??0),key=[user?.id,user?.sessionId,revision,bookingId].join(':'),[report,setReport]=useState({}),[reload,setReload]=useState(0),[draft,setDraft]=useState({reference:''}),[busy,setBusy]=useState(false),[error,setError]=useState(''),life=useRef(null),flight=useRef(false),changed=useRef(onChanged),lastVersion=useRef(null);
 changed.current=onChanged;
 const renderedKey=useRef(key);renderedKey.current=key;
 const current=o=>life.current===o&&o?.active&&o.key===renderedKey.current&&isSessionGenerationCurrent(o.lease)&&(useAuthStore.getState().contextRevision??0)===revision;
 useEffect(()=>{
  const owner={key,sequence:0,active:true,lease:captureSessionGeneration(),readController:null};
  flight.current=false;setBusy(false);life.current=owner;lastVersion.current=null;
  setDraft({bankCode:'ACB',accountNumber:'',accountName:'',reference:''});setError('');
  const read=async()=>{
   if(!current(owner)||flight.current||owner.readController)return;
   const controller=new AbortController(),sequence=++owner.sequence;
   owner.readController=controller;
   try{
    const value=await api.get('/payments/bookings/'+bookingId+'/deposit',{signal:controller.signal});
    if(current(owner)&&sequence===owner.sequence&&!controller.signal.aborted){
     setReport({key,value});
     const version=value.deposit?.version;
     if(lastVersion.current!==null&&version!==lastVersion.current)changed.current?.();
     lastVersion.current=version;
    }
   }catch(e){
    if(current(owner)&&sequence===owner.sequence&&!controller.signal.aborted)setReport({key,error:e.message});
   }finally{
    if(owner.readController===controller)owner.readController=null;
   }
  };
  void read();
  const refreshVisible=()=>{if(document.visibilityState==='visible')void read();};
  const timer=setInterval(refreshVisible,7000);
  globalThis.window?.addEventListener?.('focus',refreshVisible);
  document.addEventListener?.('visibilitychange',refreshVisible);
  return()=>{
   owner.active=false;owner.readController?.abort();clearInterval(timer);
   globalThis.window?.removeEventListener?.('focus',refreshVisible);
   document.removeEventListener?.('visibilitychange',refreshVisible);
  };
 },[key,reload]);
 const reloadReport=()=>{if(!flight.current&&current(life.current))setReload(v=>v+1);};
 const value=report.key===key?report.value:null,d=value?.deposit;
 async function act(operation,body){const owner=life.current;if(flight.current||!current(owner))return;flight.current=owner;owner.sequence++;owner.readController?.abort();setBusy(true);setError('');try{await api.post('/payments/bookings/'+bookingId+'/deposit/'+operation,body);if(current(owner)){setReload(v=>v+1);onChanged?.();}}catch(e){if(current(owner))setError(e.message);}finally{if(flight.current===owner){flight.current=false;if(current(owner))setBusy(false);}}}
 if(report.key!==key)return <section className="gm-payment" aria-busy="true">Đang kiểm tra cọc…</section>;
 if(report.error)return <section className="gm-payment" role="alert">Chưa tải được thông tin cọc. <button type="button" onClick={reloadReport}>Thử lại</button></section>;
 if(!d)return showEmpty?<p className="bb-booking-detail__empty">Lịch hẹn này không có khoản cọc.</p>:null;
 if(d.fundingSource==='SIMULATED_WALLET')return <section className="gm-payment"><h3>{compact?({HELD:'Ti\u1ec1n c\u1ecdc \u0111ang gi\u1eef',APPLIED:'C\u1ecdc \u0111\u00e3 s\u1eed d\u1ee5ng',FORFEITED:'C\u1ecdc x\u1eed l\u00fd theo ch\u00ednh s\u00e1ch',REFUNDED:'\u0110\u00e3 ho\u00e0n c\u1ecdc v\u1ec1 v\u00ed'})[d.status]||d.status:({HELD:'Đang giữ cọc trong số dư nội bộ',APPLIED:'Đã chuyển cọc sang khoản phải trả doanh nghiệp',FORFEITED:'Mất cọc theo chính sách — thuộc doanh nghiệp',REFUNDED:'Đã hoàn cọc vào số dư nội bộ'})[d.status]||d.status}</h3>{!compact&&<p>{d.walletScope==='LIVE_LAB'?'Cọc từ số dư ví nội bộ. Hoàn cọc chỉ về số dư nội bộ; quyết toán salon không chuyển khoản ngân hàng.':'GlowMe đang quản lý khoản cọc này. Hủy đúng chính sách sẽ hoàn về ví; khi hoàn thành, salon có thể yêu cầu quyết toán.'}</p>}<dl><div><dt>Cọc</dt><dd>{money(d.amountVnd)}</dd></div><div><dt>Còn trả tại salon</dt><dd>{money(d.remainingVnd)}</dd></div></dl><p>{d.storeReceivedAt?'Cơ sở đã ghi nhận thu phần còn lại':'Chưa ghi nhận thu phần còn lại tại cơ sở'}</p><a href="/customer/wallet">{compact?'Xem v\u00ed c\u1ee7a t\u00f4i':<>Xem ví và lịch sử nội bộ</>}</a>{value.canRecordStore&&<div><label>Tham chiếu thu tiền tại cửa hàng<input value={draft.reference} onChange={e=>setDraft({...draft,reference:e.target.value})} maxLength={200}/></label><button disabled={busy||!draft.reference.trim()} onClick={()=>act('store-receipt',{version:d.version,reference:draft.reference})}>Ghi nhận đã thu phần còn lại</button></div>}{error&&<p role="alert">{error}</p>}</section>;
 return <section className="gm-payment" aria-label="Lịch sử cọc"><h3>{labels[d.status]||'Thông tin cọc trước đây'}</h3><dl><div><dt>Tiền cọc</dt><dd>{money(d.amountVnd)}</dd></div><div><dt>Còn trả tại cơ sở</dt><dd>{money(d.remainingVnd)}</dd></div></dl><p>Khoản cọc thuộc dữ liệu trước đây, chỉ hiển thị để tra cứu.</p>{d.refunds.map(r=><p key={r.id}>Hoàn cọc {money(r.amountVnd)} · {r.status}</p>)}</section>;
}
