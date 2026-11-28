import {api} from './apiClient.js';
import {customer,prepareCustomerCommand,submitCustomerCommand} from './customerBookingApi.js';
import {catalogId,integer,requiredText,record,invalidCatalog} from '../utils/customerBooking/catalogContract.js';
import {recurringPreviewInput,recurringPreview} from '../utils/customerBooking/recurringPreviewContract.js';
import {recurringCreateInput,recurringCreateReceipt} from '../utils/customerBooking/recurringCreateContract.js';
import {publicPageEnvelope} from '../utils/publicCatalog.js';

export function ownRecurringPlan(value){
 const row=record(value);catalogId(row.id);integer(row.occurrenceCount,1,12);requiredText(row.branch?.name);catalogId(row.branch?.id);
 if(!['ACTIVE','PAUSED','CANCELLED'].includes(row.status)||!['WEEKLY','BIWEEKLY','MONTHLY'].includes(row.frequency)||row.timezone!=='Asia/Ho_Chi_Minh'||!Array.isArray(row.occurrences)||row.occurrences.length!==row.occurrenceCount)invalidCatalog();
 const seen=new Set();for(const [ordinal,booking] of row.occurrences.entries()){catalogId(booking.bookingId);integer(booking.version,0,2147483647);requiredText(booking.bookingCode);if(booking.ordinal!==ordinal||seen.has(booking.bookingId)||!Number.isFinite(Date.parse(booking.startAt))||!Number.isFinite(Date.parse(booking.endAt))||Date.parse(booking.endAt)<=Date.parse(booking.startAt)||!['PENDING','CONFIRMED','CHECKED_IN','COMPLETED','CANCELLED','REJECTED','EXPIRED','NO_SHOW'].includes(booking.status))invalidCatalog();seen.add(booking.bookingId);}
 return row;
}
export const customerRecurringApi=Object.freeze({
 async preview(input,businessId,{signal}={}){customer();const request=recurringPreviewInput(input);return recurringPreview(await api.post('/recurring/preview',request,{signal}),request,catalogId(businessId));},
 prepare(input){const request=recurringCreateInput(input);return prepareCustomerCommand('/recurring',request,response=>recurringCreateReceipt(response,request.occurrenceCount));},
 submit:submitCustomerCommand,
 async mine(page=1){customer();integer(page,1,100000);const result=publicPageEnvelope(await api.get('/recurring/mine?'+new URLSearchParams({page,limit:10})),{page,limit:10});result.items.forEach(ownRecurringPlan);return result;},
 async detail(id){customer();const target=catalogId(id,400),plan=ownRecurringPlan(await api.get('/recurring/'+target));if(plan.id!==target)invalidCatalog();return plan;},
 async setStatus(plan,status){
  customer();const current=ownRecurringPlan(plan);if(!['ACTIVE','PAUSED','CANCELLED'].includes(status))invalidCatalog(400);
  const path='/recurring/'+current.id,result=status==='CANCELLED'?await api.delete(path,{expectedStatus:current.status}):await api.patch(path+'/status',{expectedStatus:current.status,status});
  if(result?.id!==current.id||result.status!==status||result.occurrenceCount!==current.occurrenceCount||result.generatedBookingsUnchanged!==true||result.uncreatedOccurrences!==0)invalidCatalog();return result;
 },
 async cancelOccurrence(plan,bookingId,reason){
  customer();const current=ownRecurringPlan(plan),id=catalogId(bookingId,400),booking=current.occurrences.find(row=>row.bookingId===id),text=typeof reason==='string'?reason.normalize('NFC').trim():'';
  if(!booking||!['PENDING','CONFIRMED'].includes(booking.status)||!text||text.length>1000)invalidCatalog(400);
  const result=await api.delete(`/recurring/${current.id}/occurrences/${id}`,{expectedVersion:booking.version,reason:text});
  if(result?.id!==id||result.status!=='CANCELLED'||result.version!==booking.version+1)invalidCatalog();return result;
 },
});
