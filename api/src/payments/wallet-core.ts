import { BadRequestException, ConflictException, HttpException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Prisma } from '../generated/prisma/client.js';
import { activeWalletScope,type WalletScope } from './wallet-policy.js';

export const walletMode = () => true;
export const hashFinancial = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function walletTerms(branchId: string, total: string, cancellationHours: number) {
  const money = new Prisma.Decimal(total);
  if (!money.isFinite() || money.isNegative() || money.gt('999999999999.99')) throw new BadRequestException('Invalid booking amount');
  const rounded = money.toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP), amount = rounded.times(3).div(10).ceil();
  const terms = {fundingSource:'SIMULATED_WALLET', totalVnd:rounded.toFixed(0),depositVnd:amount.toFixed(0),remainingVnd:rounded.minus(amount).toFixed(0),rateBps:3000,cancellationHours};
  return {...terms,quote:hashFinancial({version:2,branchId,walletScope:activeWalletScope(),...terms})};
}
export async function lockWallet(tx: Prisma.TransactionClient, customerId: string, scope: WalletScope = 'DEMO') {
  const wallet = await tx.wallet.upsert({where:{customerId_scope:{customerId,scope}},create:{customerId,scope},update:{}});
  await tx.$queryRaw`SELECT id FROM wallets WHERE id=${wallet.id}::uuid FOR UPDATE`;
  return tx.wallet.findUniqueOrThrow({where:{id:wallet.id}});
}
/** A transfer contains one equal debit/credit pair; caches and entry share the caller's transaction. */
export async function postWalletTransfer(tx: Prisma.TransactionClient, input: {
  operationKey:string;kind:string;amount:bigint;walletId?:string;businessId?:string;
  availableDelta?:bigint;heldDelta?:bigint;actorId?:string;reason:string;
}) {
  if(input.amount<=0n)throw new BadRequestException('A ledger transfer must be positive');
  const prior=await tx.walletTransfer.findUnique({where:{operationKey:input.operationKey}});
  if(prior){if(prior.amountVnd!==input.amount||prior.kind!==input.kind||prior.walletId!==(input.walletId??null))throw new ConflictException('Financial operation identity conflict');return prior;}
  const av=input.availableDelta??0n,held=input.heldDelta??0n;
  const w=input.walletId?'wallet:'+input.walletId:null;
  let snapshot: {availableVnd:bigint;heldVnd:bigint;version:number;scope:string} | null = null;
  if(w){
    const changed=await tx.wallet.updateMany({where:{id:input.walletId,availableVnd:{gte:av<0n?-av:0n},heldVnd:{gte:held<0n?-held:0n}},data:{availableVnd:{increment:av},heldVnd:{increment:held},version:{increment:1}}});
    if(changed.count!==1){if(av<0n)throw new HttpException('Insufficient wallet balance',402);throw new ConflictException('Held wallet balance is inconsistent');}
    snapshot=await tx.wallet.findUniqueOrThrow({where:{id:input.walletId}});
  }
  const accounts:Record<string,[string,string]>={TOPUP:[snapshot?.scope==='LIVE_LAB'?'lab:credit-clearing':'demo:clearing',w+':available'],HOLD:[w+':available',w+':held'],REFUND:[w+':held',w+':available'],RELEASE:[w+':held','business:'+input.businessId+':payable'],SETTLEMENT:['business:'+input.businessId+':payable','demo:settled']};
  const pair=accounts[input.kind];if(!pair)throw new BadRequestException('Invalid ledger operation');
  return tx.walletTransfer.create({data:{walletId:input.walletId,operationKey:input.operationKey,kind:input.kind,fromAccount:pair[0],toAccount:pair[1],amountVnd:input.amount,actorId:input.actorId,reason:input.reason,availableAfterVnd:snapshot?.availableVnd,heldAfterVnd:snapshot?.heldVnd,walletVersion:snapshot?.version}});
}
export async function holdWalletDeposit(tx:Prisma.TransactionClient,input:{bookingId:string;customerId:string;actorId:string;branchId:string;businessId:string;total:string;cancellationHours:number;confirmationMode:string;pendingHoldMinutes:number;now:Date;startAt:Date;acceptedQuote?:string}) {
  const terms=walletTerms(input.branchId,input.total,input.cancellationHours),amount=BigInt(terms.depositVnd);
  if(amount===0n)return null;
  if(input.acceptedQuote!==terms.quote)throw new ConflictException('Review the current wallet deposit before booking');
  const scope=activeWalletScope();
  const wallet=await lockWallet(tx,input.customerId,scope);
  const deposit=await tx.bookingDeposit.create({data:{bookingId:input.bookingId,walletId:wallet.id,fundingSource:'SIMULATED_WALLET',paymentCode:'WM'+input.bookingId.replaceAll('-','').slice(0,24).toUpperCase(),totalVnd:BigInt(terms.totalVnd),amountVnd:amount,remainingVnd:BigInt(terms.remainingVnd),rateBps:3000,status:'HELD',environment:'test',confirmationMode:input.confirmationMode,cancellationHours:input.cancellationHours,pendingHoldMinutes:input.pendingHoldMinutes,expiresAt:new Date(Math.min(+input.now+input.pendingHoldMinutes*60000,+input.startAt)),paidAt:input.now}});
  await postWalletTransfer(tx,{operationKey:'hold:'+deposit.id,kind:'HOLD',walletId:wallet.id,amount,availableDelta:-amount,heldDelta:amount,actorId:input.actorId,reason:'BOOKING_DEPOSIT_HELD'});
  return deposit;
}
export async function resolveWalletDeposit(tx:Prisma.TransactionClient,deposit:Prisma.BookingDepositGetPayload<{include:{booking:{select:{startAt:true}}}}>,target:string,options:{customerCancelled?:boolean;requestedAt?:Date;now?:Date;actorId?:string}) {
  if(['CONFIRMED','CHECKED_IN','COMPLETED','NO_SHOW'].includes(target)&&!['HELD','APPLIED','FORFEITED'].includes(deposit.status))throw new ConflictException('Wallet deposit is not held');
  if(!['COMPLETED','CANCELLED','REJECTED','EXPIRED','NO_SHOW'].includes(target)||deposit.status!=='HELD')return;
  if(deposit.storeReceivedAt&&['CANCELLED','REJECTED','EXPIRED'].includes(target))throw new ConflictException('Resolve the recorded store payment before cancelling');
  const wallet=await tx.wallet.findUniqueOrThrow({where:{id:deposit.walletId!}});await lockWallet(tx,wallet.customerId,wallet.scope as WalletScope);
  const now=options.now??new Date(),forfeited=target==='NO_SHOW'||Boolean(options.customerCancelled&&+(options.requestedAt??now)>+deposit.booking.startAt-deposit.cancellationHours*3600000),release=target==='COMPLETED'||forfeited;
  const booking=await tx.booking.findUniqueOrThrow({where:{id:deposit.bookingId},select:{branch:{select:{businessId:true}}}}),businessId=booking.branch.businessId;
  const reason=forfeited?'DEPOSIT_FORFEITED_'+target:'BOOKING_'+target;
  await postWalletTransfer(tx,{operationKey:'resolve:'+deposit.id,kind:release?'RELEASE':'REFUND',walletId:wallet.id,businessId,amount:deposit.amountVnd,heldDelta:-deposit.amountVnd,availableDelta:release?0n:deposit.amountVnd,actorId:options.actorId,reason});
  if(!release){const customer=await tx.customerProfile.findUniqueOrThrow({where:{id:wallet.customerId},select:{userId:true}});await tx.notificationOutbox.create({data:{eventType:wallet.scope==='LIVE_LAB'?'BOOKING_LIVE_LAB_REFUNDED':'BOOKING_WALLET_REFUNDED',aggregateId:deposit.bookingId,bookingId:deposit.bookingId,userId:customer.userId,dedupeKey:'wallet-refund:'+deposit.id,payload:{simulation:true}}});}
  if(release)await tx.businessPayable.create({data:{depositId:deposit.id,businessId,amountVnd:deposit.amountVnd,reason:forfeited?'CUSTOMER_FORFEITURE':'COMPLETED_SERVICE'}});
  else await tx.depositRefund.create({data:{depositId:deposit.id,source:'SIMULATED_WALLET',operationKey:'resolve:'+deposit.id,amountVnd:deposit.amountVnd,reason,status:'CONFIRMED',reference:'resolve:'+deposit.id,reportedAt:now,confirmedAt:now}});
  await tx.bookingDeposit.update({where:{id:deposit.id},data:{status:release?(forfeited?'FORFEITED':'APPLIED'):'REFUNDED',version:{increment:1}}});
  await tx.auditLog.create({data:{actorId:options.actorId,businessId,action:wallet.scope==='LIVE_LAB'?(release?'LIVE_LAB_DEPOSIT_RELEASED':'LIVE_LAB_DEPOSIT_REFUNDED'):(release?'SIMULATED_DEPOSIT_RELEASED':'SIMULATED_DEPOSIT_REFUNDED'),entityType:'BookingDeposit',entityId:deposit.id,metadata:{amountVnd:deposit.amountVnd.toString(),reason,performedBy:options.actorId??'SYSTEM',simulation:wallet.scope==='DEMO',internalTest:true,walletScope:wallet.scope}}});
}
