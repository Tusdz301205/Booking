const {seed}=require('./fixtures.cjs');
async function promotion(c,h,f,fields={}){return h.insert(c,'promotions',{id:h.randomUUID(),name:'TEST ONLY promotion',type:'FIXED',value:'10.00',starts_at:'2050-01-01T00:00:00Z',ends_at:'2051-01-01T00:00:00Z',business_id:f.businessA.id,target_mode:'SELECTED',...fields});}
const test=fn=>async h=>h.transaction(async c=>fn(c,await seed(c,h),h));
module.exports={seed,promotion,test};
