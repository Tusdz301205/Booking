import {withRequestDeadline} from '../utils/requestDeadline.js';
import { useAuthStore } from '../store/authStore.js';
import { sanitizeApiErrorMessage } from '../utils/requestError.js';
import { sessionState } from '../utils/authScope.js';
import { assertSessionGeneration, captureSessionGeneration, isSessionGenerationCurrent, sameSessionIdentity } from '../utils/sessionGeneration.js';

const API_BASE=import.meta.env?.VITE_API_BASE||'/api/v1';
let refreshEntry=null,cookieQueue=Promise.resolve(),observedCookieSession=null,credentialUncertain=false;
const observeCredential=body=>{if(typeof body?.accessToken==='string'&&typeof body.sessionId==='string'){observedCookieSession={accessToken:body.accessToken,user:{sessionId:body.sessionId}};credentialUncertain=false;}};
// Serialize every Set-Cookie response, including logout/login, across tabs when
// Web Locks are available. Generation checks also fence queued obsolete work.
function cookieMutation(run,lease,finishLogout=false){
  const next=cookieQueue.catch(()=>{}).then(()=>{
    if(!finishLogout)assertSessionGeneration(lease);
    return typeof navigator!=='undefined'&&navigator.locks?.request
      ?navigator.locks.request('beautybook-auth-cookie',()=>{if(!finishLogout)assertSessionGeneration(lease);return run();}):run();
  });
  cookieQueue=next.then(()=>{},()=>{});return next;
}
async function send(endpoint,options,lease,finishLogout=false,onResponse){
  if(!finishLogout)assertSessionGeneration(lease);
  const {responseType,signal,timeoutMs,...fetchOptions}=options;
  return withRequestDeadline(async deadlineSignal=>{
  const response=await fetch(API_BASE+endpoint,{...fetchOptions,credentials:'include',signal:deadlineSignal});
  let body=null;if(response.ok&&responseType==='blob')body=await response.blob();else try{body=await response.json();}catch{/* Empty responses still carry their HTTP status. */}
  // Keep credential identity private even for an obsolete response: a queued
  // logout must still revoke a just-created cookie before releasing the lock.
  if(deadlineSignal.aborted)throw deadlineSignal.reason;
  onResponse?.(body,response.ok);assertSessionGeneration(lease);
  if(!response.ok){const message=Array.isArray(body?.message)?body.message.filter(x=>typeof x==='string').join('; '):body?.message,error=new Error(sanitizeApiErrorMessage(response.status,message));error.status=response.status;error.requestId=body?.requestId;if(typeof body?.code==='string'&&/^[A-Z0-9_]{1,80}$/.test(body.code))error.code=body.code;throw error;}
  return body;
  },{signal,timeoutMs});
}
const json=(body,headers={})=>({method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
async function credentialRequest(endpoint,body,lease,expectedSessionId){
  const priorUncertainty=credentialUncertain;
  credentialUncertain=true;
  return send(endpoint,json(body),lease,false,(result,ok)=>{
    // This observer runs even for stale responses. Filter ownership here,
    // before retaining credentials that a later queued logout could consume.
    if(ok&&expectedSessionId&&result?.sessionId!==expectedSessionId){
      if(observedCookieSession?.user.sessionId!==expectedSessionId)observedCookieSession=null;
      credentialUncertain=priorUncertainty;return;
    }
    // A rejected new attempt says nothing about an earlier response that was
    // lost. Only a known issued credential can resolve that prior uncertainty.
    if(ok)observeCredential(result);else credentialUncertain=priorUncertainty;
  });
}
async function withContext(tokens,workspace,lease){
  if(typeof tokens?.accessToken!=='string'||!tokens.sessionId)throw new Error('Phiên đăng nhập không hợp lệ.');
  const query=workspace?'?'+new URLSearchParams({workspace}):'';
  const context=await send('/auth/context'+query,{headers:{Authorization:'Bearer '+tokens.accessToken}},lease);
  if(context?.sessionId!==tokens.sessionId)throw new Error('Phiên đăng nhập đã thay đổi.');
  const result={...context,accessToken:tokens.accessToken};if(!sessionState(result).user)throw new Error('Tài khoản không còn quyền truy cập không gian này.');return result;
}
export function refreshSession(lease=captureSessionGeneration()){
  assertSessionGeneration(lease);
  if(!refreshEntry||refreshEntry.lease!==lease){
    const owner=useAuthStore.getState().user,workspace=owner?.workspace||useAuthStore.getState().workspaceHint||undefined,entry={lease,promise:null};
    entry.promise=cookieMutation(async()=>{
      const tokens=await credentialRequest('/auth/refresh',{},lease,owner?.sessionId);
      // Bind the refresh response before context lookup: even a denied context
      // must never leave another tab's credential eligible for our logout.
      if(owner&&tokens?.sessionId!==owner.sessionId)throw new Error('Phiên đăng nhập không còn thuộc tài khoản này.');
      const result=await withContext(tokens,workspace,lease),normalized=sessionState(result);
      if(owner&&!sameSessionIdentity(owner,normalized.user)){if(observedCookieSession?.user.sessionId===result.sessionId)observedCookieSession=null;throw new Error('Phiên đăng nhập không còn thuộc tài khoản này.');}return result;
    },lease).finally(()=>{if(refreshEntry===entry)refreshEntry=null;});refreshEntry=entry;
  }
  return refreshEntry.promise;
}
const captureResourceContext=()=>({...useAuthStore.getState().activeContext(),revision:useAuthStore.getState().contextRevision});
function assertResourceContext(context){if(!context)return;const current=captureResourceContext();if(current.revision!==context.revision||current.tenantId!==context.tenantId||current.branchId!==context.branchId){const error=new Error('Doanh nghiệp đang chọn đã thay đổi. Vui lòng thử lại.');error.code='STALE_CONTEXT';throw error;}}
export async function request(endpoint,options={},retry=false,lease=captureSessionGeneration(),resourceContext=(/^\/(?:auth|users|notifications|locations)(?:[/?]|$)/.test(endpoint)||endpoint==='/business'||/^\/business\/mine(?:[?]|$)/.test(endpoint))?null:captureResourceContext()){
  assertResourceContext(resourceContext);const startedAuthenticated=Boolean(useAuthStore.getState().user);
  assertSessionGeneration(lease);const token=useAuthStore.getState().accessToken,headers=new Headers(options.headers);
  if(token)headers.set('Authorization','Bearer '+token);
  if(options.body!=null&&!(typeof FormData!=='undefined'&&options.body instanceof FormData)&&!headers.has('Content-Type'))headers.set('Content-Type','application/json');
  if((options.method||'GET').toUpperCase()==='POST'&&!headers.has('Idempotency-Key'))headers.set('Idempotency-Key',crypto.randomUUID());
  try{const result=await send(endpoint,{...options,headers},lease);assertResourceContext(resourceContext);return result;}catch(error){
    assertSessionGeneration(lease);assertResourceContext(resourceContext);
    if(error.status!==401)throw error;
    if(retry){useAuthStore.getState().clearSession(lease);throw error;}
    let publication;
    try{const result=await refreshSession(lease);assertSessionGeneration(lease);publication=useAuthStore.getState().publishSession(result,lease);}catch(refreshError){if(refreshError.code!=='STALE_CONTEXT'&&isSessionGenerationCurrent(lease))useAuthStore.getState().clearSession(lease);throw refreshError;}
    const retryContext=resourceContext&&(startedAuthenticated?resourceContext:publication.context);assertResourceContext(retryContext);
    return request(endpoint,{...options,headers},true,publication.lease,retryContext);
  }
}
export const api={get:(path,options={})=>request(path,options),post:(path,data,options={})=>request(path,{...options,method:'POST',body:JSON.stringify(data)}),patch:(path,data)=>request(path,{method:'PATCH',body:JSON.stringify(data)}),put:(path,data)=>request(path,{method:'PUT',body:JSON.stringify(data)}),delete:(path,data)=>request(path,{method:'DELETE',...(data===undefined?{}:{body:JSON.stringify(data)})})};
export const authApi={
  googleConfig:()=>send('/auth/google/config',{},captureSessionGeneration()),
  google:(credential,accountType,lease=captureSessionGeneration())=>cookieMutation(async()=>{
    const tokens=await credentialRequest('/auth/google',{credential,accountType},lease);return withContext(tokens,tokens.workspace,lease);
  },lease),
  login:(email,password,context={},lease=captureSessionGeneration())=>cookieMutation(async()=>{
    const body={email,password,...(context.workspace?{workspace:context.workspace}:{}),...(context.businessId?{businessId:context.businessId}:{}),...(context.branchId?{branchId:context.branchId}:{})};
    const tokens=await credentialRequest('/auth/login',body,lease);return withContext(tokens,tokens.workspace,lease);
  },lease),
  refresh:refreshSession,
  reloadContext:async()=>{
    const lease=captureSessionGeneration(),owner=useAuthStore.getState().user;if(!owner)throw new Error('Vui lòng đăng nhập lại.');
    const context=await request('/auth/context?'+new URLSearchParams({workspace:owner.workspace}));assertSessionGeneration(lease);
    if(context?.sessionId!==owner.sessionId||context.user?.id!==owner.id)throw new Error('Phiên đăng nhập đã thay đổi.');
    return useAuthStore.getState().publishSession({...context,accessToken:useAuthStore.getState().accessToken},lease).user;
  },
  // Complete the queued revocation even if a newer login is waiting. The queue
  // keeps its cookie clear before that login can set its replacement cookie.
  logout:(lease=captureSessionGeneration(),session=useAuthStore.getState())=>{
    const captured=session.user?.sessionId?{user:{sessionId:session.user.sessionId},accessToken:session.accessToken}:null;
    return cookieMutation(()=>{
      if(credentialUncertain){const error=new Error('Chưa xác định được kết quả đăng nhập. Vui lòng tải lại trang để kiểm tra phiên.');error.code='AUTH_OUTCOME_UNKNOWN';throw error;}
      const target=captured||observedCookieSession,binding=target?.user.sessionId;
      if(!binding)return Promise.resolve({success:true});
      const headers={'X-Logout-Session-Id':binding,...(target.accessToken?{Authorization:'Bearer '+target.accessToken}:{})};
      return send('/auth/logout',json({},headers),lease,true,(_body,ok)=>{if(ok&&observedCookieSession?.user.sessionId===binding)observedCookieSession=null;});
    },lease,true);
  },
  register:async(data,lease=captureSessionGeneration())=>{
    const result=await send('/auth/register',json({email:data.email,password:data.password,fullName:data.fullName,...(data.accountType?{accountType:data.accountType}:{})}),lease);
    if(result?.accepted!==true||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(result.requestId)||!Number.isInteger(result.expiresIn)||result.expiresIn<1||result.expiresIn>3600||!Number.isInteger(result.resendAfter)||result.resendAfter<0||result.resendAfter>result.expiresIn)throw new Error('Chưa xác nhận được yêu cầu đăng ký.');
    return {accepted:true,requestId:result.requestId,expiresIn:result.expiresIn,resendAfter:result.resendAfter};
  },
  verifyRegistration:(requestId,code,lease=captureSessionGeneration())=>send('/auth/register/verify',json({requestId,code}),lease),
  forgotPassword:email=>send('/auth/forgot-password',json({email}),captureSessionGeneration()),
  requestRecoveryCode:email=>send('/auth/forgot-password/code',json({email}),captureSessionGeneration()),
  verifyRecoveryCode:(requestId,code)=>send('/auth/forgot-password/code/verify',json({requestId,code}),captureSessionGeneration()),
  resetWithCode:(requestId,code,newPassword)=>send('/auth/reset-password/code',json({requestId,code,newPassword}),captureSessionGeneration()),
  resetPassword:(token,newPassword)=>send('/auth/reset-password',json({token,newPassword}),captureSessionGeneration()),
  // A wrong current password is also 401. Preserve that form error without
  // refreshing and treating it as proof that the existing session was revoked.
  changePassword:async(currentPassword,newPassword)=>{
    const lease=captureSessionGeneration(),result=await send('/auth/change-password',json({currentPassword,newPassword},{Authorization:'Bearer '+useAuthStore.getState().accessToken}),lease);
    useAuthStore.getState().clearSession(lease);return result;
  },
};
let initialBusinessCreate=null;
export const businessApi={
  getMine:(page=1,limit=20)=>api.get('/business/mine?'+new URLSearchParams({page,limit})),
  getById:id=>api.get('/business/'+encodeURIComponent(id)),
  getMyOnboarding:async(id=useAuthStore.getState().activeContext().tenantId)=>{
    if(useAuthStore.getState().selectionRequired)throw new Error('Vui lòng chọn doanh nghiệp để tiếp tục.');
    if(id)return businessApi.getById(id);
    // A first draft may finish after its screen unmounts. Reconcile ownership
    // before offering another create form, including a still-pending POST.
    const lease=captureSessionGeneration();if(initialBusinessCreate?.lease===lease)await initialBusinessCreate.promise.catch(()=>{});assertSessionGeneration(lease);
    await authApi.reloadContext();const selected=useAuthStore.getState().activeContext().tenantId;
    return selected?businessApi.getById(selected):null;
  },
  create:body=>{const lease=captureSessionGeneration(),promise=api.post('/business',body);if(!useAuthStore.getState().activeContext().tenantId)initialBusinessCreate={lease,promise};return promise;},
  update:(id,body)=>api.patch('/business/'+encodeURIComponent(id),body),
  setLogo:(id,mediaId)=>api.patch('/business/'+encodeURIComponent(id)+'/logo',{mediaId}),
  remove:id=>api.delete('/business/'+encodeURIComponent(id)),
};
const notifyInbox=()=>{if(typeof window!=='undefined')window.dispatchEvent(new Event('beautybook:notifications-changed'));};
const branchMutation=promise=>promise.then(result=>{if(typeof window!=='undefined')window.dispatchEvent(new Event('beautybook:branches-changed'));return result;});
export const branchesApi={
  list:(businessId,page=1,limit=20)=>api.get('/branches/business/'+encodeURIComponent(businessId)+'/manage?'+new URLSearchParams({page,limit})),
  getById:id=>api.get('/branches/'+encodeURIComponent(id)+'/manage'),
  create:(businessId,body)=>branchMutation(api.post('/branches/business/'+encodeURIComponent(businessId),body)),
  update:(id,body)=>branchMutation(api.patch('/branches/'+encodeURIComponent(id),body)),
  remove:id=>branchMutation(api.delete('/branches/'+encodeURIComponent(id))),
};
export const locationsApi={
 addressProvinces:()=>request('/locations/addresskit/provinces'),
 addressWards:code=>request('/locations/addresskit/provinces/'+encodeURIComponent(code)+'/wards'),
  districts:(page=1,search='')=>api.get('/locations/districts?'+new URLSearchParams({page,limit:20,...(search.trim()?{search:search.trim()}:{})})),
  provinces:(page=1,limit=100)=>api.get('/locations/provinces?'+new URLSearchParams({page,limit})),
  wards:(provinceId,page=1,limit=100)=>api.get('/locations/wards?'+new URLSearchParams({provinceId,page,limit})),
};
const scheduleRoute=id=>'/branches/'+encodeURIComponent(id);
export const branchScheduleApi={
  getHours:id=>api.get(scheduleRoute(id)+'/working-hours/manage'),
  saveHours:(id,days)=>api.put(scheduleRoute(id)+'/working-hours',{days}),
  getHolidays:(id,{from,to}={})=>api.get(scheduleRoute(id)+'/holidays/manage'+(from||to?'?'+new URLSearchParams({...from?{from}:{},...to?{to}:{}}):'')),
  saveHoliday:(id,date,body)=>api.put(scheduleRoute(id)+'/holidays/'+encodeURIComponent(date),body),
  removeHoliday:(id,date)=>api.delete(scheduleRoute(id)+'/holidays/'+encodeURIComponent(date)),
  getPolicy:id=>api.get(scheduleRoute(id)+'/booking-policy/manage'),
  savePolicy:(id,body)=>api.put(scheduleRoute(id)+'/booking-policy',body),
};
const catalogQuery=(query={})=>{const params=new URLSearchParams();for(const [key,value] of Object.entries(query))if(value!==undefined&&value!==null&&value!=='')params.set(key,String(value));return '?'+params;};
const branchChangeRoute=id=>'/branches/'+encodeURIComponent(id)+'/change-requests';
export const branchChangesApi={
  list:(branchId,{page=1,limit=5}={})=>api.get(branchChangeRoute(branchId)+catalogQuery({page,limit})),
  create:(branchId,body)=>api.post(branchChangeRoute(branchId),body),
  withdraw:(branchId,id,expectedVersion)=>api.post(branchChangeRoute(branchId)+'/'+encodeURIComponent(id)+'/withdraw',{expectedVersion}),
  adminList:({status='PENDING',page=1,limit=20}={})=>api.get('/admin/branch-change-requests'+catalogQuery({status,page,limit})),
  adminDetail:id=>api.get('/admin/branch-change-requests/'+encodeURIComponent(id)),
  review:(id,body)=>branchMutation(api.post('/admin/branch-change-requests/'+encodeURIComponent(id)+'/review',body)),
};
const categoryRoute=businessId=>'/services/categories/business/'+encodeURIComponent(businessId);
export const outboxRecoveryApi={
  list:({page=1,limit=20}={})=>api.get('/admin/notification-outbox'+catalogQuery({page,limit})),
  get:id=>api.get('/admin/notification-outbox/'+encodeURIComponent(id)),
  requeue:(id,body)=>api.post('/admin/notification-outbox/'+encodeURIComponent(id)+'/requeue',body),
};
export const categoriesApi={
  list:(businessId,{page=1,limit=20,search}={})=>api.get(categoryRoute(businessId)+'/manage'+catalogQuery({page,limit,search})),
  getById:(businessId,id)=>api.get(categoryRoute(businessId)+'/'+encodeURIComponent(id)),
  create:(businessId,body)=>api.post(categoryRoute(businessId),body),
  update:(businessId,id,body)=>api.patch(categoryRoute(businessId)+'/'+encodeURIComponent(id),body),
  remove:(businessId,id)=>api.delete(categoryRoute(businessId)+'/'+encodeURIComponent(id)),
};
const serviceRoute=id=>'/services/'+encodeURIComponent(id);
export const servicesApi={
  list:(branchId,{page=1,limit=20,search,categoryId,minPrice,maxPrice,sort='name'}={})=>api.get('/services/branch/'+encodeURIComponent(branchId)+'/manage'+catalogQuery({page,limit,search,categoryId,minPrice,maxPrice,sort})),
  getById:id=>api.get(serviceRoute(id)+'/manage'),
  create:(branchId,body)=>api.post('/services/branch/'+encodeURIComponent(branchId),body),
  update:(id,body)=>api.patch(serviceRoute(id),body),
  remove:id=>api.delete(serviceRoute(id)),
};
const variantRoute=serviceId=>serviceRoute(serviceId)+'/variants';
export const variantsApi={
  list:(serviceId,{page=1,limit=20}={})=>api.get(variantRoute(serviceId)+'/manage'+catalogQuery({page,limit})),
  create:(serviceId,body)=>api.post(variantRoute(serviceId),body),
  update:(serviceId,id,body)=>api.patch(variantRoute(serviceId)+'/'+encodeURIComponent(id),body),
  remove:(serviceId,id)=>api.delete(variantRoute(serviceId)+'/'+encodeURIComponent(id)),
};
const comboRoute=id=>'/combos/'+encodeURIComponent(id);
export const combosApi={
  list:(branchId,{page=1,limit=20,search}={})=>api.get('/combos/branch/'+encodeURIComponent(branchId)+'/manage'+catalogQuery({page,limit,search})),
  getById:id=>api.get(comboRoute(id)+'/manage'),
  create:(branchId,body)=>api.post('/combos/branch/'+encodeURIComponent(branchId),body),
  update:(id,body)=>api.patch(comboRoute(id),body),
  remove:id=>api.delete(comboRoute(id)),
};
const bookingRoute=id=>'/bookings/'+encodeURIComponent(id);
export const bookingsApi={
  calendar:(branchId,{from,to,status,staffId,page=1,limit=20}={})=>api.get('/bookings/by-branch/'+encodeURIComponent(branchId)+catalogQuery({from,to,status,staffId,page,limit})),
  queue:(branchId,{status,staffId,page=1,limit=20}={})=>api.get('/bookings/salon-queue'+catalogQuery({branchId,status,staffId,page,limit})),
  getById:id=>api.get(bookingRoute(id)),
  history:(id,{page=1,limit=20}={})=>api.get(bookingRoute(id)+'/history'+catalogQuery({page,limit})),
  updateStatus:(id,body)=>api.patch(bookingRoute(id)+'/status',body),
  checkIn:(id,body)=>api.post(bookingRoute(id)+'/checkin',body),
  noShow:(id,body)=>api.post(bookingRoute(id)+'/no-show',body),
  cancel:(id,body)=>api.post(bookingRoute(id)+'/cancel',body),
};
const changeRoute=id=>'/bookings/change-requests/'+encodeURIComponent(id);
export const changeRequestsApi={
  list:(branchId,{status='PENDING',requestType,bookingId,page=1,limit=20}={})=>api.get('/bookings/change-requests'+catalogQuery({branchId,status,requestType,bookingId,page,limit})),
  getById:id=>api.get(changeRoute(id)),
  history:(bookingId,{status='ALL',requestType,page=1,limit=20}={})=>api.get(bookingRoute(bookingId)+'/change-requests'+catalogQuery({status,requestType,page,limit})),
  approve:(id,body)=>api.patch(changeRoute(id)+'/approve',body),
  reject:(id,body)=>api.patch(changeRoute(id)+'/reject',body),
};
const promotionRoute=id=>'/promotions/'+encodeURIComponent(id);
export const promotionsApi={
  list:(businessId,{branchId,status='ALL',search,page=1,limit=20}={})=>api.get('/promotions'+catalogQuery({businessId,branchId,status,search,page,limit})),
  getById:id=>api.get(promotionRoute(id)),
  create:body=>api.post('/promotions',body),
  update:(id,body)=>api.patch(promotionRoute(id),body),
  updateTargets:(id,body)=>api.patch(promotionRoute(id)+'/targets',body),
  remove:id=>api.delete(promotionRoute(id)),
};
const staffRoute=id=>'/staff/'+encodeURIComponent(id);
export const staffApi={
  list:(branchId,{page=1,limit=20,search,serviceId}={})=>api.get('/staff/branch/'+encodeURIComponent(branchId)+'/manage'+catalogQuery({page,limit,search,serviceId})),
  getById:id=>api.get(staffRoute(id)+'/manage'),
  create:(branchId,body)=>api.post('/staff/branch/'+encodeURIComponent(branchId),body),
  update:(id,body)=>api.patch(staffRoute(id),body),
  remove:id=>api.delete(staffRoute(id)),
  getServices:(id,{page=1,limit=20}={})=>api.get(staffRoute(id)+'/services/manage'+catalogQuery({page,limit})),
  assignService:(id,serviceId)=>api.put(staffRoute(id)+'/services/'+encodeURIComponent(serviceId),{}),
  removeService:(id,serviceId)=>api.delete(staffRoute(id)+'/services/'+encodeURIComponent(serviceId)),
  getHours:id=>api.get(staffRoute(id)+'/working-hours/manage'),
  saveHours:(id,days)=>api.put(staffRoute(id)+'/working-hours',{days}),
  getTimeOff:(id,{from,to,page=1,limit=20}={})=>api.get(staffRoute(id)+'/time-off/manage'+catalogQuery({from,to,page,limit})),
  createTimeOff:(id,body)=>api.post(staffRoute(id)+'/time-off',body),
  updateTimeOff:(id,offId,body)=>api.put(staffRoute(id)+'/time-off/'+encodeURIComponent(offId),body),
  removeTimeOff:(id,offId)=>api.delete(staffRoute(id)+'/time-off/'+encodeURIComponent(offId)),
};
export const mediaApi={
  upload:(file,{purpose,businessId,branchId}={})=>{if(!['PROMOTIONAL','RESULT','CONSENT_PROOF'].includes(purpose))throw new Error('Mục đích tải ảnh không hợp lệ.');const form=new FormData();form.append('file',file);form.append('purpose',purpose);if(businessId)form.append('businessId',businessId);if(branchId)form.append('branchId',branchId);return request('/media/upload',{method:'POST',body:form});},
  uploadLegal:(file,{businessId,branchId}={})=>{const form=new FormData();form.append('file',file);form.append('purpose','LEGAL_DOCUMENT');if(businessId)form.append('businessId',businessId);if(branchId)form.append('branchId',branchId);return request('/media/upload',{method:'POST',body:form});},
  getMetadata:id=>api.get('/media/'+encodeURIComponent(id)),
  privateContent:id=>request('/media/'+encodeURIComponent(id)+'/content',{responseType:'blob'}),
};
const galleryRoute=(kind,id)=>{if(!['business','branch','service','combo','staff'].includes(kind))throw new Error('Loại thư viện ảnh không hợp lệ.');return '/media/gallery/'+kind+'/'+encodeURIComponent(id);};
export const galleryApi={
  list:(kind,id,{page=1,limit=20}={})=>api.get(galleryRoute(kind,id)+catalogQuery({page,limit})),
  set:(kind,id,mediaId,body)=>api.put(galleryRoute(kind,id)+'/'+encodeURIComponent(mediaId),body),
  remove:(kind,id,mediaId)=>api.delete(galleryRoute(kind,id)+'/'+encodeURIComponent(mediaId)),
};
const resultPhotoRoute=id=>'/media/result-photos/'+encodeURIComponent(id);
export const resultPhotosApi={
  list:(serviceId,{page=1,limit=20}={})=>api.get('/media/result-photos/manage'+catalogQuery({serviceId,page,limit})),
  getById:id=>api.get(resultPhotoRoute(id)),
  create:body=>api.post('/media/result-photos',body),
  capture:(id,body)=>api.patch(resultPhotoRoute(id)+'/consent',body),
  publish:body=>api.post('/media/result-photos/publish',body),
  withdraw:(id,body)=>api.post(resultPhotoRoute(id)+'/withdraw',body),
  remove:(id,body)=>api.delete(resultPhotoRoute(id),body),
};
const documentRoute=(kind,id)=>{if(!['BUSINESS','BRANCH'].includes(kind))throw new Error('Loại hồ sơ không hợp lệ.');return '/'+(kind==='BUSINESS'?'business':'branches')+'/'+encodeURIComponent(id);};
export const documentsApi={
  list:(kind,id,page=1)=>api.get(documentRoute(kind,id)+'/documents?'+new URLSearchParams({page,limit:20})),
  attach:(kind,id,body)=>api.post(documentRoute(kind,id)+'/documents',body),
  replace:(kind,id,documentId,body)=>api.patch(documentRoute(kind,id)+'/documents/'+encodeURIComponent(documentId),body),
  submit:(kind,id,body={})=>api.post(documentRoute(kind,id)+'/submit',body),
};
export const notificationsApi={
  getUnreadCount:()=>api.get('/notifications/unread-count'),
  list:(page=1,limit=20,state='all')=>api.get('/notifications?'+new URLSearchParams({page,limit,state})),
  markRead:async id=>{const result=await api.patch('/notifications/'+encodeURIComponent(id)+'/read',{});notifyInbox();return result;},
  markAllRead:async()=>{const result=await api.patch('/notifications/read-all',{});notifyInbox();return result;},
};
export const reviewsApi={
  absaSummary:(branchId,{from,to,rating,visibility}={})=>api.get('/reviews/manage/absa/summary'+catalogQuery({branchId,from,to,rating,visibility})),
  absaReviews:(branchId,{page=1,limit=10,from,to,rating,visibility,aspect,sentiment,status}={})=>api.get('/reviews/manage/absa/reviews'+catalogQuery({branchId,page,limit,from,to,rating,visibility,aspect,sentiment,status})),
  manage:(branchId,{page=1,limit=20,rating,visibility}={})=>api.get('/reviews/manage'+catalogQuery({branchId,page,limit,rating,visibility})),
};
const ownerReportQuery=({businessId,branchId,from,to,period='day'})=>({businessId,branchId,from,to,period});
export const reportsApi={
  owner:filters=>api.get('/reports/owner-dashboard'+catalogQuery(ownerReportQuery(filters))),
  ownerTop:(kind,{page=1,limit=20,...filters})=>{
    if(!['services','staff','combos'].includes(kind))throw new Error('Loại thống kê không hợp lệ.');
    return api.get('/reports/owner/top/'+kind+catalogQuery({...ownerReportQuery(filters),page,limit}));
  },
};
export const adminAccountsApi={
  list:({page=1,limit=20,search,status}={})=>api.get('/admin/users'+catalogQuery({page,limit,search,status})),
  getById:id=>api.get('/admin/users/'+encodeURIComponent(id)),
  setStatus:(id,{isActive,expectedUpdatedAt})=>api.patch('/admin/users/'+encodeURIComponent(id)+'/status',{isActive,expectedUpdatedAt}),
};
const approvalRoute=(kind,id)=>{
  if(!['BUSINESS','BRANCH'].includes(kind))throw new Error('Loại hồ sơ không hợp lệ.');
  return '/admin/approvals/'+(kind==='BUSINESS'?'businesses':'branches')+(id===undefined?'':'/'+encodeURIComponent(id));
};
export const approvalsApi={
  list:(kind,{status='PENDING',page=1,limit=20}={})=>api.get(approvalRoute(kind)+catalogQuery({status,page,limit})),
  getById:(kind,id)=>api.get(approvalRoute(kind,id)),
  review:(kind,id,{decision,expectedUpdatedAt,note})=>api.post(approvalRoute(kind,id)+'/review',{decision,expectedUpdatedAt,note}),
};
const adminCatalogQuery=({businessId,branchId,categoryId,categoryName,page=1,limit=20}={})=>({businessId,branchId,categoryId,categoryName,page,limit});
const adminBookingQuery=({from,to,customerId,status,period='day',...filters}={})=>({...adminCatalogQuery(filters),from,to,customerId,status,period});
export const adminReportsApi={
  options:(kind,{search,selectedId,businessId,page=1,limit=20}={})=>{
    if(!['businesses','branches','customers'].includes(kind))throw new Error('Loại bộ lọc không hợp lệ.');
    return api.get('/reports/admin/options/'+kind+catalogQuery({search,selectedId,businessId,page,limit}));
  },
  overview:filters=>api.get('/reports/admin-dashboard'+catalogQuery(adminBookingQuery(filters))),
  bookings:filters=>api.get('/reports/admin/bookings'+catalogQuery(adminBookingQuery(filters))),
  groups:(kind,filters)=>{
    if(!['categories','businesses','branches','customers'].includes(kind))throw new Error('Nhóm báo cáo không hợp lệ.');
    return api.get('/reports/admin/bookings-by-'+kind+catalogQuery(adminBookingQuery(filters)));
  },
  catalog:filters=>api.get('/reports/admin/category-businesses'+catalogQuery(adminCatalogQuery(filters))),
  catalogBusinesses:filters=>api.get('/reports/admin/category-businesses/list'+catalogQuery(adminCatalogQuery(filters))),
};
export const usersApi={
  getMe:()=>api.get('/users/me'),
  updateMe:async body=>{
    const lease=captureSessionGeneration(),profile=await api.patch('/users/me',body);assertSessionGeneration(lease);
    const state=useAuthStore.getState();if(state.user?.id===profile.id)useAuthStore.setState({user:{...state.user,fullName:profile.fullName}});
    assertSessionGeneration(lease);return profile;
  },
};
