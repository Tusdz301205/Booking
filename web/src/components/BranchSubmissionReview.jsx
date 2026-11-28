import React,{useEffect,useRef,useState} from 'react';
import toast from 'react-hot-toast';
import {branchesApi,documentsApi,mediaApi} from '../api/apiClient';
import {useAuthStore} from '../store/authStore';
import {captureSessionGeneration,isSessionGenerationCurrent} from '../utils/sessionGeneration';
import {downloadPrivatePdf} from '../utils/downloadPrivatePdf';
import {Button,Card,ErrorState,Skeleton} from './ui';

const registrationTypes={BUSINESS_LOCATION:'Địa điểm kinh doanh',ENTERPRISE_BRANCH:'Chi nhánh doanh nghiệp',EXISTING_REGISTERED_ADDRESS:'Cơ sở tại địa chỉ đăng ký hiện có'};
const documentTypes={BRANCH_REGISTRATION:'Giấy tờ xác minh chi nhánh',BUSINESS_LICENSE:'Giấy phép kinh doanh',OTHER:'Tài liệu khác'};
const row=(label,value)=><div className="grid gap-1 border-b border-[var(--bb-border)] py-3 sm:grid-cols-[180px_1fr]"><dt className="text-sm text-[var(--bb-muted)]">{label}</dt><dd className="break-words text-sm font-semibold">{value||'Chưa có'}</dd></div>;

export default function BranchSubmissionReview({businessId,branchId,onBack,onSubmitted,onBusyChange}){
 const userId=useAuthStore(s=>s.user?.id),sessionId=useAuthStore(s=>s.user?.sessionId),revision=useAuthStore(s=>s.contextRevision??0);
 const key=JSON.stringify([userId,sessionId,revision,businessId,branchId]);
 const [state,setState]=useState({key:null,loading:true,error:'',branch:null,documents:[]});
 const [confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false);
 const life=useRef(null);
 const current=(owner,lease)=>{const s=useAuthStore.getState();return life.current===owner&&owner.active&&owner.key===key&&isSessionGenerationCurrent(lease)&&(s.contextRevision??0)===revision&&s.user?.id===userId&&s.user?.sessionId===sessionId&&s.activeContext().tenantId===businessId&&s.can('branch.manage');};
 const load=async()=>{const owner=life.current,lease=captureSessionGeneration();if(!current(owner,lease)||owner.busy)return;setState({key,loading:true,error:'',branch:null,documents:[]});try{
  const [branch,first]=await Promise.all([branchesApi.getById(branchId),documentsApi.list('BRANCH',branchId,1)]);
  if(!current(owner,lease))return;
  if(branch.id!==branchId||branch.businessId!==businessId)throw new Error('Chi nhánh không thuộc doanh nghiệp đang chọn.');
  if(first.targetKind!=='BRANCH'||first.targetId!==branchId||first.businessId!==businessId||first.branchId!==branchId)throw new Error('Tài liệu không thuộc chi nhánh đang xem.');
  const pages=Math.ceil(first.total/20);
  const more=pages>1?await Promise.all(Array.from({length:pages-1},(_,i)=>documentsApi.list('BRANCH',branchId,i+2))):[];
  if(current(owner,lease))setState({key,loading:false,error:'',branch,documents:[...first.items,...more.flatMap(page=>page.items)]});
 }catch(error){if(current(owner,lease))setState({key,loading:false,error:error.message,branch:null,documents:[]});}};
 useEffect(()=>{const owner={active:true,busy:false,key};life.current=owner;setConfirmed(false);setBusy(false);void load();return()=>{owner.active=false;if(owner.busy)onBusyChange?.(false);};},[key]);
 const ready=state.key===key&&!state.loading&&!state.error;
 const branch=ready?state.branch:null;
 const evidence=state.documents.filter(item=>item.documentType==='BRANCH_REGISTRATION'&&['SUBMITTED','APPROVED'].includes(item.status));
 const complete=Boolean(branch?.name&&branch?.contactPhone&&branch?.address&&branch?.wardId&&branch?.registrationType&&evidence.length);
 const submit=async()=>{const owner=life.current,lease=captureSessionGeneration();if(!current(owner,lease)||owner.busy||!complete||!confirmed||!['DRAFT','REJECTED'].includes(branch.status))return;owner.busy=true;setBusy(true);onBusyChange?.(true);try{
  // Reload the saved data before the irreversible status transition. The user reviews the persisted snapshot, never unsaved form state.
  const [latest,first]=await Promise.all([branchesApi.getById(branchId),documentsApi.list('BRANCH',branchId,1)]);
  if(first.targetKind!=='BRANCH'||first.targetId!==branchId||first.businessId!==businessId||first.branchId!==branchId)throw new Error('Tài liệu không thuộc chi nhánh đang xem.');
  const pages=Math.ceil(first.total/20);const more=pages>1?await Promise.all(Array.from({length:pages-1},(_,i)=>documentsApi.list('BRANCH',branchId,i+2))):[];
  const docs=[...first.items,...more.flatMap(page=>page.items)];
  if(!current(owner,lease))return;
  if(latest.updatedAt!==branch.updatedAt||docs.length!==state.documents.length||docs.some(item=>!state.documents.some(previous=>previous.id===item.id&&previous.updatedAt===item.updatedAt))){setConfirmed(false);setState(s=>({...s,branch:latest,documents:docs}));throw new Error('Hồ sơ đã thay đổi. Vui lòng xem lại trước khi gửi.');}
  const record=await documentsApi.submit('BRANCH',branchId,{confirmed:true});
  if(!current(owner,lease))return;owner.busy=false;setBusy(false);onBusyChange?.(false);toast.success('Đã gửi hồ sơ chờ duyệt');onSubmitted(record);
 }catch(error){if(current(owner,lease))toast.error(error.message);}finally{owner.busy=false;if(current(owner,lease)){setBusy(false);onBusyChange?.(false);}}};
 const download=async document=>{const owner=life.current,lease=captureSessionGeneration();if(!current(owner,lease)||owner.busy)return;owner.busy=true;setBusy(true);try{await downloadPrivatePdf(()=>mediaApi.privateContent(document.mediaId),()=>current(owner,lease),document.documentType+'.pdf');}catch(error){if(current(owner,lease))toast.error(error.message);}finally{owner.busy=false;if(current(owner,lease))setBusy(false);}};
 if(state.key!==key||state.loading)return <Card className="p-5"><Skeleton rows={8}/></Card>;
 if(state.error)return <Card><ErrorState message={state.error} onRetry={load}/></Card>;
 return <div className="space-y-5">
  <Card className="p-5"><h3 className="font-bold">Thông tin chi nhánh</h3><dl className="mt-2">{row('Tên chi nhánh',branch.name)}{row('Số điện thoại liên hệ',branch.contactPhone)}{row('Mô tả',branch.description)}{row('Tỉnh / Thành phố',branch.ward?.province?.name)}{row('Phường / Xã',branch.ward?.name)}{row('Địa chỉ chi tiết',branch.address)}{row('Hình thức đăng ký',registrationTypes[branch.registrationType])}</dl></Card>
  <Card className="p-5"><h3 className="font-bold">Giấy tờ xác minh chi nhánh</h3>{!state.documents.length?<p className="mt-3 text-sm text-red-700">Chưa có PDF. Hãy quay lại bổ sung giấy tờ chi nhánh.</p>:<div className="mt-3 space-y-3">{state.documents.map(document=><div key={document.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--bb-border)] p-3"><div><p className="font-semibold">{documentTypes[document.documentType]||document.documentType}</p><p className="text-xs text-[var(--bb-muted)]">{document.status==='APPROVED'?'Đã duyệt':document.status==='SUBMITTED'?'Đã tải lên':document.status}</p></div><Button variant="secondary" disabled={busy} onClick={()=>download(document)}>Tải PDF để kiểm tra</Button></div>)}</div>}</Card>
  {!complete&&<p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Thông tin hoặc PDF xác minh chi nhánh chưa đầy đủ. Hãy quay lại bổ sung trước khi gửi duyệt.</p>}
  {complete&&<label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={confirmed} disabled={busy} onChange={event=>setConfirmed(event.target.checked)}/>Tôi cam kết thông tin cung cấp là chính xác và có quyền đăng ký cơ sở này trên nền tảng.</label>}
  <div className="flex flex-wrap justify-end gap-2"><Button variant="secondary" disabled={busy} onClick={()=>onBack(branch)}>Quay lại bổ sung</Button><Button loading={busy} disabled={!complete||!confirmed||!['DRAFT','REJECTED'].includes(branch.status)} onClick={submit}>Xác nhận gửi duyệt</Button></div>
 </div>;
}
