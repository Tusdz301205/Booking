const {load}=require('./source-harness.cjs'),{randomUUID}=require('node:crypto'),{session}=require('./booking-history-fixture.cjs');
const instant=offset=>new Date(Date.parse('2026-10-19T00:00:00.000Z')+offset).toISOString();
function row(type='BOOKING_CONFIRMED',read=false){const bookingId=type.startsWith('BOOKING_')?randomUUID():null,changeRequestId=type.startsWith('BOOKING_CHANGE_')?randomUUID():null;
 return{id:randomUUID(),type,title:'TEST ONLY current notification',body:'TEST ONLY server-owned inbox content',createdAt:instant(0),readAt:read?instant(1000):null,bookingId,changeRequestId,target:changeRequestId?{kind:'CHANGE_REQUEST',id:changeRequestId,bookingId}:bookingId?{kind:'BOOKING',id:bookingId}:{kind:type==='BUSINESS_REVIEWED'?'BUSINESS':'BRANCH',id:randomUUID()},userId:'STRIP_PRIVATE',actionUrl:'javascript:STRIP_PRIVATE',notification_outbox_notification:{payload:'STRIP_PRIVATE'}};
}
const page=(items=[],rest={})=>({items:[...items].sort((a,b)=>b.createdAt.localeCompare(a.createdAt)||b.id.localeCompare(a.id)),total:items.length,unreadCount:items.filter(item=>item.readAt===null).length,page:1,limit:20,...rest});
function setup({guest=false,transport,base='https://mobile-test.invalid/api/v1',realClock=false,commands=false,owner=session()}={}){
 let now=Date.parse('2026-10-19T00:00:00.000Z');class Clock extends Date{static now(){return now;}}
 const calls=[],h=load('src/api/notifications.ts',{
  also:['src/api/notifications.ts','src/api/client.ts','src/utils/notificationContract.ts',...(commands?['src/api/auth.ts','src/api/bookingCreate.ts','src/api/bookingHistory.ts']:[])],
  mocks:{'../config/api':{API_BASE_URL:base},'expo-crypto':{randomUUID}},
  globals:{Error,...(realClock?{}:{Date:Clock}),fetch:(url,init)=>{calls.push({url,init});return transport?transport(url,init):new Promise((resolve,reject)=>Object.assign(calls.at(-1),{resolve,reject}));}},
 }),client=h.modules['src/api/client.ts'];if(!guest)client.replaceApiSession(owner);
 return{api:h.entry.notificationsApi,client,contract:h.modules['src/utils/notificationContract.ts'],auth:h.modules['src/api/auth.ts']?.authApi,create:h.modules['src/api/bookingCreate.ts']?.bookingCreateApi,bookings:h.modules['src/api/bookingHistory.ts']?.bookingHistoryApi,calls,advance:ms=>{now+=ms;},reply:(i,body,status=200,headers={})=>calls[i].resolve(new Response(JSON.stringify(body),{status,headers}))};
}
const invoke=(h,method,id,lease,options={})=>method==='list'?h.api.list({},lease,options):method==='markRead'?h.api.markRead(id,lease,options):h.api[method](lease,options);
const response=(method,item=row())=>method==='list'?page([item]):method==='unreadCount'?{unreadCount:1}:method==='markAllRead'?{updated:1}:{...item,readAt:instant(1000)};
module.exports={setup,row,page,instant,session,invoke,response};
