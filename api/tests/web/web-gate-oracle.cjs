const assert=require('node:assert/strict');
const menus=Object.freeze({
 owner:Object.freeze(['/salon','/salon/appointments','/salon/change-requests','/salon/services','/salon/combos','/salon/staff','/salon/promotions','/salon/reviews','/salon/media','/salon/stats','/salon/notifications','/salon/profile','/salon/account']),
 receptionist:Object.freeze(['/salon/appointments','/salon/change-requests','/salon/notifications','/salon/account']),
 admin:Object.freeze(['/admin','/admin/salons','/admin/users','/admin/appointments','/admin/reports','/admin/notifications','/admin/profile']),
});
function assertMenus(role,links,base){assert.ok(menus[role]);const paths=links.map(link=>{const u=new URL(link.href,base);assert.equal(u.origin,new URL(base).origin,'Menu must stay in current Web origin');return u.pathname;});assert.deepEqual([...paths].sort(),[...menus[role]].sort(),'Exact required menu set for '+role);return paths;}
function api(request){const url=new URL(request.url());return url.pathname.startsWith('/api/v1/')?{method:request.method(),path:url.pathname}:null;}
function createOracle(role){
 const allowed=new WeakSet(),everArmed=new WeakSet(),state={role,successes:[],unexpectedHttp:[],unexpectedNetwork:[],anonymousRefreshDenials:[],declaredProfileAborts:0,observedProfileAborts:0,session:null,logoutAcknowledged:false};
 return {
  state,
  expectProfileAbort(request){const d=api(request);assert.deepEqual(d,{method:'GET',path:'/api/v1/users/me'});assert.equal(new URL(request.url()).search,'');assert.ok(!everArmed.has(request),'Same request cannot be armed twice');everArmed.add(request);state.declaredProfileAborts++;allowed.add(request);},
  failed(request){const d=api(request);if(!d)return;if(allowed.delete(request)){state.observedProfileAborts++;return;}state.unexpectedNetwork.push({...d,error:request.failure()?.errorText??'unknown'});},
  response(response,authenticated){const d=api(response.request());if(!d)return;const status=response.status();if(d.path==='/api/v1/auth/refresh'&&d.method==='POST'&&status===401&&!authenticated&&state.anonymousRefreshDenials.length===0)state.anonymousRefreshDenials.push({...d,status});else if(status>=400)state.unexpectedHttp.push({...d,status});else if(status>=200&&status<300||status===304)state.successes.push({...d,status});},
  login(body){for(const id of [body?.sessionId,body?.user?.id])assert.match(id??'',/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i);state.session={role,sessionId:body.sessionId,userId:body.user.id};return state.session;},
  logout(status,body){assert.equal(status,200,'Server logout must acknowledge200');assert.deepEqual(body,{success:true});state.logoutAcknowledged=true;},
  complete(){assert.ok(state.session);assert.equal(state.logoutAcknowledged,true);assert.ok(state.declaredProfileAborts>=1);assert.equal(state.observedProfileAborts,state.declaredProfileAborts);assert.deepEqual(state.unexpectedHttp,[]);assert.deepEqual(state.unexpectedNetwork,[]);assert.ok(state.successes.some(x=>x.path==='/api/v1/users/me'&&x.method==='GET'&&x.status===200));return state;},
 };
}
module.exports={menus,assertMenus,createOracle};
