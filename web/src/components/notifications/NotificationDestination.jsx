import React, {useRef, useState} from 'react';
import {useLocation, useNavigate} from 'react-router-dom';
import {branchesApi} from '../../api/apiClient';
import {useAuthStore} from '../../store/authStore';
import {useOwnerResource} from '../../hooks/useOwnerResource';
import BookingDetail from '../appointments/BookingDetail';
import ChangeRequestPanel from '../appointments/ChangeRequestPanel';
import SalonProfile from '../../pages/Salon/SalonProfile';
import {Button, Card, Drawer, ErrorState, Page, PageHeader, Skeleton} from '../ui';

const uuid=value=>typeof value==='string'&&/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(value),paths={BOOKING:'appointments',CHANGE_REQUEST:'change-requests',BRANCH:'profile'};
export function notificationSelection(search,kind,businessId) {
  const query=new URLSearchParams(search),keys=kind==='BOOKING'?['branchId','bookingId']:kind==='CHANGE_REQUEST'?['branchId','requestId','bookingId']:kind==='BRANCH'?['branchId']:null;
  if(!keys)throw new Error('Nội dung thông báo không hợp lệ.');if(!['branchId','requestId','bookingId'].some(key=>query.has(key)))return null;
  // A branch-scoped list URL has no selected booking to open in a drawer.
  if(kind==='BOOKING'&&!query.has('bookingId')&&!query.has('requestId')&&query.getAll('businessId').length===1&&query.get('businessId')===businessId&&query.getAll('branchId').length===1&&uuid(query.get('branchId')))return null;
  if(query.getAll('businessId').length!==1||query.get('businessId')!==businessId||keys.some(key=>query.getAll(key).length!==1||!uuid(query.get(key)))||['branchId','requestId','bookingId'].some(key=>!keys.includes(key)&&query.has(key)))throw new Error('Đường dẫn nội dung thông báo không hợp lệ hoặc không thuộc doanh nghiệp đang chọn.');
  return Object.fromEntries(keys.map(key=>[key,query.get(key)]));
}
export function VerifiedNotificationDestination({kind,businessId,selection,onClose,overlayOnly=false,onChanged}) {
  const [busy,setBusy]=useState(false),pending=useRef(false),permission={BOOKING:'booking.read',CHANGE_REQUEST:'change.review',BRANCH:'branch.manage'}[kind],resource=useOwnerResource({permission,businessId,branchId:selection.branchId,requiredBranch:true,bookingId:kind==='BOOKING'?selection.bookingId:undefined,requestId:selection.requestId,requestBookingId:kind==='CHANGE_REQUEST'?selection.bookingId:undefined,resourceKey:JSON.stringify(selection),read:()=>kind==='BRANCH'?branchesApi.getById(selection.branchId):Promise.resolve(true)}),close=()=>{if(resource.isCurrent()&&!pending.current&&!busy)onClose();},changedBusy=value=>{if(resource.isCurrent()){pending.current=value;setBusy(value);}};
  if(resource.error)return overlayOnly?<Drawer open title="Chi tiết lịch hẹn" onClose={close}><ErrorState message={resource.error} onRetry={resource.reload}/></Drawer>:<Page><Card><ErrorState message={resource.error} onRetry={resource.reload}/><Button variant="secondary" onClick={close}>Quay lại danh sách</Button></Card></Page>;
  if(!resource.ready)return overlayOnly?<Drawer open title="Chi tiết lịch hẹn" onClose={close}><Skeleton rows={5}/></Drawer>:<Page><Skeleton rows={5}/></Page>;
  if(kind==='BRANCH'){if(resource.value.id!==selection.branchId||resource.value.businessId!==businessId)return <Page><ErrorState message="Chi nhánh không thuộc doanh nghiệp đang chọn."/></Page>;return <SalonProfile key={resource.key} initialBranch={resource.value}/>;}
  if(overlayOnly&&kind==='BOOKING')return <BookingDetail key={resource.key} businessId={businessId} branchId={selection.branchId} bookingId={selection.bookingId} onClose={close} onBusyChange={changedBusy} onChanged={onChanged}/>;
  return <Page><PageHeader title={kind==='BOOKING'?'Lịch hẹn từ thông báo':'Yêu cầu thay đổi từ thông báo'}/><Card className="p-4"><Button variant="secondary" disabled={busy} onClick={close}>Quay lại danh sách</Button></Card>{kind==='BOOKING'?<BookingDetail key={resource.key} businessId={businessId} branchId={selection.branchId} bookingId={selection.bookingId} onClose={close} onBusyChange={changedBusy}/>:<ChangeRequestPanel key={resource.key} businessId={businessId} branchId={selection.branchId} bookingId={selection.bookingId} requestId={selection.requestId} onClose={close} onBusyChange={changedBusy}/>}</Page>;
}
export default function NotificationDestination({kind,children}) {
  const [refreshKey,setRefreshKey]=useState(0);
  const location=useLocation(),navigate=useNavigate(),user=useAuthStore(s=>s.user),revision=useAuthStore(s=>s.contextRevision??0),businessId=useAuthStore(s=>s.activeContext().tenantId);let selection;try{selection=notificationSelection(location.search,kind,businessId);}catch(error){return <Page><ErrorState message={error.message}/></Page>;}if(!selection)return kind==='BOOKING'?<>{React.cloneElement(children,{refreshKey})}{null}</>:children;
  const close=()=>navigate('/salon/'+paths[kind]+'?'+new URLSearchParams({businessId,...(kind==='BOOKING'?{branchId:selection.branchId}:{})}),{replace:true});
  const detail=<VerifiedNotificationDestination key={JSON.stringify([user?.id,user?.sessionId,revision,businessId,kind,selection])} kind={kind} businessId={businessId} selection={selection} onClose={close} overlayOnly={kind==='BOOKING'} onChanged={()=>setRefreshKey(value=>value+1)}/>;
  return kind==='BOOKING'?<>{React.cloneElement(children,{refreshKey})}{detail}</>:detail;
}
