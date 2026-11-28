import { holdWalletDeposit, resolveWalletDeposit } from './wallet-core.js';
import { ConflictException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';

export async function createBookingDeposit(tx:Prisma.TransactionClient,input:{bookingId:string;businessId:string;branchId:string;total:string;cancellationHours:number;confirmationMode:string;pendingHoldMinutes:number;now:Date;startAt:Date;acceptedQuote?:string;customerId:string;actorId:string}) {
  return holdWalletDeposit(tx,input);
}
/** Caller holds the booking/calendar locks. No payment is inferred from a booking status. */
export async function depositTransition(tx:Prisma.TransactionClient,bookingId:string,target:string,options:{customerCancelled?:boolean;requestedAt?:Date;now?:Date;actorId?:string}={}) {
  const deposit=await tx.bookingDeposit.findUnique({where:{bookingId},include:{booking:{select:{startAt:true}},events:{where:{processing:'APPLIED'},take:1}}});if(!deposit)return;
  if(deposit.fundingSource==='SIMULATED_WALLET')return resolveWalletDeposit(tx,deposit,target,options);
  if(target==='NO_SHOW'&&deposit.status==='FORFEITED')return;
  if(['CONFIRMED','CHECKED_IN','COMPLETED','NO_SHOW'].includes(target)&&!['PAID','APPLIED'].includes(deposit.status))throw new ConflictException('The booking deposit has not been received');
  if(target==='COMPLETED'){await tx.bookingDeposit.update({where:{id:deposit.id},data:{status:'APPLIED',version:{increment:1}}});return;}
  if(!['CANCELLED','REJECTED','EXPIRED','NO_SHOW'].includes(target))return;
  if(deposit.storeReceivedAt)throw new ConflictException('Resolve the recorded store payment before cancelling');
  if(deposit.status==='AWAITING_PAYMENT'){await tx.bookingDeposit.update({where:{id:deposit.id},data:{status:target==='EXPIRED'?'EXPIRED':'VOIDED',version:{increment:1}}});return;}
  if(deposit.status!=='PAID')return;
  const late=target==='NO_SHOW'||options.customerCancelled&&+(options.requestedAt??options.now??new Date())>+deposit.booking.startAt-deposit.cancellationHours*3600000;
  if(late){await tx.bookingDeposit.update({where:{id:deposit.id},data:{status:'FORFEITED',version:{increment:1}}});return;}
  const event=deposit.events[0];if(!event)throw new ConflictException('Deposit receipt is unavailable');
  await tx.depositRefund.upsert({where:{eventId:event.id},create:{depositId:deposit.id,eventId:event.id,amountVnd:event.amountVnd,reason:'BOOKING_'+target},update:{}});
  await tx.bookingDeposit.update({where:{id:deposit.id},data:{status:'REFUND_DUE',version:{increment:1}}});
}
