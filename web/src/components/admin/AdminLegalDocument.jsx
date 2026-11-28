import React,{lazy,Suspense,useEffect,useState} from 'react';
import {mediaApi} from '../../api/apiClient';
import {useAdminResource} from '../../hooks/useAdminResource';
import {Button,ErrorState,Skeleton} from '../ui';
const loadPdfPreview=()=>import('./PdfPreview');
const PdfPreview=lazy(loadPdfPreview);
export const preloadAdminPdfViewer=()=>loadPdfPreview().then(module=>module.preloadPdfRuntime()).catch(()=>undefined);
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function useAdminLegalDocument({kind,targetId,documentId,mediaId,revision,target}) {
  const valid=['BUSINESS','BRANCH'].includes(kind)&&UUID.test(targetId??'')&&UUID.test(documentId??'')&&UUID.test(mediaId??'')&&target?.id===targetId,resource=useAdminResource({permission:'admin.approve',resourceKey:JSON.stringify([kind,targetId,documentId,mediaId,revision]),read:async()=>{
    if(!valid)throw new Error('Hồ sơ hoặc tài liệu cần mở không hợp lệ.');
    const linked=target.documents?.find(document=>document.id===documentId);
    if(target.updatedAt!==revision||linked?.mediaId!==mediaId)throw new Error('Tài liệu hiện hành đã thay đổi. Tải lại hồ sơ trước khi mở.');
    const [media,blob]=await Promise.all([mediaApi.getMetadata(mediaId),mediaApi.privateContent(mediaId)]);if(!resource.isCurrent())return null;
    const businessId=kind==='BUSINESS'?target.id:target.businessId,branchId=kind==='BRANCH'?target.id:null;
    if(media.id!==mediaId||media.purpose!=='LEGAL_DOCUMENT'||media.visibility!=='PRIVATE'||media.businessId!==businessId||media.branchId!==null&&media.branchId!==branchId||!['image/png','image/jpeg','image/webp','application/pdf'].includes(media.mimeType)||!Number.isSafeInteger(media.sizeBytes)||media.sizeBytes<1||media.sizeBytes>10*1024*1024)throw new Error('Tệp không phải giấy tờ riêng tư của hồ sơ đang mở.');
    if(blob.type!==media.mimeType||blob.size!==media.sizeBytes)throw new Error('Nội dung tệp tải về không khớp metadata.');
    return {media,blob};
  }});
  return {...resource,canEdit:()=>false,mutate:()=>Promise.resolve(false)};
}
export default function AdminLegalDocument({kind,targetId,documentId,mediaId,revision,target,label='Tài liệu hiện hành',disabled=false}) {
  const resource=useAdminLegalDocument({kind,targetId,documentId,mediaId,revision,target}),[preview,setPreview]=useState(null);
  useEffect(()=>{if(!resource.ready||!resource.isCurrent()||!resource.value?.blob)return;const value=resource.value,url=URL.createObjectURL(value.blob);setPreview({key:resource.key,value,url});return()=>URL.revokeObjectURL(url);},[resource.key,resource.ready,resource.value]);
  if(resource.error)return <ErrorState message={resource.error} onRetry={resource.reload}/>;
  if(!resource.allowed)return <ErrorState message="Không có quyền mở giấy tờ này."/>;
  if(!resource.ready||!resource.isCurrent()||preview?.key!==resource.key||preview.value!==resource.value)return <Skeleton rows={3}/>;
  const pdf=resource.value.media.mimeType==='application/pdf';
  return <div className="space-y-3"><p className="text-sm text-[var(--bb-muted)]">Tệp riêng tư được liên kết với hồ sơ hiện hành.</p><a className="inline-flex min-h-11 items-center font-semibold text-[var(--bb-brand-strong)] underline" href={preview.url} download={label+(pdf?'.pdf':'')} onClick={event=>{if(disabled||!resource.isCurrent()||!resource.ready)event.preventDefault();}}>Tải tài liệu hiện hành</a>{pdf?<Suspense fallback={<p role="status">Đang mở trình đọc PDF…</p>}><PdfPreview blob={resource.value.blob} showText={false}/></Suspense>:<img src={preview.url} alt={label} className="max-h-[60vh] w-full rounded-lg border border-[var(--bb-border)] object-contain"/>}<Button size="sm" variant="secondary" disabled={disabled||!resource.ready} onClick={()=>{if(resource.isCurrent()&&!disabled)void resource.reload();}}>Tải lại tài liệu</Button></div>;
}
