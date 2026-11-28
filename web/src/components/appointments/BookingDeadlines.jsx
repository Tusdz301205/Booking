import {useEffect,useState} from 'react';
import {CalendarClock,ShieldCheck} from 'lucide-react';
const format=value=>new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit',day:'2-digit',month:'2-digit',year:'numeric'}).format(new Date(value));
export default function BookingDeadlines({booking}){
 const [elapsed,setElapsed]=useState(0);
 useEffect(()=>{const start=Date.now();setElapsed(0);const timer=setInterval(()=>setElapsed(Date.now()-start),30000);return()=>clearInterval(timer);},[booking.serverNow,booking.startAt]);
 if(!['PENDING','CONFIRMED'].includes(booking.status))return null;
 const now=Date.parse(booking.serverNow)+elapsed;
 return <section className="bb-booking-deadlines" aria-label="Thời hạn hủy và đổi lịch"><header><CalendarClock size={21} aria-hidden="true"/><h2>Hạn hủy & đổi lịch</h2><span>Giờ TP. Hồ Chí Minh</span></header><div className="bb-booking-deadlines__rows">{[
  ['cancel','Hủy đúng hạn',booking.cancellationHours,booking.cancellationDeadlineAt,'Hủy đúng hạn sẽ hoàn cọc về ví.','Đã quá hạn tự hủy. Gửi đề nghị để cơ sở xem xét; việc hoàn cọc theo chính sách.'],
  ['reschedule','Gửi yêu cầu đổi lịch',booking.rescheduleHours,booking.rescheduleDeadlineAt,'Yêu cầu cần được cơ sở duyệt.','Đã quá hạn đổi thông thường. Bạn có thể xin đổi muộn để chủ cơ sở xem xét.']
 ].map(([key,title,hours,deadline,copy,lateCopy])=>{const valid=Number.isFinite(Date.parse(deadline))&&Number.isFinite(now),late=valid&&now>Date.parse(deadline);return <div key={key} className="bb-booking-deadlines__row" data-late={late||undefined}><div><h3>{title}</h3><p>{valid?`Trước giờ hẹn ít nhất ${hours} giờ.`:'Chính sách sẽ được kiểm tra khi gửi yêu cầu.'}</p></div><div><strong>{valid?format(deadline):'Chưa tải được thời hạn'}</strong><p>{late?lateCopy:valid?copy:'Hãy tải lại chi tiết lịch hẹn để xem thời hạn.'}</p></div>{late&&<span className="bb-booking-deadlines__expired">Đã quá hạn</span>}</div>;})}</div><p className="bb-booking-deadlines__note"><ShieldCheck size={16} aria-hidden="true"/>Lịch và cọc được giữ nguyên trong lúc chờ duyệt đổi lịch. Khi được duyệt, cọc chuyển sang lịch mới.</p></section>;
}
