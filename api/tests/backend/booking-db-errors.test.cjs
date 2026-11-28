const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
test('booking errors classify structured Prisma adapter failures and actual deferred PG commit conflicts without broad retries',async()=>{
 const url=await require('./isolated-db.cjs').isolatedDatabase();process.env.DATABASE_URL=url.href;
 const {PrismaService}=await import('../../dist/prisma/prisma.service.js'),{classifyBookingDatabaseFailure:classify}=await import('../../dist/bookings/booking-db-errors.js'),provider=new PrismaService(),db=provider.client;
 try{
  for(const code of ['40001','40P01','23P01','23514','23503']){
   let caught;try{await db.$transaction(tx=>tx.$executeRawUnsafe(`DO $$ BEGIN RAISE EXCEPTION USING ERRCODE='${code}', MESSAGE='TEST ONLY adapter envelope'; END $$`));}catch(e){caught=e;}
   assert.ok(caught);assert.equal(classify(caught),['40001','40P01'].includes(code)?'RETRY_TRANSACTION':code==='23P01'?'CAPACITY_CONFLICT':'UNKNOWN');
  }
  const ownerUser=await db.user.create({data:{email:randomUUID()+'@example.invalid',passwordHash:'TEST-ONLY',fullName:'TEST ONLY errors'}}),owner=await db.businessOwnerProfile.create({data:{userId:ownerUser.id}}),business=await db.business.create({data:{ownerId:owner.id,name:'TEST ONLY errors',slug:randomUUID()}}),branch=await db.branch.create({data:{businessId:business.id,name:'TEST ONLY',address:'SYNTHETIC'}}),booking=await require('./db-fixtures.cjs').activeBooking(db,branch),key=randomUUID();
  await db.booking.update({where:{id:booking.id},data:{commandActorId:ownerUser.id,keyHash:key,requestFingerprint:'test-only'}}).then(()=>assert.fail('command identity must be immutable'),e=>assert.equal(classify(e),'UNKNOWN'));
  // Use a complete independent aggregate with a durable command, then duplicate
  // only its command key: the unique failure happens before membership sealing.
  const create=()=>db.$transaction(async tx=>{const copy=await tx.booking.create({data:{bookingCode:'test-only-'+randomUUID(),customerId:booking.customerId,branchId:branch.id,startAt:new Date('2051-03-01T02:00:00Z'),endAt:new Date('2051-03-01T02:30:00Z'),pendingExpiresAt:new Date(Date.now()+3600000),totalOriginalAmount:100,totalDiscountAmount:0,totalEstimatedAmount:100,commandActorId:ownerUser.id,keyHash:key,requestFingerprint:'test-only'}});const item=await tx.bookingService.findFirst({where:{bookingId:booking.id}});const {id,createdAt,updatedAt,...data}=item;await tx.bookingService.create({data:{...data,bookingId:copy.id,startAt:copy.startAt,endAt:copy.endAt}});await tx.bookingContact.create({data:{bookingId:copy.id,name:'TEST ONLY',phone:'0000000000'}});await tx.bookingStatusHistory.create({data:{bookingId:copy.id,toStatus:'PENDING'}});return copy;});
  const committed=await create();await assert.rejects(create(),e=>{assert.equal(classify(e),'COMMAND_EXISTS');return true;});
  // A real exclusion violation is deferred until the transaction COMMIT.
  let callbackFinished=false;await assert.rejects(db.$transaction(async tx=>{await tx.booking.update({where:{id:booking.id},data:{startAt:committed.startAt,endAt:committed.endAt}});await tx.bookingService.updateMany({where:{bookingId:booking.id},data:{startAt:committed.startAt,endAt:committed.endAt}});callbackFinished=true;}),e=>{assert.equal(classify(e),'CAPACITY_CONFLICT');return true;});assert.equal(callbackFinished,true);assert.equal((await db.booking.findUnique({where:{id:booking.id}})).startAt.toISOString(),booking.startAt.toISOString());
  await assert.rejects(db.user.create({data:{email:ownerUser.email,passwordHash:'TEST-ONLY',fullName:'TEST ONLY duplicate'}}),e=>{assert.equal(classify(e),'UNKNOWN');return true;});
  for(const e of [{code:'P2002',meta:{modelName:'RecurringBookingPlan',target:['command_actor_id','key_hash']}},{code:'23514',message:'40001 23P01 '+key},{message:'P2034'},{code:'P2002',meta:{modelName:'Booking',target:['booking_code']}},null])assert.equal(classify(e),'UNKNOWN');
  assert.equal(classify({code:'P2034'}),'RETRY_TRANSACTION');const cycle={cause:null};cycle.cause=cycle;assert.equal(classify(cycle),'UNKNOWN');let deep={code:'40001'};for(let i=0;i<40;i++)deep={cause:deep};assert.equal(classify(deep),'UNKNOWN');
 }finally{await provider.onModuleDestroy();}
});
