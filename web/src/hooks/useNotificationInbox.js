import {useEffect, useRef, useState} from 'react';
import {notificationsApi} from '../api/apiClient';
import {useAuthStore} from '../store/authStore';
import {captureSessionGeneration, isSessionGenerationCurrent} from '../utils/sessionGeneration';

export function useNotificationInbox({page=1,state='all',disabled=false}={}) {
  const user=useAuthStore(s=>s.user),permitted=()=>{const s=useAuthStore.getState();return Boolean(s.user?.id&&s.user?.sessionId)&&['CUSTOMER','SALON','PLATFORM'].includes(s.user.workspace)&&s.can('notification.self');},allowed=permitted()&&Number.isInteger(page)&&page>=1&&page<=100000&&['all','unread','read'].includes(state),key=JSON.stringify([user?.id,user?.sessionId,user?.workspace,page,state,allowed]),[snapshot,setSnapshot]=useState({key:null,loading:true,value:null,error:'',mutationError:'',lastMutation:null}),[busy,setBusy]=useState(false),life=useRef({active:false}),rendered=useRef(key),blocked=useRef(disabled);rendered.current=key;blocked.current=disabled;
  const current=(owner,lease)=>{const s=useAuthStore.getState();return life.current===owner&&owner.active&&owner.key===key&&rendered.current===key&&owner.lease===lease&&isSessionGenerationCurrent(lease)&&s.user?.id===user?.id&&s.user?.sessionId===user?.sessionId&&s.user?.workspace===user?.workspace&&permitted();};
  const load=async(duringWrite=false)=>{
    const owner=life.current,lease=captureSessionGeneration();if(!allowed||!current(owner,lease)||owner.busy&&!duringWrite)return;const sequence=++owner.sequence;owner.loading=true;setSnapshot(s=>({...s,key,loading:true,error:'',value:s.key===key?s.value:null}));
    try{const value=await notificationsApi.list(page,20,state);if(current(owner,lease)&&sequence===owner.sequence)setSnapshot({key,loading:false,value,error:'',mutationError:'',lastMutation:owner.lastMutation});}
    catch(error){if(current(owner,lease)&&sequence===owner.sequence)setSnapshot(s=>({...s,key,loading:false,error:error.message}));}
    finally{if(sequence===owner.sequence)owner.loading=false;}
  };
  useEffect(()=>{const owner={active:true,key,lease:captureSessionGeneration(),sequence:0,loading:false,busy:false,lastMutation:null};life.current=owner;setBusy(false);void load();return()=>{owner.active=false;};},[key]);
  const ready=allowed&&snapshot.key===key&&!snapshot.loading&&!snapshot.error,canEdit=()=>ready&&!blocked.current&&!life.current.busy&&!life.current.loading&&current(life.current,captureSessionGeneration());
  const mark=async id=>{
    if(!canEdit()||id!==undefined&&!/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(id))return false;
    const owner=life.current,lease=captureSessionGeneration();owner.busy=true;owner.lastMutation=null;setBusy(true);setSnapshot(s=>({...s,mutationError:'',lastMutation:null}));
    try{const result=await(id===undefined?notificationsApi.markAllRead():notificationsApi.markRead(id));if(!current(owner,lease))return false;owner.lastMutation=result;setSnapshot(s=>({...s,lastMutation:result}));await load(true);return current(owner,lease);}
    catch(error){if(current(owner,lease))setSnapshot(s=>({...s,mutationError:error.message}));return false;}
    finally{owner.busy=false;if(current(owner,lease))setBusy(false);}
  };
  return{...snapshot,key,allowed,ready,busy,loading:snapshot.key!==key||snapshot.loading,value:snapshot.key===key?snapshot.value:null,error:snapshot.key===key?snapshot.error:'',mutationError:snapshot.key===key?snapshot.mutationError:'',lastMutation:snapshot.key===key?snapshot.lastMutation:null,canEdit,isCurrent:()=>current(life.current,captureSessionGeneration()),reload:()=>load(),markRead:id=>typeof id==='string'?mark(id):Promise.resolve(false),markAllRead:()=>mark()};
}
