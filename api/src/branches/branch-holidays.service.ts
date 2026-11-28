import { lockMutationAuthority, mutationTransaction, requireMutationAuthority } from '../common/mutation-authority.js';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { Actor } from '../common/tenant-scope.js';
import { calendarConflicts, clock, minute } from './branch-hours.service.js';

export function calendarDate(text:string):Date {
 const date=new Date(text+'T00:00:00Z');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(text)||Number(text.slice(0,4))<1||!Number.isFinite(+date)||date.toISOString().slice(0,10)!==text)throw new BadRequestException('Invalid calendar date');
 return date;
}
export interface HolidayInput {mode:'CLOSED'|'OVERRIDE';openTime?:string|null;closeTime?:string|null;reason?:string|null}
@Injectable()
export class BranchHolidaysService {
 constructor(private readonly prisma:PrismaService){}
 async list(branchId:string,from?:string,to?:string,includeReason=false){
  const start=calendarDate(from??new Date(Date.now()+7*3600000).toISOString().slice(0,10)),end=to?calendarDate(to):new Date(+start+365*86400000);
  if(end<start||+end-+start>366*86400000)throw new BadRequestException('Holiday range must be within366 days');
  const where={branchId,date:{gte:start,lte:end}},[rows,total]=await this.prisma.client.$transaction([this.prisma.client.branchHoliday.findMany({where,take:100,orderBy:{date:'asc'}}),this.prisma.client.branchHoliday.count({where})]);
  return {items:rows.map(d=>({date:d.date.toISOString().slice(0,10),mode:d.mode,openTime:clock(d.openMinute),closeTime:clock(d.closeMinute),...(includeReason?{reason:d.reason}:{})})),total,truncated:total>rows.length};
 }
 async change(actor:Actor,branchId:string,day:string,input?:HolidayInput){
  const date=calendarDate(day),openMinute=minute(input?.openTime),closeMinute=minute(input?.closeTime);
  if(input && (input.mode==='CLOSED'?(input.openTime!=null||input.closeTime!=null):(openMinute===null||closeMinute===null||openMinute>=1440||closeMinute<=openMinute)))throw new BadRequestException('Invalid special opening interval');
  return mutationTransaction(this.prisma.client,async tx=>{
   await tx.$queryRaw`SELECT id FROM branches WHERE id=${branchId}::uuid FOR UPDATE`;
   await tx.$executeRaw`UPDATE branches SET updated_at=updated_at WHERE id=${branchId}::uuid`;
   const branch=await tx.branch.findFirst({where:{id:branchId,deletedAt:null,business:{deletedAt:null,owner:{userId:actor.userId}}}});
   if(branch)await lockMutationAuthority(tx,actor,'BUSINESS_OWNER',branch.businessId);
   if(!branch||!await tx.userRole.findFirst({where:{userId:actor.userId,businessId:branch.businessId,role:{code:'BUSINESS_OWNER'},OR:[{expiresAt:null},{expiresAt:{gt:new Date()}}]}}))throw new NotFoundException('Branch not found');
   let changed:boolean;
   if(input){await tx.branchHoliday.upsert({where:{branchId_date:{branchId,date}},create:{branchId,date,mode:input.mode,openMinute:input.mode==='CLOSED'?null:openMinute,closeMinute:input.mode==='CLOSED'?null:closeMinute,reason:input.reason},update:{mode:input.mode,openMinute:input.mode==='CLOSED'?null:openMinute,closeMinute:input.mode==='CLOSED'?null:closeMinute,reason:input.reason}});changed=true;}
   else changed=(await tx.branchHoliday.deleteMany({where:{branchId,date}})).count>0;
   const weekly=await tx.branchWorkingHour.findMany({where:{branchId}}),days=Array.from({length:7},(_,dayOfWeek)=>{const day=weekly.find(w=>w.dayOfWeek===dayOfWeek);return {dayOfWeek,isOff:day?.isOff??true,openMinute:day?.openMinute??null,closeMinute:day?.closeMinute??null};});
   const warnings=await calendarConflicts(tx,branchId,days,day),total=Number(warnings[0]?.total??0);
   if(changed)await tx.auditLog.create({data:{actorId:actor.userId,businessId:branch.businessId,branchId,action:input?'BRANCH_HOLIDAY_UPSERT':'BRANCH_HOLIDAY_DELETE',entityType:'Branch',entityId:branchId,metadata:{date:day,conflictingBookings:total}}});
   await requireMutationAuthority(tx,actor,'BUSINESS_OWNER',branch!.businessId);
   return {changed,date:day,conflicts:warnings.map(({total:_total,...row})=>row),conflictCount:total,conflictsTruncated:total>warnings.length,existingBookingsPreserved:true};
  });
 }
}
