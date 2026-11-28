import React, {useRef, useState} from 'react';
import {Button, Dialog, Field, Textarea} from '../ui';

const uuid=/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
export function resultPublishIds(primary,text) {
  const ids=[primary,...text.split(/[\s,;]+/).filter(Boolean)].map(id=>id.toLowerCase());
  if(ids.length>100||ids.some(id=>!uuid.test(id))||new Set(ids).size!==ids.length)throw new Error('Mỗi lượt dùng cần ID riêng hợp lệ, không trùng; tối đa 100 lượt kể cả ảnh hiện tại.');return ids;
}
export function resultDecisionPayload(action,photo,photos) {
  if(!photo?.id||!Number.isFinite(+new Date(photo.updatedAt)))throw new Error('Tải lại phiên bản ảnh trước khi xử lý.');
  if(action==='PUBLISH'){
    if(!Array.isArray(photos)||!photos.length||photos.length>100||new Set(photos.map(p=>p.id)).size!==photos.length||!photos.some(p=>p.id===photo.id)||photos.some(p=>p.mediaId!==photo.mediaId||p.revokedAt||!p.consentCapturedAt||!p.consentSource?.trim()||!p.consentVersion?.trim()||!Number.isFinite(+new Date(p.updatedAt))))throw new Error('Mọi lượt dùng phải cùng tệp, có đồng ý còn hiệu lực và phiên bản đã xác minh.');
    return{mediaId:photo.mediaId,photos:photos.map(p=>({id:p.id,expectedUpdatedAt:p.updatedAt}))};
  }
  if(!['WITHDRAW','DELETE'].includes(action))throw new Error('Thao tác ảnh chưa hợp lệ.');return{expectedUpdatedAt:photo.updatedAt};
}
export default function ResultPhotoDecision({action,photo,busy,stale,error,canEdit,onClose,onReload,onVerify,onConfirm}) {
  const [extra,setExtra]=useState(''),[verified,setVerified]=useState(null),[ack,setAck]=useState(false),[validation,setValidation]=useState(''),pending=useRef(false),editable=()=>!pending.current&&!busy&&!stale&&canEdit(),close=()=>{if(!pending.current&&!busy&&canEdit())onClose();};
  const verify=async()=>{if(!editable())return;let ids;try{ids=resultPublishIds(photo.id,extra);setValidation('');}catch(e){setValidation(e.message);return;}pending.current=true;try{const rows=await onVerify(ids);if(rows){setVerified(rows);setAck(false);}}catch(e){setValidation(e.message);}finally{pending.current=false;}};
  const submit=async()=>{if(!editable())return;try{if(!ack)throw new Error('Xác nhận đã kiểm tra nội dung và phạm vi ảnh.');const body=resultDecisionPayload(action,photo,verified);setValidation('');pending.current=true;try{await onConfirm(body);}finally{pending.current=false;}}catch(e){setValidation(e.message);}};
  return <Dialog open title={action==='PUBLISH'?'Công khai ảnh kết quả?':action==='WITHDRAW'?'Thu hồi đồng ý công khai?':'Xóa ảnh kết quả khỏi hồ sơ?'} onClose={close} footer={<><Button variant="secondary" disabled={busy} onClick={close}>Quay lại</Button><Button variant={action==='PUBLISH'?'primary':'danger'} disabled={busy||stale||action==='PUBLISH'&&!verified} loading={busy} onClick={submit}>Xác nhận xử lý ảnh</Button></>}>
    <div className="space-y-4">{action==='PUBLISH'?<><p className="text-sm text-[var(--bb-muted)]">Công khai tệp cần đồng ý hợp lệ của tất cả lượt dùng. Kiểm tra từng lượt trước khi xác nhận; nếu còn lượt chưa được đưa vào, hệ thống sẽ từ chối.</p><p className="break-words text-xs">Lượt hiện tại: {photo.id}</p><Field label="ID các lượt dùng khác của cùng tệp"><Textarea value={extra} disabled={busy||stale} onChange={e=>{if(editable()){setExtra(e.target.value);setVerified(null);setAck(false);}}} placeholder="Mỗi ID một dòng; để trống nếu chỉ có lượt hiện tại"/></Field><Button variant="secondary" disabled={busy||stale} onClick={verify}>Xác minh các lượt dùng</Button>{verified&&<ul className="space-y-2">{verified.map(item=><li key={item.id} className="rounded-xl border border-[var(--bb-border)] p-3 text-xs"><p className="break-words font-semibold">{item.id}</p><p>Dịch vụ: {item.serviceName??item.serviceId}</p><p>Đồng ý: {item.consentSource} · {item.consentVersion}</p><p>Phiên bản ảnh: {item.updatedAt}</p></li>)}</ul>}</>:<p className="text-sm text-[var(--bb-muted)]">{action==='WITHDRAW'?'Thu hồi đồng ý sẽ ẩn tệp và các lượt dùng liên quan khỏi nguồn công khai.':'Ảnh được gỡ khỏi hồ sơ, đồng thời ẩn tệp và các lượt dùng liên quan. Lịch sử và bằng chứng được giữ.'}</p>}<label className="flex gap-2 text-sm"><input type="checkbox" disabled={busy||stale} checked={ack} onChange={e=>{if(editable())setAck(e.target.checked);}}/>Tôi đã kiểm tra nội dung và phạm vi ảnh cần xử lý.</label>{stale&&<p role="alert" className="text-sm text-[var(--bb-danger)]">Ảnh đã thay đổi. Quay lại xem phiên bản mới và chọn lại thao tác.</p>}{(validation||error)&&<p role="alert" className="text-sm text-[var(--bb-danger)]">{validation||error}</p>}<Button variant="ghost" disabled={busy} onClick={()=>{if(!pending.current&&canEdit())onReload();}}>Tải lại ảnh kết quả</Button></div>
  </Dialog>;
}
