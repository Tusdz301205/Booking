const {seed}=require('./fixtures.cjs');
const {file,image,consent}=require('./media.test.cjs').exportsFixtures;
const {flush}=require('./booking-fixtures.cjs');
const cases={};
for(const first of ['publication','deletion'])for(const isolation of ['READ COMMITTED','REPEATABLE READ'])cases[first+' first '+isolation+' protects consent proof']=async h=>{
 const a=await h.connect(),b=await h.connect(),o=await h.connect();let pending;
 try{
  await b.query("SET statement_timeout='12s'");await a.query('BEGIN');const f=await seed(a,h),p=await file(a,h,f,{purpose:'CONSENT_PROOF'}),m=await file(a,h,f);
  const i=await image(a,h,f,m,{...consent(f),visibility:'PRIVATE',consent_subject_id:null,consent_subject_reference:'TEST ONLY external',proof_media_id:p.id});await a.query('COMMIT');
  const publish=async c=>{await c.query("UPDATE service_images SET visibility='PUBLIC' WHERE id=$1",[i.id]);await c.query("UPDATE media_files SET visibility='PUBLIC' WHERE id=$1",[m.id]);await flush(c);};
  const remove=async c=>{await c.query('UPDATE media_files SET deleted_at=now() WHERE id=$1',[p.id]);await flush(c);};
  await b.query('BEGIN ISOLATION LEVEL '+isolation);await b.query('SELECT id FROM media_files WHERE id=$1',[p.id]);await a.query('BEGIN');
  await (first==='publication'?publish:remove)(a);
  const ap=(await a.query('SELECT pg_backend_pid() pid')).rows[0].pid,bp=(await b.query('SELECT pg_backend_pid() pid')).rows[0].pid;
  pending=(first==='publication'?remove:publish)(b).then(()=>({}),error=>({error}));
  let blocked=false;const until=Date.now()+6000;
  while(Date.now()<until){if((await o.query('SELECT pg_blocking_pids($1) p',[bp])).rows[0].p.includes(ap)){blocked=true;break;}await new Promise(r=>setTimeout(r,10));}
  h.assert.ok(blocked,'proof operation must wait on actual tuple');await a.query('COMMIT');const result=await pending;
  h.assert.equal(result.error?.code,isolation==='REPEATABLE READ'?'40001':'23514');await b.query('ROLLBACK');
  const state=(await o.query('SELECT m.visibility,p.deleted_at FROM media_files m CROSS JOIN media_files p WHERE m.id=$1 AND p.id=$2',[m.id,p.id])).rows[0];
  h.assert.equal(state.visibility,first==='publication'?'PUBLIC':'PRIVATE');h.assert.equal(state.deleted_at===null,first==='publication');
 }finally{await a.query('ROLLBACK');if(pending)await pending;await b.query('ROLLBACK');await a.end();await b.end();await o.end();}
};
module.exports=cases;
