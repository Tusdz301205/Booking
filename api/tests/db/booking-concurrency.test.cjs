'use strict';
const {seed,booking,transition,flush,instant}=require('./booking-fixtures.cjs');

// These suites require the deployed migration on an isolated rehearsal database.
// Like identity-concurrency, they retain explicitly marked synthetic fixtures.
// No mocks, migration deployment, skip paths, or timing-based race assumptions.
const capture=promise=>promise.then(value=>({value}),error=>({error}));
async function blockedBy(observer,waiter,holder,assert) {
  const deadline=Date.now()+8000;
  while(Date.now()<deadline){
    const row=(await observer.query('SELECT pg_blocking_pids($1) AS blockers',[waiter])).rows[0];
    if(row.blockers.includes(holder))return;
    // Yield only between observed lock-state polls; elapsed time is never a barrier.
    await new Promise(resolve=>setTimeout(resolve,10));
  }
  assert.fail('Expected waiter backend '+waiter+' to block on holder backend '+holder);
}
async function sessions(h,fn){
  const clients=[];let pending;
  try{
    for(let i=0;i<3;i++){
      const c=await h.connect();clients.push(c);
      await c.query("SET statement_timeout='12s'");
    }
    const [a,b,o]=clients;
    const ids=[];for(const c of [a,b])ids.push((await c.query('SELECT pg_backend_pid() AS pid')).rows[0].pid);
    await fn(a,b,o,ids,p=>{pending=p;});
  }finally{
    // Release the first writer even when lock observation/assertion fails.
    if(clients[0])await clients[0].query('ROLLBACK');
    if(pending)await pending;
    for(const c of clients){await c.query('ROLLBACK');await c.end();}
  }
}
async function committedSeed(a,h){await a.query('BEGIN');const f=await seed(a,h);await a.query('COMMIT');return f;}
const createRace=kind=>async h=>sessions(h,async(a,b,o,[aPid,bPid],track)=>{
  const f=await committedSeed(a,h),firstId=h.randomUUID(),loserId=h.randomUUID();
  await a.query('BEGIN');
  await booking(a,h,f,{id:firstId,...(kind==='idempotency'?{fields:{key_hash:'test-only-race-key'}}:{})});await flush(a);
  await b.query('BEGIN');
  const options=kind==='staff'?{customer:f.customers.B.id}:kind==='customer'?{items:[{fields:{staff_id:f.staffA2.id}}]}:
    {customer:f.customers.B.id,items:[{start:60,end:90}],fields:{key_hash:'test-only-race-key'}};
  // Idempotency uses a nonconflicting slot to prove uniqueness is the cause.
  const pending=capture((async()=>{await booking(b,h,f,{id:loserId,...options});await flush(b);})());track(pending);
  await blockedBy(o,bPid,aPid,h.assert);await a.query('COMMIT');
  const result=await pending;h.assert.ok(result.error,'Only one conflicting create may succeed');
  h.assert.equal(result.error.code,kind==='idempotency'?'23505':'23P01');await b.query('ROLLBACK');
  h.assert.equal((await o.query('SELECT count(*)::int AS n FROM bookings WHERE id=ANY($1::uuid[])',[[firstId,loserId]])).rows[0].n,1);
  for(const table of ['booking_services','booking_contacts','booking_status_histories'])
    h.assert.equal((await o.query('SELECT count(*)::int AS n FROM '+table+' WHERE booking_id=$1',[loserId])).rows[0].n,0);
});

const transferRace=(isolation,first)=>async h=>sessions(h,async(a,b,o,[aPid,bPid],track)=>{
  const f=await committedSeed(a,h),id=h.randomUUID();
  // b deliberately holds the earlier snapshot before a writes the shared fence.
  await b.query('BEGIN ISOLATION LEVEL '+isolation);
  await b.query('SELECT branch_id FROM staff_profiles WHERE id=$1',[f.staffA.id]);
  await a.query('BEGIN');
  let pending;
  if(first==='transfer'){
    await a.query('UPDATE staff_services SET active=false WHERE staff_id=$1',[f.staffA.id]);
    await a.query('UPDATE staff_profiles SET branch_id=$1 WHERE id=$2',[f.branchB.id,f.staffA.id]);
    pending=capture((async()=>{await booking(b,h,f,{id});await flush(b);})());
  }else{
    await booking(a,h,f,{id});await flush(a);
    pending=capture((async()=>{
      await b.query('UPDATE staff_services SET active=false WHERE staff_id=$1',[f.staffA.id]);
      await b.query('UPDATE staff_profiles SET branch_id=$1 WHERE id=$2',[f.branchB.id,f.staffA.id]);
    })());
  }
  track(pending);await blockedBy(o,bPid,aPid,h.assert);await a.query('COMMIT');
  const outcome=await pending;h.assert.ok(outcome.error,'Booking and incompatible staff transfer cannot both commit');
  h.assert.equal(outcome.error.code,isolation==='REPEATABLE READ'?'40001':'23514');await b.query('ROLLBACK');
  const state=(await o.query('SELECT p.branch_id,q.active FROM staff_profiles p JOIN staff_services q ON q.staff_id=p.id WHERE p.id=$1 AND q.service_id=$2',[f.staffA.id,f.serviceA.id])).rows[0];
  h.assert.equal(state.branch_id,first==='transfer'?f.branchB.id:f.branchA.id);
  h.assert.equal(state.active,first!=='transfer');
  h.assert.equal((await o.query('SELECT count(*)::int AS n FROM bookings WHERE id=$1',[id])).rows[0].n,first==='transfer'?0:1);
});

const cases={
  'two real concurrent creates on same staff have one winner':createRace('staff'),
  'two real concurrent creates for same customer on different staff have one winner':createRace('customer'),
  'two real concurrent creates with same actor/key have one winner':createRace('idempotency'),
  async 'different qualified staff and customers both commit after transaction barrier'(h){
    await sessions(h,async(a,b,o,_ids,track)=>{
      const f=await committedSeed(a,h);await a.query('BEGIN');await b.query('BEGIN');
      const first=await booking(a,h,f);await flush(a);
      const pending=capture((async()=>{
        const second=await booking(b,h,f,{customer:f.customers.B.id,items:[{fields:{staff_id:f.staffA2.id}}]});
        await flush(b);return second;
      })());track(pending);
      // Barrier: both complete aggregates validate while both transactions remain open.
      const result=await pending;h.assert.ifError(result.error);
      h.assert.equal((await o.query('SELECT count(*)::int AS n FROM bookings WHERE id=ANY($1::uuid[])',[[first.parent.id,result.value.parent.id]])).rows[0].n,0);
      await a.query('COMMIT');await b.query('COMMIT');
      h.assert.equal((await o.query('SELECT count(*)::int AS n FROM bookings WHERE id=ANY($1::uuid[])',[[first.parent.id,result.value.parent.id]])).rows[0].n,2);
    });
  },
  'transfer-first REPEATABLE READ stale booking aborts':transferRace('REPEATABLE READ','transfer'),
  'booking-first REPEATABLE READ stale transfer aborts':transferRace('REPEATABLE READ','booking'),
  'transfer-first READ COMMITTED booking rechecks scope':transferRace('READ COMMITTED','transfer'),
  'booking-first READ COMMITTED transfer preserves reservation':transferRace('READ COMMITTED','booking'),
};
for(const status of ['PENDING','CONFIRMED'])cases[status+' committed initial seal rejects zero-priced gap append']=async h=>{
  await sessions(h,async(a,b,o)=>{
    const f=await committedSeed(a,h);await a.query('BEGIN');
    const aggregate=await booking(a,h,f,{items:[{start:0,end:30},{start:60,end:90}]});
    if(status==='CONFIRMED')await transition(a,h,f,aggregate,'CONFIRMED');
    await flush(a);await a.query('COMMIT');
    await b.query('BEGIN');
    // This item fits the gap, has no overlap and changes neither amount nor envelope.
    // Only purchased-membership sealing should reject it.
    await h.rejects(b,()=>h.insert(b,'booking_services',{
      ...aggregate.items[0],id:h.randomUUID(),booking_id:aggregate.parent.id,
      selection_order:2,unit_ordinal:0,start_at:instant(30),end_at:instant(60),
      price_original_snapshot:'0.00',discount_snapshot:'0.00',price_final_snapshot:'0.00',
    }),'23514');
    await b.query('COMMIT');
    h.assert.equal((await o.query('SELECT count(*)::int AS n FROM booking_services WHERE booking_id=$1',[aggregate.parent.id])).rows[0].n,2);
    h.assert.equal((await o.query('SELECT status FROM bookings WHERE id=$1',[aggregate.parent.id])).rows[0].status,status);
  });
};
module.exports=cases;
