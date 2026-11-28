import React,{useEffect,useRef,useState} from 'react';
import {Image} from 'lucide-react';
import {useAuthStore} from '../../store/authStore';
import {captureSessionGeneration,isSessionGenerationCurrent} from '../../utils/sessionGeneration';
import {Button} from '../ui';
import GalleryEditor from './GalleryEditor';
import ResultPhotoList from './ResultPhotoList';
import ResultPhotoPanel from './ResultPhotoPanel';

// Compose only for saved resources. Gallery/result editors independently verify
// Business, Branch and target ownership through useMediaResource before any write.
export default function ResourceMediaSection({businessId,branchId=null,targetKind,targetId,name,disabled=false,canOpen=()=>true,onBusyChange}){
  const user=useAuthStore(s=>s.user),revision=useAuthStore(s=>s.contextRevision??0);
  const allowed=()=>{const s=useAuthStore.getState();return Boolean(businessId&&targetId&&['business','branch','service','staff','combo'].includes(targetKind)&&(targetKind==='business'?targetId===businessId:Boolean(branchId))&&s.activeContext().tenantId===businessId&&s.can('media.manage',{businessId,...(branchId?{branchId}:{})}));};
  const permitted=allowed(),binding=JSON.stringify([user?.id,user?.sessionId,revision,businessId,branchId,targetKind,targetId]),key=JSON.stringify([binding,permitted]),rendered=useRef(key),life=useRef(null),blocked=useRef(disabled),[state,setState]=useState({key:null,mode:null,photoId:null,refresh:0});rendered.current=key;blocked.current=disabled;
  const current=()=>{const s=useAuthStore.getState(),owner=life.current;return Boolean(owner?.active&&owner.key===key&&rendered.current===key&&isSessionGenerationCurrent(owner.lease)&&s.user?.id===user?.id&&s.user?.sessionId===user?.sessionId&&(s.contextRevision??0)===revision&&allowed());};
  useEffect(()=>{const previous=life.current;if(!permitted&&previous?.binding===binding&&previous.mode)onBusyChange?.(false);const owner={key,binding,active:true,lease:captureSessionGeneration(),mode:null,pending:false,photoId:null};life.current=owner;setState({key,mode:null,photoId:null,refresh:0});return()=>{owner.active=false;};},[key]);
  const open=mode=>{if(!current()||blocked.current||!canOpen()||life.current.mode)return;life.current.mode=mode;life.current.view={};setState(s=>({...s,key,mode}));onBusyChange?.(true);};
  const view=life.current?.view,currentView=()=>current()&&Boolean(view)&&life.current.view===view;
  const busy=value=>{if(currentView())life.current.pending=value;};
  const close=()=>{if(!currentView()||life.current.pending||life.current.photoId)return;life.current.mode=null;life.current.view=null;setState(s=>({...s,mode:null}));onBusyChange?.(false);};
  const visible=state.key===key&&allowed(),mode=visible?state.mode:null;
  if(!allowed())return null;
  return <section className="space-y-3 border-t border-[var(--bb-border)] pt-4" aria-label={(targetKind==='staff'?'Ảnh hồ sơ ':'Hình ảnh ')+name}><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold">{targetKind==='staff'?'Ảnh hồ sơ nhân viên':targetKind==='combo'?'Bộ ảnh combo':'Hình ảnh'}</h3><div className="flex flex-wrap gap-2"><Button size="sm" variant="secondary" disabled={disabled||Boolean(mode)} onClick={()=>open('GALLERY')}><Image size={15}/>{targetKind==='staff'?'Quản lý ảnh hồ sơ':targetKind==='combo'?'Quản lý ảnh combo':'Ảnh giới thiệu'}</Button>{targetKind==='service'&&<Button size="sm" variant="secondary" disabled={disabled||Boolean(mode)} onClick={()=>open('RESULT')}>Ảnh kết quả</Button>}</div></div>
    {mode==='GALLERY'&&<GalleryEditor key={key} businessId={businessId} branchId={branchId} targetKind={targetKind} targetId={targetId} name={name} onBusyChange={busy} onClose={close}/>}
    {mode==='RESULT'&&<><p className="text-sm text-[var(--bb-muted)]">Chỉ công khai ảnh khi đã ghi nhận sự đồng ý còn hiệu lực.</p><ResultPhotoList key={key+':'+state.refresh} businessId={businessId} branchId={branchId} serviceId={targetId} disabled={Boolean(state.photoId)} onBusyChange={value=>{if(currentView()&&!life.current.photoId)busy(value);}} onSelect={photo=>{if(currentView()&&!life.current.pending&&!life.current.photoId&&photo.serviceId===targetId){life.current.photoId=photo.id;setState(s=>({...s,photoId:photo.id}));}}}/><Button size="sm" variant="ghost" onClick={close}>Đóng ảnh kết quả</Button></>}
    {mode==='RESULT'&&state.photoId&&<ResultPhotoPanel key={key+':'+state.photoId} businessId={businessId} branchId={branchId} serviceId={targetId} photoId={state.photoId} serviceName={name} onBusyChange={value=>{if(currentView()&&life.current.photoId===state.photoId)busy(value);}} onChanged={()=>{if(currentView()&&life.current.photoId===state.photoId)setState(s=>({...s,refresh:s.refresh+1}));}} onClose={()=>{if(currentView()&&life.current.photoId===state.photoId&&!life.current.pending){life.current.photoId=null;setState(s=>({...s,photoId:null}));}}}/>}
  </section>;
}
