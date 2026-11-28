import {useEffect,useRef,useState} from 'react';
import {Link} from 'react-router-dom';
import {CustomerShell} from '../../components/layout/CustomerShell';
import {PageHeader} from '../../components/ui';
import {customerSavedApi,isSavedEventCurrent} from '../../api/customerSavedApi.js';
import {useAuthStore} from '../../store/authStore.js';
import {captureSessionGeneration,isSessionGenerationCurrent} from '../../utils/sessionGeneration.js';

export default function CustomerSaved(){
  const eligible=useAuthStore(s=>s.isAuthenticated()&&s.user?.sessionType==='customer'&&s.can('customer.saved'));
  const user=useAuthStore(s=>s.user),[page,setPage]=useState(1),[revision,setRevision]=useState(0),[report,setReport]=useState({}),[busy,setBusy]=useState(false),[error,setError]=useState(''),life=useRef(null),sending=useRef(false);
  const lease=captureSessionGeneration(),identity=JSON.stringify([user?.id,user?.sessionId,lease]),key=JSON.stringify([identity,page,revision]);
  useEffect(()=>{setPage(1);setError('');},[identity]);
  useEffect(()=>{
    const active={current:true};life.current=active;sending.current=false;setBusy(false);setError('');
    void customerSavedApi.list({page,limit:10}).then(value=>{if(active.current&&isSessionGenerationCurrent(lease)){if(!value.items.length&&page>1){setPage(Math.max(1,Math.ceil(value.total/10)));return;}setReport({key,value});}}).catch(reason=>{if(active.current&&isSessionGenerationCurrent(lease))setReport({key,error:reason.message});});
    return()=>{active.current=false;};
  },[key]);
  useEffect(()=>eligible?customerSavedApi.subscribe(event=>{
    if(isSavedEventCurrent(event,{lease,userId:user?.id,sessionId:user?.sessionId}))setRevision(x=>x+1);
  }):undefined,[identity,eligible]);
  const current=report.key===key?report:null;
  async function remove(id){
    const active=life.current;if(sending.current||!active?.current||!isSessionGenerationCurrent(lease)||!current?.value)return;
    sending.current=true;setBusy(true);setError('');
    try{await customerSavedApi.set(id,false);if(active.current&&isSessionGenerationCurrent(lease))setRevision(x=>x+1);}
    catch(reason){if(active.current&&isSessionGenerationCurrent(lease))setError(reason.message);}
    finally{if(active.current&&isSessionGenerationCurrent(lease)){sending.current=false;setBusy(false);}}
  }
  return <CustomerShell><section className="bb-saved-page"><PageHeader eyebrow="Dành cho bạn" title="Dịch vụ đã lưu" description="Những dịch vụ bạn muốn dành thời gian trải nghiệm. Chọn một dịch vụ để xem lại hoặc đặt lịch."/>{!current?<p role="status">Đang tải dịch vụ đã lưu…</p>:current.error?<div role="alert"><p>{current.error}</p><button type="button" className="bb-home-button" onClick={()=>setRevision(x=>x+1)}>Thử lại</button></div>:<>
  {!current.value.items.length?<div className="rounded-xl border border-[var(--bb-border)] bg-white p-5"><p>Bạn chưa lưu dịch vụ nào.</p><Link to="/explore" className="bb-home-text-link">Tìm dịch vụ</Link></div>:<ul className="grid gap-4">{current.value.items.map(({serviceId,service})=><li className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--bb-border)] bg-white p-5" key={serviceId}><div><h2 className="font-semibold"><Link className="bb-home-text-link" to={'/explore/services/'+serviceId}>{service.name}</Link></h2><p className="mt-2 text-sm">{new Intl.NumberFormat('vi-VN',{style:'currency',currency:'VND'}).format(Number(service.price))} · {service.durationMinutes} phút</p></div><button type="button" className="bb-home-button bb-home-button--small" disabled={busy} onClick={()=>remove(serviceId)} aria-label={'Bỏ lưu '+service.name}>Bỏ lưu</button></li>)}</ul>}
  <nav aria-label="Phân trang dịch vụ đã lưu" className="my-5 flex items-center justify-between gap-3"><button type="button" disabled={busy||page<=1} onClick={()=>setPage(x=>x-1)}>Trang trước</button><span>Trang {page} · {current.value.total} dịch vụ</span><button type="button" disabled={busy||page*10>=current.value.total} onClick={()=>setPage(x=>x+1)}>Trang sau</button></nav></>}{error&&<p role="alert" className="text-red-700">{error}</p>}</section></CustomerShell>;
}
