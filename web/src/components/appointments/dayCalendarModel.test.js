import test from 'node:test';
import assert from 'node:assert/strict';
import {calendarDisplayHours,dayCalendarModel,loadCalendarBookings} from './dayCalendarModel.js';

const day='2026-11-02';
function booking(id,{status='CONFIRMED',staffId='staff',start='09:00',end='10:00'}={}){
  return {id,status,contact:{name:id},items:[{id:`item-${id}`,staffId,staff:staffId?{name:staffId}:null,startAt:`${day}T${start}:00+07:00`,endAt:`${day}T${end}:00+07:00`,serviceNameSnapshot:'Service'}]};
}

test('inactive bookings do not occupy staff columns or cause overlap',()=>{
  const model=dayCalendarModel([booking('active'),...['CANCELLED','REJECTED','EXPIRED','NO_SHOW'].map(status=>booking(status,{status,staffId:'other'}))],day);
  assert.equal(model.bookingCount,1);assert.equal(model.inactive.length,4);
  assert.equal(model.columns.length,1);
  assert.equal(model.columns[0].groups[0][0].laneCount,1);
});
test('dense overlap keeps every service in one group and separates later groups',()=>{
  const model=dayCalendarModel([...Array.from({length:40},(_,i)=>booking(`overlap-${i}`)),booking('later',{start:'11:00',end:'12:00'})],day);
  const groups=model.columns[0].groups;
  assert.deepEqual(groups.map(group=>group.length),[40,1]);
  assert.equal(new Set(groups[0].map(event=>event.lane)).size,40);
  assert.equal(model.bookingCount,41);
});
test('short appointments that would overlap visually are assigned different lanes',()=>{
  const model=dayCalendarModel([booking('one',{start:'09:00',end:'09:05'}),booking('two',{start:'09:05',end:'09:10'})],day);
  assert.equal(model.columns[0].groups.length,1);
  assert.equal(model.columns[0].groups[0][0].laneCount,2);
});
test('combo service units are counted as one booking and unassigned services remain visible',()=>{
  const combo=booking('combo');combo.items.push({...combo.items[0],id:'second-unit',staffId:null,staff:null});
  const model=dayCalendarModel([combo],day);
  assert.equal(model.bookingCount,1);assert.equal(model.events.length,2);
  assert.equal(model.columns[0].id,'unassigned');
});
test('calendar loads all pages in bounded batches for a busy range',async()=>{
  const requests=[];let active=0,maxActive=0;
  const result=await loadCalendarBookings(async query=>{
    requests.push(query);active++;maxActive=Math.max(active,maxActive);
    await new Promise(resolve=>setTimeout(resolve,1));active--;
    const count=Math.min(100,850-(query.page-1)*100);
    return {items:Array.from({length:count},(_,i)=>({id:String((query.page-1)*100+i)})),total:850,limit:100,page:query.page};
  },{from:'from',to:'to',staffId:'staff'});
  assert.equal(result.items.length,850);assert.equal(result.total,850);
  assert.equal(requests.length,9);assert(maxActive<=4);
  assert(requests.every(request=>request.limit===100&&request.staffId==='staff'));
});
test('a failed later page rejects instead of presenting an incomplete calendar',async()=>{
  await assert.rejects(loadCalendarBookings(async query=>{
    if(query.page>1)throw new Error('Page failed');
    return {items:Array.from({length:100},(_,index)=>({id:'first-'+index})),total:150,limit:100,page:1};
  },{}),/Page failed/);
});
test('special opening hours and closures override weekly hours',()=>{
  const weekly={configured:true,days:[{dayOfWeek:1,isOff:false,openTime:'09:30',closeTime:'18:00'}]};
  assert.deepEqual(calendarDisplayHours(day,weekly,null),{start:9.5,end:18,closed:false});
  assert.deepEqual(calendarDisplayHours(day,weekly,{items:[{date:day,mode:'OVERRIDE',openTime:'10:00',closeTime:'24:00'}]}),{start:10,end:24,closed:false});
  assert.equal(calendarDisplayHours(day,weekly,{items:[{date:day,mode:'CLOSED'}]}).closed,true);
  assert.equal(calendarDisplayHours(day,null,null),null);
});
