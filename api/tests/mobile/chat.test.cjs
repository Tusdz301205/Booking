const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{load}=require('./source-harness.cjs'),{session}=require('./booking-create-harness.cjs');
const plain=x=>JSON.parse(JSON.stringify(x)),instant='2026-10-28T00:00:00.000Z';
const msg=(id,body={})=>({id:randomUUID(),conversationId:id,sequence:1,fromBranch:false,body:'TEST ONLY hello',sender:{fullName:'TEST ONLY customer'},createdAt:instant,attachment:null,booking:null,clientMessageId:randomUUID(),...body});
const thread=(id,items=[])=>({id,title:'TEST ONLY branch',canSend:true,peerReadSequence:0,lastSequence:items.length,items,hasMore:false});
function setup({guest=false}={}){const calls=[],readers=[];class Reader{readAsDataURL(blob){this.result='data:'+blob.type+';base64,TEST_ONLY';readers.push(this);queueMicrotask(()=>this.onloadend());}}
 const h=load('src/api/chat.ts',{also:['src/api/client.ts','src/utils/notificationContract.ts'],mocks:{'../config/api':{API_BASE_URL:'https://chat-test.invalid/api/v1'}},globals:{Error,FileReader:Reader,queueMicrotask,fetch:(url,init)=>new Promise((resolve,reject)=>calls.push({url,init,resolve,reject}))}}),client=h.modules['src/api/client.ts'];if(!guest)client.replaceApiSession(session());
 return{api:h.entry.chatApi,client,contract:h.modules['src/utils/notificationContract.ts'],calls,readers,reply:(i,body,status=200)=>calls[i].resolve(new Response(JSON.stringify(body),{status}))};
}
test('mobile chat uses session bearer, exact private paths, ordered bounded messages and safe conversation fields',async()=>{
 const h=setup(),id=randomUUID(),message=msg(id),p=h.api.messages(id);h.reply(0,{...thread(id,[message]),privateStorageKey:'STRIP'});const r=await p;assert.equal(r.items.length,1);assert.equal(h.calls[0].url,'https://chat-test.invalid/api/v1/chat/customer/conversations/'+id+'/messages');assert.equal(h.calls[0].init.credentials,'omit');assert.ok(h.calls[0].init.headers.get('Authorization').startsWith('Bearer '));assert.equal(JSON.stringify(r).includes('STRIP'),false);
 const n=h.api.messages(id,{after:1});h.reply(1,thread(id));await n;assert.ok(h.calls[1].url.endsWith('?after=1'));
 for(const fault of ['foreignConversation','duplicate','wrongType','badImage']){const value=msg(id),items=[value];if(fault==='foreignConversation')value.conversationId=randomUUID();if(fault==='duplicate')items.push(value);if(fault==='wrongType')value.fromBranch='false';if(fault==='badImage')value.attachment={id:randomUUID(),mimeType:'text/html',sizeBytes:1};const q=h.api.messages(id);h.reply(h.calls.length-1,thread(id,items));await assert.rejects(q,e=>e.status===502);}
});
test('mobile send receipt must match conversation, request key, text and attachments; a retry sends the identical command',async()=>{
 const h=setup(),id=randomUUID(),body={clientMessageId:randomUUID(),body:'TEST ONLY hello'},p=h.api.send(id,body);h.calls[0].reject(Error('LOST ACK'));await assert.rejects(p,e=>e.status===0);const retry=h.api.send(id,body);assert.equal(h.calls[0].init.body,h.calls[1].init.body);h.reply(1,msg(id,body));assert.equal((await retry).body,body.body);
 for(const patch of [{conversationId:randomUUID()},{clientMessageId:randomUUID()},{fromBranch:true},{body:'OTHER'},{attachment:{id:randomUUID(),mimeType:'image/png',sizeBytes:10}}]){const q=h.api.send(id,body);h.reply(h.calls.length-1,msg(id,{...body,...patch}));await assert.rejects(q,e=>e.status===502);}
});
test('mobile private binary images stay authenticated through refresh and cannot publish after account switch',async()=>{
 const h=setup(),id=randomUUID(),image=randomUUID();let refreshed=0;h.client.setApiRefreshHandler(async previous=>{refreshed++;return {...previous,accessToken:'TEST ONLY ROTATED'};});const p=h.api.image(id,image);h.reply(0,{},401);for(let i=0;i<12;i++)await new Promise(resolve=>setImmediate(resolve));assert.equal(refreshed,1);assert.equal(h.calls.length,2);h.calls[1].resolve(new Response(new Uint8Array([1,2,3]),{headers:{'Content-Type':'image/png'}}));assert.match(await p,/^data:image\/png;/);assert.equal(h.calls[1].init.headers.get('Authorization'),'Bearer TEST ONLY ROTATED');
 const stale=h.api.image(id,image);h.client.replaceApiSession(session());h.calls[2].resolve(new Response(new Uint8Array([1,2,3]),{headers:{'Content-Type':'image/png'}}));await assert.rejects(stale,e=>e.name==='SessionChangedError');assert.equal(h.readers.length,1);
});
test('mobile chat rejects guests and unsafe IDs before network; private responses after logout do not return old text',async()=>{
 const g=setup({guest:true});await assert.rejects(g.api.list(),e=>e.status===403);assert.equal(g.calls.length,0);
 const h=setup();await assert.rejects(h.api.messages('../other'));assert.equal(h.calls.length,0);const id=randomUUID(),p=h.api.messages(id);h.client.clearApiSession();h.reply(0,thread(id,[msg(id)]));await assert.rejects(p,e=>e.name==='SessionChangedError');
});
test('chat notification becomes a safe inbox destination and refuses booking or executable link substitution',()=>{
 const h=setup(),id=randomUUID(),row={id:randomUUID(),type:'CHAT_MESSAGE',title:'Tin nhắn mới',body:'Mở hộp thư',createdAt:instant,readAt:null,bookingId:null,changeRequestId:null,target:{kind:'CHAT',id},actionUrl:'javascript:STRIP'};
 assert.deepEqual(plain(h.contract.customerNotification(row).target),{kind:'CHAT',id});assert.ok(!JSON.stringify(h.contract.customerNotification(row)).includes('STRIP'));
 for(const patch of [{bookingId:randomUUID()},{target:{kind:'BOOKING',id}},{target:{kind:'CHAT',id:'https://evil.invalid'}}])assert.throws(()=>h.contract.customerNotification({...row,...patch}),e=>e.status===502);
});
