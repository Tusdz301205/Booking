import {request,bookingsApi, branchesApi, businessApi, changeRequestsApi} from '../api/apiClient';
import {useAuthStore} from '../store/authStore';
import {captureSessionGeneration, isSessionGenerationCurrent} from './sessionGeneration';

const uuid=value=>typeof value==='string'&&/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(value),unavailable=()=>new Error('Không thể mở nội dung này trong phạm vi quyền hiện tại.');
export async function resolveNotificationTarget(notification,{isCurrent=()=>true}={}) {
  const initial=useAuthStore.getState(),user=initial.user?{id:initial.user.id,sessionId:initial.user.sessionId,workspace:initial.user.workspace}:null,revision=initial.contextRevision??0,lease=captureSessionGeneration(),businessId=initial.activeContext().tenantId,target=notification?.target;
  const current=()=>{const s=useAuthStore.getState();return isCurrent()&&isSessionGenerationCurrent(lease)&&s.user?.id===user?.id&&s.user?.sessionId===user?.sessionId&&(s.contextRevision??0)===revision&&s.activeContext().tenantId===businessId&&s.can('notification.self');},requireCurrent=()=>{if(!current())throw unavailable();},can=permission=>{requireCurrent();if(user?.workspace!=='SALON'||!businessId||!useAuthStore.getState().can(permission,{businessId,...(initial.activeContext().branchId?{branchId:initial.activeContext().branchId}:{})}))throw unavailable();};
  requireCurrent();if(!target||!uuid(target.id)||!['WAITLIST','CHAT','BOOKING','CHANGE_REQUEST','BUSINESS','BRANCH'].includes(target.kind))throw unavailable();
  if(target.kind==='WAITLIST'){
    if(user?.workspace!=='CUSTOMER')throw unavailable();
    const row=await request('/waitlist/'+target.id);requireCurrent();if(row.id!==target.id)throw unavailable();
    return {kind:'WAITLIST',href:'/customer/waitlist?'+new URLSearchParams({entryId:row.id})};
  }
  if(target.kind==='CHAT'){
    if(!['CUSTOMER','SALON'].includes(user?.workspace))throw unavailable();
    const scope=user.workspace==='CUSTOMER'?'customer':'branch';
    const record=await request('/chat/'+scope+'/conversations/'+target.id+'/messages');requireCurrent();
    if(record.id!==target.id)throw unavailable();
    if(scope==='branch'&&record.businessId!==businessId)throw new Error('Chọn doanh nghiệp tương ứng trước khi mở tin nhắn.');
    return {kind:'CHAT',businessId:scope==='branch'?businessId:null,href:(scope==='customer'?'/customer/messages?':'/salon/messages?businessId='+businessId+'&branchId='+record.branchId+'&')+'conversationId='+record.id};
  }
  if(user?.workspace==='CUSTOMER'){
    if(!useAuthStore.getState().can('customer.booking')||!['BOOKING','CHANGE_REQUEST'].includes(target.kind))throw unavailable();
    const change=target.kind==='CHANGE_REQUEST';
    if(change&&!uuid(target.bookingId)||!change&&notification.bookingId&&notification.bookingId!==target.id)throw unavailable();
    // These protected reads enforce ownership on the server. Never navigate
    // using a payload URL or accept an unrelated request/booking identity.
    const record=await(change?changeRequestsApi.getById(target.id):bookingsApi.getById(target.id));requireCurrent();
    const bookingId=change?record.bookingId:record.id;
    if(record.id!==target.id||!uuid(bookingId)||change&&(bookingId!==target.bookingId||record.booking?.id!==bookingId||notification.bookingId&&notification.bookingId!==bookingId))throw unavailable();
    return {kind:target.kind,businessId:null,bookingId,href:'/customer/bookings?'+new URLSearchParams({bookingId})};
  }
  const href=(path,query)=>({kind:target.kind,businessId,...query,href:'/salon/'+path+'?'+new URLSearchParams({businessId,...query})});
  if(target.kind==='BUSINESS'){can('business.manage');if(target.id!==businessId)throw new Error('Chọn doanh nghiệp tương ứng trước khi mở thông báo.');const business=await businessApi.getById(target.id);can('business.manage');if(business.id!==businessId)throw unavailable();return href('onboarding',{});}
  if(target.kind==='BRANCH'){can('branch.manage');const branch=await branchesApi.getById(target.id);requireCurrent();if(branch.id!==target.id||branch.businessId!==businessId||!useAuthStore.getState().can('branch.manage',{businessId,branchId:branch.id}))throw unavailable();return href('profile',{branchId:branch.id});}
  const change=target.kind==='CHANGE_REQUEST';can(change?'change.review':'booking.read');if(change&&!uuid(target.bookingId)||!change&&notification.bookingId&&notification.bookingId!==target.id)throw unavailable();
  const record=await(change?changeRequestsApi.getById(target.id):bookingsApi.getById(target.id));requireCurrent();const booking=change?record.booking:record;
  if(record.id!==target.id||!uuid(booking?.id)||!uuid(booking?.branch?.id)||!uuid(booking?.branch?.business?.id)||change&&(record.bookingId!==target.bookingId||booking.id!==target.bookingId||notification.bookingId&&notification.bookingId!==target.bookingId))throw unavailable();
  if(booking.branch.business.id!==businessId)throw new Error('Chọn doanh nghiệp tương ứng trước khi mở thông báo.');
  if(!useAuthStore.getState().can(change?'change.review':'booking.read',{businessId,branchId:booking.branch.id}))throw unavailable();
  return href(change?'change-requests':'appointments',{branchId:booking.branch.id,...(change?{requestId:record.id,bookingId:booking.id}:{bookingId:booking.id})});
}
