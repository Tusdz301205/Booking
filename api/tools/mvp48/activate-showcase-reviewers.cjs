// Controlled development data refinement: display names for owned synthetic reviews.
const assert=require('node:assert/strict'),{rows,DATABASE,id,SCOPE}=require('./seed-customer-showcase.cjs');
module.exports=async function activate(db){
 assert.equal((await db.$queryRawUnsafe('SELECT current_database() AS database'))[0].database,DATABASE);
 return db.$transaction(async tx=>{
  const reviewers=rows().flatMap(s=>s.reviews.map(r=>({...r,email:s.key+'-'+r.index+'@showcase.example.invalid'}))),ids=reviewers.map(r=>r.userId),before=await tx.user.findMany({where:{id:{notIn:ids}},orderBy:{id:'asc'}});
  for(const r of reviewers){
   const u=await tx.user.findUniqueOrThrow({where:{id:r.userId}});assert.equal(u.email,r.email);assert.equal(u.passwordHash,'SYNTHETIC-NO-LOGIN');assert.equal(u.deletedAt,null);
   assert.equal(await tx.userRole.count({where:{userId:u.id}}),0);assert.equal(await tx.userSession.count({where:{userId:u.id}}),0);assert.equal(await tx.businessOwnerProfile.count({where:{userId:u.id}}),0);
   const profile=await tx.customerProfile.findUniqueOrThrow({where:{id:r.customerId}});assert.equal(profile.userId,u.id);assert.match(profile.note,/Fictional DEVELOPMENT/);
   const review=await tx.review.findUniqueOrThrow({where:{id:r.id}});assert.equal(review.customerId,r.customerId);assert.equal(review.bookingId,r.bookingId);
   if(!u.isActive)await tx.user.update({where:{id:u.id},data:{isActive:true}});
  }
  assert.deepEqual(await tx.user.findMany({where:{id:{notIn:ids}},orderBy:{id:'asc'}}),before,'Non-showcase users changed');
  const auditId=id('reviewer-display-activation');if(!await tx.auditLog.findUnique({where:{id:auditId}}))await tx.auditLog.create({data:{id:auditId,action:'DEVELOPMENT_SHOWCASE_DISPLAY_NAMES',entityType:'DevelopmentFixture',entityId:SCOPE,metadata:{reviewerCount:ids.length,provenance:'Owned synthetic reviewers only; invalid password hash, zero roles and sessions; original users unchanged'}}});
  return{status:'PASS',activatedReviewers:ids.length,protectedOtherUsers:before.length,zeroRolesSessions:true};
 },{isolationLevel:'Serializable',timeout:60000});
};
