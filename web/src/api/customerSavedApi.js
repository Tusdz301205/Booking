import {api} from './apiClient.js';
import {useAuthStore} from '../store/authStore.js';
import {captureSessionGeneration,assertSessionGeneration} from '../utils/sessionGeneration.js';
import {publicTarget,publicPage,publicPageEnvelope,publicPrice} from '../utils/publicCatalog.js';

function owner(){
  const state=useAuthStore.getState();
  if(!state.isAuthenticated()||state.user?.sessionType!=='customer'||!state.can('customer.saved'))throw Object.assign(new Error('Vui lòng dùng tài khoản khách hàng để lưu dịch vụ.'),{status:403});
  return state.user;
}
function captureOwner(){
  const user=owner();return Object.freeze({lease:captureSessionGeneration(),userId:user.id,sessionId:user.sessionId});
}
function assertOwner(context){
  assertSessionGeneration(context.lease);
  const user=owner();if(user.id!==context.userId||user.sessionId!==context.sessionId)throw Object.assign(new Error('Phiên đăng nhập đã thay đổi.'),{code:'STALE_SESSION'});
}
export function isSavedEventCurrent(event,expected){
  if(!event||!expected||event.lease!==expected.lease||event.userId!==expected.userId||event.sessionId!==expected.sessionId)return false;
  try{assertOwner(event);return true;}catch{return false;}
}
async function owned(run){
  const context=captureOwner(),check=()=>assertOwner(context);
  const value=await run(check,context);check();return value;
}
function receipt(value,id){
  if(value?.serviceId!==id||typeof value.saved!=='boolean')throw new Error('Chưa xác minh được trạng thái đã lưu. Vui lòng tải lại.');
  return value;
}
const listeners=new Set(),operations=new Map();
function scope(id){const user=owner();return JSON.stringify([captureSessionGeneration(),user.id,user.sessionId,id]);}
function operation(id){const key=scope(id);let entry=operations.get(key);if(!entry){if(operations.size>1000)operations.clear();entry={version:0,pending:null};operations.set(key,entry);}return entry;}
function publish(value,context){
  const event=Object.freeze({...value,...context});
  assertOwner(context);
  for(const listener of listeners){assertOwner(context);listener(event);}
}
export const customerSavedApi=Object.freeze({
  subscribe(listener){
    const context=captureOwner(),guarded=event=>{if(isSavedEventCurrent(event,context))listener(event);};
    listeners.add(guarded);return()=>listeners.delete(guarded);
  },
  status(serviceId){const id=publicTarget(serviceId).toLowerCase();return owned(async(check)=>{
    const entry=operation(id);if(entry.pending)await entry.pending.catch(()=>{});check();const version=entry.version;
    const value=await api.get('/saved-services/status?'+new URLSearchParams({serviceIds:id}));check();
    if(!Array.isArray(value?.items)||value.items.length!==1||value.items[0]?.serviceId!==id||![true,false,null].includes(value.items[0]?.saved))throw new Error('Không đọc được trạng thái dịch vụ đã lưu.');
    if(version!==entry.version)return customerSavedApi.status(id);return value.items[0];
  });},
  set(serviceId,saved){const id=publicTarget(serviceId).toLowerCase();if(typeof saved!=='boolean')throw new Error('Thao tác lưu không hợp lệ.');
    return owned(async(check,context)=>{
      const entry=operation(id);
      if(entry.pending){if(entry.desired===saved)return entry.pending;throw new Error('Đang cập nhật dịch vụ. Vui lòng thử lại.');}
      entry.version++;entry.desired=saved;
      entry.pending=owned(async(check)=>{
        let value;
        try{
          value=receipt(await (saved?api.post('/saved-services',{serviceId:id}):api.delete('/saved-services/'+id)),id);
          if(value.saved!==saved)throw new Error('Trạng thái dịch vụ đã lưu chưa khớp. Vui lòng tải lại.');
        }catch(error){
          check();
          if(error.code==='STALE_SESSION'||(error.status&&error.status<500))throw error;
          // A lost acknowledgement may have committed. Read the server before
          // presenting success or allowing another toggle to guess its state.
          const result=await api.get('/saved-services/status?'+new URLSearchParams({serviceIds:id}));
          if(!Array.isArray(result?.items)||result.items.length!==1)throw error;
          value=receipt(result.items[0],id);
          if(value.saved!==saved)throw error;
        }
        return value;
      });
      try{const value=await entry.pending;check();publish(value,context);return value;}
      finally{entry.pending=null;entry.version++;}
    });
  },
  list({page=1,limit=10}={}){const query=publicPage(page,limit);return owned(async()=>{
    const value=publicPageEnvelope(await api.get('/saved-services?'+new URLSearchParams(query)),query);
    value.items.forEach(row=>{publicTarget(row.serviceId);if(row.service?.id!==row.serviceId||typeof row.service.name!=='string'||!row.service.name.trim()||!Number.isInteger(row.service.durationMinutes)||row.service.durationMinutes<1)throw new Error('Thông tin dịch vụ đã lưu chưa hợp lệ.');publicPrice(row.service.price);});return value;
  });},
});
