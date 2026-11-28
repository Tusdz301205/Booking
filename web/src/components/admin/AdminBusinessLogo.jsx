import React,{useEffect,useState} from 'react';
import {mediaApi} from '../../api/apiClient';
import {useAdminResource} from '../../hooks/useAdminResource';
import {ErrorState,Skeleton} from '../ui';

export default function AdminBusinessLogo({businessId,mediaId,revision}){
  const resource=useAdminResource({permission:'admin.approve',target:{kind:'BUSINESS',id:businessId},resourceKey:JSON.stringify([mediaId,revision]),disabled:true,read:async target=>{
    if(target.updatedAt!==revision||target.logoMediaId!==mediaId)throw new Error('Logo đã thay đổi. Tải lại hồ sơ để xem.');
    const media=await mediaApi.getMetadata(mediaId);
    if(!resource.isCurrent())return null;
    if(media.id!==mediaId||media.businessId!==businessId||media.branchId!==null||media.purpose!=='PROMOTIONAL'||!['image/png','image/jpeg','image/webp'].includes(media.mimeType))throw new Error('Logo không thuộc hồ sơ đang xét duyệt.');
    const blob=await mediaApi.privateContent(mediaId);
    if(!resource.isCurrent())return null;
    if(blob.type!==media.mimeType||blob.size!==media.sizeBytes)throw new Error('Nội dung logo không khớp tệp đã lưu.');
    return blob;
  }});
  const [preview,setPreview]=useState(null);
  useEffect(()=>{if(!resource.ready||!resource.isCurrent()||!resource.value)return;const url=URL.createObjectURL(resource.value);setPreview({key:resource.key,blob:resource.value,url});return()=>URL.revokeObjectURL(url);},[resource.key,resource.ready,resource.value]);
  if(!mediaId)return <div className="grid h-28 w-28 place-items-center rounded-xl border border-[var(--bb-border)] text-center text-xs text-[var(--bb-muted)]">Chưa có logo</div>;
  if(resource.error)return <ErrorState message={resource.error} onRetry={resource.reload}/>;
  if(!resource.ready||!resource.isCurrent()||preview?.key!==resource.key||preview.blob!==resource.value)return <Skeleton rows={2}/>;
  return <img src={preview.url} alt="Logo thương hiệu đăng ký" className="h-28 w-28 rounded-xl border border-[var(--bb-border)] object-contain"/>;
}
