import React from 'react';
import {Link} from 'react-router-dom';
import {CalendarDays, Check, Repeat2} from 'lucide-react';
import '../../styles/booking-mode.css';

export default function BookingModePicker({serviceId,comboId,recurring,locked}) {
  const selection={[serviceId?'serviceId':'comboId']:serviceId||comboId};
  return <section className="bb-booking-mode"><header><h2>Bạn muốn đặt lịch như thế nào?</h2><p>Chọn một lần hẹn hoặc lên lịch chăm sóc đều đặn.</p></header><nav aria-label="Loại lịch hẹn" className="bb-booking-mode__choices">{[
    {repeat:false,title:'Đặt một lần',description:'Chọn ngày và giờ cho một lần hẹn.',Icon:CalendarDays},
    {repeat:true,title:'Đặt lịch định kỳ',description:'Lặp lại hằng tuần, hai tuần một lần hoặc hằng tháng.',Icon:Repeat2},
  ].map(({repeat,title,description,Icon})=><Link key={title} to={'/customer/book?'+new URLSearchParams({...selection,...(repeat?{repeat:'1'}:{})})} className={'bb-booking-mode__choice'+(recurring===repeat?' is-selected':'')} aria-current={recurring===repeat?'page':undefined} aria-disabled={locked} onClick={event=>{if(locked)event.preventDefault();}}><span className="bb-booking-mode__icon" aria-hidden="true"><Icon size={22} strokeWidth={1.7}/></span><span className="bb-booking-mode__copy"><strong>{title}</strong><small>{description}</small></span><span className="bb-booking-mode__check" aria-hidden="true">{recurring===repeat&&<Check size={13}/>}</span></Link>)}</nav><p className="bb-booking-mode__note">{recurring?'Chọn chu kỳ, ngày bắt đầu và số lần hẹn bên dưới. Bạn sẽ được xem trước từng lần hẹn trước khi xác nhận.':'Muốn đặt nhiều lần hẹn theo chu kỳ? Chọn “Đặt lịch định kỳ” ở phía trên.'}</p></section>;
}
