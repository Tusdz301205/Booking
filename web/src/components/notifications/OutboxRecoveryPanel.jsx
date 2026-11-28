import React,{useRef,useState} from 'react';
import {AlertCircle,RotateCcw} from 'lucide-react';
import {outboxRecoveryApi} from '../../api/apiClient';
import {useBranchChangeResource} from '../../hooks/useBranchChangeResource';
import {statusLabel} from '../../utils/displayLabels';
import {Badge,Button,Card,Dialog,EmptyState,ErrorState,Field,Page,PageHeader,Skeleton,Textarea} from '../ui';

const time=value=>new Date(value).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'});
const blocked={NOT_FAILED:'Đang chờ gửi, đang xử lý hoặc đã gửi.',NOT_EXHAUSTED:'Sự kiện dừng trước giới hạn thử; cần kiểm tra lỗi nguồn.',COUNTER_LIMIT:'Đã đạt giới hạn bộ đếm.',LEASE_PRESENT:'Bản ghi còn phiên xử lý.',DELIVERY_LINK_PRESENT:'Đã liên kết thông báo được gửi.',INVALID_EVENT:'Loại sự kiện hoặc liên kết không hợp lệ.',INVALID_RECIPIENT:'Tài khoản nhận không còn hoạt động.',SOURCE_OR_ACCESS_CHANGED:'Nguồn hoặc quyền người nhận đã thay đổi.',INBOX_CONFLICT:'Khóa chống trùng đang liên kết dữ liệu không khớp.'};

function RecoveryReview({id,onClose,onBusyChange,onRecovered}){
 const [reason,setReason]=useState(''),[confirmed,setConfirmed]=useState(false),[attempted,setAttempted]=useState(false),[result,setResult]=useState(''),flight=useRef(false);
 const resource=useBranchChangeResource({admin:true,permission:'admin.notifications',resourceKey:'outbox:'+id,read:()=>outboxRecoveryApi.get(id),onBusyChange});
 const item=resource.value,locked=resource.busy||!resource.canEdit(),submit=async()=>{
  if(flight.current||attempted||!resource.canEdit()||!item?.eligible||!confirmed||reason.trim().length<3||reason.trim().length>500)return;
  flight.current=true;setAttempted(true);
  const ok=await resource.mutate(async current=>{if(!current())return;await outboxRecoveryApi.requeue(id,{expectedAttempts:item.attempts,expectedUpdatedAt:item.updatedAt,reason:reason.trim()});});
  if(resource.isCurrent()){setResult(ok?'Đã đưa vào hàng chờ một lượt bổ sung. Hãy tải lại để xem kết quả xử lý.':'Chưa xác minh được kết quả. Hãy đóng và tải lại danh sách trước khi thao tác tiếp.');onRecovered();}
  flight.current=false;
 };
 return <Dialog open title="Khôi phục thông báo" description="Kiểm tra nguồn và thời điểm sự kiện trước khi xác nhận." onClose={()=>{if(!flight.current&&!resource.busy)onClose();}} footer={<><Button variant="secondary" disabled={resource.busy} onClick={()=>{if(!flight.current)onClose();}}>Đóng</Button><Button loading={resource.busy} disabled={locked||attempted||!item?.eligible||!confirmed||reason.trim().length<3} onClick={()=>void submit()}>Xác nhận thêm 1 lượt</Button></>}>
  {!resource.allowed?<ErrorState message="Bạn không còn quyền quản lý thông báo."/>:resource.error?<ErrorState message={resource.error} onRetry={resource.reload}/>:resource.loading?<Skeleton rows={4}/>:item&&<div className="grid gap-4">
   <div className="rounded-xl bg-[var(--bb-surface-subtle)] p-4"><p className="font-semibold">{item.title||'Sự kiện không hợp lệ'}</p><p className="mt-1 text-sm text-[var(--bb-muted)]">{item.body}</p><p className="mt-3 text-xs text-[var(--bb-muted)]">Tạo lúc {time(item.createdAt)} · Đã thử {item.attempts} lần</p>{item.recipient&&<p className="mt-2 break-words text-sm">Người nhận: {item.recipient.fullName} · {item.recipient.email}</p>}{item.target&&<p className="mt-2 break-words text-sm">{item.target.name} · {item.target.status==='WITHDRAWN'?'Đã rút':statusLabel(item.target.status)}</p>}</div>
   <p className="text-sm leading-6 text-[var(--bb-muted)]">Sự kiện cũ có thể không còn phù hợp với trạng thái hiện tại. Chỉ xác nhận sau khi đã xử lý nguyên nhân thất bại. Mỗi xác nhận thêm một lượt; thông báo đã gửi không được gửi lại.</p>
   {!item.eligible&&<p role="status" className="text-sm text-[var(--bb-danger)]">{blocked[item.blockedReason]||'Bản ghi chưa đủ điều kiện khôi phục.'}</p>}
   <Field label="Lý do khôi phục" required hint="Từ 3 đến 500 ký tự; lý do được lưu vào nhật ký quản trị."><Textarea rows={3} maxLength={500} value={reason} disabled={locked||attempted||!item.eligible} onChange={e=>setReason(e.target.value)}/></Field>
   <label className="flex items-start gap-3 text-sm leading-6"><input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-[var(--bb-brand)]" checked={confirmed} disabled={locked||attempted||!item.eligible} onChange={e=>setConfirmed(e.target.checked)}/><span>Tôi đã kiểm tra nguyên nhân, thời điểm và người nhận; đồng ý thêm một lượt thử.</span></label>
  </div>}
  {result&&<p role="status" className="mt-4 text-sm">{result}</p>}{resource.mutationError&&<p role="alert" className="mt-4 text-sm text-[var(--bb-danger)]">{resource.mutationError}</p>}
 </Dialog>;
}

export default function OutboxRecoveryPanel({onBusyChange}){
 const [page,setPage]=useState(1),[selected,setSelected]=useState(null),[reviewBusy,setReviewBusy]=useState(false);
 const resource=useBranchChangeResource({admin:true,permission:'admin.notifications',resourceKey:'outbox-list:'+page,read:()=>outboxRecoveryApi.list({page})});
 const list=resource.value,locked=reviewBusy||Boolean(selected)||!resource.canEdit();
 const busy=value=>{setReviewBusy(value);onBusyChange?.(value);};
 return <Page className="max-w-5xl"><PageHeader eyebrow="Vận hành thông báo" title="Thông báo gửi thất bại" description="Rà soát từng sự kiện trước khi cho phép thêm một lượt xử lý." actions={<Button variant="secondary" disabled={locked} onClick={()=>{if(!locked)void resource.reload();}}><RotateCcw size={15}/>Tải lại danh sách</Button>}/>
  <Card className="flex items-start gap-3 p-4"><AlertCircle className="mt-0.5 shrink-0 text-[var(--bb-brand-strong)]" size={18}/><p className="text-sm leading-6 text-[var(--bb-muted)]">Chỉ khôi phục sự kiện đã hết 8 lượt và còn đúng nguồn, người nhận. Lịch sử số lần thử và khóa chống trùng được giữ nguyên.</p></Card>
  {!resource.allowed?<ErrorState message="Bạn không có quyền quản lý thông báo."/>:resource.error?<ErrorState message={resource.error} onRetry={resource.reload}/>:resource.loading?<Skeleton rows={5}/>:!list?.items.length?<Card><EmptyState title="Không có thông báo thất bại" description="Các sự kiện đã xử lý hoặc đang chờ gửi không nằm trong danh sách này."/></Card>:<Card className="overflow-hidden">{list.items.map(item=><div key={item.id} className="flex flex-col gap-3 border-b border-[var(--bb-border)] p-4 last:border-0 sm:flex-row sm:items-center"><div className="min-w-0 flex-1"><p className="font-semibold">{item.title||'Sự kiện không hợp lệ'}</p><p className="mt-1 text-xs text-[var(--bb-muted)]">{time(item.createdAt)} · Đã thử {item.attempts} lần</p>{!item.eligible&&<p className="mt-2 text-xs text-[var(--bb-muted)]">{blocked[item.blockedReason]||'Chưa đủ điều kiện khôi phục.'}</p>}</div><Badge tone={item.eligible?'warning':'neutral'}>{item.eligible?'Có thể rà soát':'Cần kiểm tra'}</Badge><Button size="sm" variant="secondary" disabled={locked} onClick={()=>{if(!locked)setSelected(item.id);}}>Xem xét</Button></div>)}</Card>}
  {list&&!resource.error&&<div className="flex flex-wrap items-center justify-between gap-3"><p className="text-xs text-[var(--bb-muted)]">{list.total} thông báo · Trang {page}</p><div className="flex gap-2"><Button size="sm" variant="secondary" disabled={locked||page<=1} onClick={()=>{if(!locked)setPage(p=>p-1);}}>Trang trước</Button><Button size="sm" variant="secondary" disabled={locked||page>=100000||page*list.limit>=list.total} onClick={()=>{if(!locked)setPage(p=>p+1);}}>Trang sau</Button></div></div>}
  {selected&&<RecoveryReview key={selected} id={selected} onClose={()=>{if(!reviewBusy){setSelected(null);void resource.reload();}}} onBusyChange={busy} onRecovered={()=>void resource.reload()}/>}
 </Page>;
}
