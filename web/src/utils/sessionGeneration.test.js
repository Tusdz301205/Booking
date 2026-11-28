import {test} from 'node:test';
import assert from 'node:assert/strict';
import {advanceSessionGeneration,captureSessionGeneration,isSessionGenerationCurrent,assertSessionGeneration,sameSessionIdentity} from './sessionGeneration.js';

test('credential transitions invalidate late work even when the same account signs in again',async()=>{
 const lease=captureSessionGeneration();let release,written=false;const result=new Promise(resolve=>release=resolve).then(()=>{assertSessionGeneration(lease);written=true;});
 advanceSessionGeneration();release();await assert.rejects(result,{code:'STALE_SESSION'});assert.equal(written,false);assert.equal(isSessionGenerationCurrent(lease),false);assertSessionGeneration(captureSessionGeneration());
});
test('session identity tracks user, workspace and server session rather than rotating tokens or grants',()=>{
 const a={id:'TEST-A',sessionType:'salon',workspace:'SALON',sessionId:'TEST-SESSION',scopes:[{code:'BUSINESS_OWNER'}]};
 assert.ok(sameSessionIdentity(a,{...a,scopes:[],accessToken:'ROTATED'}));
 for(const field of ['id','sessionType','workspace','sessionId'])assert.equal(sameSessionIdentity(a,{...a,[field]:'DIFFERENT'}),false,field);
 assert.ok(sameSessionIdentity({...a,businessId:null},{...a}));
});
