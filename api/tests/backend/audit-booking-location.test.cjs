const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const {randomUUID}=require('node:crypto');
require('reflect-metadata');

// Real source modules and in-memory models only. No app, dotenv, Prisma client,
// database connection, network request or migration execution is created.
const source=path.resolve(__dirname,'../../src'),cache=new Map();
function load(relative){
 if(cache.has(relative))return cache.get(relative);
 const filename=path.join(source,relative.replace(/\.js$/,'.ts')),module={exports:{}};
 const compiled=ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2023,experimentalDecorators:true,emitDecoratorMetadata:true}}).outputText;
 cache.set(relative,module.exports);
 vm.runInNewContext(compiled,{module,exports:module.exports,Date,Number,Set,URLSearchParams,process:{env:{DIRECT_DEPOSIT_ENABLED:'false'}},require:id=>{
  if(id.includes('generated/prisma/client'))return {Prisma:{},BookingStatus:{}};
  if(id.includes('prisma.service'))return {PrismaService:class{}};
  if(id.includes('/dto/'))return {};
  if(id.endsWith('bookings.validation.js'))return {addBookingMinutes:(date,minutes)=>new Date(+date+minutes*60000)};
  if(id.startsWith('.'))return load(path.posix.normalize(path.posix.join(path.posix.dirname(relative),id)));
  return require(id);
 }});
 return module.exports;
}
const locations=load('branches/branch-location.js'),{writeBookingAggregate}=load('bookings/booking-aggregate.js'),reader=load('bookings/booking-reader.service.js');
const plain=value=>JSON.parse(JSON.stringify(value));
const money={toFixed:()=> '150000.00'};
function writerHarness(){
 const branch={address:'18 Nguyen Hue',wardId:randomUUID(),districtId:null},calls={branch:[],bookings:[],histories:[],audits:[],outbox:[],items:[],contacts:[]};
 const tx={branch:{findUnique:async args=>{calls.branch.push(args);return branch;}},booking:{create:async args=>{calls.bookings.push(args);return {id:randomUUID(),...args.data};},update:async args=>args.data},
  bookingService:{create:async args=>calls.items.push(args)},bookingContact:{create:async args=>calls.contacts.push(args)},bookingStatusHistory:{create:async args=>calls.histories.push(args)},auditLog:{create:async args=>calls.audits.push(args)},
  userRole:{findMany:async()=>[]},notificationOutbox:{create:async args=>calls.outbox.push(args)}};
 const now=new Date('2050-01-03T01:00:00.000Z'),input={actorId:randomUUID(),customerId:randomUUID(),branch:{id:randomUUID(),businessId:randomUUID(),ownerUserId:randomUUID(),address:'Untrusted stale catalogue address'},
  identity:{commandActorId:randomUUID(),keyHash:'test-only',requestFingerprint:'test-only'},startAt:new Date('2050-01-03T02:00:00.000Z'),endAt:new Date('2050-01-03T02:30:00.000Z'),now,note:null,contact:{name:'Test',phone:'0901234567'},
  prices:{items:[{serviceId:randomUUID(),selectionOrder:0,unitOrdinal:0}],totalOriginalAmount:money,totalDiscountAmount:money,totalEstimatedAmount:money},assignments:[{staffId:randomUUID(),start:'2050-01-03T02:00:00.000Z',end:'2050-01-03T02:30:00.000Z'}],policy:{confirmationMode:'MANUAL',pendingHoldMinutes:15}};
 return {tx,input,branch,calls};
}
function bookingFixture(snapshot){
 return {id:randomUUID(),bookingCode:'BB-TEST',status:'CONFIRMED',version:1,startAt:new Date('2050-01-03T02:00:00Z'),endAt:new Date('2050-01-03T02:30:00Z'),pendingExpiresAt:null,totalEstimatedAmount:money,totalOriginalAmount:money,totalDiscountAmount:money,recurringPlanId:null,occurrenceOrdinal:null,note:null,createdAt:new Date(),
  branchLocationSnapshot:snapshot,branch:{id:randomUUID(),name:'Test Branch',address:'New live address',timezone:'Asia/Ho_Chi_Minh',status:'APPROVED',deletedAt:null,district:null,ward:{province:{code:'HCM'}},business:{id:randomUUID(),name:'Test Business',status:'APPROVED',deletedAt:null}},
  _count:{booking_service_booking:1,appointment_change_request_booking:0,booking_status_history_booking:2},booking_service_booking:[{id:randomUUID(),priceOriginalSnapshot:money,discountSnapshot:money,priceFinalSnapshot:money,promotionValueSnapshot:null}],booking_contact_booking:{name:'Test',phone:'0901234567'},appointment_change_request_booking:[]};
}

test('single and recurring aggregate creation snapshot the locked server branch, never request/catalogue address',async()=>{
 const h=writerHarness(),planId=randomUUID();
 await writeBookingAggregate(h.tx,h.input);
 for(const occurrenceOrdinal of [0,1])await writeBookingAggregate(h.tx,{...h.input,identity:{...h.input.identity,recurringPlanId:planId,occurrenceOrdinal}});
 assert.equal(h.calls.bookings.length,3);assert.equal(h.calls.branch.length,3);
 for(const [index,args]of h.calls.bookings.entries()){
  assert.deepEqual(plain(args.data.branchLocationSnapshot),plain(h.branch));assert.equal(args.data.branchId,h.input.branch.id);
  assert.deepEqual(plain(h.calls.branch[index]),{where:{id:h.input.branch.id},select:{address:true,wardId:true,districtId:true}});
  assert.equal(args.data.recurringPlanId,index?planId:undefined);
 }
 assert.equal(h.calls.histories.length,3);assert.equal(h.calls.items.length,3);assert.equal(h.calls.contacts.length,3);
 h.branch.address='Changed after creation';assert.equal(h.calls.bookings[0].data.branchLocationSnapshot.address,'18 Nguyen Hue');
});

test('aggregate creation fails before writing when the branch location is missing or purchased assignments are invalid',async()=>{
 const missing=writerHarness();missing.tx.branch.findUnique=async()=>null;
 await assert.rejects(writeBookingAggregate(missing.tx,missing.input),error=>error.getStatus()===404);assert.equal(missing.calls.bookings.length,0);assert.equal(missing.calls.histories.length,0);
 const invalid=writerHarness();invalid.input.assignments=[];await assert.rejects(writeBookingAggregate(invalid.tx,invalid.input),error=>error.getStatus()===400);assert.equal(invalid.calls.branch.length,0);assert.equal(invalid.calls.bookings.length,0);
});

test('summary/detail keep the booked address and existing API shape after the live branch moves',()=>{
 const booking=bookingFixture({address:'Original booked address',wardId:randomUUID(),districtId:null});
 const summary=reader.projectBookingSummary(booking),detail=reader.projectBookingDetail(booking);
 for(const projected of [summary,detail]){
  assert.equal(projected.branch.address,'Original booked address');assert.equal(projected.branch.name,'Test Branch');assert.equal(projected.branch.available,true);
  assert.equal(Object.hasOwn(projected,'branchLocationSnapshot'),false);assert.equal(projected.totalEstimatedAmount,'150000.00');
 }
 booking.branch.deletedAt=new Date();assert.equal(reader.projectBookingSummary(booking).branch.available,false);assert.equal(reader.projectBookingSummary(booking).branch.address,'Original booked address');
 assert.equal(reader.BOOKING_SUMMARY_SELECT.branchLocationSnapshot,true);assert.equal(reader.BOOKING_DETAIL_SELECT.branchLocationSnapshot,true);
});

test('legacy null snapshots remain readable without data mutation while malformed non-null snapshots fail closed',()=>{
 for(const snapshot of [null,undefined]){const booking=bookingFixture(snapshot);assert.equal(reader.projectBookingSummary(booking).branch.address,'New live address');assert.equal(booking.branchLocationSnapshot,snapshot);}
 for(const snapshot of [{},[],{address:''},{address:123},'untrusted'])assert.throws(()=>reader.projectBookingSummary(bookingFixture(snapshot)),error=>error.getStatus()===500);
 const source={address:'Original',wardId:randomUUID(),registrationType:'BUSINESS_LOCATION',secret:'must not escape'},captured=locations.snapshotBranchLocation(source);
 assert.deepEqual(plain(captured),{address:'Original',wardId:source.wardId,districtId:null,registrationType:'BUSINESS_LOCATION'});assert.equal(Object.hasOwn(captured,'secret'),false);source.address='Changed';assert.equal(captured.address,'Original');
});

test('prepared migration only adds schema and enforces one pending request without backfilling existing rows',()=>{
 const sql=fs.readFileSync(path.resolve(__dirname,'../../prisma/migrations/20261027000000_branch_change_review/migration.sql'),'utf8'),commands=sql.replace(/--[^\n]*/g,'');
 assert.doesNotMatch(commands,/(?:^|;)\s*(?:UPDATE|DELETE|INSERT|DROP|TRUNCATE)\b/i);
 assert.match(commands,/ALTER TABLE "bookings" ADD COLUMN "branch_location_snapshot" JSONB;/);
 assert.match(commands,/CONSTRAINT "booking_location_snapshot_shape" CHECK/);
 const establishedGuard=fs.readFileSync(path.resolve(__dirname,'../../prisma/migrations/202610160003_booking_guards/migration.sql'),'utf8');
 assert.match(establishedGuard,/to_jsonb\(NEW\)-ARRAY\['start_at','end_at','status','pending_expires_at','version','note','deleted_at','updated_at'\]/);
 assert.doesNotMatch(commands,/CREATE\s+(?:OR REPLACE\s+)?FUNCTION\s+mvp48_booking_guard/i);
 assert.match(commands,/CREATE UNIQUE INDEX "branch_change_requests_one_pending_per_branch"[\s\S]*?WHERE "status" = 'PENDING'/);
 assert.equal((commands.match(/ON DELETE RESTRICT ON UPDATE RESTRICT/g)||[]).length,5);
});
