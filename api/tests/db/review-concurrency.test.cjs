const {seed,complete,review}=require('./review-fixtures.cjs');
module.exports={async 'concurrent review duplicate has one committed author review'(h){
 const a=await h.connect(),b=await h.connect(),o=await h.connect();let pending;
 try{
  await b.query("SET statement_timeout='12s'");await a.query('BEGIN');const f=await seed(a,h),v=await complete(a,h,f);await a.query('COMMIT');
  await a.query('BEGIN');await review(a,h,f,v);await b.query('BEGIN');
  const ap=(await a.query('SELECT pg_backend_pid() pid')).rows[0].pid,bp=(await b.query('SELECT pg_backend_pid() pid')).rows[0].pid;
  pending=review(b,h,f,v).then(()=>({}),error=>({error}));let blocked=false;
  const until=Date.now()+6000;while(Date.now()<until){if((await o.query('SELECT pg_blocking_pids($1) p',[bp])).rows[0].p.includes(ap)){blocked=true;break;}await new Promise(r=>setTimeout(r,10));}
  h.assert.ok(blocked);await a.query('COMMIT');const result=await pending;h.assert.equal(result.error?.code,'23505');await b.query('ROLLBACK');
  h.assert.equal((await o.query('SELECT count(*)::int n FROM reviews WHERE booking_id=$1',[v.parent.id])).rows[0].n,1);
 }finally{await a.query('ROLLBACK');if(pending)await pending;await b.query('ROLLBACK');await a.end();await b.end();await o.end();}
}};
