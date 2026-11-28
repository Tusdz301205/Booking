const {seed,booking,transition,flush}=require('./booking-fixtures.cjs');
async function complete(c,h,f,options={}){const b=await booking(c,h,f,options);for(const s of ['CONFIRMED','CHECKED_IN','COMPLETED'])await transition(c,h,f,b,s);await flush(c);return b;}
const review=(c,h,f,b,fields={})=>h.insert(c,'reviews',{id:h.randomUUID(),booking_id:b.parent.id,customer_id:f.customers.A.id,rating:5,comment:'TEST ONLY review',...fields});
const rating=(c,h,r,b,fields={})=>h.insert(c,'review_service_ratings',{id:h.randomUUID(),review_id:r.id,booking_service_id:b.items[0].id,staff_id:b.items[0].staff_id,rating:4,...fields});
const test=fn=>async h=>h.transaction(async c=>fn(c,await seed(c,h),h));
module.exports={seed,booking,transition,flush,complete,review,rating,test};
