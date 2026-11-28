import {api} from './apiClient';
import {publicTarget, publicPageEnvelope} from '../utils/publicCatalog';
import {waitlistEntry,waitlistPrice} from '../utils/waitlist';
import {bookingCreateReceipt} from '../utils/customerBooking/bookingCreateContract';
const root='/waitlist';
export const waitlistApi={
  list:async(page=1)=>{const value=publicPageEnvelope(await api.get(root+'?'+new URLSearchParams({page,limit:10})),{page,limit:10});value.items.forEach(waitlistEntry);return value;},
  detail:async id=>{const value=waitlistEntry(await api.get(root+'/'+publicTarget(id)));if(value.id!==id)throw Error('Yêu cầu chờ đã thay đổi.');return value;},
  join:async(body,key)=>waitlistEntry(await api.post(root,body,{headers:{'Idempotency-Key':key}})),
  cancel:async id=>waitlistEntry(await api.post(root+'/'+publicTarget(id)+'/cancel',{})),
  decline:async(id,offerId)=>waitlistEntry(await api.post(root+'/'+publicTarget(id)+'/offers/'+publicTarget(offerId)+'/decline',{})),
  preview:async offerId=>waitlistPrice(await api.get(root+'/offers/'+publicTarget(offerId)+'/preview')),
  accept:async(offerId,body,key)=>bookingCreateReceipt(await api.post(root+'/offers/'+publicTarget(offerId)+'/accept',body,{headers:{'Idempotency-Key':key}})),
  resolve:async(offerId,body,key)=>{const r=await api.post(root+'/offers/'+publicTarget(offerId)+'/resolve',body,{headers:{'Idempotency-Key':key}});if(r?.state==='NOT_BOOKED')return {state:'NOT_BOOKED'};if(r?.state==='BOOKED')return {state:'BOOKED',receipt:bookingCreateReceipt(r.receipt)};throw Error('Không xác minh được kết quả đặt lịch.');},
};
