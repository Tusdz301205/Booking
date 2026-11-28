import React,{useRef,useState} from 'react';
import {CheckCircle2,XCircle} from 'lucide-react';
import {approvalsApi} from '../../api/apiClient';
import {Button,Dialog,Field,Textarea} from '../ui';

export function approvalDecisionPayload({decision,expectedUpdatedAt,note=''}) {
  const normalized=note.normalize('NFC').trim();
  if(!['APPROVE','REJECT'].includes(decision)||!Number.isFinite(Date.parse(expectedUpdatedAt))||normalized.length>1000||decision==='REJECT'&&!normalized)throw new Error('Chọn quyết định hợp lệ; từ chối cần lý do tối đa 1000 ký tự.');
  return {decision,expectedUpdatedAt,...(normalized?{note:normalized}:{})};
}
export default function ApprovalDecision({resource,kind,targetId,disabled=false,onBusyChange}) {
  const [choice,setChoice]=useState(null),[note,setNote]=useState(''),[error,setError]=useState(''),[ack,setAck]=useState(false),pending=useRef(false),blocked=useRef(disabled),renderedChoice=useRef(choice),version=useRef(null);blocked.current=disabled;renderedChoice.current=choice;version.current=resource.ready?JSON.stringify([kind,targetId,resource.value.updatedAt,resource.value.status]):null;
  const canReview=()=>resource.canEdit()&&!blocked.current&&resource.value?.id===targetId&&resource.value.status==='PENDING',sameChoice=()=>canReview()&&!pending.current&&renderedChoice.current===choice&&choice?.key===version.current,stale=Boolean(choice&&choice.key!==version.current);
  const prepare=decision=>{if(!canReview()||pending.current)return;setChoice({decision,expectedUpdatedAt:resource.value.updatedAt,key:version.current});setError('');setAck(false);resource.clearMutationError();};
  const close=()=>{if(resource.isCurrent()&&!pending.current&&!resource.busy)setChoice(null);};
  const submit=async()=>{
    if(!sameChoice()||!ack)return;let payload;try{payload=approvalDecisionPayload({...choice,note});}catch(failure){setError(failure.message);return;}
    pending.current=true;onBusyChange?.(true);try{const saved=await resource.mutate(()=>approvalsApi.review(kind,targetId,payload),choice.decision==='APPROVE'?'Đã duyệt hồ sơ':'Đã từ chối hồ sơ');if(saved&&resource.isCurrent()){setChoice(null);setNote('');setAck(false);}}finally{pending.current=false;onBusyChange?.(false);}
  };
  const actionDisabled=disabled||!resource.ready||resource.value?.status!=='PENDING'||resource.busy;
  return <><div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end" role="group" aria-label="Quyết định xét duyệt hồ sơ"><Button variant="secondary" className="w-full border-[var(--bb-danger)] text-[var(--bb-danger)] hover:bg-red-50 sm:w-auto" disabled={actionDisabled} onClick={()=>prepare('REJECT')}><XCircle size={17} aria-hidden="true"/>Từ chối hồ sơ</Button><Button className="w-full sm:w-auto" disabled={actionDisabled} onClick={()=>prepare('APPROVE')}><CheckCircle2 size={17} aria-hidden="true"/>Duyệt hồ sơ</Button></div>
    <Dialog open={Boolean(choice)} onClose={close} title={choice?.decision==='REJECT'?'Từ chối hồ sơ?':'Duyệt hồ sơ?'} footer={<><Button variant="secondary" disabled={resource.busy} onClick={()=>{if(resource.isCurrent()&&!pending.current)void resource.reload();}}>Tải lại hồ sơ xét duyệt</Button>{stale&&resource.ready&&resource.value.status==='PENDING'&&<Button variant="secondary" onClick={()=>prepare(choice.decision)}>Dùng phiên bản mới</Button>}<Button variant={choice?.decision==='REJECT'?'danger':'primary'} loading={resource.busy} disabled={!ack||stale||!resource.ready||disabled||resource.value?.status!=='PENDING'} onClick={submit}>Xác nhận xét duyệt</Button></>}>
      {(error||resource.mutationError)&&<p role="alert" className="mb-3 text-[var(--bb-danger)]">{error||resource.mutationError}</p>}{stale&&<p role="alert" className="mb-3 text-[var(--bb-danger)]">Hồ sơ đã thay đổi hoặc đang tải lại. Hãy kiểm tra phiên bản mới trước khi xác nhận.</p>}<Field label="Ghi chú xét duyệt" required={choice?.decision==='REJECT'}><Textarea maxLength={1000} value={note} disabled={resource.busy||stale} onChange={event=>{if(sameChoice())setNote(event.target.value);}}/></Field><label className="flex min-h-11 cursor-pointer items-start gap-2.5 text-sm leading-6"><input className="mt-1 h-4 w-4 shrink-0 accent-[var(--bb-brand)]" type="checkbox" checked={ack} disabled={resource.busy||stale} onChange={event=>{if(sameChoice())setAck(event.target.checked);}}/><span>Tôi xác nhận đã kiểm tra hồ sơ và chịu trách nhiệm về quyết định này.</span></label>
    </Dialog></>;
}
