// Keep the existing 60s/focus/mutation refresh pattern, coalescing overlap and
// checking the owning server session before every request and publication.
export function watchUnread({load,publish,isCurrent,window:win,document:doc}){
  let stopped=false,running=false,queued=false;
  const refresh=async()=>{
    if(stopped||!isCurrent())return;
    if(running){queued=true;return;}
    running=true;
    try{const result=await load(),count=Number(result?.unreadCount??0);if(!stopped&&isCurrent())publish(Number.isSafeInteger(count)&&count>=0?count:0);}
    catch{/* Keep only the current session's last known count on transient errors. */}
    finally{running=false;if(queued){queued=false;if(!stopped&&isCurrent())void refresh();}}
  };
  const focus=()=>{if(!doc.hidden)void refresh();};
  void refresh();const timer=win.setInterval(refresh,60000);
  win.addEventListener('beautybook:notifications-changed',refresh);win.addEventListener('focus',focus);doc.addEventListener('visibilitychange',focus);
  return()=>{stopped=true;win.clearInterval(timer);win.removeEventListener('beautybook:notifications-changed',refresh);win.removeEventListener('focus',focus);doc.removeEventListener('visibilitychange',focus);};
}
