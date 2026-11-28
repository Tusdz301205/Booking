const {currentClientFetch}=require('./current-client.cjs');
const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{Client}=require('pg');
test('Private booking chat: PostgreSQL and Nest HTTP',{skip:!process.env.TEST_DATABASE_URL,timeout:150000},async t=>{
 const url=new URL(process.env.TEST_DATABASE_URL),name=decodeURIComponent(url.pathname.slice(1));assert.match(name,/^beautybook_logic010_test_[a-z0-9_]+$/);assert.equal(process.env.TEST_DB_CONFIRM,name);assert.equal(process.env.DATABASE_URL,url.href);
 const sql=new Client({connectionString:url.href});await sql.connect();assert.match((await sql.query("SELECT shobj_description(oid,'pg_database') marker FROM pg_database WHERE datname=current_database()")).rows[0].marker,/^logic010:[a-f0-9-]{36}$/);
 const {S3Client}=require('@aws-sdk/client-s3'),original=S3Client.prototype.send,objects=new Map();
 Object.assign(process.env,{R2_ACCOUNT_ID:'0123456789abcdef0123456789abcdef',R2_ACCESS_KEY_ID:'TEST_ONLY',R2_SECRET_ACCESS_KEY:'TEST_ONLY',R2_BUCKET_NAME:'test-only',R2_ENDPOINT:'https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com'});
 S3Client.prototype.send=async function(c){const {Key,Body}=c.input;if(c.constructor.name==='PutObjectCommand'){objects.set(Key,Buffer.from(Body));return{};}if(c.constructor.name==='GetObjectCommand')return{Body:{transformToByteArray:async()=>objects.get(Key)}};if(c.constructor.name==='DeleteObjectCommand'){objects.delete(Key);return{};}throw Error('External transport forbidden');};
 require('@nestjs/common').Logger.overrideLogger(false);let app;
 try{
  const {createApp}=await import('../../dist/main.js'),{PrismaService}=await import('../../dist/prisma/prisma.service.js'),{ChatService}=await import('../../dist/chat/chat.service.js'),{OutboxService}=await import('../../dist/notifications/outbox.service.js');
  app=await createApp();await app.listen(0,'127.0.0.1');const base=(await app.getUrl())+'/api/v1',db=app.get(PrismaService).client,chat=app.get(ChatService),f=await require('./booking-fixture.cjs').bookingFixture(db),foreignFixture=await require('./booking-fixture.cjs').bookingFixture(db),customer=await f.account('CUSTOMER'),foreign=await f.account('CUSTOMER'),reception=await f.account('RECEPTIONIST',{businessId:f.business.id,branchId:f.branch.id}),otherReception=await f.account('RECEPTIONIST',{businessId:foreignFixture.business.id,branchId:foreignFixture.branch.id}),admin=await f.account('PLATFORM_ADMIN');
  const call=(method,path,body,token=customer.token)=>currentClientFetch(base+path,{method,headers:{...(token?{authorization:'Bearer '+token}:{}),...(body?{'content-type':'application/json'}:{}),'idempotency-key':randomUUID()},...(body?{body:JSON.stringify(body)}:{})});
  const json=async(r,status=200)=>{const data=await r.json();assert.equal(r.status,status,JSON.stringify(data));return data;};
  const booking=await json(await call('POST','/bookings',f.body('2050-01-02T03:00:00.000Z',f.staff[0].id)),201),foreignBooking=await json(await call('POST','/bookings',f.body('2050-01-02T04:00:00.000Z',f.staff[0].id),foreign.token),201);
  let conversation,path;
  await t.test('booking-scoped opening, one inbox across bookings, no admin/foreign access',async()=>{
   conversation=await json(await call('POST','/chat/customer/conversations',{bookingId:booking.id}),201);path='/chat/customer/conversations/'+conversation.id;
   assert.equal((await json(await call('POST','/chat/customer/conversations',{bookingId:booking.id}),201)).id,conversation.id);
   assert.equal((await json(await call('POST','/chat/branch/conversations',{bookingId:booking.id},f.ownerToken),201)).id,conversation.id);
   for(const token of [foreign.token,admin.token,otherReception.token])assert.ok([403,404].includes((await call('GET',path+'/messages',null,token)).status));
   for(const token of [admin.token,otherReception.token,foreign.token])assert.ok([403,404].includes((await call('GET',path.replace('/customer/','/branch/')+'/messages',null,token)).status));
   assert.equal((await call('POST','/chat/customer/conversations',{bookingId:foreignBooking.id})).status,404);
   assert.equal((await call('GET',path+'/messages',null,null)).status,401);
  });
  let message;
  await t.test('idempotent sends retain text and booking card; conflicting reuse rejected',async()=>{
   const body={clientMessageId:randomUUID(),body:'TEST ONLY Xin chào',bookingId:booking.id};
   message=await json(await call('POST',path+'/messages',body),201);assert.equal(message.sequence,1);assert.equal(message.fromBranch,false);assert.equal(message.booking.id,booking.id);
   assert.equal((await json(await call('POST',path+'/messages',body),201)).id,message.id);
   assert.equal((await call('POST',path+'/messages',{...body,body:'DIFFERENT'})).status,409);
   assert.equal((await call('POST',path+'/messages',{clientMessageId:randomUUID(),bookingId:foreignBooking.id})).status,400);
   assert.equal((await call('POST',path+'/messages',{clientMessageId:randomUUID(),body:'  '})).status,400);
   assert.equal((await call('POST',path+'/messages',{clientMessageId:randomUUID(),body:'x'.repeat(4001)})).status,400);
  });
  await t.test('owner/reception share branch read state, customer read is separate and monotonic',async()=>{
   const bpath=path.replace('/customer/','/branch/'),list=await json(await call('GET','/chat/branch/conversations',null,f.ownerToken));assert.equal(list.items.find(c=>c.id===conversation.id).unreadCount,1);
   await json(await call('POST',bpath+'/read',{sequence:1},reception.token),201);
   assert.equal((await json(await call('GET',path+'/messages'))).peerReadSequence,1);
   assert.equal((await json(await call('GET','/chat/branch/conversations',null,f.ownerToken))).items.find(c=>c.id===conversation.id).unreadCount,0);
   const reply=await json(await call('POST',bpath+'/messages',{clientMessageId:randomUUID(),body:'TEST ONLY Chi nhánh trả lời'},reception.token),201);assert.equal(reply.fromBranch,true);assert.equal(reply.sender.fullName,reception.user.fullName);
   assert.equal((await json(await call('GET','/chat/customer/conversations'))).items[0].unreadCount,1);
   assert.equal((await call('POST',path+'/read',{sequence:9999})).status,400);
   await json(await call('POST',path+'/read',{sequence:2}),201);await json(await call('POST',path+'/read',{sequence:0}),201);
   assert.equal((await db.chatConversation.findUnique({where:{id:conversation.id}})).customerReadSequence,2);
  });
  const {deflateSync}=require('node:zlib'),crc=bytes=>{let v=0xffffffff;for(const b of bytes){v^=b;for(let n=0;n<8;n++)v=v&1?0xedb88320^(v>>>1):v>>>1;}return(v^0xffffffff)>>>0;},chunk=(kind,data)=>{const type=Buffer.from(kind),out=Buffer.alloc(data.length+12);out.writeUInt32BE(data.length);type.copy(out,4);data.copy(out,8);out.writeUInt32BE(crc(Buffer.concat([type,data])),data.length+8);return out;},head=Buffer.alloc(13);head.writeUInt32BE(1);head.writeUInt32BE(1,4);head[8]=8;head[9]=6;
  const image=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',head),chunk('IDAT',deflateSync(Buffer.from([0,255,120,120,255]))),chunk('IEND',Buffer.alloc(0))]);
  const upload=(p=path,token=customer.token,bytes=image,type='image/png')=>{const form=new FormData();form.append('file',new Blob([bytes],{type}),'chat.png');return currentClientFetch(base+p+'/images',{method:'POST',headers:{authorization:'Bearer '+token},body:form});};
  let attachment;
  await t.test('validated private images, only uploader before send; participants after send',async()=>{
   attachment=await json(await upload(),201);const ipath=path+'/images/'+attachment.id;
   assert.equal((await call('GET',ipath,null,foreign.token)).status,404);assert.equal((await call('GET',ipath.replace('/customer/','/branch/'),null,reception.token)).status,404);
   const r=await call('GET',ipath);assert.equal(r.status,200);assert.match(r.headers.get('cache-control'),/no-store/);assert.deepEqual(Buffer.from(await r.arrayBuffer()),image);
   assert.equal((await upload(path,customer.token,Buffer.from('NOT AN IMAGE'))).status,400);
   assert.equal((await upload(path,customer.token,image,'image/jpeg')).status,400);
   await json(await call('POST',path+'/messages',{clientMessageId:randomUUID(),attachmentId:attachment.id}),201);
   assert.equal((await call('GET',ipath.replace('/customer/','/branch/'),null,f.ownerToken)).status,200);
   assert.equal((await call('GET','/media/public/'+attachment.id,null,null)).status,404);
   assert.equal((await call('POST',path+'/messages',{clientMessageId:randomUUID(),attachmentId:attachment.id})).status,400);
   const other=await json(await call('POST','/chat/customer/conversations',{bookingId:foreignBooking.id},foreign.token),201);
   assert.equal((await call('POST','/chat/customer/conversations/'+other.id+'/messages',{clientMessageId:randomUUID(),attachmentId:attachment.id},foreign.token)).status,400);
  });
  const actor={userId:customer.user.id,sessionId:customer.session.id,customerId:customer.profile.id,ownerId:null,grants:[]};
  await t.test('concurrent HTTP send retries do not duplicate or lose sequences',async()=>{
   const before=await db.chatMessage.count({where:{conversationId:conversation.id}}),body={clientMessageId:randomUUID(),body:'TEST ONLY same retry'};
   const responses=await Promise.all([call('POST',path+'/messages',body),call('POST',path+'/messages',body)]),values=await Promise.all(responses.map(r=>json(r,201)));assert.equal(values[0].id,values[1].id);assert.equal(await db.chatMessage.count({where:{conversationId:conversation.id}}),before+1);
   const replies=await Promise.all([chat.send(actor,'customer',conversation.id,{clientMessageId:randomUUID(),body:'TEST ONLY concurrent A'}),chat.send(actor,'customer',conversation.id,{clientMessageId:randomUUID(),body:'TEST ONLY concurrent B'})]);assert.notEqual(replies[0].sequence,replies[1].sequence);
  });
  await t.test('cursor history and incremental sync have no gaps or duplicates',async()=>{
   for(let i=0;i<53;i++)await chat.send(actor,'customer',conversation.id,{clientMessageId:randomUUID(),body:'TEST ONLY history '+i});
   const latest=await json(await call('GET',path+'/messages'));assert.equal(latest.items.length,50);assert.equal(latest.hasMore,true);
   const older=await json(await call('GET',path+'/messages?before='+latest.items[0].sequence));assert.ok(older.items.length);assert.ok(older.items.every(m=>m.sequence<latest.items[0].sequence));
   const after=await json(await call('GET',path+'/messages?after=1'));assert.equal(after.items[0].sequence,2);assert.equal(after.hasMore,true);
   assert.equal((await call('GET',path+'/messages?after=1&before=3')).status,400);
  });
  await t.test('SQL guards reject tampering, foreign booking/image links and read rollback',async()=>{
   await assert.rejects(sql.query('UPDATE chat_messages SET body=$1 WHERE id=$2',['EDIT',message.id]),e=>e.code==='23514');
   await assert.rejects(sql.query('DELETE FROM chat_messages WHERE id=$1',[message.id]),e=>e.code==='23514');
   await assert.rejects(sql.query('UPDATE chat_conversations SET customer_read_sequence=0 WHERE id=$1',[conversation.id]),e=>e.code==='23514');
   await assert.rejects(sql.query('UPDATE chat_conversations SET last_sequence=last_sequence+1 WHERE id=$1',[conversation.id]),e=>e.code==='23514');
   await assert.rejects(sql.query('UPDATE chat_attachments SET conversation_id=$1 WHERE id=$2',[randomUUID(),attachment.id]),e=>e.code==='23514');
   await assert.rejects(db.$transaction(async tx=>{const c=await tx.chatConversation.findUnique({where:{id:conversation.id}});await tx.chatMessage.create({data:{conversationId:c.id,senderId:customer.user.id,fromBranch:false,sequence:c.lastSequence+1,clientMessageId:randomUUID(),bookingId:foreignBooking.id}});}),e=>Boolean(e));
  });
  await t.test('message and notification outbox roll back as one transaction',async()=>{
   const count=await db.chatMessage.count({where:{conversationId:conversation.id}});
   await sql.query("CREATE FUNCTION test_chat_outbox_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.event_type='CHAT_MESSAGE' THEN RAISE EXCEPTION 'TEST ONLY fail'; END IF; RETURN NEW; END $$");await sql.query('CREATE TRIGGER test_chat_outbox_fail BEFORE INSERT ON notification_outboxs FOR EACH ROW EXECUTE FUNCTION test_chat_outbox_fail()');
   try{await assert.rejects(chat.send(actor,'customer',conversation.id,{clientMessageId:randomUUID(),body:'TEST ONLY rollback'}));assert.equal(await db.chatMessage.count({where:{conversationId:conversation.id}}),count);}finally{await sql.query('DROP TRIGGER test_chat_outbox_fail ON notification_outboxs');await sql.query('DROP FUNCTION test_chat_outbox_fail()');}
  });
  await t.test('notifications use safe server text and conversation targets',async()=>{
   const outbox=app.get(OutboxService);for(const claim of await outbox.claim(100))await outbox.deliver(claim);
   const notifications=await json(await call('GET','/notifications?limit=50',null,f.ownerToken));const n=notifications.items.find(n=>n.type==='CHAT_MESSAGE');assert.ok(n);assert.equal(n.target.kind,'CHAT');assert.equal(n.target.id,conversation.id);assert.ok(!n.body.includes('TEST ONLY'));assert.ok(!n.body.includes('Xin chào'));
  });
  await t.test('conversation survives booking cancellation without changing booking on chat',async()=>{
   const before=await db.booking.findUnique({where:{id:booking.id}});await json(await call('POST','/bookings/'+booking.id+'/cancel',{expectedVersion:before.version,reason:'TEST ONLY cancellation'}),200);
   assert.equal((await json(await call('POST','/chat/customer/conversations',{bookingId:booking.id}),201)).id,conversation.id);
   await chat.send(actor,'customer',conversation.id,{clientMessageId:randomUUID(),body:'TEST ONLY after cancel'});assert.equal((await db.booking.findUnique({where:{id:booking.id}})).status,'CANCELLED');
  });
  await t.test('revoked branch grant and customer session fail closed on reads and sends',async()=>{
   await db.userRole.deleteMany({where:{userId:reception.user.id}});assert.equal((await call('GET',path.replace('/customer/','/branch/')+'/messages',null,reception.token)).status,403);
   assert.equal((await call('POST',path.replace('/customer/','/branch/')+'/messages',{clientMessageId:randomUUID(),body:'NO'},reception.token)).status,403);
   await db.userSession.update({where:{id:customer.session.id},data:{revokedAt:new Date()}});assert.equal((await call('GET',path+'/messages')).status,401);assert.equal((await call('GET',path+'/images/'+attachment.id)).status,401);
  });
 }finally{if(app)await app.close();S3Client.prototype.send=original;await sql.end();}
});
