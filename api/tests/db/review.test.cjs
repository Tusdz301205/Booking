const {booking,transition,flush,complete,review,rating,test}=require('./review-fixtures.cjs');
const cases={
 'completed owner review and assigned staff rating accept':test(async(c,f,h)=>{const b=await complete(c,h,f),r=await review(c,h,f,b);await rating(c,h,r,b);await flush(c);}),
 'another customer cannot review completed booking':test(async(c,f,h)=>{const b=await complete(c,h,f);await h.rejects(c,()=>review(c,h,f,b,{customer_id:f.customers.B.id}),'23514');}),
 'another booking item cannot attach to review':test(async(c,f,h)=>{const b=await complete(c,h,f),other=await complete(c,h,f,{items:[{start:60,end:90}]}),r=await review(c,h,f,b);await h.rejects(c,()=>rating(c,h,r,other),'23514');}),
 'arbitrary staff cannot attach to rating':test(async(c,f,h)=>{const b=await complete(c,h,f),r=await review(c,h,f,b);await h.rejects(c,()=>rating(c,h,r,b,{staff_id:f.staffA2.id}),'23514');}),
 'review duplicate per booking rejects':test(async(c,f,h)=>{const b=await complete(c,h,f);await review(c,h,f,b);await h.rejects(c,()=>review(c,h,f,b),'23505');}),
 'rating duplicate per item rejects':test(async(c,f,h)=>{const b=await complete(c,h,f),r=await review(c,h,f,b);await rating(c,h,r,b);await h.rejects(c,()=>rating(c,h,r,b),'23505');}),
 'comment and score update preserve binding':test(async(c,f,h)=>{const b=await complete(c,h,f),r=await review(c,h,f,b),i=await rating(c,h,r,b);await c.query("UPDATE reviews SET rating=3,comment='TEST ONLY edited' WHERE id=$1",[r.id]);await c.query('UPDATE review_service_ratings SET rating=2 WHERE id=$1',[i.id]);await flush(c);}),
};
for(const [status,path] of Object.entries({PENDING:[],CONFIRMED:['CONFIRMED'],CHECKED_IN:['CONFIRMED','CHECKED_IN'],CANCELLED:['CANCELLED'],REJECTED:['REJECTED'],EXPIRED:['EXPIRED'],NO_SHOW:['CONFIRMED','NO_SHOW']}))cases['cannot review '+status]=test(async(c,f,h)=>{const b=await booking(c,h,f);for(const s of path)await transition(c,h,f,b,s);await h.rejects(c,()=>review(c,h,f,b),'23514');});
for(const n of [0,6])for(const child of [false,true])cases[(child?'item':'review')+' score outside range '+n]=test(async(c,f,h)=>{const b=await complete(c,h,f);if(child){const r=await review(c,h,f,b);await h.rejects(c,()=>rating(c,h,r,b,{rating:n}),'23514');}else await h.rejects(c,()=>review(c,h,f,b,{rating:n}),'23514');});
for(const [table,column] of [['reviews','booking_id'],['reviews','customer_id'],['review_service_ratings','review_id'],['review_service_ratings','booking_service_id'],['review_service_ratings','staff_id']])cases['immutable '+table+'.'+column]=test(async(c,f,h)=>{const b=await complete(c,h,f),r=await review(c,h,f,b),i=await rating(c,h,r,b);await h.rejects(c,()=>c.query('UPDATE '+table+' SET '+column+'=$1 WHERE id=$2',[h.randomUUID(),table==='reviews'?r.id:i.id]),'23514');});
module.exports=cases;
