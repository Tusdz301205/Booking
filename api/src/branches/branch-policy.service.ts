import { lockMutationAuthority, mutationTransaction, requireMutationAuthority } from '../common/mutation-authority.js';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { Actor } from '../common/tenant-scope.js';

type NumericPolicy='leadTimeMinutes'|'bookingHorizonDays'|'pendingHoldMinutes'|'cancellationHours'|'rescheduleHours'|'earlyCheckInMinutes'|'noShowGraceMinutes'|'defaultBufferMinutes'|'maxFutureBookings'|'maxPendingBookings';
export type PolicyValues=Record<NumericPolicy,number>&{confirmationMode:'MANUAL'|'AUTO'};
export const DEFAULT_POLICY:Readonly<PolicyValues>=Object.freeze({leadTimeMinutes:60,bookingHorizonDays:90,pendingHoldMinutes:15,cancellationHours:2,rescheduleHours:1,earlyCheckInMinutes:30,noShowGraceMinutes:15,defaultBufferMinutes:0,confirmationMode:'MANUAL',maxFutureBookings:12,maxPendingBookings:3});
const keys=Object.keys(DEFAULT_POLICY) as (keyof PolicyValues)[];
export const POLICY_MINIMUMS:Readonly<Record<NumericPolicy,number>>=Object.freeze({leadTimeMinutes:15,bookingHorizonDays:1,pendingHoldMinutes:1,cancellationHours:1,rescheduleHours:1,earlyCheckInMinutes:0,noShowGraceMinutes:5,defaultBufferMinutes:0,maxFutureBookings:1,maxPendingBookings:1});
export function assertPolicyValues(policy:PolicyValues){
 for(const [key,minimum] of Object.entries(POLICY_MINIMUMS)){
  const value=policy[key as NumericPolicy];
  if(!Number.isInteger(value)||value<minimum||value>2147483647)throw new BadRequestException(`Quy tắc ${key}: nhập số nguyên từ ${minimum} đến 2147483647.`);
 }
 if(!['MANUAL','AUTO'].includes(policy.confirmationMode))throw new BadRequestException('Chọn cách xác nhận lịch hẹn hợp lệ.');
 if(policy.maxPendingBookings>policy.maxFutureBookings)throw new BadRequestException('Số lịch chờ xác nhận không được vượt tổng số lịch chưa kết thúc của mỗi khách.');
 assertBookingHorizon(policy.bookingHorizonDays);
}
// Match the Date and safe-integer bounds used by slot/booking calculations.
// Do not impose a new business horizon on existing valid configurations.
export function assertBookingHorizon(days:number,now=new Date()){
 const milliseconds=days*86400000,latest=+now+milliseconds;
 if(!Number.isSafeInteger(days)||days<1||!Number.isSafeInteger(milliseconds)||!Number.isSafeInteger(latest)||!Number.isFinite(+new Date(latest)))throw new BadRequestException('Booking horizon exceeds the supported date range');
}
@Injectable()
export class BranchPolicyService {
 constructor(private readonly prisma:PrismaService){}
 async get(branchId:string){const row=await this.prisma.client.branchBookingPolicy.findUnique({where:{branchId}});return {configured:Boolean(row),policy:Object.fromEntries(keys.map(k=>[k,row?.[k]??DEFAULT_POLICY[k]]))};}
 async update(actor:Actor,branchId:string,input:Partial<PolicyValues>){
  return mutationTransaction(this.prisma.client,async tx=>{
   await tx.$queryRaw`SELECT id FROM branches WHERE id=${branchId}::uuid FOR UPDATE`;
   await tx.$executeRaw`UPDATE branches SET updated_at=updated_at WHERE id=${branchId}::uuid`;
   const branch=await tx.branch.findFirst({where:{id:branchId,deletedAt:null,business:{deletedAt:null,owner:{userId:actor.userId}}}});
   if(branch)await lockMutationAuthority(tx,actor,'BUSINESS_OWNER',branch.businessId);
   if(!branch||!await tx.userRole.findFirst({where:{userId:actor.userId,businessId:branch.businessId,role:{code:'BUSINESS_OWNER'},OR:[{expiresAt:null},{expiresAt:{gt:new Date()}}]}}))throw new NotFoundException('Branch not found');
   const current=await tx.branchBookingPolicy.findUnique({where:{branchId}});
   const effective={...DEFAULT_POLICY,...Object.fromEntries(keys.map(key=>[key,current?.[key]??DEFAULT_POLICY[key]])),...input} as PolicyValues;
   assertPolicyValues(effective);
   const row=await tx.branchBookingPolicy.upsert({where:{branchId},create:{...DEFAULT_POLICY,...input,branchId},update:input});
   await tx.auditLog.create({data:{actorId:actor.userId,businessId:branch.businessId,branchId,action:'BRANCH_POLICY_UPDATE',entityType:'Branch',entityId:branchId,metadata:{fields:Object.keys(input)}}});
   await requireMutationAuthority(tx,actor,'BUSINESS_OWNER',branch!.businessId);
   return {configured:true,policy:Object.fromEntries(keys.map(k=>[k,row[k]])),existingBookingsPreserved:true};
  });
 }
}
