import React,{useEffect,useRef,useState} from 'react';
import {useLocation,useNavigate} from 'react-router-dom';
import {businessApi} from '../../api/apiClient';
import {useAuthStore} from '../../store/authStore';
import {activeContextFor,activeScopes} from '../../utils/authScope';
import {captureSessionGeneration,isSessionGenerationCurrent} from '../../utils/sessionGeneration';
import {Button,Card,ErrorState,Field,Select} from '../ui';

export function businessRouteChoice({zone,user,selectedBusinessId,selectionRequired,search=''}){
 const owners=activeScopes(user).filter(s=>s.code==='BUSINESS_OWNER'),values=new URLSearchParams(search).getAll('businessId'),present=values.length>0,candidate=values.length===1?values[0]:null;
 if(zone!=='salon')return{ready:true,owners:[],present:false};
 // A discarded last draft leaves an old businessId in the URL. The server's
 // onboarding state grants no tenant scope; discard only that stale selection.
 if(user?.workspace==='SALON'&&user.onboardingRequired)return{ready:true,owners:[],present,candidate,validCandidate:false,invalid:false,required:false};
 const validCandidate=values.length===1&&owners.some(s=>s.businessId===candidate),validSelection=owners.some(s=>s.businessId===selectedBusinessId),required=selectionRequired||Boolean(selectedBusinessId&&!validSelection);
 if(!owners.length&&!required){const context=activeContextFor(user);return{ready:!present||values.length===1&&candidate===context.tenantId,owners,present,candidate,validCandidate:false,invalid:present&&(values.length!==1||candidate!==context.tenantId),required:false};}
 return{ready:!required&&(present?validCandidate&&candidate===selectedBusinessId:validSelection),owners,present,candidate,validCandidate,invalid:present&&!validCandidate,required};
}
export function useBusinessContextRoute(zone){
 const user=useAuthStore(s=>s.user),selectedBusinessId=useAuthStore(s=>s.selectedBusinessId),selectionRequired=useAuthStore(s=>s.selectionRequired),selectBusiness=useAuthStore(s=>s.selectBusiness),location=useLocation(),navigate=useNavigate();
 const identity=[user?.id,user?.sessionId].join(':'),choice=businessRouteChoice({zone,user,selectedBusinessId,selectionRequired,search:location.search}),signature=choice.owners.map(s=>s.businessId).sort().join(':'),[list,setList]=useState({identity:null,loading:true,error:'',items:[],total:0,page:1}),[selectionError,setSelectionError]=useState(''),life=useRef({active:false,sequence:0});
 const route=(id,replace)=>{const params=new URLSearchParams(location.search);params.delete('businessId');if(id)params.set('businessId',id);navigate({pathname:location.pathname,search:params.size?'?'+params.toString():'',hash:location.hash||''},{replace,state:location.state});};
 useEffect(()=>{
  setSelectionError('');if(zone!=='salon')return;
  if(user?.workspace==='SALON'&&user.onboardingRequired){if(choice.present)route(null,true);return;}
  if(choice.required&&choice.invalid){route(null,true);return;}
  if(choice.validCandidate&&(choice.required||selectedBusinessId!==choice.candidate)){try{selectBusiness(choice.candidate);}catch(error){setSelectionError(error.message);}return;}
  if(!choice.present&&!choice.required&&choice.owners.some(s=>s.businessId===selectedBusinessId))route(selectedBusinessId,true);
 },[zone,identity,signature,user?.onboardingRequired,selectedBusinessId,selectionRequired,location.pathname,location.search,location.hash,selectBusiness]);
 const load=async(page=1)=>{
  const owner=life.current,lease=captureSessionGeneration();if(!owner.active||zone!=='salon'||!choice.owners.length)return;const sequence=++owner.sequence;setList(s=>({...s,identity,loading:true,error:'',page}));
  try{const result=await businessApi.getMine(page,20),state=useAuthStore.getState();if(life.current!==owner||!owner.active||sequence!==owner.sequence||!isSessionGenerationCurrent(lease)||state.user?.id!==user?.id||state.user?.sessionId!==user?.sessionId)return;setList({identity,loading:false,error:'',...result});}
  catch(error){if(life.current===owner&&owner.active&&sequence===owner.sequence&&isSessionGenerationCurrent(lease))setList(s=>({...s,identity,loading:false,error:error.message}));}
 };
 useEffect(()=>{const owner={active:true,sequence:0};life.current=owner;void load();return()=>{owner.active=false;};},[zone,identity,signature]);
 const choose=event=>{const id=event.target.value;if(!choice.owners.some(s=>s.businessId===id))return;try{selectBusiness(id);route(id,false);setSelectionError('');}catch(error){setSelectionError(error.message);}};
 const loading=list.identity!==identity||list.loading,items=list.identity===identity?list.items.filter(item=>choice.owners.some(s=>s.businessId===item.id)):[],value=choice.ready?selectedBusinessId||'':'';
 let control=null;
 if(zone==='salon'&&(choice.owners.length||choice.required))control=<Card className="bb-business-context mb-3 p-3"><Field label="Doanh nghiệp" error={selectionError||list.identity===identity&&list.error||''} hint={choice.required?'Chọn doanh nghiệp còn quyền truy cập để tiếp tục.':undefined}><Select value={value} disabled={loading||!choice.owners.length} onChange={choose}><option value="">Chọn doanh nghiệp</option>{value&&!items.some(item=>item.id===value)&&<option value={value}>Doanh nghiệp đang chọn</option>}{items.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</Select></Field>{loading&&choice.owners.length>0?<p role="status" className="mt-2 text-xs text-[var(--bb-muted)]">Đang tải doanh nghiệp…</p>:null}{!loading&&list.error?<Button variant="secondary" className="mt-3" onClick={()=>load(list.page)}>Thử lại doanh nghiệp</Button>:null}{!loading&&!list.error&&list.total>20?<div className="mt-3 flex items-center gap-3"><span className="text-xs text-[var(--bb-muted)]">Trang {list.page}</span><Button size="sm" variant="secondary" disabled={list.page<=1} onClick={()=>load(list.page-1)}>Doanh nghiệp trước</Button><Button size="sm" variant="secondary" disabled={list.page*20>=list.total} onClick={()=>load(list.page+1)}>Doanh nghiệp sau</Button></div>:null}{choice.required&&!choice.owners.length?<p role="alert" className="mt-3 text-sm text-[var(--bb-muted)]">Quyền Chủ doanh nghiệp đã thay đổi. Hãy đăng xuất rồi đăng nhập lại để xác nhận không gian làm việc.</p>:null}</Card>;
 if(zone==='salon'&&choice.ready&&!loading&&!list.error&&choice.owners.length===1&&items.length===1&&items[0].id===value)control=<div className="bb-business-current"><span>Cơ sở đang quản lý</span><strong>{items[0].name}</strong></div>;
 if(!choice.ready)control=<>{control}<Card className="mb-5"><ErrorState title={choice.invalid?'Doanh nghiệp trên đường dẫn không hợp lệ':'Vui lòng chọn doanh nghiệp'} message="Chỉ doanh nghiệp thuộc quyền hiện tại của tài khoản mới được mở."/>{choice.present?<div className="px-5 pb-5"><Button variant="secondary" onClick={()=>route(null,true)}>Quay lại cơ sở của tôi</Button></div>:null}</Card></>;
 return{ready:choice.ready,control};
}
