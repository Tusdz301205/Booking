import React, {lazy, Suspense, useEffect, useState} from 'react';
import {mediaApi} from '../../api/apiClient';
import {useMediaResource} from '../../hooks/useMediaResource';
import {Button, Dialog, ErrorState, Skeleton} from '../ui';

const PdfPreview = lazy(() => import('../admin/PdfPreview'));

export default function PrivateMediaPreview({businessId, branchId, mediaId, purpose, label = 'Ảnh riêng tư', revision = '', disabled = false}) {
  const resource = useMediaResource({businessId,branchId,mediaId,purpose,disabled,resourceKey:revision,read:async ({media}) => {
    if (!mediaId || !media || !['image/png','image/jpeg','image/webp','application/pdf'].includes(media.mimeType)) throw new Error('Không có tệp hợp lệ để xem.');
    const blob = await mediaApi.privateContent(mediaId);
    if (blob.type !== media.mimeType) throw new Error('Định dạng tệp tải về không khớp.');
    return {media,blob};
  }}), [preview,setPreview] = useState(null), [open,setOpen] = useState(false);
  useEffect(() => {
    if (!resource.ready || !resource.isCurrent()) return;
    const url = URL.createObjectURL(resource.value.blob), value = resource.value;
    setPreview({key:resource.key,value,url});
    return () => URL.revokeObjectURL(url);
  }, [resource.key,resource.ready,resource.value]);
  if (resource.error) return <ErrorState message={resource.error} onRetry={resource.reload}/>;
  if (!resource.ready || !resource.isCurrent() || preview?.key !== resource.key || preview.value !== resource.value) return <Skeleton rows={2}/>;
  const image=resource.value.media.mimeType.startsWith('image/'),pdf=resource.value.media.mimeType==='application/pdf';
  return <div className="space-y-2">{image&&<button type="button" disabled={disabled} onClick={()=>setOpen(true)} className="block w-full cursor-zoom-in rounded-xl disabled:cursor-not-allowed"><img src={preview.url} alt={label} className="max-h-64 w-full rounded-xl border border-[var(--bb-border)] object-contain"/><span className="mt-1 block text-xs font-semibold text-[var(--bb-primary)]">Bấm vào ảnh để xem</span></button>}{pdf&&<Button size="sm" variant="secondary" disabled={disabled} onClick={()=>setOpen(true)}>Xem tệp PDF</Button>}<a href={preview.url} download={label+(pdf ? '.pdf' : '')} onClick={event => {if (disabled || !resource.isCurrent() || !resource.ready) event.preventDefault();}} className="inline-flex text-sm font-semibold text-[var(--bb-primary)]">Tải {label.toLowerCase()}</a><Button size="sm" variant="ghost" disabled={disabled || !resource.ready} onClick={() => {if (resource.canEdit()) void resource.reload();}}>Tải lại tệp riêng tư</Button><Dialog open={open} onClose={()=>setOpen(false)} title={label} description="Nội dung tệp bạn đã tải lên." size="xl">{image?<img src={preview.url} alt={label} className="mx-auto max-h-[70vh] max-w-full rounded-xl object-contain"/>:<Suspense fallback={<p role="status">Đang mở trình đọc PDF…</p>}><PdfPreview blob={resource.value.blob}/></Suspense>}</Dialog></div>;
}
