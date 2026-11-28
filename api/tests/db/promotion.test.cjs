const {promotion,test}=require('./promotion-fixtures.cjs');
const {flush}=require('./booking-fixtures.cjs');
const cases={
 'ALL permits an empty explicit target list':test(async(c,f,h)=>{await promotion(c,h,f,{target_mode:'ALL'});await flush(c);}),
 'SELECTED with no targets rejects even inactive':test(async(c,f,h)=>{await h.rejects(c,()=>promotion(c,h,f),'23514');}),
 'same business service and combo targets accept':test(async(c,f,h)=>{
  const p=await promotion(c,h,f);await h.insert(c,'promotion_services',{promotion_id:p.id,service_id:f.serviceA.id});
  await h.insert(c,'promotion_combos',{promotion_id:p.id,combo_id:f.comboA.id});await flush(c);
 }),
 'last target cannot be removed silently broadening eligibility':test(async(c,f,h)=>{
  const p=await promotion(c,h,f);await h.insert(c,'promotion_services',{promotion_id:p.id,service_id:f.serviceA.id});await flush(c);
  await h.rejects(c,()=>c.query('DELETE FROM promotion_services WHERE promotion_id=$1',[p.id]),'23514');
 }),
 'atomic target replacement may temporarily have no targets':test(async(c,f,h)=>{
  const p=await promotion(c,h,f);await h.insert(c,'promotion_services',{promotion_id:p.id,service_id:f.serviceA.id});await flush(c);
  await c.query('DELETE FROM promotion_services WHERE promotion_id=$1',[p.id]);
  await h.insert(c,'promotion_combos',{promotion_id:p.id,combo_id:f.comboA.id});await flush(c);
 }),
 'explicit mode ALL permits deleting remaining target':test(async(c,f,h)=>{
  const p=await promotion(c,h,f);await h.insert(c,'promotion_services',{promotion_id:p.id,service_id:f.serviceA.id});await flush(c);
  await c.query("UPDATE promotions SET target_mode='ALL' WHERE id=$1",[p.id]);await c.query('DELETE FROM promotion_services WHERE promotion_id=$1',[p.id]);await flush(c);
  await h.rejects(c,()=>c.query("UPDATE promotions SET target_mode='SELECTED' WHERE id=$1",[p.id]),'23514');
 }),
 'different branch in same business rejects for branch scoped promotion':test(async(c,f,h)=>{
  const branch=await h.insert(c,'branches',{id:h.randomUUID(),business_id:f.businessA.id,name:'TEST ONLY another branch',address:'SYNTHETIC'});
  const p=await promotion(c,h,f,{branch_id:branch.id,target_mode:'ALL'});await flush(c);
  await h.rejects(c,()=>h.insert(c,'promotion_services',{promotion_id:p.id,service_id:f.serviceA.id}),'23514');
 }),
 'same branch targets accept':test(async(c,f,h)=>{
  const p=await promotion(c,h,f,{branch_id:f.branchA.id});await h.insert(c,'promotion_services',{promotion_id:p.id,service_id:f.serviceA.id});await flush(c);
 }),
 'duplicate target rejects':test(async(c,f,h)=>{
  const p=await promotion(c,h,f);await h.insert(c,'promotion_services',{promotion_id:p.id,service_id:f.serviceA.id});await flush(c);
  await h.rejects(c,()=>h.insert(c,'promotion_services',{promotion_id:p.id,service_id:f.serviceA.id}),'23505');
 }),
};
for(const [label,fields] of Object.entries({negative:{value:'-0.01'},percentOver100:{type:'PERCENT',value:'100.01'},invalidPeriod:{ends_at:'2049-01-01T00:00:00Z'},equalPeriod:{ends_at:'2050-01-01T00:00:00Z'},foreignBranch:{branch_id:'FOREIGN'}}))
 cases['invalid promotion '+label]=test(async(c,f,h)=>{await h.rejects(c,()=>promotion(c,h,f,{target_mode:'ALL',...fields,...(fields.branch_id?{branch_id:f.branchB.id}:{})}),'23514');});
for(const value of ['0.00','100.00'])cases['percent boundary '+value]=test(async(c,f,h)=>{await promotion(c,h,f,{target_mode:'ALL',type:'PERCENT',value});await flush(c);});
for(const [table,column,key] of [['promotion_services','service_id','serviceB'],['promotion_combos','combo_id','comboB']])cases[table+' rejects foreign tenant']=test(async(c,f,h)=>{
 const p=await promotion(c,h,f,{target_mode:'ALL'});await flush(c);
 const id=key==='comboB'?(await h.insert(c,'combos',{id:h.randomUUID(),name:'TEST ONLY foreign combo',price:'1',branch_id:f.branchB.id})).id:f[key].id;
 await h.rejects(c,()=>h.insert(c,table,{promotion_id:p.id,[column]:id}),'23514');
});
for(const column of ['business_id','branch_id'])cases['scope immutable '+column]=test(async(c,f,h)=>{
 const p=await promotion(c,h,f,{target_mode:'ALL'});await flush(c);
 await h.rejects(c,()=>c.query('UPDATE promotions SET '+column+'=$1 WHERE id=$2',[column==='business_id'?f.businessB.id:f.branchA.id,p.id]),'23514');
});
module.exports=cases;
