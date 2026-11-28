import {useEffect,useLayoutEffect,useId,useRef,useState} from 'react';
import {Bell,ArrowLeft,ArrowRight,CheckCheck,RefreshCw,X} from 'lucide-react';
import {Link,useLocation,useNavigate} from 'react-router-dom';
import {useAuthStore} from '../../store/authStore';
import {useNotificationInbox} from '../../hooks/useNotificationInbox';
import {resolveNotificationTarget} from '../../utils/notificationTarget';
import '../../styles/notification-menu.css';

export default function NotificationMenu(props){
 const identity=useAuthStore(s=>[s.user?.id,s.user?.sessionId,s.user?.workspace,s.contextRevision??0].join(':'));
 return <NotificationMenuSession key={identity} {...props}/>;
}
function NotificationMenuSession({href,unread=0}){
 const [open,setOpen]=useState(false),root=useRef(null),trigger=useRef(null),id=useId(),location=useLocation();
 const close=(restore=false)=>{setOpen(false);if(restore)trigger.current?.focus({preventScroll:true});};
 useLayoutEffect(()=>{setOpen(false);},[location.key]);
 useEffect(()=>{if(open)void import('./NotificationCenter').catch(()=>{});},[open]);
 useEffect(()=>{
  if(!open)return;
  const outside=e=>{if(!root.current?.contains(e.target))close();};
  const keyboard=e=>{if(e.key==='Escape'){e.preventDefault();close(true);}};
  document.addEventListener('pointerdown',outside);document.addEventListener('keydown',keyboard);
  return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',keyboard);};
 },[open]);
 return <div className="bb-notice-menu" ref={root} onBlur={e=>{if(e.relatedTarget&&!e.currentTarget.contains(e.relatedTarget))close();}}>
  <button ref={trigger} type="button" className="bb-notice-menu__trigger" aria-label={unread?`Thông báo: ${unread} chưa đọc`:'Mở thông báo'} aria-haspopup="dialog" aria-expanded={open} aria-controls={open?id:undefined} onClick={()=>setOpen(v=>!v)}><Bell size={19} aria-hidden="true"/>{unread>0&&<span className="bb-notice-menu__count" aria-hidden="true">{unread>99?'99+':unread}</span>}</button>
  {open&&<section id={id} role="dialog" aria-label="Thông báo gần đây" className="bb-notice-menu__panel"><header><div><span>CẬP NHẬT CỦA BẠN</span><h2>Thông báo</h2></div><button type="button" aria-label="Đóng thông báo" onClick={()=>close(true)}><X size={18}/></button></header><QuickInbox href={href} close={()=>close()}/></section>}
 </div>;
}
function QuickInbox({href,close}){
 const [selection,setSelection]=useState(null),[opening,setOpening]=useState(false),[error,setError]=useState(''),pending=useRef(null),navigate=useNavigate();
 const resource=useNotificationInbox({disabled:opening}),selected=selection?.key===resource.key?selection.item:null;
 const current=useRef(true);useEffect(()=>{current.current=true;return()=>{current.current=false;};},[]);
 const locked=opening||resource.busy||!resource.ready;
 const choose=item=>{if(!resource.canEdit())return;setError('');setSelection({key:resource.key,item});if(!item.readAt)void resource.markRead(item.id);};
 const related=async()=>{
  if(!selected||pending.current||!resource.canEdit())return;
  const token={};pending.current=token;setOpening(true);setError('');
  try{const target=await resolveNotificationTarget(selected,{isCurrent:()=>current.current&&resource.isCurrent()&&pending.current===token});if(current.current&&resource.isCurrent()&&pending.current===token)navigate(target.href);}
  catch(e){if(current.current&&resource.isCurrent())setError(e.message);}
  finally{if(pending.current===token)pending.current=null;if(current.current)setOpening(false);}
 };
 return <><div className="bb-notice-menu__toolbar">{selected?<button type="button" disabled={opening} onClick={()=>{setSelection(null);setError('');}}><ArrowLeft size={15}/>Danh sách</button>:<><span>{resource.value?.unreadCount??0} chưa đọc</span><button type="button" disabled={locked||!resource.value?.unreadCount} onClick={()=>void resource.markAllRead()}><CheckCheck size={15}/>Đọc tất cả</button><button type="button" aria-label="Tải lại thông báo" disabled={locked} onClick={resource.reload}><RefreshCw size={15}/></button></>}</div>
  <div className="bb-notice-menu__body" aria-busy={resource.loading}>
   {selected?<article className="bb-notice-menu__detail"><time>{formatTime(selected.createdAt)}</time><h3>{selected.title}</h3><p>{selected.body}</p>{selected.target&&<button className="bb-notice-menu__related" type="button" disabled={locked} onClick={related}>{opening?'Đang mở…':'Mở nội dung liên quan'}<ArrowRight size={16}/></button>}</article>
    :resource.error?<div className="bb-notice-menu__empty" role="alert"><p>{resource.error}</p><button type="button" onClick={resource.reload}>Thử lại</button></div>
    :resource.loading&&!resource.value?<p className="bb-notice-menu__empty" role="status">Đang tải thông báo…</p>
    :!resource.value?.items.length?<div className="bb-notice-menu__empty"><Bell size={28}/><p>{resource.allowed?'Bạn chưa có thông báo.':'Bạn không có quyền xem thông báo.'}</p></div>
    :resource.value.items.slice(0,8).map(item=><button type="button" className={'bb-notice-menu__item'+(!item.readAt?' is-unread':'')} key={item.id} disabled={locked} onClick={()=>choose(item)}><span className="bb-notice-menu__item-icon"><Bell size={17}/></span><span><strong>{item.title}</strong><span className="bb-notice-menu__summary">{item.body}</span><time>{formatTime(item.createdAt)}</time></span>{!item.readAt&&<i aria-label="Chưa đọc"/>}</button>)}
   {(error||resource.mutationError)&&<p className="bb-notice-menu__error" role="alert">{error||resource.mutationError}</p>}
  </div><footer><Link to={href} onClick={close}>Xem tất cả thông báo<ArrowRight size={16}/></Link></footer></>;
}
const formatTime=value=>new Date(value).toLocaleString('vi-VN',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Ho_Chi_Minh'});
