'use strict';
const {seed,recurring,occurrence,flush}=require('./recurring-fixtures.cjs');
// Real sessions on the isolated rehearsal only. Marked synthetic fixtures persist.
const capture=p=>p.then(value=>({value}),error=>({error}));
async function blockedBy(observer,waiter,holder,assert){
  const deadline=Date.now()+8000;
  while(Date.now()<deadline){
    const row=(await observer.query('SELECT pg_blocking_pids($1) AS blockers',[waiter])).rows[0];
    if(row.blockers.includes(holder))return;
    await new Promise(resolve=>setTimeout(resolve,10)); // Poll pacing, never the synchronization condition.
  }
  assert.fail('Expected actual PostgreSQL wait for the first writer');
}
async function sessions(h,fn){
  const clients=[];let pending;
  try{
    for(let i=0;i<3;i++){const c=await h.connect();clients.push(c);await c.query("SET statement_timeout='12s'");}
    const [a,b,o]=clients,ids=[];
    for(const c of [a,b])ids.push((await c.query('SELECT pg_backend_pid() AS pid')).rows[0].pid);
    await a.query('BEGIN');const f=await seed(a,h);await a.query('COMMIT');
    await fn(a,b,o,ids,f,p=>{pending=p;});
  }finally{
    if(clients[0])await clients[0].query('ROLLBACK');
    if(pending)await pending;
    for(const c of clients){await c.query('ROLLBACK');await c.end();}
  }
}
async function absent(c,h,planId,bookingIds){
  h.assert.equal((await c.query('SELECT count(*)::int AS n FROM recurring_booking_plans WHERE id=$1',[planId])).rows[0].n,0);
  h.assert.equal((await c.query('SELECT count(*)::int AS n FROM bookings WHERE recurring_plan_id=$1',[planId])).rows[0].n,0);
  for(const table of ['booking_services','booking_contacts','booking_status_histories'])
    h.assert.equal((await c.query('SELECT count(*)::int AS n FROM '+table+' WHERE booking_id=ANY($1::uuid[])',[bookingIds])).rows[0].n,0);
}
const cases={
  async 'different actors same key and independent resources both commit after barrier'(h){
    await sessions(h,async(a,b,o,_pids,f,track)=>{
      const key=h.randomUUID();await a.query('BEGIN');await b.query('BEGIN');
      const first=await recurring(a,h,f,{fields:{key_hash:key}});await flush(a);
      const pending=capture((async()=>{
        const second=await recurring(b,h,f,{fields:{key_hash:key,command_actor_id:f.users.customerB.id,customer_id:f.customers.B.id},
          occurrences:[{items:[{fields:{staff_id:f.staffA2.id}}]},{items:[{fields:{staff_id:f.staffA2.id}}]}]});
        await flush(b);return second;
      })());track(pending);
      const outcome=await pending;h.assert.ifError(outcome.error);
      const ids=[first.parent.id,outcome.value.parent.id];
      h.assert.equal((await o.query('SELECT count(*)::int AS n FROM recurring_booking_plans WHERE id=ANY($1::uuid[])',[ids])).rows[0].n,0);
      await a.query('COMMIT');await b.query('COMMIT');
      h.assert.equal((await o.query('SELECT count(*)::int AS n FROM recurring_booking_plans WHERE id=ANY($1::uuid[])',[ids])).rows[0].n,2);
    });
  },
  async 'concurrent later occurrence conflict leaves exactly one complete plan'(h){
    await sessions(h,async(a,b,o,[aPid,bPid],f,track)=>{
      await a.query('BEGIN');const first=await recurring(a,h,f);await flush(a);
      const loser=h.randomUUID(),ids=[h.randomUUID(),h.randomUUID()];await b.query('BEGIN');
      const pending=capture((async()=>{
        await recurring(b,h,f,{fields:{id:loser,anchor_date:'2050-01-03'},occurrences:ids.map(id=>({id}))});await flush(b);
      })());track(pending);
      await blockedBy(o,bPid,aPid,h.assert);await a.query('COMMIT');
      const result=await pending;h.assert.ok(result.error);h.assert.equal(result.error.code,'23P01');await b.query('ROLLBACK');
      await absent(o,h,loser,ids);
      h.assert.equal((await o.query('SELECT count(*)::int AS n FROM bookings WHERE recurring_plan_id=$1',[first.parent.id])).rows[0].n,2);
    });
  },
};
for(const isolation of ['READ COMMITTED','REPEATABLE READ'])cases[isolation+' concurrent duplicate actor/key creates one finite plan']=async h=>{
  await sessions(h,async(a,b,o,[aPid,bPid],f,track)=>{
    const key=h.randomUUID(),loser=h.randomUUID(),ids=[h.randomUUID(),h.randomUUID()];
    await a.query('BEGIN');const first=await recurring(a,h,f,{fields:{key_hash:key}});await flush(a);
    await b.query('BEGIN ISOLATION LEVEL '+isolation);
    // Duplicate key is the only conflict: a different year avoids slot exclusions.
    const pending=capture((async()=>{
      await recurring(b,h,f,{fields:{id:loser,key_hash:key,anchor_date:'2051-01-10'},occurrences:ids.map(id=>({id}))});await flush(b);
    })());track(pending);
    await blockedBy(o,bPid,aPid,h.assert);await a.query('COMMIT');
    const result=await pending;h.assert.ok(result.error);h.assert.equal(result.error.code,'23505');await b.query('ROLLBACK');
    await absent(o,h,loser,ids);
    h.assert.equal((await o.query('SELECT count(*)::int AS n FROM recurring_booking_plans WHERE command_actor_id=$1 AND key_hash=$2',[f.users.customerA.id,key])).rows[0].n,1);
    h.assert.equal((await o.query('SELECT count(*)::int AS n FROM bookings WHERE recurring_plan_id=$1',[first.parent.id])).rows[0].n,2);
  });
};
for(const complete of [false,true])cases['actual COMMIT rejects '+(complete?'complete unactivated':'empty CREATING')+' plan']=async h=>{
  await sessions(h,async(a,_b,o,_pids,f)=>{
    const id=h.randomUUID(),ids=complete?[h.randomUUID(),h.randomUUID()]:[];
    await a.query('BEGIN');
    await recurring(a,h,f,{fields:{id},activate:false,occurrences:ids.map(id=>({id}))});
    const result=await capture(a.query('COMMIT'));h.assert.ok(result.error);h.assert.equal(result.error.code,'23514');
    await a.query('ROLLBACK');await absent(o,h,id,ids);
  });
};
for(const isolation of ['READ COMMITTED','REPEATABLE READ'])cases[isolation+' occurrence append serializes with plan cancellation']=async h=>{
  await sessions(h,async(a,b,o,[aPid,bPid],f,track)=>{
    await a.query('BEGIN');const r=await recurring(a,h,f);await a.query('COMMIT');
    await b.query('BEGIN ISOLATION LEVEL '+isolation);
    await b.query('SELECT status FROM recurring_booking_plans WHERE id=$1',[r.parent.id]);
    await a.query('BEGIN');await a.query("UPDATE recurring_booking_plans SET status='CANCELLED' WHERE id=$1",[r.parent.id]);
    const pending=capture(occurrence(b,h,f,r.parent,0));track(pending);
    await blockedBy(o,bPid,aPid,h.assert);await a.query('COMMIT');
    const result=await pending;h.assert.ok(result.error);h.assert.equal(result.error.code,isolation==='REPEATABLE READ'?'40001':'23514');await b.query('ROLLBACK');
    h.assert.equal((await o.query('SELECT count(*)::int AS n FROM bookings WHERE recurring_plan_id=$1',[r.parent.id])).rows[0].n,2);
    h.assert.equal((await o.query('SELECT status FROM recurring_booking_plans WHERE id=$1',[r.parent.id])).rows[0].status,'CANCELLED');
  });
};
module.exports=cases;
