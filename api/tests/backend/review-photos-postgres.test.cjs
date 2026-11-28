const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{Client}=require('pg');
test('Review photos: isolated PostgreSQL, real HTTP and in-memory S3 transport',{skip:!process.env.TEST_DATABASE_URL,timeout:150000},async t=>{
 const url=new URL(process.env.TEST_DATABASE_URL),name=decodeURIComponent(url.pathname.slice(1));assert.match(name,/^beautybook_logic010_test_[a-z0-9_]+$/);assert.equal(process.env.TEST_DB_CONFIRM,name);assert.equal(process.env.DATABASE_URL,url.href);
 const sql=new Client({connectionString:url.href});await sql.connect();assert.match((await sql.query("SELECT shobj_description(oid,'pg_database') marker FROM pg_database WHERE datname=current_database()")).rows[0].marker,/^logic010:[a-f0-9-]{36}$/);
 const {S3Client}=require('@aws-sdk/client-s3'),send=S3Client.prototype.send,objects=new Map();let puts=0;
 Object.assign(process.env,{R2_ACCOUNT_ID:'0123456789abcdef0123456789abcdef',R2_ACCESS_KEY_ID:'TEST_ONLY',R2_SECRET_ACCESS_KEY:'TEST_ONLY',R2_BUCKET_NAME:'test-only',R2_ENDPOINT:'https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com'});
 S3Client.prototype.send=async function(command){const {Key,Body}=command.input;switch(command.constructor.name){case'PutObjectCommand':puts++;objects.set(Key,Buffer.from(Body));return{};case'GetObjectCommand':if(!objects.has(Key))throw Object.assign(Error('TEST ONLY missing'),{name:'NoSuchKey'});return{Body:{transformToByteArray:async()=>objects.get(Key)}};case'DeleteObjectCommand':objects.delete(Key);return{};default:throw Error('External transport forbidden');}};
 require('@nestjs/common').Logger.overrideLogger(false);let app;
 try{
  const {createApp}=await import('../../dist/main.js'),{PrismaService}=await import('../../dist/prisma/prisma.service.js');app=await createApp();await app.listen(0,'127.0.0.1');const base=(await app.getUrl())+'/api/v1',db=app.get(PrismaService).client,f=await require('./booking-fixture.cjs').bookingFixture(db),customer=await f.account('CUSTOMER'),foreign=await f.account('CUSTOMER');
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII=','base64');
  // Generate a structurally valid PNG through the project's checked fixture.
  const {deflateSync}=require('node:zlib');const crc=bytes=>{let v=0xffffffff;for(const b of bytes){v^=b;for(let n=0;n<8;n++)v=v&1?0xedb88320^(v>>>1):v>>>1;}return(v^0xffffffff)>>>0;};
  const chunk=(kind,data)=>{const type=Buffer.from(kind),out=Buffer.alloc(data.length+12);out.writeUInt32BE(data.length);type.copy(out,4);data.copy(out,8);out.writeUInt32BE(crc(Buffer.concat([type,data])),data.length+8);return out;};const head=Buffer.alloc(13);head.writeUInt32BE(1);head.writeUInt32BE(1,4);head[8]=8;head[9]=6;const image=Buffer.concat([png.subarray(0,8),chunk('IHDR',head),chunk('IDAT',deflateSync(Buffer.from([0,255,120,120,255]))),chunk('IEND',Buffer.alloc(0))]);
  let ordinal=0;
  const booking=async(status='COMPLETED',who=customer)=>{const start=new Date(Date.UTC(2050,0,1,ordinal++)),end=new Date(+start+1800000);return db.$transaction(async tx=>{
   const b=await tx.booking.create({data:{bookingCode:'TEST-PHOTO-'+randomUUID(),customerId:who.profile.id,branchId:f.branch.id,branchLocationSnapshot:{address:f.branch.address,wardId:null,districtId:f.branch.districtId},startAt:start,endAt:end,pendingExpiresAt:new Date(Date.now()+3600000),totalOriginalAmount:100,totalDiscountAmount:0,totalEstimatedAmount:100}});
   await tx.bookingService.create({data:{bookingId:b.id,serviceId:f.service.id,staffId:f.staff[0].id,categorySnapshotId:f.service.categoryId,selectionOrder:0,unitOrdinal:0,startAt:start,endAt:end,serviceNameSnapshot:'TEST ONLY service',categoryNameSnapshot:'TEST ONLY category',durationSnapshot:30,priceOriginalSnapshot:100,discountSnapshot:0,priceFinalSnapshot:100}});
   await tx.bookingContact.create({data:{bookingId:b.id,name:'TEST ONLY',phone:'0000000000'}});await tx.bookingStatusHistory.create({data:{bookingId:b.id,toStatus:'PENDING',actorId:who.user.id}});
   let previous='PENDING';for(const next of status==='COMPLETED'?['CONFIRMED','CHECKED_IN','COMPLETED']:status==='CONFIRMED'?['CONFIRMED']:[]){await tx.booking.update({where:{id:b.id},data:{status:next,version:{increment:1},pendingExpiresAt:null}});await tx.bookingStatusHistory.create({data:{bookingId:b.id,fromStatus:previous,toStatus:next,actorId:f.ownerUser.id}});previous=next;}return b;
  });};
  const upload=async(id,token=customer.token,bytes=image,type='image/png')=>{const form=new FormData();form.append('file',new Blob([bytes],{type}),'experience.png');return fetch(base+'/reviews/booking/'+id+'/photos',{method:'POST',headers:token?{authorization:'Bearer '+token}:{},body:form});};
  const call=(method,p,body,token=customer.token)=>fetch(base+p,{method,headers:{...(token?{authorization:'Bearer '+token}:{}),...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const json=async(r,status)=>{const value=await r.json();assert.equal(r.status,status,JSON.stringify(value));return value;};
  let b,photo;
  await t.test('only the customer of an unreviewed completed booking can upload valid images',async()=>{
   b=await booking();const active=await booking('CONFIRMED'),before=puts;assert.equal((await upload(b.id,null)).status,401);assert.equal((await upload(b.id,foreign.token)).status,404);assert.equal((await upload(b.id,f.ownerToken)).status,403);assert.equal((await upload(active.id)).status,409);assert.equal((await upload(b.id,customer.token,Buffer.from('<svg/>'),'image/svg+xml')).status,400);assert.equal((await upload(b.id,customer.token,image,'image/jpeg')).status,400);assert.equal(puts,before);photo=await json(await upload(b.id),201);assert.equal(photo.mimeType,'image/png');assert.equal(photo.sizeBytes,image.length);
  });
  await t.test('staged images remain private, author-readable and unavailable to owner/foreign/public viewers',async()=>{
   assert.equal((await call('GET','/media/public/'+photo.mediaId,null,null)).status,404);assert.equal((await call('GET','/media/'+photo.mediaId+'/content',null,foreign.token)).status,404);assert.equal((await call('GET','/media/'+photo.mediaId+'/content',null,f.ownerToken)).status,404);const r=await call('GET','/media/'+photo.mediaId+'/content');assert.equal(r.status,200);assert.deepEqual(Buffer.from(await r.arrayBuffer()),image);
  });
  await t.test('review creation attaches exactly the selected photo and publishes it through actual public-review/media rules',async()=>{
   const review=await json(await call('POST','/reviews',{bookingId:b.id,rating:5,comment:'TEST ONLY experience',photoIds:[photo.id]}),201);assert.equal(review.photos.length,1);assert.equal(review.photos[0].mediaId,photo.mediaId);assert.equal((await call('GET','/reviews/booking/'+b.id)).status,200);const bytes=await call('GET','/media/public/'+photo.mediaId,null,null);assert.equal(bytes.status,200);assert.deepEqual(Buffer.from(await bytes.arrayBuffer()),image);
   const list=await json(await call('GET','/reviews/business/'+f.business.id,null,null),200);assert.equal(list.items.find(r=>r.id===review.id).photos[0].mediaId,photo.mediaId);const managed=await json(await call('GET','/reviews/manage?branchId='+f.branch.id,null,f.ownerToken),200);assert.equal(managed.items.find(r=>r.id===review.id).photos.length,1);assert.equal((await call('GET','/media/'+photo.mediaId+'/content',null,f.ownerToken)).status,200);
   assert.equal((await upload(b.id)).status,409);assert.equal((await call('POST','/reviews',{bookingId:b.id,rating:5,photoIds:[photo.id]})).status,409);assert.equal(await db.review.count({where:{bookingId:b.id}}),1);await assert.rejects(sql.query('UPDATE review_photos SET review_id=NULL WHERE id=$1',[photo.id]),e=>e.code==='23514');
   await db.review.update({where:{id:review.id},data:{visibility:'PRIVATE'}});assert.equal((await call('GET','/media/public/'+photo.mediaId,null,null)).status,404);await db.review.update({where:{id:review.id},data:{visibility:'PUBLIC'}});await db.branch.update({where:{id:f.branch.id},data:{status:'SUSPENDED'}});assert.equal((await call('GET','/media/public/'+photo.mediaId,null,null)).status,404);await db.branch.update({where:{id:f.branch.id},data:{status:'APPROVED'}});
  });
  await t.test('wrong-booking, foreign and duplicate photo IDs fail atomically without creating a review',async()=>{
   const other=await booking(),foreignBooking=await booking('COMPLETED',foreign),foreignPhoto=await json(await upload(foreignBooking.id,foreign.token),201),own=await json(await upload(other.id),201);
   for(const photoIds of [[photo.id],[foreignPhoto.id],[own.id,own.id],Array(6).fill(own.id)]){assert.equal((await call('POST','/reviews',{bookingId:other.id,rating:5,photoIds})).status,400);assert.equal(await db.review.count({where:{bookingId:other.id}}),0);}
   const failed=await call('POST','/reviews',{bookingId:other.id,rating:5,itemRatings:[{bookingServiceId:randomUUID(),rating:5}],photoIds:[own.id]});assert.equal(failed.status,400);assert.equal((await db.reviewPhoto.findUnique({where:{id:own.id}})).reviewId,null);assert.equal((await db.mediaFile.findUnique({where:{id:own.mediaId}})).visibility,'PRIVATE');
  });
  await t.test('text-only reviews remain compatible and oversized multipart payload is rejected',async()=>{
   const other=await booking();const review=await json(await call('POST','/reviews',{bookingId:other.id,rating:4,comment:'TEST ONLY no photos'}),201);assert.deepEqual(review.photos,[]);const fresh=await booking(),r=await upload(fresh.id,customer.token,Buffer.alloc(8*1024*1024+1),'image/png');assert.equal(r.status,413);
  });
  await t.test('five selected images keep order; sixth image cannot bypass the SQL maximum',async()=>{
   const fresh=await booking(),photos=[];for(let n=0;n<6;n++)photos.push(await json(await upload(fresh.id),201));
   assert.equal((await call('POST','/reviews',{bookingId:fresh.id,rating:5,photoIds:photos.map(p=>p.id)})).status,400);
   const review=await json(await call('POST','/reviews',{bookingId:fresh.id,rating:5,photoIds:photos.slice(0,5).reverse().map(p=>p.id)}),201);assert.deepEqual(review.photos.map(p=>p.id),photos.slice(0,5).reverse().map(p=>p.id));
   await assert.rejects(sql.query('UPDATE review_photos SET review_id=$1,sort_order=4 WHERE id=$2',[review.id,photos[5].id]),e=>e.code==='23514');assert.equal((await call('GET','/media/public/'+photos[5].mediaId,null,null)).status,404);
  });
  await t.test('a database failure while attaching photos rolls back review, publication and audit together',async()=>{
   const fresh=await booking(),p=await json(await upload(fresh.id),201);
   await sql.query(`CREATE FUNCTION test_review_photo_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.id='${p.id}'::uuid THEN RAISE EXCEPTION 'TEST ONLY rollback' USING ERRCODE='23514'; END IF; RETURN NEW; END $$`);
   await sql.query('CREATE TRIGGER test_review_photo_failure AFTER UPDATE OF review_id ON review_photos FOR EACH ROW EXECUTE FUNCTION test_review_photo_failure()');
   try{assert.equal((await call('POST','/reviews',{bookingId:fresh.id,rating:5,photoIds:[p.id]})).status,500);assert.equal(await db.review.count({where:{bookingId:fresh.id}}),0);assert.equal((await db.reviewPhoto.findUnique({where:{id:p.id}})).reviewId,null);assert.equal((await db.mediaFile.findUnique({where:{id:p.mediaId}})).visibility,'PRIVATE');assert.equal(await db.auditLog.count({where:{action:'REVIEW_CREATE',metadata:{path:['bookingId'],equals:fresh.id}}}),0);}
   finally{await sql.query('DROP TRIGGER test_review_photo_failure ON review_photos');await sql.query('DROP FUNCTION test_review_photo_failure()');}
  });
 }finally{if(app)await app.close();S3Client.prototype.send=send;await sql.end();}
});
