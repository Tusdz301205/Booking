import { ForbiddenException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { Actor } from '../common/tenant-scope.js';
export async function lockDepositBooking(tx:Prisma.TransactionClient,id:string,actor?:Actor) {
  const ref=await tx.booking.findUnique({where:{id},select:{customerId:true,branchId:true,customer:{select:{userId:true}},branch:{select:{businessId:true}}}});
  if(!ref)throw new NotFoundException('Booking not found');
  const ids=[...new Set([ref.customer.userId,...(actor?[actor.userId]:[])])].sort();
  await tx.$queryRaw(Prisma.sql`SELECT id FROM users WHERE id IN (${Prisma.join(ids.map(v=>Prisma.sql`${v}::uuid`))}) ORDER BY id FOR NO KEY UPDATE ${actor?Prisma.sql`NOWAIT`:Prisma.empty}`);
  if(actor)await tx.$queryRaw`SELECT id FROM user_sessions WHERE id=${actor.sessionId}::uuid FOR SHARE NOWAIT`;
  await tx.$queryRaw`SELECT id FROM customer_profiles WHERE id=${ref.customerId}::uuid FOR UPDATE`;
  await tx.$executeRaw`UPDATE businesses SET updated_at=updated_at WHERE id=${ref.branch.businessId}::uuid`;
  await tx.$queryRaw`SELECT id FROM branches WHERE id=${ref.branchId}::uuid FOR UPDATE`;
  const staff=await tx.bookingService.findMany({where:{bookingId:id},distinct:['staffId'],select:{staffId:true},orderBy:{staffId:'asc'}});
  if(staff.length)await tx.$queryRaw(Prisma.sql`SELECT id FROM staff_profiles WHERE id IN (${Prisma.join(staff.map(v=>Prisma.sql`${v.staffId}::uuid`))}) ORDER BY id FOR UPDATE`);
  await tx.$queryRaw`SELECT id FROM bookings WHERE id=${id}::uuid FOR UPDATE`;
  if(actor)await paymentAccess(tx,actor,id);
  return ref;
}
export async function paymentAccess(tx:Prisma.TransactionClient,actor:Actor,bookingId:string) {
  const now=new Date();if(!await tx.userSession.findFirst({where:{id:actor.sessionId,userId:actor.userId,revokedAt:null,expiresAt:{gt:now},user:{isActive:true,deletedAt:null}}}))throw new UnauthorizedException('Invalid session');
  const b=await tx.booking.findUnique({where:{id:bookingId},include:{branch:{include:{business:{include:{owner:true}}}},customer:true}});if(!b)throw new NotFoundException('Booking not found');
  await tx.$queryRaw`SELECT g.id FROM user_roles g WHERE g.user_id=${actor.userId}::uuid ORDER BY g.id FOR SHARE NOWAIT`;
  const grants=await tx.userRole.findMany({where:{userId:actor.userId,OR:[{expiresAt:null},{expiresAt:{gt:new Date()}}]},include:{role:true}});
  const customer=b.customer.userId===actor.userId&&!b.customer.deletedAt&&grants.some(g=>g.role.code==='CUSTOMER'&&!g.businessId&&!g.branchId);
  const owner=!b.branch.business.owner.deletedAt&&!b.branch.deletedAt&&!b.branch.business.deletedAt&&b.branch.business.owner.userId===actor.userId&&grants.some(g=>g.role.code==='BUSINESS_OWNER'&&g.businessId===b.branch.businessId&&!g.branchId);
  const receptionist=!b.branch.deletedAt&&!b.branch.business.deletedAt&&grants.some(g=>g.role.code==='RECEPTIONIST'&&g.branchId===b.branchId&&g.businessId===b.branch.businessId);
  if(!customer&&!owner&&!receptionist)throw new ForbiddenException('Payment access denied');
  return {booking:b,customer,owner,receptionist};
}
