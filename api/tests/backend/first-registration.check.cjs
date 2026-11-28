// Dedicated fresh-schema regression, invoked explicitly by --first-registration.
// No skipped/default tests; a new allowed rehearsal DB is provisioned externally.
const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID,randomBytes}=require('node:crypto'),{Client}=require('pg');
test('fresh first Customer/Owner catalog creation survives actual concurrent role insertion',async()=>{
 assert.equal(process.env.POSTGRES_DB,'beautybook_mvp48_dev');const database=process.env.MVP48_FIRST_REGISTRATION_DB;assert.match(database,/^mvp48_p1_first_registration_[a-z0-9_]+$/);
 const url=new URL('postgresql://127.0.0.1:5432/'+database);url.username=process.env.POSTGRES_USER;url.password=process.env.POSTGRES_PASSWORD;process.env.DATABASE_URL=url.href;process.env.JWT_ACCESS_SECRET=randomBytes(48).toString('hex');process.env.JWT_REFRESH_SECRET=randomBytes(48).toString('hex');
 const {createApp}=await import('../../dist/main.js'),{PrismaService}=await import('../../dist/prisma/prisma.service.js');const app=await createApp(),holder=new Client({connectionString:url.href}),observer=new Client({connectionString:url.href});let pending;
 try{
  await holder.connect();await observer.connect();await app.listen(0,'127.0.0.1');const base=await app.getUrl(),db=app.get(PrismaService).client;assert.equal(await db.role.count(),0);assert.equal(await db.user.count(),0);
  const call=(path,data,token)=>fetch(base+'/api/v1/'+path,{method:'POST',headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},body:JSON.stringify(data)});
  const race=async fn=>{
   await holder.query('BEGIN');await holder.query('LOCK TABLE roles IN SHARE MODE');const pid=(await holder.query('SELECT pg_backend_pid() pid')).rows[0].pid;
   pending=Promise.all([fn(0),fn(1)]);let synchronized=false;const until=Date.now()+4000;
   while(Date.now()<until){const row=(await observer.query("SELECT count(*)::int n FROM pg_stat_activity WHERE datname=current_database() AND query ILIKE '%INSERT INTO%roles%' AND $1=ANY(pg_blocking_pids(pid))",[pid])).rows[0];if(row.n>=2){synchronized=true;break;}await new Promise(r=>setTimeout(r,10));}
   assert.ok(synchronized,'Both first role inserts must wait on the actual roles-table lock');await holder.query('COMMIT');const result=await pending;pending=undefined;return result;
  };
  const password='TEST ONLY first registration';const customers=await race(i=>call('auth/register',{email:randomUUID()+'@example.invalid',password,fullName:'TEST ONLY first customer '+i}));assert.deepEqual(customers.map(r=>r.status).sort(),[201,201]);assert.equal(await db.role.count({where:{code:'CUSTOMER'}}),1);
  const owners=[];for(let i=0;i<2;i++){const email=randomUUID()+'@example.invalid';assert.equal((await call('auth/register',{email,password,fullName:'TEST ONLY first Owner '+i,accountType:'BUSINESS_OWNER'})).status,201);const login=await call('auth/login',{email,password});assert.equal(login.status,200);owners.push(await login.json());}
  const businesses=await race(i=>call('business',{name:'TEST ONLY first Business '+i,slug:'test-only-'+randomUUID()},owners[i].accessToken));assert.deepEqual(businesses.map(r=>r.status).sort(),[201,201]);
  assert.equal(await db.role.count({where:{code:'BUSINESS_OWNER'}}),1);for(const owner of owners){const grants=await db.userRole.findMany({where:{userId:owner.user.id},include:{role:true}});assert.equal(grants.length,1);assert.equal(grants[0].role.code,'BUSINESS_OWNER');assert.ok(grants[0].businessId);assert.equal(grants[0].branchId,null);}
 }finally{await holder.query('ROLLBACK');if(pending)await pending;await holder.end();await observer.end();await app.close();}
});
