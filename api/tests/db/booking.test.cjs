'use strict';
const {booking,transition,flush,test,instant}=require('./booking-fixtures.cjs');
const cases={
  'complete PENDING aggregate defaults and Decimal sums':test(async(c,f,h)=>{
    const b=await booking(c,h,f,{items:[{original:10001,discount:101},{start:30,end:60,original:9999,discount:99}]});
    await flush(c);
    const row=(await c.query('SELECT * FROM bookings WHERE id=$1',[b.parent.id])).rows[0];
    h.assert.equal(row.status,'PENDING');h.assert.equal(row.total_original_amount,'200.00');
    h.assert.equal(row.total_discount_amount,'2.00');h.assert.equal(row.total_estimated_amount,'198.00');
  }),
  'same staff overlapping bookings reject even for different customers':test(async(c,f,h)=>{
    await booking(c,h,f);await flush(c);
    await h.rejects(c,()=>booking(c,h,f,{customer:f.customers.B.id,items:[{start:15,end:45}]}),'23P01');
  }),
  'same staff overlapping sibling items reject':test(async(c,f,h)=>{
    await h.rejects(c,()=>booking(c,h,f,{items:[{},{start:15,end:45}]}),'23P01');
  }),
  'different staff and customers accept the same interval':test(async(c,f,h)=>{
    await booking(c,h,f);await booking(c,h,f,{customer:f.customers.B.id,items:[{fields:{staff_id:f.staffA2.id}}]});await flush(c);
  }),
  'customer overlap rejects on different staff':test(async(c,f,h)=>{
    await booking(c,h,f);await flush(c);
    await h.rejects(c,()=>booking(c,h,f,{items:[{fields:{staff_id:f.staffA2.id}}]}),'23P01');
  }),
  'customer exclusion covers gaps between its items':test(async(c,f,h)=>{
    await booking(c,h,f,{items:[{start:0,end:30},{start:60,end:90}]});await flush(c);
    await h.rejects(c,()=>booking(c,h,f,{items:[{start:30,end:60,fields:{staff_id:f.staffA2.id}}]}),'23P01');
  }),
  'half-open adjacent bookings and repeated service units succeed':test(async(c,f,h)=>{
    await booking(c,h,f,{items:[{fields:{selection_order:0,unit_ordinal:0}},{start:30,end:60,fields:{selection_order:0,unit_ordinal:1}}]});
    await booking(c,h,f,{items:[{start:60,end:90}]});await flush(c);
  }),
  'elapsed pending expiry retains capacity until explicit EXPIRED':test(async(c,f,h)=>{
    const b=await booking(c,h,f,{fields:{pending_expires_at:new Date(Date.now()-60000)}});await flush(c);
    await h.rejects(c,()=>booking(c,h,f,{customer:f.customers.B.id}),'23P01');
    await transition(c,h,f,b,'EXPIRED');await flush(c);
    h.assert.equal((await c.query('SELECT blocks_capacity FROM booking_services WHERE booking_id=$1',[b.parent.id])).rows[0].blocks_capacity,false);
    await booking(c,h,f);await flush(c);
    h.assert.equal((await c.query('SELECT count(*)::int AS n FROM booking_status_histories WHERE booking_id=$1',[b.parent.id])).rows[0].n,2);
  }),
  'direct child capacity writes cannot falsify parent-derived flags':test(async(c,f,h)=>{
    const b=await booking(c,h,f);await flush(c);
    // A guard may reject a forged flag or normalize it; persisted truth is required.
    await c.query('SAVEPOINT flag');
    try{await c.query('UPDATE booking_services SET blocks_capacity=false WHERE id=$1',[b.items[0].id]);await flush(c);}
    catch(e){h.assert.equal(e.code,'23514');await c.query('ROLLBACK TO SAVEPOINT flag');}
    await c.query('RELEASE SAVEPOINT flag');
    h.assert.equal((await c.query('SELECT blocks_capacity FROM booking_services WHERE id=$1',[b.items[0].id])).rows[0].blocks_capacity,true);
    await h.rejects(c,()=>booking(c,h,f,{customer:f.customers.B.id}),'23P01');
    await transition(c,h,f,b,'CANCELLED');await flush(c);
    await c.query('UPDATE booking_services SET blocks_capacity=true WHERE id=$1',[b.items[0].id]);await flush(c);
    h.assert.equal((await c.query('SELECT blocks_capacity FROM booking_services WHERE id=$1',[b.items[0].id])).rows[0].blocks_capacity,false);
  }),
  'deferred totals and envelope checks reject final inconsistency':test(async(c,f,h)=>{
    const b=await booking(c,h,f);await flush(c);
    for(const sql of ['total_original_amount=101,total_estimated_amount=101',"start_at=start_at-interval '1 minute'","end_at=end_at+interval '1 minute'"])
      await h.rejects(c,()=>c.query('UPDATE bookings SET '+sql+' WHERE id=$1',[b.parent.id]),'23514');
  }),
  'deferred nonempty and contact completeness checks reject':test(async(c,f,h)=>{
    await h.rejects(c,()=>booking(c,h,f,{items:[]}),'23514');
    await h.rejects(c,()=>booking(c,h,f,{beforeContact:()=>c.query('SET CONSTRAINTS ALL IMMEDIATE')}),'23514');
  }),
  'deferred initial history completeness check rejects unsealed aggregate':test(async(c,f,h)=>{
    await h.rejects(c,()=>booking(c,h,f,{beforeHistory:()=>c.query('SET CONSTRAINTS ALL IMMEDIATE')}),'23514');
  }),
  'only one initial NULL-to-PENDING history seals a booking':test(async(c,f,h)=>{
    const b=await booking(c,h,f);await flush(c);
    await h.rejects(c,()=>h.insert(c,'booking_status_histories',{id:h.randomUUID(),booking_id:b.parent.id,
      from_status:null,to_status:'PENDING',reason:'TEST ONLY duplicate initial history'}),'23505');
  }),
  'initial history seals item membership immediately within creation transaction':test(async(c,f,h)=>{
    const b=await booking(c,h,f,{items:[{start:0,end:30},{start:60,end:90}]});
    await c.query('SAVEPOINT immediate_seal');
    try{
      await h.assert.rejects(()=>h.insert(c,'booking_services',{
        ...b.items[0],id:h.randomUUID(),booking_id:b.parent.id,selection_order:2,
        start_at:instant(30),end_at:instant(60),price_original_snapshot:'0.00',discount_snapshot:'0.00',price_final_snapshot:'0.00',
      }),{code:'23514'});
    }finally{await c.query('ROLLBACK TO SAVEPOINT immediate_seal');await c.query('RELEASE SAVEPOINT immediate_seal');}
    await flush(c);
  }),
  'deferred aggregate sums reject internally consistent parent prices differing from items':test(async(c,f,h)=>{
    await h.rejects(c,()=>booking(c,h,f,{fields:{total_original_amount:'99.00',total_estimated_amount:'99.00'}}),'23514');
    await h.rejects(c,()=>booking(c,h,f,{fields:{total_discount_amount:'1.00',total_estimated_amount:'99.00'}}),'23514');
  }),
  'valid multi-item reschedule may temporarily mismatch parent envelope':test(async(c,f,h)=>{
    const b=await booking(c,h,f,{items:[{},{start:30,end:60}]});await flush(c);
    await c.query("UPDATE bookings SET start_at=start_at+interval '2 hours',end_at=end_at+interval '2 hours' WHERE id=$1",[b.parent.id]);
    await c.query("UPDATE booking_services SET start_at=start_at+interval '2 hours',end_at=end_at+interval '2 hours' WHERE booking_id=$1",[b.parent.id]);await flush(c);
    h.assert.equal(+(await c.query('SELECT start_at FROM bookings WHERE id=$1',[b.parent.id])).rows[0].start_at,+instant(120));
  }),
  'conflicting reschedule rolls parent items and history back atomically':test(async(c,f,h)=>{
    const b=await booking(c,h,f);await booking(c,h,f,{customer:f.customers.B.id,items:[{start:60,end:90}]});await flush(c);
    const before=(await c.query('SELECT * FROM bookings WHERE id=$1',[b.parent.id])).rows;
    await h.rejects(c,async()=>{
      await c.query("UPDATE bookings SET start_at=start_at+interval '1 hour',end_at=end_at+interval '1 hour' WHERE id=$1",[b.parent.id]);
      await h.insert(c,'booking_status_histories',{id:h.randomUUID(),booking_id:b.parent.id,from_status:'PENDING',to_status:'PENDING',reason:'TEST ONLY attempted reschedule'});
      await c.query("UPDATE booking_services SET start_at=start_at+interval '1 hour',end_at=end_at+interval '1 hour' WHERE booking_id=$1",[b.parent.id]);
    },'23P01');
    h.assert.deepEqual((await c.query('SELECT * FROM bookings WHERE id=$1',[b.parent.id])).rows,before);
    h.assert.equal(+(await c.query('SELECT start_at FROM booking_services WHERE booking_id=$1',[b.parent.id])).rows[0].start_at,+instant(0));
    h.assert.equal((await c.query('SELECT count(*)::int AS n FROM booking_status_histories WHERE booking_id=$1',[b.parent.id])).rows[0].n,1);
  }),
  'failed aggregate leaves no parent item contact or history':test(async(c,f,h)=>{
    const id=h.randomUUID();await h.rejects(c,()=>booking(c,h,f,{id,fields:{total_original_amount:'99.00',total_estimated_amount:'99.00'}}),'23514');
    for(const table of ['bookings','booking_services','booking_contacts','booking_status_histories'])
      h.assert.equal((await c.query('SELECT count(*)::int AS n FROM '+table+' WHERE '+(table==='bookings'?'id':'booking_id')+'=$1',[id])).rows[0].n,0);
  }),
  'durable actor/key idempotency is unique across nonconflicting slots':test(async(c,f,h)=>{
    const key=h.randomUUID();await booking(c,h,f,{fields:{key_hash:key}});await flush(c);
    await h.rejects(c,()=>booking(c,h,f,{items:[{start:60,end:90}],fields:{key_hash:key}}),'23505');
    await booking(c,h,f,{items:[{start:60,end:90}],fields:{key_hash:key,command_actor_id:f.users.customerB.id}});await flush(c);
  }),
};
// Each edge gets an isolated fixture, including the full legal path to its source.
const paths={PENDING:[],CONFIRMED:['CONFIRMED'],CHECKED_IN:['CONFIRMED','CHECKED_IN'],COMPLETED:['CONFIRMED','CHECKED_IN','COMPLETED'],CANCELLED:['CANCELLED'],REJECTED:['REJECTED'],EXPIRED:['EXPIRED'],NO_SHOW:['CONFIRMED','NO_SHOW']};
const legal={PENDING:['CONFIRMED','CANCELLED','REJECTED','EXPIRED'],CONFIRMED:['CHECKED_IN','CANCELLED','NO_SHOW'],CHECKED_IN:['COMPLETED','CANCELLED']};
for(const from of Object.keys(paths))for(const to of Object.keys(paths))if(from!==to){
  const valid=(legal[from]??[]).includes(to);
  cases[`lifecycle ${from} -> ${to} ${valid?'accepts':'rejects'}`]=test(async(c,f,h)=>{
    const b=await booking(c,h,f);for(const status of paths[from])await transition(c,h,f,b,status);await flush(c);
    if(!valid){await h.rejects(c,()=>transition(c,h,f,b,to),'23514');return;}
    await transition(c,h,f,b,to);await flush(c);
    const row=(await c.query('SELECT status FROM bookings WHERE id=$1',[b.parent.id])).rows[0];h.assert.equal(row.status,to);
    h.assert.equal((await c.query('SELECT blocks_capacity FROM booking_services WHERE booking_id=$1',[b.parent.id])).rows[0].blocks_capacity,['PENDING','CONFIRMED','CHECKED_IN'].includes(to));
  });
}
for(const status of Object.keys(paths).filter(s=>s!=='PENDING'))cases['creation cannot bypass PENDING via '+status]=test(async(c,f,h)=>{
  await h.rejects(c,()=>booking(c,h,f,{fields:{status}}),'23514');
});
for(const [label,table,column,value] of [
  ['item service','booking_services','service_id',f=>f.serviceB.id],
  ['item variant','booking_services','variant_id',f=>f.variantA.id],
  ['item combo','booking_services','combo_id',f=>f.comboA.id],
  ['item category','booking_services','category_snapshot_id',f=>f.categoryB.id],
  ['item name','booking_services','service_name_snapshot',()=> 'changed'],
  ['item category name','booking_services','category_name_snapshot',()=> 'changed'],
  ['item variant name','booking_services','variant_name_snapshot',()=> 'changed'],
  ['item combo name','booking_services','combo_name_snapshot',()=> 'changed'],
  ['item duration','booking_services','duration_snapshot',()=> 31],
  ['item original','booking_services','price_original_snapshot',()=> '101.00'],
  ['item discount','booking_services','discount_snapshot',()=> '1.00'],
  ['item final','booking_services','price_final_snapshot',()=> '99.00'],
  ['item promotion name','booking_services','promotion_name_snapshot',()=> 'changed'],
  ['item promotion type','booking_services','promotion_type_snapshot',()=> 'FIXED'],
  ['item promotion value','booking_services','promotion_value_snapshot',()=> '1.00'],
  ['item promotion identity','booking_services','promotion_id',()=> require('node:crypto').randomUUID()],
  ['item parent identity','booking_services','booking_id',()=> require('node:crypto').randomUUID()],
  ['item selection order','booking_services','selection_order',()=> 1],
  ['item unit ordinal','booking_services','unit_ordinal',()=> 1],
  ['contact name','booking_contacts','name',()=> 'changed'],
  ['contact phone','booking_contacts','phone',()=> '1111111111'],
  ['contact email','booking_contacts','email',()=> 'changed@example.invalid'],
  ['contact address','booking_contacts','address',()=> 'changed'],
  ['history reason','booking_status_histories','reason',()=> 'changed'],
  ['booking customer','bookings','customer_id',f=>f.customers.B.id],
  ['booking branch','bookings','branch_id',f=>f.branchB.id],
  ['booking code','bookings','booking_code',()=> 'changed'],
  ['booking actor','bookings','command_actor_id',f=>f.users.customerB.id],
  ['booking key','bookings','key_hash',()=> 'changed'],
  ['booking fingerprint','bookings','request_fingerprint',()=> 'changed'],
  ['booking result version','bookings','result_version',()=> 2],
  ['booking combo identity','bookings','combo_id',f=>f.comboA.id],
  ['booking recurrence identity','bookings','recurring_plan_id',()=> require('node:crypto').randomUUID()],
  ['booking ordinal identity','bookings','occurrence_ordinal',()=> 0],
])cases['immutable '+label]=test(async(c,f,h)=>{
  const b=await booking(c,h,f);await flush(c);
  const id=table==='bookings'?b.parent.id:table==='booking_services'?b.items[0].id:table==='booking_contacts'?b.contact.id:b.history.id;
  await h.rejects(c,()=>c.query(`UPDATE ${table} SET ${column}=$1 WHERE id=$2`,[value(f),id]),'23514');
});
for(const table of ['booking_services','booking_contacts','booking_status_histories','bookings'])cases['cannot delete retained '+table]=test(async(c,f,h)=>{
  const b=await booking(c,h,f);await flush(c);
  await h.rejects(c,()=>c.query('DELETE FROM '+table+' WHERE '+(table==='bookings'?'id':'booking_id')+'=$1',[b.parent.id]),'23514');
});
for(const [label,fields] of [
  ['wrong staff branch',f=>({staff_id:f.staffB.id})],['wrong service branch',f=>({service_id:f.serviceB.id})],
  ['wrong variant service',f=>({variant_id:f.variantB.id})],['wrong category tenant',f=>({category_snapshot_id:f.categoryB.id})],
])cases['booking scope rejects '+label]=test(async(c,f,h)=>{await h.rejects(c,()=>booking(c,h,f,{items:[{fields:fields(f)}]}),'23514');});
cases['inactive qualification cannot create booking']=test(async(c,f,h)=>{
  await c.query('UPDATE staff_services SET active=false WHERE staff_id=$1',[f.staffA.id]);
  await h.rejects(c,()=>booking(c,h,f),'23514');
});
cases['unqualified same-branch staff cannot create booking']=test(async(c,f,h)=>{
  await c.query('DELETE FROM staff_services WHERE staff_id=$1',[f.staffA2.id]);
  await h.rejects(c,()=>booking(c,h,f,{items:[{fields:{staff_id:f.staffA2.id}}]}),'23514');
});
cases['qualified reassignment succeeds before terminal but terminal assignment is immutable']=test(async(c,f,h)=>{
  const b=await booking(c,h,f);await flush(c);
  await c.query('UPDATE booking_services SET staff_id=$1 WHERE id=$2',[f.staffA2.id,b.items[0].id]);await flush(c);
  await transition(c,h,f,b,'CANCELLED');await flush(c);
  await h.rejects(c,()=>c.query('UPDATE booking_services SET staff_id=$1 WHERE id=$2',[f.staffA.id,b.items[0].id]),'23514');
  await h.rejects(c,()=>c.query("UPDATE booking_services SET start_at=start_at+interval '1 hour',end_at=end_at+interval '1 hour' WHERE id=$1",[b.items[0].id]),'23514');
});
for(const [label,options] of [
  ['missing hold',{fields:{pending_expires_at:null}}],['zero booking interval',{fields:{end_at:instant(0)}}],
  ['zero item interval',{items:[{end:0}]}],['negative discount',{items:[{discount:-1}]}],
  ['duration differs from planned interval',{items:[{fields:{duration_snapshot:31}}]}],
  ['excess discount',{items:[{discount:10001}]}],['negative selection',{items:[{fields:{selection_order:-1}}]}],
])cases['invalid '+label+' rejects']=test(async(c,f,h)=>{await h.rejects(c,()=>booking(c,h,f,options),'23514');});
cases['catalog and profile edits preserve persisted contact and item snapshots']=test(async(c,f,h)=>{
  const b=await booking(c,h,f);await flush(c);
  const beforeItem=(await c.query('SELECT * FROM booking_services WHERE id=$1',[b.items[0].id])).rows;
  const beforeContact=(await c.query('SELECT * FROM booking_contacts WHERE id=$1',[b.contact.id])).rows;
  await c.query("UPDATE services SET name='TEST ONLY renamed',price=250 WHERE id=$1",[f.serviceA.id]);
  await c.query("UPDATE users SET full_name='TEST ONLY changed customer' WHERE id=$1",[f.users.customerA.id]);
  await flush(c);
  h.assert.deepEqual((await c.query('SELECT * FROM booking_services WHERE id=$1',[b.items[0].id])).rows,beforeItem);
  h.assert.deepEqual((await c.query('SELECT * FROM booking_contacts WHERE id=$1',[b.contact.id])).rows,beforeContact);
});
module.exports=cases;
