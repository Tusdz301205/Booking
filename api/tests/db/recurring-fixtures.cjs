'use strict';
const {seed,booking,transition,flush}=require('./booking-fixtures.cjs');

// Fixture convenience only. Calendar acceptance cases supply independent literals.
function scheduled(plan,ordinal){
  const anchor=plan.anchor_date;
  const [year,month,day]=anchor instanceof Date?[anchor.getFullYear(),anchor.getMonth()+1,anchor.getDate()]:String(anchor).slice(0,10).split('-').map(Number);
  let local;
  if(plan.frequency==='MONTHLY'){
    const first=new Date(Date.UTC(year,month-1+ordinal,1));
    const last=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,0)).getUTCDate();
    local=Date.UTC(first.getUTCFullYear(),first.getUTCMonth(),Math.min(day,last));
  }else local=Date.UTC(year,month-1,day+(plan.frequency==='BIWEEKLY'?14:7)*ordinal);
  return new Date(local+(plan.preferred_minute-420)*60000);
}
async function header(c,h,f,fields={}){
  return h.insert(c,'recurring_booking_plans',{
    id:h.randomUUID(),frequency:'WEEKLY',staff_mode:'ANY_AVAILABLE',anchor_date:'2050-01-10',
    preferred_minute:540,timezone:'Asia/Ho_Chi_Minh',occurrence_count:2,
    key_hash:h.randomUUID(),request_fingerprint:h.randomUUID(),command_actor_id:f.users.customerA.id,
    customer_id:f.customers.A.id,branch_id:f.branchA.id,...fields,
  });
}
async function occurrence(c,h,f,plan,ordinal,options={}){
  const base=options.start?new Date(options.start):scheduled(plan,ordinal);
  const specs=(options.items??[{}]).map((spec,index)=>{
    const start=spec.start??index*30,end=spec.end??start+30;
    return {...spec,start,end,fields:{
      combo_id:plan.combo_id??null,
      ...(plan.staff_mode==='SAME_STAFF'?{staff_id:plan.staff_id}:{}),
      start_at:new Date(+base+start*60000),end_at:new Date(+base+end*60000),...spec.fields,
    }};
  });
  return booking(c,h,f,{...options,items:specs,customer:options.customer??plan.customer_id,
    fields:{branch_id:plan.branch_id,combo_id:plan.combo_id??null,recurring_plan_id:plan.id,occurrence_ordinal:ordinal,...options.fields}});
}
async function activate(c,plan){await c.query("UPDATE recurring_booking_plans SET status='ACTIVE' WHERE id=$1",[plan.id]);}
async function recurring(c,h,f,options={}){
  const parent=await header(c,h,f,{...(options.count===undefined?{}:{occurrence_count:options.count}),...options.fields});
  const bookings=[];
  const occurrences=options.occurrences??Array.from({length:parent.occurrence_count},()=>({}));
  for(const [index,spec] of occurrences.entries())bookings.push(await occurrence(c,h,f,parent,spec.ordinal??index,spec));
  if(options.activate!==false)await activate(c,parent);
  return {parent,bookings};
}
// A second real service/variant allows ordered-selection mismatch tests without bad FKs/scopes.
async function catalog(c,h,f){
  f.serviceAExtra=await h.insert(c,'services',{id:h.randomUUID(),name:'TEST ONLY second recipe service',price:'100.00',duration_minutes:30,branch_id:f.branchA.id,category_id:f.categoryA.id});
  f.variantAExtra=await h.insert(c,'service_variants',{id:h.randomUUID(),name:'TEST ONLY second variant',code:'test-only-extra',price:'100.00',duration_minutes:30,service_id:f.serviceA.id});
  f.comboAExtra=await h.insert(c,'combos',{id:h.randomUUID(),name:'TEST ONLY second recipe combo',price:'100.00',branch_id:f.branchA.id});
  for(const staff of [f.staffA,f.staffA2])await h.insert(c,'staff_services',{staff_id:staff.id,service_id:f.serviceAExtra.id});
  return f;
}
const test=fn=>async h=>h.transaction(async c=>{const f=await catalog(c,h,await seed(c,h));await fn(c,f,h);});
module.exports={seed,booking,transition,flush,scheduled,header,occurrence,activate,recurring,catalog,test};
