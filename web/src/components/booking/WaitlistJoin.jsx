import {useEffect,useRef,useState} from 'react';
import {Link} from 'react-router-dom';
import {waitlistApi} from '../../api/waitlistApi';
import {captureSessionGeneration,isSessionGenerationCurrent} from '../../utils/sessionGeneration';
import {useAuthStore} from '../../store/authStore';
import './WaitlistJoin.css';
const minute=value=>/^\d{2}:\d{2}$/.test(value)?Number(value.slice(0,2))*60+Number(value.slice(3)):NaN;
export default function WaitlistJoin({branchId,selections,date,disabled}){
 const user=useAuthStore(s=>s.user),[from,setFrom]=useState('09:00'),[to,setTo]=useState('17:00'),[busy,setBusy]=useState(false),[error,setError]=useState(''),[created,setCreated]=useState(null),attempt=useRef(null),gate=useRef(false),alive=useRef(false);
 const scope=JSON.stringify([user?.id,user?.sessionId,branchId,selections,date,from,to]),latest=useRef(scope);latest.current=scope;
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 const join=async()=>{
  if(gate.current||disabled||!user||user.sessionType!=='customer')return;
  const lease=captureSessionGeneration(),stamp=scope,current=()=>alive.current&&latest.current===stamp&&isSessionGenerationCurrent(lease);
  if(!attempt.current||attempt.current.scope!==scope)attempt.current={scope,key:'waitlist-'+crypto.randomUUID(),body:{branchId,selections,date,fromMinute:minute(from),toMinute:minute(to)}};
  const request=attempt.current;gate.current=true;setBusy(true);setError('');
  try{const value=await waitlistApi.join(request.body,request.key);if(current()){setCreated(value);attempt.current=null;}}
  catch(e){if(current())setError(e.message);}
  finally{gate.current=false;if(alive.current)setBusy(false);}
 };
 const displayDate=/^\d{4}-\d{2}-\d{2}$/.test(date)?date.split('-').reverse().join('/'):date;
 return <details className="bb-waitlist-join bb-waitlist-signup">
  <summary><span className="bb-waitlist-signup__icon" aria-hidden="true">◷</span><span><strong>Chưa có giờ phù hợp?</strong><span className="bb-waitlist-signup__subtitle">Đăng ký chờ để nhận lời mời khi có giờ trống</span></span><span className="bb-waitlist-signup__chevron" aria-hidden="true">⌄</span></summary>
  <div className="bb-waitlist-signup__body">
   <p className="bb-waitlist-signup__intro">Chọn khoảng giờ bạn có thể đến ngày <strong>{displayDate}</strong>. Cơ sở sẽ mời bạn khi có giờ phù hợp.</p>
   {created?<p role="status" className="bb-waitlist-signup__success">Đã đăng ký chờ. <Link to={'/customer/waitlist?entryId='+created.id}>Theo dõi yêu cầu →</Link></p>:<>
    <fieldset disabled={disabled||busy}><legend className="bb-waitlist-signup__legend">Khoảng giờ có thể đến</legend><label>Từ giờ<input type="time" value={from} onChange={e=>setFrom(e.target.value)}/></label><label>Đến giờ<input type="time" value={to} onChange={e=>setTo(e.target.value)}/></label><button type="button" className="bb-home-button bb-home-button--primary" disabled={!user||minute(from)>=minute(to)||!Number.isFinite(minute(from)+minute(to))} onClick={join}>{busy?'Đang đăng ký…':'Đăng ký chờ'}</button></fieldset>
    {!user&&<Link to="/login">Đăng nhập để đăng ký chờ</Link>}{error&&<p role="alert" className="bb-waitlist-signup__error">{error}</p>}
   </>}
   <footer><span>Chưa tạo lịch hẹn hoặc giữ tiền cọc.</span><Link to="/customer/waitlist">Danh sách chờ của tôi →</Link></footer>
  </div>
 </details>;
}
