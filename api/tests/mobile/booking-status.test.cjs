const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{load}=require('./source-harness.cjs');
test('Mobile status contract matches exactly the eight frozen current aggregate Prisma states',()=>{
 const root=path.resolve(__dirname,'../..'),schema=fs.readFileSync(path.join(root,'prisma/schema.prisma'),'utf8'),states=schema.match(/enum BookingStatus\s*\{([^}]+)\}/)[1].trim().split(/\s+/),types=load('src/types/bookings.ts');
 assert.deepEqual(Array.from(types.BOOKING_STATUSES),states);assert.equal(Object.isFrozen(types.BOOKING_STATUSES),true);assert.equal(states.length,8);
});
test('each actual server status has its distinct original label and immutable matching original visual tokens',()=>{
 const module=load('src/data/appointments.ts',{also:['src/theme/index.ts']}),theme=module.modules['src/theme/index.ts'],meta=module.entry,labels=['Chờ cơ sở xác nhận','Đã xác nhận','Khách đã đến','Hoàn thành','Đã hủy','Không đến','Cơ sở từ chối','Hết hạn xác nhận'];
 assert.deepEqual(Array.from(Object.values(meta.STATUS_META),x=>x.label),labels);assert.equal(Object.isFrozen(meta.STATUS_META),true);
 for(const [status,expected]of Object.entries(meta.STATUS_META)){const actual=meta.bookingStatusMeta(status);assert.equal(actual,expected);assert.equal(actual.tone,theme.bookingTone[status].tone);assert.equal(actual.icon,theme.bookingTone[status].icon);assert.equal(actual.color,theme.tones[actual.tone].fg);assert.equal(actual.background,theme.tones[actual.tone].bg);assert.equal(Object.isFrozen(actual),true);}
});
test('unknown, legacy, grouped or inherited-property statuses are errors rather than confirmed/completed fallback',()=>{
 const module=load('src/data/appointments.ts');for(const value of [undefined,null,{},'IN_PROGRESS','upcoming','completed','cancelled','pending','toString','constructor','__proto__','PENDING ']){assert.throws(()=>module.bookingStatus(value),error=>error.status===502);assert.throws(()=>module.bookingStatusMeta(value),error=>error.status===502);}
 for(const value of ['PENDING','CONFIRMED','CHECKED_IN'])assert.notEqual(module.bookingStatusMeta(value).label,'Hoàn thành');
});
