import '../../styles/customer-refinement.css';
import {useEffect,useRef,useState} from 'react';
import {Heart} from 'lucide-react';
import {useLocation,useNavigate} from 'react-router-dom';
import {customerSavedApi,isSavedEventCurrent} from '../../api/customerSavedApi.js';
import {useAuthStore} from '../../store/authStore.js';
import {captureSessionGeneration,isSessionGenerationCurrent} from '../../utils/sessionGeneration.js';

export function SaveServiceButton({serviceId,className=''}){
  const user=useAuthStore(s=>s.user),authenticated=useAuthStore(s=>s.isAuthenticated()),allowed=useAuthStore(s=>s.can('customer.saved'));
  const location=useLocation(),navigate=useNavigate(),[report,setReport]=useState({}),[revision,setRevision]=useState(0),[busy,setBusy]=useState(false),sending=useRef(false),life=useRef(null);
  const customer=authenticated&&user?.sessionType==='customer'&&allowed,lease=captureSessionGeneration(),key=JSON.stringify([user?.id,user?.sessionId,lease,serviceId,customer]);
  useEffect(()=>{
    const active={current:true};life.current=active;setBusy(false);sending.current=false;
    if(customer)void customerSavedApi.status(serviceId).then(value=>{if(active.current&&isSessionGenerationCurrent(lease))setReport({key,value});}).catch(error=>{if(active.current&&isSessionGenerationCurrent(lease))setReport({key,error:error.message});});
    return()=>{active.current=false;};
  },[key,revision]);
  useEffect(()=>customer?customerSavedApi.subscribe(value=>{
    if(value.serviceId===serviceId.toLowerCase()&&isSavedEventCurrent(value,{lease,userId:user?.id,sessionId:user?.sessionId}))setReport({key,value});
  }):undefined,[key]);
  const current=report.key===key?report:null;
  async function save(event){
    event.preventDefault();event.stopPropagation();
    if(!authenticated){navigate('/login?'+new URLSearchParams({from:location.pathname+location.search+location.hash}),{state:{from:location.pathname+location.search+location.hash}});return;}
    const active=life.current;if(!customer||sending.current||!active?.current||!isSessionGenerationCurrent(lease))return;
    if(current?.error){setReport({});setRevision(x=>x+1);return;}
    if(typeof current?.value?.saved!=='boolean')return;
    sending.current=true;setBusy(true);
    try{const value=await customerSavedApi.set(serviceId,!current.value.saved);if(active.current&&isSessionGenerationCurrent(lease))setReport({key,value});}
    catch(error){if(active.current&&isSessionGenerationCurrent(lease))setReport({key,error:error.message});}
    finally{if(active.current&&isSessionGenerationCurrent(lease)){sending.current=false;setBusy(false);}}
  }
  const disabled=authenticated&&(!customer||busy||(!current?.error&&typeof current?.value?.saved!=='boolean'));
  return <span className="inline-flex flex-col items-start gap-1"><button type="button" className={className||'bb-home-button bb-home-button--small'} disabled={disabled} aria-pressed={current?.value?.saved===true} aria-label={current?.error?'Thử lại trạng thái lưu dịch vụ':current?.value?.saved?'Bỏ lưu dịch vụ':'Lưu dịch vụ'} onClick={save}><Heart size={17} aria-hidden="true" fill={current?.value?.saved?'currentColor':'none'}/><span>{busy?'Đang lưu…':current?.error?'Thử lại':current?.value?.saved?'Đã lưu':'Lưu'}</span></button>{current?.error&&<span role="alert" className="text-sm text-red-700">{current.error}</span>}{current?.value?.saved===null&&<span className="text-sm">Dịch vụ không còn khả dụng.</span>}{authenticated&&!customer&&<span className="text-sm">Dùng tài khoản khách hàng để lưu.</span>}</span>;
}
export default SaveServiceButton;
