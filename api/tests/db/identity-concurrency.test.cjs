const {seed}=require('./fixtures.cjs');
// Each race commits marked synthetic fixtures into the isolated rehearsal only.
// All raced qualification writes roll back; no real or OLD data is accessed.
const race = isolation => async h => {
  const a=await h.connect(),b=await h.connect(),observer=await h.connect();
  let pending;
  try {
    await a.query('BEGIN');const f=await seed(a,h);
    await a.query('UPDATE staff_services SET active=false WHERE staff_id=$1',[f.staffA.id]);await a.query('COMMIT');
    const aPid=(await a.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
    const bPid=(await b.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
    await b.query('BEGIN ISOLATION LEVEL '+isolation);
    // Establish a stale snapshot deliberately for REPEATABLE READ.
    await b.query('SELECT branch_id FROM staff_profiles WHERE id=$1',[f.staffA.id]);
    await a.query('BEGIN');
    await a.query('UPDATE staff_profiles SET branch_id=$1 WHERE id=$2',[f.branchB.id,f.staffA.id]);
    pending=b.query('UPDATE staff_services SET active=true WHERE staff_id=$1 AND service_id=$2',[f.staffA.id,f.serviceA.id]).then(()=>({ok:true}),error=>({error}));
    let blocked=false;const deadline=Date.now()+5000;
    while(Date.now()<deadline){
      const row=(await observer.query('SELECT pg_blocking_pids($1) AS blockers',[bPid])).rows[0];
      if(row.blockers.includes(aPid)){blocked=true;break;}
      await new Promise(resolve=>setTimeout(resolve,10));
    }
    h.assert.ok(blocked,'Qualification activation must wait for the actual staff row lock');
    await a.query('COMMIT');
    const outcome=await pending;
    h.assert.ok(outcome.error,'Cross-branch qualification activation must not commit');
    h.assert.equal(outcome.error.code,isolation==='REPEATABLE READ'?'40001':'23514');
    if(isolation==='READ COMMITTED')h.assert.equal(outcome.error.constraint,'mvp48_staff_qualification');
    await b.query('ROLLBACK');
    const state=(await a.query('SELECT p.branch_id,q.active FROM staff_profiles p JOIN staff_services q ON q.staff_id=p.id WHERE p.id=$1 AND q.service_id=$2',[f.staffA.id,f.serviceA.id])).rows[0];
    h.assert.equal(state.branch_id,f.branchB.id);h.assert.equal(state.active,false);
  } finally {
    // Release the holder first so a failed assertion cannot hang cleanup.
    await a.query('ROLLBACK');if(pending)await pending;await b.query('ROLLBACK');
    await a.end();await b.end();await observer.end();
  }
};
module.exports={
  'READ COMMITTED activation serializes against staff branch transfer':race('READ COMMITTED'),
  'REPEATABLE READ stale qualification activation aborts safely':race('REPEATABLE READ'),
  async 'activation-first REPEATABLE READ transfer cannot use stale inactive qualification'(h){
    const activation=await h.connect(),transfer=await h.connect();
    try{
      await activation.query('BEGIN');const f=await seed(activation,h);
      await activation.query('UPDATE staff_services SET active=false WHERE staff_id=$1',[f.staffA.id]);await activation.query('COMMIT');
      await transfer.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
      await transfer.query('SELECT branch_id FROM staff_profiles WHERE id=$1',[f.staffA.id]);
      await activation.query('BEGIN');
      await activation.query('UPDATE staff_services SET active=true WHERE staff_id=$1 AND service_id=$2',[f.staffA.id,f.serviceA.id]);await activation.query('COMMIT');
      let error;try{await transfer.query('UPDATE staff_profiles SET branch_id=$1 WHERE id=$2',[f.branchB.id,f.staffA.id]);}catch(e){error=e;}
      h.assert.ok(error,'Transfer from stale snapshot must abort after qualification activation');h.assert.equal(error.code,'40001');
      await transfer.query('ROLLBACK');
      const state=(await activation.query('SELECT p.branch_id,q.active FROM staff_profiles p JOIN staff_services q ON q.staff_id=p.id WHERE p.id=$1 AND q.service_id=$2',[f.staffA.id,f.serviceA.id])).rows[0];
      h.assert.equal(state.branch_id,f.branchA.id);h.assert.equal(state.active,true);
    }finally{await transfer.query('ROLLBACK');await activation.query('ROLLBACK');await transfer.end();await activation.end();}
  },
};
