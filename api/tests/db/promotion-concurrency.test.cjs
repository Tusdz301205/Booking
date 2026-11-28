const {seed,promotion}=require('./promotion-fixtures.cjs');
const {flush}=require('./booking-fixtures.cjs');
const cases={};
for(const isolation of ['READ COMMITTED','REPEATABLE READ'])cases[isolation+' target deletion cannot empty SELECTED via write skew']=async h=>{
 const a=await h.connect(),b=await h.connect(),o=await h.connect();let pending;
 try{
  for(const c of [a,b])await c.query("SET statement_timeout='12s'");
  await a.query('BEGIN');const f=await seed(a,h),p=await promotion(a,h,f);
  await h.insert(a,'promotion_services',{promotion_id:p.id,service_id:f.serviceA.id});await h.insert(a,'promotion_combos',{promotion_id:p.id,combo_id:f.comboA.id});await a.query('COMMIT');
  await b.query('BEGIN ISOLATION LEVEL '+isolation);await b.query('SELECT id FROM promotions WHERE id=$1',[p.id]);
  await a.query('BEGIN');await a.query('DELETE FROM promotion_services WHERE promotion_id=$1',[p.id]);await flush(a);
  const ap=(await a.query('SELECT pg_backend_pid() pid')).rows[0].pid,bp=(await b.query('SELECT pg_backend_pid() pid')).rows[0].pid;
  pending=(async()=>{await b.query('DELETE FROM promotion_combos WHERE promotion_id=$1',[p.id]);await flush(b);})().then(()=>({}),error=>({error}));
  let blocked=false;const until=Date.now()+6000;
  while(Date.now()<until){if((await o.query('SELECT pg_blocking_pids($1) p',[bp])).rows[0].p.includes(ap)){blocked=true;break;}await new Promise(r=>setTimeout(r,10));}
  h.assert.ok(blocked,'must wait on actual shared promotion tuple');await a.query('COMMIT');
  const result=await pending;h.assert.ok(result.error);h.assert.equal(result.error.code,isolation==='REPEATABLE READ'?'40001':'23514');await b.query('ROLLBACK');
  h.assert.equal((await o.query('SELECT count(*)::int n FROM promotion_combos WHERE promotion_id=$1',[p.id])).rows[0].n,1);
 }finally{await a.query('ROLLBACK');if(pending)await pending;await b.query('ROLLBACK');await a.end();await b.end();await o.end();}
};
module.exports=cases;
