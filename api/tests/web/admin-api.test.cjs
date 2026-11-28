const {test}=require('node:test'),assert=require('node:assert/strict'),{harness,envelope,settle}=require('../backend/web-auth-harness.cjs');
test('Admin account and approval adapters retain exact current DTOs/revisions and reject unlisted target routes before transport',async()=>{
 const h=harness();h.setSession(envelope());const revision='2026-10-17T01:02:03.456Z',cases=[
 [()=>h.api.adminAccountsApi.list(),'/admin/users?page=1&limit=20','GET'],
 [()=>h.api.adminAccountsApi.list({page:2,limit:1,search:'TEST ONLY',status:'INACTIVE',role:'STAFF',businessId:'bad'}),'/admin/users?page=2&limit=1&search=TEST+ONLY&status=INACTIVE','GET'],
 [()=>h.api.adminAccountsApi.getById('u/x'),'/admin/users/u%2Fx','GET'],
 [()=>h.api.adminAccountsApi.setStatus('u/x',{isActive:false,expectedUpdatedAt:revision,role:'PLATFORM_ADMIN',reason:'unsupported'}),'/admin/users/u%2Fx/status','PATCH',{isActive:false,expectedUpdatedAt:revision}],
 [()=>h.api.approvalsApi.list('BUSINESS'),'/admin/approvals/businesses?status=PENDING&page=1&limit=20','GET'],
 [()=>h.api.approvalsApi.list('BRANCH',{status:'REJECTED',page:2,limit:1,search:'unsupported'}),'/admin/approvals/branches?status=REJECTED&page=2&limit=1','GET'],
 [()=>h.api.approvalsApi.getById('BRANCH','b/x'),'/admin/approvals/branches/b%2Fx','GET'],
 [()=>h.api.approvalsApi.review('BUSINESS','b/x',{decision:'APPROVE',expectedUpdatedAt:revision,trustLevel:10}),'/admin/approvals/businesses/b%2Fx/review','POST',{decision:'APPROVE',expectedUpdatedAt:revision}],
 [()=>h.api.approvalsApi.review('BRANCH','b/x',{decision:'REJECT',expectedUpdatedAt:revision,note:'TEST ONLY required reason'}),'/admin/approvals/branches/b%2Fx/review','POST',{decision:'REJECT',expectedUpdatedAt:revision,note:'TEST ONLY required reason'}],
 ];for(const[op,path,method,body]of cases){const promise=op();await settle();const i=h.calls.length-1,c=h.calls[i],url=new URL(c.url);assert.equal(url.pathname+url.search,'/api/v1'+path);assert.equal(c.config.method??'GET',method);assert.deepEqual(c.config.body===undefined?undefined:JSON.parse(c.config.body),body);const result={id:'TEST ONLY',status:'PENDING',updatedAt:revision,documentsTotal:1,documentsTruncated:false};h.reply(i,200,result);assert.deepEqual(JSON.parse(JSON.stringify(await promise)),result);}for(const kind of ['constructor','__proto__','business','BUSINESS/x','STAFF'])for(const op of [()=>h.api.approvalsApi.list(kind),()=>h.api.approvalsApi.getById(kind,'x'),()=>h.api.approvalsApi.review(kind,'x',{})])assert.throws(op,/Loại hồ sơ/);assert.equal(h.calls.length,cases.length);
});
