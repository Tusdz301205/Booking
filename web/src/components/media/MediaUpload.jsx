import React, {useEffect, useId, useRef, useState} from 'react';
import {FileCheck2, FileUp, Image, LoaderCircle} from 'lucide-react';
import toast from 'react-hot-toast';
import {mediaApi} from '../../api/apiClient';
import {useAuthStore} from '../../store/authStore';
import {captureSessionGeneration, isSessionGenerationCurrent} from '../../utils/sessionGeneration';
import {Button, cx} from '../ui';

export function validateMediaFile(file, purpose) {
  if (!['PROMOTIONAL','RESULT','CONSENT_PROOF'].includes(purpose)) return 'Mục đích tải tệp không hợp lệ.';
  if (!['image/png','image/jpeg','image/webp',...(purpose === 'CONSENT_PROOF' ? ['application/pdf'] : [])].includes(file?.type)) return 'Chỉ nhận PNG, JPG, WebP'+(purpose === 'CONSENT_PROOF' ? ' hoặc PDF bằng chứng.' : '.');
  const limit = purpose === 'CONSENT_PROOF' ? 10 : 8;
  if (!Number.isFinite(file.size) || file.size < 1 || file.size > limit*1024*1024) return 'Tệp phải có dữ liệu và không lớn hơn '+limit+' MB.';
  return '';
}
export default function MediaUpload({businessId,branchId=null,purpose,targetKey='',label='Thêm ảnh',disabled=false,onUploaded,onBusyChange}) {
  const user=useAuthStore(s=>s.user),revision=useAuthStore(s=>s.contextRevision??0),inputId=useId(),key=JSON.stringify([user?.id,user?.sessionId,revision,businessId,branchId,purpose,targetKey]),[snapshot,setSnapshot]=useState({key:null,busy:false,pending:null,name:''}),life=useRef({active:false}),rendered=useRef(key),blocked=useRef(disabled);rendered.current=key;blocked.current=disabled;
  const current=(owner,lease)=>{const state=useAuthStore.getState();return life.current===owner&&owner.active&&owner.key===key&&rendered.current===key&&owner.lease===lease&&isSessionGenerationCurrent(lease)&&state.user?.id===user?.id&&state.user?.sessionId===user?.sessionId&&(state.contextRevision??0)===revision&&state.activeContext().tenantId===businessId&&state.can('media.manage',{businessId,...(branchId?{branchId}:{})});};
  useEffect(()=>{const owner={active:true,key,lease:captureSessionGeneration(),busy:false,pending:null};life.current=owner;setSnapshot({key,busy:false,pending:null,name:''});return()=>{owner.active=false;};},[key]);
  const upload=async(file,retry=false)=>{
    const owner=life.current,lease=captureSessionGeneration();if(blocked.current||owner.busy||!current(owner,lease)||!businessId||!targetKey)return;
    if(retry&&!owner.pending)return;if(!retry&&owner.pending)return;
    if(!retry){const error=validateMediaFile(file,purpose);if(error){toast.error(error);return;}}
    owner.busy=true;setSnapshot(s=>({...s,busy:true}));onBusyChange?.(true);
    try{const media=retry?owner.pending:await mediaApi.upload(file,{businessId,branchId,purpose});if(!current(owner,lease))return;
      if(!media?.id||media.purpose!==purpose||media.visibility!=='PRIVATE'||media.businessId!==businessId||(media.branchId??null)!==branchId||!['image/png','image/jpeg','image/webp',...(purpose==='CONSENT_PROOF'?['application/pdf']:[])].includes(media.mimeType))throw new Error('Tệp chưa được xác nhận lưu riêng tư đúng phạm vi.');
      owner.pending=media;setSnapshot(s=>({...s,pending:media,...(!retry?{name:file.name}:{})}));await onUploaded(media);if(!current(owner,lease))return;owner.pending=null;setSnapshot(s=>({...s,pending:null}));toast.success('Đã lưu tệp riêng tư');
    }catch(error){if(current(owner,lease))toast.error(error.message);}
    finally{owner.busy=false;if(current(owner,lease)){setSnapshot(s=>({...s,busy:false}));onBusyChange?.(false);}}
  };
  const visible=snapshot.key===key,locked=disabled||!visible||snapshot.busy,proof=purpose==='CONSENT_PROOF';
  return <div className="rounded-[var(--bb-radius-card)] border border-dashed border-[var(--bb-border)] bg-[var(--bb-surface)] p-4"><input id={inputId} className="bb-sr-only" type="file" accept={'image/png,image/jpeg,image/webp'+(proof?',application/pdf':'')} disabled={locked||Boolean(snapshot.pending)} onChange={event=>{const file=event.target.files?.[0];if(file)void upload(file);event.target.value='';}}/><div className="flex flex-col gap-3 sm:flex-row sm:items-center"><span className="grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-[var(--bb-brand-soft)] text-[var(--bb-brand-strong)]">{proof?<FileCheck2 size={23}/>:<Image size={23}/>}</span><div className="min-w-0 flex-1"><p className="text-sm font-bold">{visible&&snapshot.name||label}</p><p className="mt-1 text-xs leading-5 text-[var(--bb-muted)]">PNG, JPG, WebP{proof?' hoặc PDF':''}; tối đa {proof?10:8} MB. Tệp tải lên được lưu riêng tư.</p></div><div className="flex flex-wrap gap-2"><label htmlFor={inputId} aria-disabled={locked||Boolean(snapshot.pending)} className={cx('inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-[var(--bb-radius-control)] border border-[var(--bb-border)] bg-white px-3 text-sm font-semibold',(locked||snapshot.pending)&&'cursor-not-allowed opacity-50')}>{visible&&snapshot.busy?<LoaderCircle size={16} className="animate-spin motion-reduce:animate-none"/>:<FileUp size={16}/>}Chọn tệp</label>{visible&&snapshot.pending&&<Button variant="secondary" disabled={locked} onClick={()=>upload(null,true)}>Thử lại gắn tệp đã tải</Button>}</div></div></div>;
}
