import {useEffect,useRef,useState} from 'react';
import {Link} from 'react-router-dom';
import {api} from '../../api/apiClient';
import {useAuthStore} from '../../store/authStore';
import {captureSessionGeneration,isSessionGenerationCurrent} from '../../utils/sessionGeneration';
import {formatWalletMoney,parseWalletReply,parseWalletTopUpReply} from '../../utils/walletReply';
import './payments.css';
export const simMoney=formatWalletMoney;
export function useFinance(path){
 const user=useAuthStore(s=>s.user),revision=useAuthStore(s=>s.contextRevision??0),key=[user?.id,user?.sessionId,revision,path].join(':'),[state,setState]=useState({}),[reload,setReload]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState(''),life=useRef(),flight=useRef(),attempt=useRef(),actionKey=[user?.id,path.split('?')[0]].join(':');
 const renderedKey=useRef(key);renderedKey.current=key;
 const current=o=>life.current===o&&o?.active&&o.key===renderedKey.current&&isSessionGenerationCurrent(o.lease)&&(useAuthStore.getState().contextRevision??0)===revision;
 useEffect(()=>{
  const owner={key,sequence:0,active:true,lease:captureSessionGeneration(),readController:null};
  life.current=owner;flight.current=null;setBusy(false);setError('');
  const read=async()=>{
   if(!current(owner)||flight.current||owner.readController)return;
   if(!user?.id){setState({key,error:'Đăng nhập để xem ví.'});return;}
   const controller=new AbortController(),sequence=++owner.sequence;
   owner.readController=controller;
   try{
    const reply=await api.get(path,{signal:controller.signal});
    const data=/^\/wallet(?:[?]|$)/.test(path)?parseWalletReply(reply):reply;
    if(data.simulation!==true&&!(data.internalTest===false&&data.wallet?.scope==='LIVE_LAB'))throw Error('Dữ liệu tài chính không hợp lệ.');
    if(current(owner)&&sequence===owner.sequence&&!controller.signal.aborted)setState({key,data});
   }catch(e){
    if(current(owner)&&sequence===owner.sequence&&!controller.signal.aborted)setState({key,error:e.message});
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
 async function act(route,body,{idempotent=false,method='POST'}={}){const owner=life.current;if(!current(owner)||flight.current)return;let pending=attempt.current;if(pending?.key!==actionKey)pending=null;if(pending&&(pending.route!==route||pending.method!==method)){setError('Hãy kiểm tra lại yêu cầu trước đang chờ xác minh.');return;}if(!pending){pending={key:actionKey,route,method,body:JSON.parse(JSON.stringify(body)),id:'wallet-'+crypto.randomUUID()};if(idempotent)attempt.current=pending;}flight.current=owner;owner.sequence++;owner.readController?.abort();setBusy(true);setError('');try{let result=await api[pending.method.toLowerCase()](pending.route,pending.body,idempotent?{headers:{'Idempotency-Key':pending.id}}:{});if(current(owner)){if(pending.route==='/wallet/topups')result=parseWalletTopUpReply(result);attempt.current=null;setReload(n=>n+1);return result;}}catch(e){if(current(owner)){if(e.status>=400&&e.status<500&&![408,429].includes(e.status))attempt.current=null;setError((attempt.current?'Chưa rõ kết quả. Bấm lại thao tác để kiểm tra cùng yêu cầu; không tạo khoản mới. ':'')+e.message);}}finally{if(flight.current===owner){flight.current=null;if(current(owner))setBusy(false);}}}
 return {data:state.key===key?state.data:null,error:error||(state.key===key?state.error:''),busy,uncertain:attempt.current?.key===actionKey,act,reload:()=>{if(!flight.current&&current(life.current))setReload(n=>n+1);}};
}
export function FinanceNotice({business=false,admin=false}){if(admin||business)return <p className="gm-payment__test">Đối soát nội bộ · Hoàn tất kỳ quyết toán chỉ cập nhật sổ, chưa chuyển khoản ngân hàng cho cơ sở.</p>;return <p className="gm-payment__test">Số dư dùng để đặt cọc lịch hẹn và nhận hoàn cọc khi hủy đúng chính sách.</p>;}
export function WalletBudget({terms,count=1}){const f=useFinance('/wallet'),total=BigInt(terms.depositVnd)*BigInt(count);return <section className="gm-payment"><h3>Cọc bằng số dư ví · 30%</h3><FinanceNotice live={f.data?.wallet.scope==='LIVE_LAB'}/><dl><div><dt>Tổng cọc {count>1?count+' lịch':''}</dt><dd>{simMoney(total)}</dd></div><div><dt>Trả tại salon mỗi lần</dt><dd>{simMoney(terms.remainingVnd)}</dd></div>{f.data&&<div><dt>Khả dụng trong ngăn dùng đặt lịch</dt><dd>{simMoney(f.data.wallet.availableVnd)}</dd></div>}</dl>{f.data&&BigInt(f.data.wallet.availableVnd)<total&&<p>Cần nạp thêm {simMoney(total-BigInt(f.data.wallet.availableVnd))} vào ngăn số dư dùng đặt lịch.</p>}<p>Cọc được giữ khi tạo lịch thành công. Chuỗi định kỳ cần đủ cọc cho tất cả các lần; lỗi sẽ hoàn tác cả chuỗi. Hủy đúng hạn ({terms.cancellationHours} giờ) hoàn vào ví; hủy sát giờ/no-show hợp lệ thuộc doanh nghiệp.</p><Link to="/customer/wallet">Mở Ví GlowMe</Link></section>;}
