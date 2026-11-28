import {catalogId} from '../utils/customerBooking/catalogContract.js';
import {api,request} from './apiClient.js';
import {useAuthStore} from '../store/authStore.js';
import {captureSessionGeneration,assertSessionGeneration} from '../utils/sessionGeneration.js';
import {pricePreviewInput,publicPricePreview} from '../utils/customerBooking/pricePreviewContract.js';
import {bookingAvailabilityInput,publicBookingAvailability} from '../utils/customerBooking/bookingAvailabilityContract.js';
import {selfBookingPolicy,selfBookingPolicyScope} from '../utils/customerBooking/selfBookingPolicyContract.js';
import {bookingCreateInput,bookingCreateReceipt} from '../utils/customerBooking/bookingCreateContract.js';
import {sanitizeApiErrorMessage} from '../utils/requestError.js';

const BASE=import.meta.env?.VITE_API_BASE||'/api/v1',attempts=new WeakMap();
export function customer(){const state=useAuthStore.getState();if(state.user?.sessionType!=='customer'||!state.can('customer.booking'))throw Object.assign(new Error('Vui lòng dùng tài khoản khách hàng để đặt lịch.'),{status:403});return state.user;}
// Public estimates never carry another workspace's cookie or bearer token.
async function publicPost(path,body,signal){
 const response=await fetch(BASE+path,{method:'POST',credentials:'omit',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal});
 let value;try{value=await response.json();}catch{throw new Error('Chưa đọc được kết quả từ cơ sở. Vui lòng tải lại.');}
 if(!response.ok)throw Object.assign(new Error(sanitizeApiErrorMessage(response.status,value?.message)),{status:response.status});return value;
}
export function prepareCustomerCommand(route,input,parse){
 if(!/^\/(?:recurring|bookings(?:\/[0-9a-f-]{36}\/change-requests)?)$/.test(route))throw new Error('Loại yêu cầu không hợp lệ.');
 const owner=customer(),lease=captureSessionGeneration(),body=JSON.stringify(input),attempt=Object.freeze({key:'web-booking-'+crypto.randomUUID()});
 attempts.set(attempt,{body,route,parse,userId:owner.id,sessionId:owner.sessionId,lease,unknown:false,inflight:null,receipt:null});return attempt;
}
export async function submitCustomerCommand(attempt){
  const captured=attempts.get(attempt);if(!captured)throw new Error('Yêu cầu đặt lịch không hợp lệ.');
  const current=()=>{assertSessionGeneration(captured.lease);const owner=customer();if(owner.id!==captured.userId||owner.sessionId!==captured.sessionId)throw Object.assign(new Error('Phiên đăng nhập đã thay đổi.'),{code:'STALE_SESSION'});};
  current();if(captured.receipt)return captured.receipt;if(captured.inflight)return captured.inflight;
  captured.inflight=(async()=>{
   try{
    const result=await api.post(captured.route,JSON.parse(captured.body),{headers:{'Idempotency-Key':attempt.key}});current();
    const receipt=captured.parse(result);captured.receipt=receipt;captured.unknown=false;return receipt;
   }catch(reason){
    // A later rejection cannot disprove an earlier create whose ACK was lost.
    if(!reason.status||reason.status>=500||reason.code==='STALE_SESSION')captured.unknown=true;
    const error=new Error(reason.message||'Chưa xác minh được kết quả đặt lịch.');error.status=reason.status;error.code=reason.code;error.outcome=captured.unknown?'UNKNOWN':'REJECTED';throw error;
   }finally{captured.inflight=null;}
  })();return captured.inflight;
 }
export const customerBookingApi=Object.freeze({
 async preview(input,{signal}={}){const request=pricePreviewInput(input);return publicPricePreview(await publicPost('/bookings/preview-price',request,signal),request);},
 async slots(input,quote,{signal}={}){const request=bookingAvailabilityInput(input);return publicBookingAvailability(await publicPost('/bookings/available-slots',request,signal),request,quote);},
 async policy(input){customer();const scope=selfBookingPolicyScope(input);return selfBookingPolicy(await api.get('/bookings/self-booking-policy?'+new URLSearchParams({branchId:scope.branchId})),scope);},
 prepare:input=>prepareCustomerCommand('/bookings',bookingCreateInput(input),bookingCreateReceipt),
 submit:submitCustomerCommand,
 mine:({page=1,tab='upcoming'}={})=>{customer();return api.get('/bookings/mine?'+new URLSearchParams({page,limit:10,tab}));},
 detail:id=>{customer();return api.get('/bookings/'+catalogId(id,400));},
 reviewState:id=>{customer();return api.get('/reviews/booking/'+catalogId(id,400));},
 createReview:body=>{customer();return api.post('/reviews',{...body,bookingId:catalogId(body.bookingId,400)});},
 uploadReviewPhoto:(id,file)=>{customer();const form=new FormData();form.append('file',file);return request('/reviews/booking/'+catalogId(id,400)+'/photos',{method:'POST',body:form});},
 cancel:(id,body)=>{customer();return api.post('/bookings/'+catalogId(id,400)+'/cancel',body);},
});
