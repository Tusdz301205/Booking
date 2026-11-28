import {useEffect,useState} from 'react';
import {useLocation} from 'react-router-dom';
import {notificationsApi} from '../api/apiClient.js';
import {useAuthStore} from '../store/authStore.js';
import {watchUnread} from './unreadPolling.js';
export function useUnreadNotifications(){
  const userId=useAuthStore(s=>s.user?.id),sessionId=useAuthStore(s=>s.user?.sessionId),{pathname}=useLocation(),[snapshot,setSnapshot]=useState({userId:null,sessionId:null,count:0});
  useEffect(()=>{
    if(!userId||!sessionId)return;
    return watchUnread({load:notificationsApi.getUnreadCount,publish:count=>setSnapshot({userId,sessionId,count}),isCurrent:()=>{const user=useAuthStore.getState().user;return user?.id===userId&&user?.sessionId===sessionId;},window,document});
  },[userId,sessionId,pathname]);
  return snapshot.userId===userId&&snapshot.sessionId===sessionId?snapshot.count:0;
}
