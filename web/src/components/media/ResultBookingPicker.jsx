import StableSurface from '../ui/StableSurface';
import React,{useState} from 'react';
import {bookingsApi} from '../../api/apiClient';
import {useBookingResource} from '../../hooks/useBookingResource';
import {bookingReference} from '../../utils/humanReference';
import {calendarClock,calendarDate,calendarRange,hcmDay} from '../appointments/calendarModel';
import {Button,ErrorState,Field,Input,Select,Skeleton} from '../ui';

export default function ResultBookingPicker({businessId,branchId,serviceId,disabled=false,canSelect=()=>true,onSelect}){
  const [query,setQuery]=useState({date:hcmDay(),page:1}),[draft,setDraft]=useState(query.date),[error,setError]=useState('');
  const resource=useBookingResource({businessId,branchId,disabled,resourceKey:JSON.stringify([serviceId,query]),read:async()=>{
    const {from,to}=calendarRange(query.date,'day'),value=await bookingsApi.calendar(branchId,{from,to,page:query.page,limit:20});
    if(!value||!Array.isArray(value.items)||value.page!==query.page||value.limit!==20||!Number.isSafeInteger(value.total)||value.total<value.items.length||value.items.length>20||value.items.some(row=>row.branch?.id!==branchId||row.branch?.business?.id!==businessId||!Array.isArray(row.items)))throw Error('Danh sách lịch hẹn không khớp chi nhánh.');
    return value;
  }}),locked=disabled||!resource.ready,editable=()=>resource.canEdit()&&canSelect();
  const move=page=>{if(!editable()||!Number.isInteger(page)||page<1||page>100000)return;const last=Math.min(100000,Math.max(1,Math.ceil(resource.value.total/20)));if(page<=last||page<query.page)setQuery({...query,page:Math.min(page,last)});};
  const choices=resource.ready?resource.value.items.filter(row=>row.items.some(item=>item.serviceId===serviceId)):[];
  return <StableSurface as="section" className="space-y-3"><Field label="Ngày lịch hẹn"><Input type="date" value={draft} disabled={disabled} onChange={e=>{if(!disabled&&resource.isCurrent()&&canSelect())setDraft(e.target.value);}}/></Field><Button variant="secondary" disabled={disabled} onClick={()=>{if(disabled||!canSelect()||!resource.isCurrent())return;try{calendarDate(draft);setError('');setQuery({date:draft,page:1});if(draft===query.date&&query.page===1)void resource.reload();}catch(e){setError(e.message);}}}>Tìm lịch hẹn theo ngày</Button>{error&&<p role="alert">{error}</p>}
    {!resource.allowed?<p role="alert" className="text-sm">Bạn cần quyền xem lịch hẹn của chi nhánh để chọn khách.</p>:resource.error?<ErrorState message={resource.error} onRetry={resource.reload}/>:!resource.ready?<Skeleton rows={2}/>:<><Field label="Chọn lịch hẹn"><Select value="" disabled={locked} onChange={e=>{if(!editable())return;const row=choices.find(item=>item.id===e.target.value);if(row)onSelect(row);}}><option value="">Chọn khách và lịch hẹn</option>{choices.map(row=><option key={row.id} value={row.id}>{bookingReference(row)} · {calendarClock(row.startAt)} · {row.contact?.name||'Khách hàng'}{row.contact?.phone?' · '+row.contact.phone:''}</option>)}</Select></Field>{!choices.length&&<p className="text-sm text-[var(--bb-muted)]">Trang này chưa có lịch hẹn chứa dịch vụ đang chọn.</p>}<div className="flex flex-wrap items-center gap-2"><Button size="sm" variant="ghost" disabled={locked||query.page<=1} onClick={()=>move(query.page-1)}>Lịch hẹn trước</Button><span className="text-xs">Trang {query.page} · {resource.value.total} lịch hẹn trong ngày</span><Button size="sm" variant="ghost" disabled={locked||query.page>=100000||query.page*20>=resource.value.total} onClick={()=>move(query.page+1)}>Lịch hẹn sau</Button></div></>}
  </StableSurface>;
}
