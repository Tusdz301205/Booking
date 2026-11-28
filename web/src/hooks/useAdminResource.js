import {useEffect,useRef,useState} from 'react';
import toast from 'react-hot-toast';
import {adminAccountsApi,approvalsApi} from '../api/apiClient';
import {useAuthStore} from '../store/authStore';
import {roleAt} from '../utils/authScope';
import {captureSessionGeneration,isSessionGenerationCurrent} from '../utils/sessionGeneration';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function useAdminResource({permission,target=null,resourceKey='',read=value=>value,disabled=false}) {
  const user=useAuthStore(s=>s.user),revision=useAuthStore(s=>s.contextRevision??0),kind=target?.kind,id=target?.id;
  const targetValid=target===null||UUID.test(id??'')&&(permission==='admin.accounts'?kind==='ACCOUNT':permission==='admin.approve'&&['BUSINESS','BRANCH'].includes(kind));
  const permitted=()=>{const s=useAuthStore.getState(),context=s.activeContext();return ['admin.accounts','admin.approve','reports.admin'].includes(permission)&&UUID.test(s.user?.id??'')&&UUID.test(s.user?.sessionId??'')&&s.user?.workspace==='PLATFORM'&&s.user?.sessionType==='admin'&&roleAt(s.user,'PLATFORM_ADMIN')&&context.tenantId==null&&context.branchId==null&&s.can(permission);};
  const allowed=targetValid&&permitted(),key=JSON.stringify([user?.id,user?.sessionId,user?.workspace,revision,permission,kind,id,resourceKey,allowed]),[state,setState]=useState({key:null,loading:true,value:null,error:'',mutationError:'',lastMutation:null}),[busy,setBusy]=useState(false),life=useRef({active:false}),rendered=useRef(key),reader=useRef(read),blocked=useRef(disabled);rendered.current=key;reader.current=read;blocked.current=disabled;
  const current=(owner,lease)=>{const s=useAuthStore.getState();return allowed&&life.current===owner&&owner.active&&owner.key===key&&rendered.current===key&&owner.lease===lease&&isSessionGenerationCurrent(lease)&&s.user?.id===user?.id&&s.user?.sessionId===user?.sessionId&&s.user?.workspace===user?.workspace&&(s.contextRevision??0)===revision&&permitted();};
  const load=async(duringWrite=false)=>{
    const owner=life.current,lease=captureSessionGeneration();if(!current(owner,lease)||owner.busy&&!duringWrite)return;const sequence=++owner.sequence;owner.loading=true;setState(s=>({...s,key,loading:true,error:'',value:s.key===key?s.value:null}));
    try{
      let verified=null;
      if(target){verified=kind==='ACCOUNT'?await adminAccountsApi.getById(id):await approvalsApi.getById(kind,id);if(!current(owner,lease)||sequence!==owner.sequence)return;if(verified?.id!==id||kind==='BRANCH'&&!UUID.test(verified.businessId??''))throw new Error('Hồ sơ trả về không khớp đối tượng đang mở.');}
      const value=await reader.current(verified);if(!current(owner,lease)||sequence!==owner.sequence)return;owner.target=verified;setState({key,loading:false,value,error:'',mutationError:'',lastMutation:owner.lastMutation});
    }catch(error){if(current(owner,lease)&&sequence===owner.sequence)setState(s=>({...s,key,loading:false,error:error.message}));}
    finally{if(sequence===owner.sequence)owner.loading=false;}
  };
  useEffect(()=>{const owner={active:true,key,lease:captureSessionGeneration(),sequence:0,busy:false,loading:false,target:null,lastMutation:null};life.current=owner;setBusy(false);void load();return()=>{owner.active=false;};},[key]);
  const ready=allowed&&state.key===key&&!state.loading&&!state.error,canEdit=()=>Boolean(target&&ready&&!blocked.current&&!life.current.busy&&!life.current.loading&&life.current.target?.id===id&&current(life.current,captureSessionGeneration()));
  const mutate=async(operation,message)=>{
    if(!canEdit())return false;const owner=life.current,lease=captureSessionGeneration();owner.busy=true;owner.lastMutation=null;setBusy(true);setState(s=>({...s,mutationError:'',lastMutation:null}));
    try{const result=await operation(owner.target);if(!current(owner,lease))return false;owner.lastMutation=result;setState(s=>({...s,lastMutation:result}));if(message)toast.success(message);await load(true);return current(owner,lease);}
    catch(error){if(current(owner,lease))setState(s=>({...s,mutationError:error.message}));return false;}
    finally{owner.busy=false;if(current(owner,lease))setBusy(false);}
  };
  return{...state,key,allowed,ready,busy,loading:state.key!==key||state.loading,value:state.key===key?state.value:null,error:state.key===key?state.error:'',mutationError:state.key===key?state.mutationError:'',lastMutation:state.key===key?state.lastMutation:null,isCurrent:()=>current(life.current,captureSessionGeneration()),canEdit,reload:()=>load(),mutate,clearMutationError:()=>{if(canEdit())setState(s=>({...s,mutationError:''}));}};
}
