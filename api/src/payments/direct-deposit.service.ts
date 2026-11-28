import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { Actor } from '../common/tenant-scope.js';
import { mutationTransaction } from '../common/mutation-authority.js';
import { paymentText } from './wallet-validation.js';
import { lockDepositBooking, paymentAccess } from './payment-locks.js';
import { Prisma } from '../generated/prisma/client.js';
const checkVersion=(v:unknown)=>{if(!Number.isSafeInteger(v)||Number(v)<0)throw new BadRequestException('A current payment version is required');return Number(v);};
export function depositView(deposit:Prisma.BookingDepositGetPayload<{include:{refunds:true}}> | null,walletScope='DEMO') {
  if(!deposit)return null;
  return {walletScope,internalTest:walletScope==='LIVE_LAB',fundingSource:deposit.fundingSource,simulation:deposit.fundingSource==='SIMULATED_WALLET'&&walletScope==='DEMO',id:deposit.id,bookingId:deposit.bookingId,status:deposit.status,version:deposit.version,environment:deposit.environment,bankCode:deposit.bankCode,accountNumber:deposit.accountNumber,accountName:deposit.accountName,paymentCode:deposit.paymentCode,
    totalVnd:deposit.totalVnd.toString(),amountVnd:deposit.amountVnd.toString(),remainingVnd:deposit.remainingVnd.toString(),rateBps:3000,cancellationHours:deposit.cancellationHours,expiresAt:deposit.expiresAt,paidAt:deposit.paidAt,storeReceivedAt:deposit.storeReceivedAt,
    qrUrl:null,canPay:false,refunds:deposit.refunds.map(r=>({id:r.id,amountVnd:r.amountVnd.toString(),reason:r.reason,status:r.status,destination:r.destination,reference:r.reference,version:r.version,reportedAt:r.reportedAt,confirmedAt:r.confirmedAt}))};
}
@Injectable()
export class DirectDepositService {
  constructor(private readonly prisma:PrismaService){}
  async read(actor:Actor,bookingId:string){return mutationTransaction(this.prisma.client,async tx=>{await tx.$queryRaw`SELECT id FROM users WHERE id=${actor.userId}::uuid FOR SHARE NOWAIT`;await tx.$queryRaw`SELECT id FROM user_sessions WHERE id=${actor.sessionId}::uuid FOR SHARE NOWAIT`;const scope=await paymentAccess(tx,actor,bookingId);const deposit=await tx.bookingDeposit.findUnique({where:{bookingId},include:{refunds:{orderBy:{createdAt:'asc'}}}});return {deposit:depositView(deposit,deposit?.walletId?(await tx.wallet.findUniqueOrThrow({where:{id:deposit.walletId},select:{scope:true}})).scope:undefined),role:scope.customer?'CUSTOMER':scope.owner?'OWNER':'RECEPTIONIST',canRecordStore:!scope.customer&&['CHECKED_IN','COMPLETED'].includes(scope.booking.status)&&Boolean(deposit&&['PAID','HELD','APPLIED'].includes(deposit.status)&&!deposit.storeReceivedAt),serverNow:new Date()};});}
  async action(actor:Actor,bookingId:string,operation:string,raw:Record<string,unknown>){if(operation!=='store-receipt')throw new BadRequestException('Only store receipts are supported; wallet refunds follow the booking lifecycle');if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new BadRequestException('Invalid payment fields');const version=checkVersion(raw.version);return mutationTransaction(this.prisma.client,async tx=>{await lockDepositBooking(tx,bookingId,actor);const scope=await paymentAccess(tx,actor,bookingId),deposit=await tx.bookingDeposit.findUnique({where:{bookingId}});if(!deposit)throw new NotFoundException('Deposit not found');
    if(operation==='store-receipt'){if(!scope.owner&&!scope.receptionist)throw new ForbiddenException('Salon payment permission required');if(deposit.version!==version)throw new ConflictException('Payment changed; reload');if(!['CHECKED_IN','COMPLETED'].includes(scope.booking.status)||!['PAID','HELD','APPLIED'].includes(deposit.status))throw new ConflictException('Booking is not eligible for store payment');if(deposit.storeReceivedAt)return {success:true};await tx.bookingDeposit.update({where:{id:deposit.id},data:{storeReceivedAt:new Date(),storeReceivedById:actor.userId,storeReference:paymentText(raw.reference,200),version:{increment:1}}});

    }
    await paymentAccess(tx,actor,bookingId);await tx.auditLog.create({data:{actorId:actor.userId,businessId:scope.booking.branch.businessId,branchId:scope.booking.branchId,action:'DEPOSIT_'+operation.toUpperCase().replaceAll('-','_'),entityType:'BookingDeposit',entityId:deposit.id}});return {success:true};});}
}
