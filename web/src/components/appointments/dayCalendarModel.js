import {calendarSegments,calendarVisualLanes} from './calendarModel.js';

export const DAY_HOUR_HEIGHT=96;
const INACTIVE=new Set(['CANCELLED','REJECTED','EXPIRED','NO_SHOW']);

export function calendarDisplayHours(day,weekly,holidays){
  const special=holidays?.items?.find(item=>item.date===day);
  const row=special||(weekly?.configured?weekly.days.find(item=>item.dayOfWeek===new Date(day+'T12:00:00Z').getUTCDay()):null);
  if(!row)return null;
  if(row.mode==='CLOSED'||row.isOff)return {closed:true,start:8,end:20};
  const minute=value=>{const [hour,part]=String(value).split(':').map(Number);return hour*60+part;};
  const start=minute(row.openTime),end=minute(row.closeTime);
  return Number.isFinite(start)&&Number.isFinite(end)&&end>start?{start:start/60,end:end/60,closed:false}:null;
}

export function dayCalendarModel(bookings,day){
  const segments=calendarSegments(bookings,day);
  const inactive=bookings.filter(booking=>INACTIVE.has(booking.status)&&segments.some(event=>event.booking.id===booking.id));
  const events=segments.filter(event=>!INACTIVE.has(event.booking.status));
  const byStaff=new Map();
  for(const event of events){
    const id=event.item.staffId||'unassigned';
    if(!byStaff.has(id))byStaff.set(id,{id,name:event.item.staff?.name||(id==='unassigned'?'Chưa phân công':'Chuyên viên đã phân công'),events:[]});
    byStaff.get(id).events.push(event);
  }
  const columns=[...byStaff.values()].sort((a,b)=>a.id==='unassigned'?-1:b.id==='unassigned'?1:a.name.localeCompare(b.name,'vi'));
  for(const column of columns){
    const lanes=calendarVisualLanes(column.events,DAY_HOUR_HEIGHT);
    const groups=[];let group=[],until=-Infinity;
    for(const event of lanes){
      if(group.length&&event.start>=until){groups.push(group);group=[];until=-Infinity;}
      group.push(event);until=Math.max(until,event.end,event.start+26/DAY_HOUR_HEIGHT*3600000);
    }
    if(group.length)groups.push(group);
    column.groups=groups;
    column.bookingCount=new Set(column.events.map(event=>event.booking.id)).size;
  }
  return {events,columns,inactive,bookingCount:new Set(events.map(event=>event.booking.id)).size};
}

export async function loadCalendarBookings(read,query){
  const pageSize=100,seen=new Set(),items=[];
  const changed=()=>{throw Object.assign(new Error('Dữ liệu lịch hẹn đã thay đổi hoặc chưa đầy đủ. Vui lòng tải lại lịch.'),{code:'CALENDAR_CHANGED'});};
  const first=await read({...query,page:1,limit:pageSize});
  if(!first||!Number.isSafeInteger(first.total)||first.total<0)changed();
  const total=first.total,metadata={branchId:first.branchId,from:first.from,to:first.to};
  const append=(result,page)=>{
    if(!result||result.page!==page||result.limit!==pageSize||result.total!==total||!Array.isArray(result.items))changed();
    if(Object.keys(metadata).some(key=>result[key]!==metadata[key]))changed();
    const expected=Math.min(pageSize,Math.max(0,total-(page-1)*pageSize));
    if(result.items.length!==expected)changed();
    for(const item of result.items){
      if(!item||typeof item.id!=='string'||!item.id.length||seen.has(item.id))changed();
      seen.add(item.id);items.push(item);
    }
  };
  append(first,1);
  const pages=Math.ceil(total/pageSize);
  for(let page=2;page<=pages;page+=4){
    const batch=await Promise.all(Array.from({length:Math.min(4,pages-page+1)},(_,index)=>read({...query,page:page+index,limit:pageSize})));
    batch.forEach((result,index)=>append(result,page+index));
  }
  if(items.length!==total)changed();
  return {...first,items,total,limit:Math.max(1,total)};
}
