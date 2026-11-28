const {test}=require('node:test'),assert=require('node:assert/strict'),{harness,envelope,settle}=require('../backend/web-auth-harness.cjs');
test('Staff adapters encode resource/qualification/offset IDs, preserve conflict/page/configured metadata and expose no account methods',async()=>{
 const h=harness();h.setSession(envelope());const a=h.api.staffApi,body={startsAt:'2050-03-01T09:00:00+07:00',endsAt:'2050-03-01T09:30:00+07:00',reason:'TEST ONLY'},days=[{dayOfWeek:0,isOff:true,intervals:[]}];const cases=[
  [()=>a.list('b/x',{page:2,limit:1,search:'Tóc & da',serviceId:'s/x'}),'/staff/branch/b%2Fx/manage?page=2&limit=1&search=T%C3%B3c+%26+da&serviceId=s%2Fx','GET'],
  [()=>a.getById('s/x'),'/staff/s%2Fx/manage','GET'],[()=>a.create('b/x',{name:'TEST ONLY',isBookable:false}),'/staff/branch/b%2Fx','POST',{name:'TEST ONLY',isBookable:false}],
  [()=>a.update('s/x',{publicVisible:false}),'/staff/s%2Fx','PATCH',{publicVisible:false}],[()=>a.remove('s/x'),'/staff/s%2Fx','DELETE'],
  [()=>a.getServices('s/x',{page:3,limit:1}),'/staff/s%2Fx/services/manage?page=3&limit=1','GET'],[()=>a.assignService('s/x','v/x'),'/staff/s%2Fx/services/v%2Fx','PUT',{}],[()=>a.removeService('s/x','v/x'),'/staff/s%2Fx/services/v%2Fx','DELETE'],
  [()=>a.getHours('s/x'),'/staff/s%2Fx/working-hours/manage','GET'],[()=>a.saveHours('s/x',days),'/staff/s%2Fx/working-hours','PUT',{days}],
  [()=>a.getTimeOff('s/x',{from:body.startsAt,to:body.endsAt,page:2}),'/staff/s%2Fx/time-off/manage?from=2050-03-01T09%3A00%3A00%2B07%3A00&to=2050-03-01T09%3A30%3A00%2B07%3A00&page=2&limit=20','GET'],
  [()=>a.createTimeOff('s/x',body),'/staff/s%2Fx/time-off','POST',body],[()=>a.updateTimeOff('s/x','o/x',body),'/staff/s%2Fx/time-off/o%2Fx','PUT',body],[()=>a.removeTimeOff('s/x','o/x'),'/staff/s%2Fx/time-off/o%2Fx','DELETE'],
 ];for(const [operation,path,method,payload] of cases){const promise=operation();await settle();const index=h.calls.length-1,call=h.calls[index],url=new URL(call.url);assert.equal(url.pathname+url.search,'/api/v1'+path);assert.equal(call.config.method||'GET',method);assert.deepEqual(call.config.body===undefined?undefined:JSON.parse(call.config.body),payload);const result={items:[],total:101,page:2,limit:1,configured:false,conflicts:{total:101,items:[],truncated:true},existingBookingsPreserved:true};h.reply(index,200,result);assert.deepEqual(JSON.parse(JSON.stringify(await promise)),result);}
 for(const method of ['invite','resendInvitation','assignRole','transfer','getAccount'])assert.equal(a[method],undefined);
});
