'use strict';
const {seed}=require('./fixtures.cjs');

// Synthetic, complete aggregates. No working-hours/API authorization assumptions.
const instant=minutes=>new Date(Date.UTC(2050,0,10,2,minutes));
const money=cents=>(cents/100).toFixed(2);
async function booking(c,h,f,options={}) {
  const specs=options.items??[{}];
  const items=specs.map((s,index)=>({
    id:h.randomUUID(),selection_order:index,unit_ordinal:0,
    start_at:instant(s.start??0),end_at:instant(s.end??30),
    service_id:f.serviceA.id,staff_id:f.staffA.id,category_snapshot_id:f.categoryA.id,
    service_name_snapshot:'TEST ONLY service snapshot',category_name_snapshot:'TEST ONLY category snapshot',
    duration_snapshot:(s.end??30)-(s.start??0),price_original_snapshot:money(s.original??10000),
    discount_snapshot:money(s.discount??0),price_final_snapshot:money((s.original??10000)-(s.discount??0)),
    ...s.fields,
  }));
  const fields={id:options.id??h.randomUUID(),booking_code:'test-only-'+h.randomUUID(),
    customer_id:options.customer??f.customers.A.id,branch_id:f.branchA.id,
    start_at:items.length?new Date(Math.min(...items.map(i=>+new Date(i.start_at)))):instant(0),
    end_at:items.length?new Date(Math.max(...items.map(i=>+new Date(i.end_at)))):instant(30),
    pending_expires_at:new Date(Date.now()+3600000),
    total_original_amount:money(specs.reduce((n,s)=>n+(s.original??10000),0)),
    total_discount_amount:money(specs.reduce((n,s)=>n+(s.discount??0),0)),
    total_estimated_amount:money(specs.reduce((n,s)=>n+(s.original??10000)-(s.discount??0),0)),
    command_actor_id:f.users.customerA.id,key_hash:h.randomUUID(),request_fingerprint:h.randomUUID(),
    ...options.fields};
  const parent=await h.insert(c,'bookings',fields);
  for(const item of items)await h.insert(c,'booking_services',{...item,booking_id:parent.id});
  // Allows an assertion about deferred incompleteness, before filling the contact.
  if(options.beforeContact)await options.beforeContact(parent,items);
  const contact=await h.insert(c,'booking_contacts',{id:h.randomUUID(),booking_id:parent.id,
    name:'TEST ONLY immutable contact',phone:'0000000000',email:'test-only@example.invalid',address:'SYNTHETIC TEST ADDRESS'});
  if(options.beforeHistory)await options.beforeHistory(parent,items,contact);
  // Initial history is LAST: it seals the purchased item membership immediately.
  const history=await h.insert(c,'booking_status_histories',{id:h.randomUUID(),booking_id:parent.id,
    from_status:null,to_status:'PENDING',actor_id:f.users.customerA.id,reason:'TEST ONLY creation'});
  return {parent,items,contact,history};
}
async function transition(c,h,f,b,status) {
  const old=(await c.query('SELECT status FROM bookings WHERE id=$1',[b.parent.id])).rows[0].status;
  await c.query('UPDATE bookings SET status=$1 WHERE id=$2',[status,b.parent.id]);
  await h.insert(c,'booking_status_histories',{id:h.randomUUID(),booking_id:b.parent.id,
    from_status:old,to_status:status,actor_id:f.users.ownerA.id,reason:'TEST ONLY transition'});
}
async function flush(c) {await c.query('SET CONSTRAINTS ALL IMMEDIATE');await c.query('SET CONSTRAINTS ALL DEFERRED');}
const test=fn=>async h=>h.transaction(async c=>{const f=await seed(c,h);await fn(c,f,h);});
module.exports={seed,booking,transition,flush,test,instant};
