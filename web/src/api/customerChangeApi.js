import {api} from './apiClient.js';
import {customer,prepareCustomerCommand,submitCustomerCommand} from './customerBookingApi.js';
import {catalogId,requiredText,invalidCatalog} from '../utils/customerBooking/catalogContract.js';
import {bookingChangeInput,bookingChangeReceipt} from '../utils/customerBooking/bookingChangeContract.js';
import {rescheduleSlotsProof,rescheduleSlotsQuery,ownRescheduleSlots} from '../utils/customerBooking/rescheduleSlotsContract.js';
import {publicPageEnvelope} from '../utils/publicCatalog.js';

export const customerChangeApi=Object.freeze({
 async slots(booking,date){customer();const proof=rescheduleSlotsProof(booking),query=rescheduleSlotsQuery({date,expectedBookingVersion:proof.version});return ownRescheduleSlots(await api.get('/bookings/'+proof.id+'/reschedule-slots?'+new URLSearchParams(query)),query,proof);},
 prepare(id,input){const bookingId=catalogId(id,400),body=bookingChangeInput(input);return prepareCustomerCommand('/bookings/'+bookingId+'/change-requests',body,response=>bookingChangeReceipt(response,bookingId));},
 submit:submitCustomerCommand,
 async history(id,page=1){
  customer();const bookingId=catalogId(id,400),query={page,limit:10},result=publicPageEnvelope(await api.get('/bookings/change-requests/mine?'+new URLSearchParams({...query,bookingId,status:'ALL'})),query);
  for(const row of result.items){catalogId(row.id);if(row.bookingId!==bookingId||row.booking?.id!==bookingId||!['PENDING','APPROVED','REJECTED','EXPIRED'].includes(row.status)||!['RESCHEDULE','CANCEL'].includes(row.requestType)||typeof row.pendingEffective!=='boolean')invalidCatalog();requiredText(row.reason,1000);if(row.reviewNote!==null&&typeof row.reviewNote!=='string')invalidCatalog();if(row.proposedStartAt!==null&&!Number.isFinite(Date.parse(row.proposedStartAt)))invalidCatalog();}
  return result;
 },
});
