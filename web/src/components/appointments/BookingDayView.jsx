import React,{useEffect,useRef,useState} from 'react';
import {CalendarDays,Clock3,UserRound,Layers,ChevronRight} from 'lucide-react';
import {Button,Dialog} from '../ui';
import {BOOKING_LABELS,calendarClock,calendarDayLabel,hcmDay} from './calendarModel';
import {dayCalendarModel,DAY_HOUR_HEIGHT as HOUR_HEIGHT} from './dayCalendarModel';

const TOP=24,COLUMN_WIDTH=304,TIME_WIDTH=64;
const hourLabel=hour=>`${String(hour).padStart(2,'0')}:00`;
export function dayViewHours(events,fullDay=false,openingHours=null){
  if(fullDay)return {start:0,end:24};
  return {start:Math.min(Math.floor(openingHours?.start??8),...events.map(event=>Math.floor(event.startMinute/60))),end:Math.max(Math.ceil(openingHours?.end??20),...events.map(event=>Math.ceil(event.endMinute/60)))};
}
const customer=event=>event.booking.contact?.name||'Khách hàng';
const service=event=>event.item.serviceNameSnapshot+(event.item.variantNameSnapshot?` · ${event.item.variantNameSnapshot}`:'');
const eventLabel=event=>`${calendarClock(event.start)} – ${calendarClock(event.end)}, ${customer(event)}, ${service(event)}, ${event.item.staff?.name||'Chưa phân công'}, ${BOOKING_LABELS[event.booking.status]||event.booking.status}${event.booking.overrun?', Quá giờ dự kiến':''}`;

export default function BookingDayView({bookings,day,openingHours=null,disabled=false,filtered=false,onOpen}){
  const [fullDay,setFullDay]=useState(false),[selectedGroup,setSelectedGroup]=useState(null),[now,setNow]=useState(()=>Date.now());
  const head=useRef(null),body=useRef(null);
  const {events,columns,inactive,bookingCount}=dayCalendarModel(bookings,day),range=dayViewHours(events,fullDay,openingHours);
  const hours=Array.from({length:(range.end-range.start)*2+1},(_,index)=>range.start+index/2),height=TOP+(range.end-range.start)*HOUR_HEIGHT+32;
  const gridTemplateColumns=`${TIME_WIDTH}px repeat(${columns.length},${COLUMN_WIDTH}px)`,width=TIME_WIDTH+columns.length*COLUMN_WIDTH;
  const currentMinute=(now-+new Date(day+'T00:00:00+07:00'))/60000;
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),60000);return()=>clearInterval(timer);},[]);
  useEffect(()=>{setSelectedGroup(null);},[day,disabled]);
  const sync=(source,target)=>{if(target.current&&target.current.scrollLeft!==source.currentTarget.scrollLeft)target.current.scrollLeft=source.currentTarget.scrollLeft;};
  const open=id=>{if(!disabled){setSelectedGroup(null);onOpen(id);}};
  if(!events.length&&!inactive.length)return <section className="bb-day-empty" role="status" aria-label="Lịch trong ngày"><span className="bb-day-empty__icon" aria-hidden="true"><CalendarDays size={26}/></span><p className="bb-day-empty__date">{calendarDayLabel(day)}</p><h2>{filtered?'Không có lịch hẹn phù hợp':'Chưa có lịch hẹn trong ngày'}</h2><p>{filtered?'Thử thay đổi trạng thái hoặc chuyên viên để xem thêm lịch hẹn.':'Bạn có thể chọn ngày khác ở phía trên để xem lịch hẹn.'}</p></section>;
  return <section className="bb-day-view" aria-label={`Lịch ngày ${calendarDayLabel(day)}`}>
    <header className="bb-day-view__heading"><div><h2>Lịch theo chuyên viên <span className="bb-day-count">{bookingCount} lịch hẹn</span></h2><p>{openingHours?.closed?'Ngày nghỉ của chi nhánh · Các lịch đã đặt vẫn được hiển thị.':'Mỗi cột là một chuyên viên · Mốc giờ mỗi 30 phút · Bấm vào lịch để xem chi tiết.'}</p></div><div className="bb-day-view__controls"><span><Clock3 size={14} aria-hidden="true"/>{hourLabel(range.start)} – {hourLabel(range.end)}</span><Button size="sm" variant="ghost" disabled={disabled} aria-pressed={fullDay} onClick={()=>setFullDay(value=>!value)}>{fullDay?'Thu gọn giờ':'Hiện 24 giờ'}</Button></div></header>
    {events.length>0&&<div className="bb-day-legend" aria-label="Màu trạng thái lịch hẹn">{[...new Set(events.map(event=>event.booking.status))].map(status=><span key={status} data-status={status}><i aria-hidden="true"/>{BOOKING_LABELS[status]||status}</span>)}</div>}
    {columns.length>0?<>
      <div className="bb-day-calendar-header"><div ref={head} className="bb-day-header-scroll" role="region" tabIndex={0} aria-label="Chuyển ngang giữa các chuyên viên" onScroll={event=>sync(event,body)}><div className="bb-day-view__staff" style={{gridTemplateColumns,width}}><div className="bb-day-view__corner">Giờ</div>{columns.map(column=><div key={column.id} className="bb-day-view__staff-name"><span aria-hidden="true"><UserRound size={17}/></span><div><strong>{column.name}</strong><small>{column.bookingCount} lịch hẹn</small></div></div>)}</div></div></div>
      <div ref={body} onScroll={event=>sync(event,head)} className="bb-day-view__viewport" role="region" tabIndex={0} aria-label="Lưới thời gian lịch một ngày">
        <div className="bb-day-view__body" style={{gridTemplateColumns,width}}>
          <div className="bb-day-view__hours" style={{height}}>{hours.map(hour=><span key={hour} data-half={hour%1!==0} style={{top:TOP+(hour-range.start)*HOUR_HEIGHT}}>{hourLabel(Math.floor(hour)).replace(':00',hour%1?':30':':00')}</span>)}</div>
          {columns.map(column=><div key={column.id} className="bb-day-view__column" style={{height}}>
            {hours.map(hour=><span key={hour} className={hour%1?'bb-day-view__half-hour':'bb-day-view__rule'} style={{top:TOP+(hour-range.start)*HOUR_HEIGHT}}/>)}
            {column.groups.flatMap(group=>{
              if(Math.max(...group.map(event=>event.laneCount))>2){
                const start=Math.min(...group.map(event=>event.startMinute)),end=Math.max(...group.map(event=>event.endMinute));
                return <button key={'group:'+group[0].id} type="button" disabled={disabled} className="bb-day-cluster" data-compact={end-start<=20||undefined} style={{top:TOP+(start/60-range.start)*HOUR_HEIGHT+2,height:Math.max(26,(end-start)/60*HOUR_HEIGHT-4)}} aria-label={`Xem ${group.length} lượt dịch vụ trùng khung giờ của ${column.name}`} onClick={()=>setSelectedGroup({name:column.name,events:group})}><Layers size={16}/><span><strong>{group.length} lượt dịch vụ cùng khung giờ</strong><small>{calendarClock(Math.min(...group.map(event=>event.start)))} – {calendarClock(Math.max(...group.map(event=>event.end)))} · Bấm xem đầy đủ</small></span><ChevronRight size={16}/></button>;
              }
              return group.map(event=>{
                const minutes=event.endMinute-event.startMinute,compact=minutes<=30,medium=minutes<=40;
                return <button key={event.id} type="button" className="bb-day-event" data-status={event.booking.status} data-compact={compact||undefined} data-medium={!compact&&medium||undefined} disabled={disabled} aria-label={eventLabel(event)} title={eventLabel(event)} onClick={()=>open(event.booking.id)} style={{top:TOP+(event.startMinute/60-range.start)*HOUR_HEIGHT+2,height:Math.max(26,minutes/60*HOUR_HEIGHT-4),left:`calc(${event.lane*100/event.laneCount}% + 5px)`,width:`calc(${100/event.laneCount}% - 10px)`}}>
                  {compact?<span className="bb-day-event__short">{calendarClock(event.start)} · {customer(event)}</span>:<><span className="bb-day-event__time">{calendarClock(event.start)} – {calendarClock(event.end)}<i aria-hidden="true"/></span><strong>{customer(event)}</strong>{!medium&&<span className="bb-day-event__service">{service(event)}</span>}{minutes>=60&&<span className="bb-day-event__status">{BOOKING_LABELS[event.booking.status]}{event.booking.overrun?' · Quá giờ':''}</span>}</>}
                </button>;
              });
            })}
            {day===hcmDay(now)&&currentMinute>=range.start*60&&currentMinute<=range.end*60&&<div className="bb-day-now" style={{top:TOP+(currentMinute/60-range.start)*HOUR_HEIGHT}} aria-label={`Giờ hiện tại ${calendarClock(now)}`}><span>{calendarClock(now)}</span></div>}
          </div>)}
        </div>
      </div>
      <p className="bb-day-scroll-note">{columns.length>1?'Cuộn ngang để xem các chuyên viên. ':''}Lịch trùng giờ được đặt cạnh nhau; nhóm đông có nút mở xem đầy đủ.</p>
    </>:<p className="bb-day-inactive-empty">Không có lịch cần phục vụ trong bộ lọc này. Các lịch không còn giữ khung giờ nằm bên dưới.</p>}
    {inactive.length>0&&<details className="bb-day-inactive" open={!events.length||undefined}><summary>Lịch đã hủy / không còn giữ khung giờ <span>{inactive.length}</span></summary><div>{inactive.map(booking=><button type="button" key={booking.id} disabled={disabled} onClick={()=>open(booking.id)}><span><strong>{booking.contact?.name||'Khách hàng'}</strong><small>{calendarClock(booking.startAt||booking.items[0]?.startAt)} · {booking.items[0]?.serviceNameSnapshot}</small></span><span>{BOOKING_LABELS[booking.status]}</span><ChevronRight size={16}/></button>)}</div></details>}
    <Dialog open={Boolean(selectedGroup)} title={`Lịch trùng khung giờ · ${selectedGroup?.name||''}`} description="Chọn một lượt dịch vụ để mở chi tiết lịch hẹn." onClose={()=>setSelectedGroup(null)}><div className="bb-day-group-list">{selectedGroup?.events.map(event=><button type="button" key={event.id} disabled={disabled} data-status={event.booking.status} onClick={()=>open(event.booking.id)}><span><small>{calendarClock(event.start)} – {calendarClock(event.end)}</small><strong>{customer(event)}</strong><span>{service(event)}</span><small>{BOOKING_LABELS[event.booking.status]}</small></span><ChevronRight size={18}/></button>)}</div></Dialog>
  </section>;
}
