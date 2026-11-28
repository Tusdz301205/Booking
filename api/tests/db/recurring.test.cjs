'use strict';
const {transition,flush,header,occurrence,activate,recurring,test}=require('./recurring-fixtures.cjs');
const cases={
  'CREATING is the initial default and cannot survive final validation':test(async(c,f,h)=>{
    await h.rejects(c,async()=>{
      const p=await header(c,h,f);h.assert.equal(p.status,'CREATING');
    },'23514');
  }),
  'complete CREATING plan still cannot commit without activation':test(async(c,f,h)=>{
    await h.rejects(c,()=>recurring(c,h,f,{activate:false}),'23514');
  }),
  'missing later occurrence rejects activation or deferred completeness':test(async(c,f,h)=>{
    await h.rejects(c,()=>recurring(c,h,f,{count:3,occurrences:[{},{}]}),'23514');
  }),
  'missing real ordinal zero rejects':test(async(c,f,h)=>{
    await h.rejects(c,()=>recurring(c,h,f,{count:2,occurrences:[{ordinal:1}]}),'23514');
  }),
  'activation before any occurrences cannot bypass later initial validation':test(async(c,f,h)=>{
    await h.rejects(c,async()=>{const p=await header(c,h,f);await activate(c,p);},'23514');
  }),
  'activation with raw booking headers but no items or seals rejects immediately':test(async(c,f,h)=>{
    await c.query('SAVEPOINT raw_creation');
    try{
      const p=await header(c,h,f,{occurrence_count:1,staff_mode:'SAME_STAFF',staff_id:f.staffA.id});
      await h.insert(c,'bookings',{id:h.randomUUID(),booking_code:'test-only-'+h.randomUUID(),
        customer_id:f.customers.A.id,branch_id:f.branchA.id,recurring_plan_id:p.id,occurrence_ordinal:0,
        start_at:'2050-01-10T02:00:00Z',end_at:'2050-01-10T02:30:00Z',pending_expires_at:new Date(Date.now()+3600000),
        total_original_amount:'100.00',total_discount_amount:'0.00',total_estimated_amount:'100.00'});
      await h.assert.rejects(()=>activate(c,p),{code:'23514'});
    }finally{await c.query('ROLLBACK TO SAVEPOINT raw_creation');await c.query('RELEASE SAVEPOINT raw_creation');}
  }),
  'activation before item/contact/history completion rejects immediately':test(async(c,f,h)=>{
    const p=await header(c,h,f,{occurrence_count:1});
    const b=await occurrence(c,h,f,p,0,{beforeContact:async()=>{
      await c.query('SAVEPOINT early_activation');
      try{await h.assert.rejects(()=>activate(c,p),{code:'23514'});}
      finally{await c.query('ROLLBACK TO SAVEPOINT early_activation');await c.query('RELEASE SAVEPOINT early_activation');}
    }});
    h.assert.ok(b.history.id);await activate(c,p);await flush(c);
  }),
  'activation before initial history seal rejects even with all items/contact':test(async(c,f,h)=>{
    const p=await header(c,h,f,{occurrence_count:1,staff_mode:'SAME_STAFF',staff_id:f.staffA.id});
    await occurrence(c,h,f,p,0,{beforeHistory:async()=>{
      await c.query('SAVEPOINT early_seal');
      try{await h.assert.rejects(()=>activate(c,p),{code:'23514'});}
      finally{await c.query('ROLLBACK TO SAVEPOINT early_seal');await c.query('RELEASE SAVEPOINT early_seal');}
    }});
    await activate(c,p);await flush(c);
  }),
  'late incorrect SAME_STAFF items cannot follow premature activation':test(async(c,f,h)=>{
    await h.rejects(c,async()=>{
      const p=await header(c,h,f,{occurrence_count:1,staff_mode:'SAME_STAFF',staff_id:f.staffA.id});
      await occurrence(c,h,f,p,0,{items:[{fields:{staff_id:f.staffA2.id}}],beforeHistory:()=>activate(c,p)});
      await activate(c,p);
    },'23514');
  }),
  'SAME_STAFF initial assignment must match requested resource':test(async(c,f,h)=>{
    await h.rejects(c,()=>recurring(c,h,f,{fields:{staff_mode:'SAME_STAFF',staff_id:f.staffA.id},occurrences:[{},{items:[{fields:{staff_id:f.staffA2.id}}]}]}),'23514');
  }),
  'ANY_AVAILABLE permits per-occurrence staff and price snapshots to differ':test(async(c,f,h)=>{
    const r=await recurring(c,h,f,{occurrences:[{items:[{original:10000,discount:100}]},{items:[{original:15000,discount:500,fields:{staff_id:f.staffA2.id}}]}]});await flush(c);
    const rows=(await c.query('SELECT b.occurrence_ordinal,i.staff_id,i.price_final_snapshot FROM bookings b JOIN booking_services i ON i.booking_id=b.id WHERE b.recurring_plan_id=$1 ORDER BY b.occurrence_ordinal',[r.parent.id])).rows;
    h.assert.deepEqual(rows.map(r=>r.price_final_snapshot),['99.00','145.00']);h.assert.deepEqual(rows.map(r=>r.staff_id),[f.staffA.id,f.staffA2.id]);
  }),
  'SAME_STAFF remains a request snapshot after allowed reassignment':test(async(c,f,h)=>{
    const r=await recurring(c,h,f,{fields:{staff_mode:'SAME_STAFF',staff_id:f.staffA.id}});await flush(c);
    await c.query('UPDATE booking_services SET staff_id=$1 WHERE id=$2',[f.staffA2.id,r.bookings[1].items[0].id]);await flush(c);
    h.assert.equal((await c.query('SELECT staff_id FROM recurring_booking_plans WHERE id=$1',[r.parent.id])).rows[0].staff_id,f.staffA.id);
  }),
  'plan cancellation preserves generated bookings and their capacity':test(async(c,f,h)=>{
    const r=await recurring(c,h,f);await flush(c);
    const before=(await c.query('SELECT * FROM bookings WHERE recurring_plan_id=$1 ORDER BY occurrence_ordinal',[r.parent.id])).rows;
    await c.query("UPDATE recurring_booking_plans SET status='CANCELLED' WHERE id=$1",[r.parent.id]);await flush(c);
    h.assert.deepEqual((await c.query('SELECT * FROM bookings WHERE recurring_plan_id=$1 ORDER BY occurrence_ordinal',[r.parent.id])).rows,before);
    h.assert.equal((await c.query('SELECT bool_and(i.blocks_capacity) AS blocks FROM booking_services i JOIN bookings b ON b.id=i.booking_id WHERE b.recurring_plan_id=$1',[r.parent.id])).rows[0].blocks,true);
  }),
  'cancel and reschedule ordinal zero retain real recipe and ordinal identity':test(async(c,f,h)=>{
    const r=await recurring(c,h,f);await flush(c);const b=r.bookings[0];
    const projection=async()=> (await c.query('SELECT selection_order,unit_ordinal,service_id,variant_id,combo_id FROM booking_services WHERE booking_id=$1 ORDER BY selection_order,unit_ordinal',[b.parent.id])).rows;
    const before=await projection();
    await c.query("UPDATE bookings SET start_at=start_at+interval '1 day',end_at=end_at+interval '1 day' WHERE id=$1",[b.parent.id]);
    await c.query("UPDATE booking_services SET start_at=start_at+interval '1 day',end_at=end_at+interval '1 day' WHERE booking_id=$1",[b.parent.id]);await flush(c);
    await transition(c,h,f,b,'CANCELLED');await flush(c);
    h.assert.deepEqual(await projection(),before);
    const row=(await c.query('SELECT recurring_plan_id,occurrence_ordinal FROM bookings WHERE id=$1',[b.parent.id])).rows[0];
    h.assert.equal(row.recurring_plan_id,r.parent.id);h.assert.equal(row.occurrence_ordinal,0);
    // Re-evaluate the plan after the anchor no longer matches its initial schedule.
    await c.query("UPDATE recurring_booking_plans SET status='PAUSED' WHERE id=$1",[r.parent.id]);await flush(c);
  }),
  'later occurrence conflict atomically rolls back plan and all child aggregates':test(async(c,f,h)=>{
    await recurring(c,h,f);await flush(c);
    const id=h.randomUUID(),ids=Array.from({length:3},()=>h.randomUUID());
    await h.rejects(c,()=>recurring(c,h,f,{fields:{id,anchor_date:'2050-01-03'},count:3,occurrences:ids.map(id=>({id}))}),'23P01');
    h.assert.equal((await c.query('SELECT count(*)::int AS n FROM recurring_booking_plans WHERE id=$1',[id])).rows[0].n,0);
    h.assert.equal((await c.query('SELECT count(*)::int AS n FROM bookings WHERE recurring_plan_id=$1',[id])).rows[0].n,0);
    for(const table of ['booking_services','booking_contacts','booking_status_histories'])
      h.assert.equal((await c.query('SELECT count(*)::int AS n FROM '+table+' WHERE booking_id=ANY($1::uuid[])',[ids])).rows[0].n,0);
  }),
  'duplicate actor/key rejects even with nonconflicting schedule':test(async(c,f,h)=>{
    const key=h.randomUUID();await recurring(c,h,f,{fields:{key_hash:key}});await flush(c);
    await h.rejects(c,()=>recurring(c,h,f,{fields:{key_hash:key,anchor_date:'2051-01-10'}}),'23505');
    await recurring(c,h,f,{fields:{key_hash:key,command_actor_id:f.users.customerB.id,anchor_date:'2051-01-10'}});await flush(c);
  }),
  'duplicate occurrence ordinal is unique while plan is CREATING':test(async(c,f,h)=>{
    const p=await header(c,h,f);await occurrence(c,h,f,p,0);
    await h.rejects(c,()=>occurrence(c,h,f,p,0),'23505');
    await occurrence(c,h,f,p,1);await activate(c,p);await flush(c);
  }),
};

for(const count of [1,2,12])cases['finite '+count+' real occurrences activate successfully']=test(async(c,f,h)=>{
  const r=await recurring(c,h,f,{count});await flush(c);
  const rows=(await c.query('SELECT occurrence_ordinal FROM bookings WHERE recurring_plan_id=$1 ORDER BY occurrence_ordinal',[r.parent.id])).rows;
  h.assert.deepEqual(rows.map(r=>r.occurrence_ordinal),Array.from({length:count},(_,i)=>i));
  h.assert.equal((await c.query('SELECT status FROM recurring_booking_plans WHERE id=$1',[r.parent.id])).rows[0].status,'ACTIVE');
});
const calendars=[
  ['weekly crosses year','WEEKLY','2049-12-28',540,['2049-12-28T02:00:00Z','2050-01-04T02:00:00Z','2050-01-11T02:00:00Z']],
  ['biweekly crosses month','BIWEEKLY','2050-01-24',540,['2050-01-24T02:00:00Z','2050-02-07T02:00:00Z','2050-02-21T02:00:00Z']],
  ['nonleap clamp restores day31','MONTHLY','2050-01-31',540,['2050-01-31T02:00:00Z','2050-02-28T02:00:00Z','2050-03-31T02:00:00Z','2050-04-30T02:00:00Z']],
  ['leap clamp restores day31','MONTHLY','2052-01-31',540,['2052-01-31T02:00:00Z','2052-02-29T02:00:00Z','2052-03-31T02:00:00Z']],
  ['day30 anchor restores after February','MONTHLY','2050-01-30',540,['2050-01-30T02:00:00Z','2050-02-28T02:00:00Z','2050-03-30T02:00:00Z']],
  ['HCMC midnight maps to previous UTC date','MONTHLY','2050-01-31',15,['2050-01-30T17:15:00Z','2050-02-27T17:15:00Z','2050-03-30T17:15:00Z']],
  ['HCMC last minute','WEEKLY','2050-01-10',1439,['2050-01-10T16:59:00Z','2050-01-17T16:59:00Z']],
];
for(const [label,frequency,anchor,minute,dates] of calendars)cases['calendar '+label]=test(async(c,f,h)=>{
  const r=await recurring(c,h,f,{count:dates.length,fields:{frequency,anchor_date:anchor,preferred_minute:minute},occurrences:dates.map(start=>({start}))});await flush(c);
  h.assert.deepEqual((await c.query('SELECT start_at FROM bookings WHERE recurring_plan_id=$1 ORDER BY occurrence_ordinal',[r.parent.id])).rows.map(r=>r.start_at.toISOString()),dates.map(s=>new Date(s).toISOString()));
});
for(const [label,options] of [
  ['weekly drift',{occurrences:[{},{start:'2050-01-18T02:00:00Z'}]}],
  ['wrong initial local time',{occurrences:[{start:'2050-01-10T03:00:00Z'},{}]}],
  ['monthly overflow instead of clamp',{count:2,fields:{frequency:'MONTHLY',anchor_date:'2050-01-31'},occurrences:[{start:'2050-01-31T02:00:00Z'},{start:'2050-03-03T02:00:00Z'}]}],
  ['monthly clamp drift from original anchor',{count:3,fields:{frequency:'MONTHLY',anchor_date:'2050-01-31'},occurrences:[{start:'2050-01-31T02:00:00Z'},{start:'2050-02-28T02:00:00Z'},{start:'2050-03-28T02:00:00Z'}]}],
])cases['initial schedule rejects '+label]=test(async(c,f,h)=>{await h.rejects(c,()=>recurring(c,h,f,options),'23514');});

const recipe=(...fields)=>fields.map(field=>({fields:field}));
for(const [label,recipes] of [
  ['service substitution',f=>[recipe({}),recipe({service_id:f.serviceAExtra.id})]],
  ['variant substitution',f=>[recipe({variant_id:f.variantA.id}),recipe({variant_id:f.variantAExtra.id})]],
  ['variant NULL substitution',f=>[recipe({variant_id:f.variantA.id}),recipe({})]],
  ['combo substitution',f=>[recipe({combo_id:f.comboA.id}),recipe({combo_id:f.comboAExtra.id})]],
  ['ordered selections swapped',f=>[recipe({},{service_id:f.serviceAExtra.id}),recipe({service_id:f.serviceAExtra.id},{})]],
  ['missing unit',()=>[recipe({selection_order:0,unit_ordinal:0},{selection_order:0,unit_ordinal:1}),recipe({selection_order:0,unit_ordinal:0})]],
  ['extra unit',()=>[recipe({}),recipe({selection_order:0,unit_ordinal:0},{selection_order:0,unit_ordinal:1})]],
])cases['ordered recipe rejects '+label]=test(async(c,f,h)=>{
  await h.rejects(c,()=>recurring(c,h,f,{occurrences:recipes(f).map(items=>({items}))}),'23514');
});
for(const [label,make] of [
  ['selection starts at1',()=>recipe({selection_order:1})],
  ['selection gap',()=>recipe({selection_order:0},{selection_order:2})],
  ['unit starts at1',()=>recipe({selection_order:0,unit_ordinal:1})],
  ['unit gap',()=>recipe({selection_order:0,unit_ordinal:0},{selection_order:0,unit_ordinal:2})],
  ['mixed group services',f=>recipe({selection_order:0,unit_ordinal:0},{selection_order:0,unit_ordinal:1,service_id:f.serviceAExtra.id})],
  ['mixed group variants',f=>recipe({selection_order:0,unit_ordinal:0},{selection_order:0,unit_ordinal:1,variant_id:f.variantA.id})],
  ['mixed group combos',f=>recipe({selection_order:0,unit_ordinal:0},{selection_order:0,unit_ordinal:1,combo_id:f.comboA.id})],
])cases['every recipe rejects '+label]=test(async(c,f,h)=>{
  const items=make(f);await h.rejects(c,()=>recurring(c,h,f,{occurrences:[{items},{items}]}),'23514');
});
cases['contiguous repeated units and distinct ordered selections form valid recipe']=test(async(c,f,h)=>{
  const items=recipe({selection_order:0,unit_ordinal:0},{selection_order:0,unit_ordinal:1},{selection_order:1,unit_ordinal:0,service_id:f.serviceAExtra.id});
  await recurring(c,h,f,{occurrences:[{items},{items}]});await flush(c);
});
cases['combo plan owns matching booking and all item combo identities']=test(async(c,f,h)=>{
  await recurring(c,h,f,{fields:{combo_id:f.comboA.id}});await flush(c);
});
cases['combo plan rejects item missing requested combo identity']=test(async(c,f,h)=>{
  await h.rejects(c,()=>recurring(c,h,f,{fields:{combo_id:f.comboA.id},occurrences:[{items:recipe({combo_id:null})},{items:recipe({combo_id:null})}]}),'23514');
});
for(const [label,fields] of [
  ['count0',()=>({occurrence_count:0})],['count13',()=>({occurrence_count:13})],
  ['minute negative',()=>({preferred_minute:-1})],['minute1440',()=>({preferred_minute:1440})],
  ['other timezone',()=>({timezone:'UTC'})],['empty key',()=>({key_hash:''})],['empty fingerprint',()=>({request_fingerprint:''})],
  ['nonpositive policy',()=>({policy_version:0})],['nonpositive result version',()=>({result_version:0})],
  ['SAME_STAFF missing staff',()=>({staff_mode:'SAME_STAFF'})],['ANY_AVAILABLE with staff',f=>({staff_id:f.staffA.id})],
  ['foreign requested staff',f=>({staff_mode:'SAME_STAFF',staff_id:f.staffB.id})],['foreign requested combo',f=>({combo_id:f.comboAExtra.id,branch_id:f.branchB.id})],
])cases['plan shape rejects '+label]=test(async(c,f,h)=>{await h.rejects(c,()=>header(c,h,f,fields(f)),'23514');});
for(const [label,fields] of [
  ['customer',f=>({customer_id:f.customers.B.id})],['branch',f=>({branch_id:f.branchB.id})],
  ['combo',f=>({combo_id:f.comboA.id})],['negative ordinal',()=>({occurrence_ordinal:-1})],
  ['ordinal outside finite set',()=>({occurrence_ordinal:2})],['missing ordinal',()=>({occurrence_ordinal:null})],
])cases['occurrence scope rejects '+label]=test(async(c,f,h)=>{
  await h.rejects(c,async()=>{const p=await header(c,h,f);await occurrence(c,h,f,p,0,{fields:fields(f)});},'23514');
});
for(const status of ['ACTIVE','PAUSED','CANCELLED'])cases['new plan cannot start '+status]=test(async(c,f,h)=>{await h.rejects(c,()=>header(c,h,f,{status}),'23514');});
for(const status of ['ACTIVE','PAUSED','CANCELLED'])cases[status+' plan rejects occurrence append']=test(async(c,f,h)=>{
  const r=await recurring(c,h,f);if(status!=='ACTIVE')await c.query('UPDATE recurring_booking_plans SET status=$1 WHERE id=$2',[status,r.parent.id]);await flush(c);
  await h.rejects(c,()=>occurrence(c,h,f,r.parent,2),'23514');
});
for(const [field,value] of [
  ['frequency',()=> 'MONTHLY'],['anchor_date',()=> '2050-01-11'],['preferred_minute',()=> 600],['timezone',()=> 'UTC'],
  ['occurrence_count',()=> 3],['staff_mode',()=> 'SAME_STAFF'],['staff_id',f=>f.staffA.id],['combo_id',f=>f.comboA.id],
  ['customer_id',f=>f.customers.B.id],['branch_id',f=>f.branchB.id],['command_actor_id',f=>f.users.customerB.id],
  ['key_hash',()=> 'changed'],['request_fingerprint',()=> 'changed'],['policy_version',()=> 2],['result_version',()=> 2],
])cases['active plan immutable '+field]=test(async(c,f,h)=>{
  const r=await recurring(c,h,f);await flush(c);
  await h.rejects(c,()=>c.query('UPDATE recurring_booking_plans SET '+field+'=$1 WHERE id=$2',[value(f),r.parent.id]),'23514');
});
cases['active plan and recipe rows cannot delete or reparent']=test(async(c,f,h)=>{
  const r=await recurring(c,h,f);await flush(c);const b=r.bookings[0];
  await h.rejects(c,()=>c.query('DELETE FROM recurring_booking_plans WHERE id=$1',[r.parent.id]),'23514');
  await h.rejects(c,()=>c.query('DELETE FROM bookings WHERE id=$1',[b.parent.id]),'23514');
  await h.rejects(c,()=>c.query('DELETE FROM booking_services WHERE booking_id=$1',[b.parent.id]),'23514');
  await h.rejects(c,()=>c.query('UPDATE bookings SET recurring_plan_id=NULL,occurrence_ordinal=NULL WHERE id=$1',[b.parent.id]),'23514');
  await h.rejects(c,()=>c.query('UPDATE bookings SET occurrence_ordinal=1 WHERE id=$1',[b.parent.id]),'23514');
  await h.rejects(c,()=>c.query('UPDATE booking_services SET booking_id=$1 WHERE id=$2',[r.bookings[1].parent.id,b.items[0].id]),'23514');
});
for(const [from,to,allowed] of [['ACTIVE','PAUSED',true],['PAUSED','ACTIVE',true],['ACTIVE','CANCELLED',true],['PAUSED','CANCELLED',true],['ACTIVE','CREATING',false],['PAUSED','CREATING',false],['CANCELLED','ACTIVE',false],['CANCELLED','PAUSED',false],['CANCELLED','CREATING',false]]){
  cases[`plan lifecycle ${from} -> ${to} ${allowed?'accepts':'rejects'}`]=test(async(c,f,h)=>{
    const r=await recurring(c,h,f);if(from!=='ACTIVE')await c.query('UPDATE recurring_booking_plans SET status=$1 WHERE id=$2',[from,r.parent.id]);await flush(c);
    const change=()=>c.query('UPDATE recurring_booking_plans SET status=$1 WHERE id=$2',[to,r.parent.id]);
    if(allowed){await change();await flush(c);h.assert.equal((await c.query('SELECT status FROM recurring_booking_plans WHERE id=$1',[r.parent.id])).rows[0].status,to);}
    else await h.rejects(c,change,'23514');
  });
}
module.exports=cases;
