const {randomUUID}=require('node:crypto');
exports.legalEvidence=async(db,kind,target,uploaderId)=>{
 if(kind==='Branch'&&(!target.contactPhone||!target.registrationType))await db.branch.update({where:{id:target.id},data:{contactPhone:target.contactPhone||'0000000000',registrationType:target.registrationType||'BUSINESS_LOCATION'}});
 const businessId=kind==='Business'?target.id:target.businessId,media=await db.mediaFile.create({data:{purpose:'LEGAL_DOCUMENT',visibility:'PRIVATE',businessId,...(kind==='Branch'?{branchId:target.id}:{}),uploaderId,storageKey:'test-only/'+randomUUID(),mimeType:'application/pdf',sizeBytes:10,sha256:'c'.repeat(64)}});
 return kind==='Business'?db.businessDocument.create({data:{businessId,mediaId:media.id,documentType:'BUSINESS_LICENSE'}}):db.branchDocument.create({data:{branchId:target.id,mediaId:media.id,documentType:'BRANCH_REGISTRATION'}});
};
exports.activeBooking=async(db,branch,options={})=>{
 const user=await db.user.create({data:{email:randomUUID()+'@example.invalid',passwordHash:'TEST-ONLY-NOT-A-LOGIN',fullName:'TEST ONLY customer'}}),customer=await db.customerProfile.create({data:{userId:user.id}});
 const category=await db.serviceCategory.create({data:{businessId:branch.businessId,name:'TEST ONLY category',slug:randomUUID()}}),service=await db.service.create({data:{branchId:branch.id,categoryId:category.id,name:'TEST ONLY service',price:100,durationMinutes:30}}),staff=await db.staffProfile.create({data:{branchId:branch.id,name:'TEST ONLY staff',isBookable:true}});
 await db.staffService.create({data:{staffId:staff.id,serviceId:service.id}});
 return db.$transaction(async tx=>{
  const startAt=options.startAt??new Date('2050-03-01T02:00:00Z');const booking=await tx.booking.create({data:{bookingCode:'test-only-'+randomUUID(),branchId:branch.id,customerId:customer.id,startAt,endAt:new Date(+startAt+1800000),pendingExpiresAt:options.pendingExpiresAt??new Date(Date.now()+3600000),totalOriginalAmount:100,totalDiscountAmount:0,totalEstimatedAmount:100}});
  await tx.bookingService.create({data:{bookingId:booking.id,serviceId:service.id,staffId:staff.id,categorySnapshotId:category.id,selectionOrder:0,unitOrdinal:0,startAt:booking.startAt,endAt:booking.endAt,serviceNameSnapshot:'TEST ONLY',categoryNameSnapshot:'TEST ONLY',durationSnapshot:30,priceOriginalSnapshot:100,discountSnapshot:0,priceFinalSnapshot:100}});
  await tx.bookingContact.create({data:{bookingId:booking.id,name:'TEST ONLY',phone:'0000000000'}});await tx.bookingStatusHistory.create({data:{bookingId:booking.id,toStatus:'PENDING'}});return booking;
 });
};
