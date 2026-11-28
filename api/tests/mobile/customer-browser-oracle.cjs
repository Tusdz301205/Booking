const assert=require('node:assert/strict');
function oracle(){const expected=[],networkFailures=[],waiters=[],clientAborts=new Set();
 return {expected,networkFailures,clientAborts,
  clientAbort(id){assert.match(id,/^bb-probe-[a-z0-9-]+-\d+$/);clientAborts.add(id);},
  expectHttp(method,path,status){assert.ok(['POST'].includes(method));assert.equal(path,'/api/v1/auth/login');assert.ok([401,403].includes(status));expected.push({method,path,status,observed:0});},
  failed(request){const u=new URL(request.url());if(u.pathname.startsWith('/api/v1/'))networkFailures.push({path:u.pathname,method:request.method(),probeId:request.headers?.()['x-bb-probe-id']??null,error:request.failure()?.errorText??'unknown'});},
  waitForResponse(page,predicate){const p=page.waitForResponse(predicate);p.catch(()=>{});waiters.push(p);return p;},
  async drain(){await Promise.allSettled(waiters);},
  validate(requests){const lifecycleAborts=[];for(const f of networkFailures){const exact=requests.filter(r=>r.probeId&&r.probeId===f.probeId&&r.path===f.path&&r.method===f.method);assert.ok(f.error==='net::ERR_ABORTED'&&f.probeId&&clientAborts.has(f.probeId)&&exact.length===1&&exact[0].completed&&exact[0].status>=200&&exact[0].status<300,'Unexpected failed browser API request '+JSON.stringify(f));lifecycleAborts.push({...f,serverStatus:exact[0].status});}for(const e of expected)e.observed=0;for(const r of requests){assert.equal(r.completed,true,'Incomplete proxy dispatch '+r.path);assert.ok(Number.isInteger(r.status));if(r.status>=200&&r.status<300)continue;const e=expected.find(e=>!e.observed&&e.method===r.method&&e.path===r.path&&e.status===r.status);assert.ok(e,'Unexpected HTTP '+r.status+' '+r.method+' '+r.path);e.observed++;}for(const e of expected)assert.equal(e.observed,1,'Expected negative HTTP probe was not observed');return {dispatches:requests.length,expectedHttp:expected.map(e=>({...e})),unexpectedNetwork:0,lifecycleAborts};},
 };
}
module.exports={oracle};
