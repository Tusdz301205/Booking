import { lockMutationAuthority, mutationTransaction, requireMutationAuthority } from '../common/mutation-authority.js';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { Actor } from '../common/tenant-scope.js';

export interface WeeklyDay {dayOfWeek:number;isOff:boolean;openTime?:string|null;closeTime?:string|null}
export const minute=(text?:string|null)=>{if(!text||! /^(?:[01]\d|2[0-3]):[0-5]\d$|^24:00$/.test(text))return null;const [h,m]=text.split(':').map(Number);return h*60+m;};
export const clock=(value:number|null)=>value===null?null:String(Math.floor(value/60)).padStart(2,'0')+':'+String(value%60).padStart(2,'0');
export interface ParsedDay {dayOfWeek:number;isOff:boolean;openMinute:number|null;closeMinute:number|null}
export async function calendarConflicts(tx:Prisma.TransactionClient,branchId:string,parsed:ParsedDay[],day:string|null=null){
 return tx.$queryRawUnsafe<{id:string;bookingCode:string;startAt:Date;endAt:Date;total:bigint}[]>(`
    WITH proposed AS (SELECT * FROM jsonb_to_recordset($1::jsonb) AS h(day integer,is_off boolean,open_minute integer,close_minute integer)),
    checked AS (SELECT v.id,v.booking_code,v.start_at,v.end_at,
      v.start_at AT TIME ZONE 'Asia/Ho_Chi_Minh' local_start,v.end_at AT TIME ZONE 'Asia/Ho_Chi_Minh' local_end,
      COALESCE(e.mode='CLOSED',h.is_off) is_off,
      CASE WHEN e.mode='OVERRIDE' THEN e.open_minute ELSE h.open_minute END open_minute,
      CASE WHEN e.mode='OVERRIDE' THEN e.close_minute ELSE h.close_minute END close_minute
      FROM bookings v JOIN proposed h ON h.day=EXTRACT(DOW FROM v.start_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::integer
      LEFT JOIN branch_holidays e ON e.branch_id=v.branch_id AND e.date=(v.start_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
      WHERE v.branch_id=$2::uuid AND v.status IN ('PENDING','CONFIRMED','CHECKED_IN') AND (v.end_at>now() OR v.status='CHECKED_IN') AND ($3::date IS NULL OR (v.start_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date=$3::date)),
    conflicts AS (SELECT * FROM checked WHERE is_off OR local_start<date_trunc('day',local_start)+make_interval(mins=>open_minute) OR local_end>date_trunc('day',local_start)+make_interval(mins=>close_minute))
    SELECT id,booking_code AS "bookingCode",start_at AS "startAt",end_at AS "endAt",count(*) OVER() total FROM conflicts ORDER BY start_at,id LIMIT 100`,
    JSON.stringify(parsed.map(d=>({day:d.dayOfWeek,is_off:d.isOff,open_minute:d.openMinute,close_minute:d.closeMinute}))),branchId,day);
}
@Injectable()
export class BranchHoursService {
 constructor(private readonly prisma:PrismaService){}
 async get(branchId:string){const days=await this.prisma.client.branchWorkingHour.findMany({where:{branchId},orderBy:{dayOfWeek:'asc'}});return {configured:days.length===7,days:days.map(d=>({dayOfWeek:d.dayOfWeek,isOff:d.isOff,openTime:clock(d.openMinute),closeTime:clock(d.closeMinute)}))};}
 async replace(actor:Actor,branchId:string,days:WeeklyDay[]){
  if(days.length!==7||new Set(days.map(d=>d.dayOfWeek)).size!==7)throw new BadRequestException('Provide each weekday exactly once');
  const parsed=days.map(d=>{
   const openMinute=minute(d.openTime),closeMinute=minute(d.closeTime);
   if(d.isOff?(d.openTime!=null||d.closeTime!=null):(openMinute===null||closeMinute===null||openMinute>=1440||closeMinute<=openMinute))throw new BadRequestException('Invalid working hour interval');
   return {dayOfWeek:d.dayOfWeek,isOff:d.isOff,openMinute:d.isOff?null:openMinute,closeMinute:d.isOff?null:closeMinute};
  });
  return mutationTransaction(this.prisma.client,async tx=>{
   await tx.$queryRaw`SELECT id FROM branches WHERE id=${branchId}::uuid FOR UPDATE`;
   await tx.$executeRaw`UPDATE branches SET updated_at=updated_at WHERE id=${branchId}::uuid`;
   const branch=await tx.branch.findFirst({where:{id:branchId,deletedAt:null,business:{deletedAt:null,owner:{userId:actor.userId}}}});
   if(branch)await lockMutationAuthority(tx,actor,'BUSINESS_OWNER',branch.businessId);
   if(!branch||!await tx.userRole.findFirst({where:{userId:actor.userId,businessId:branch.businessId,role:{code:'BUSINESS_OWNER'},OR:[{expiresAt:null},{expiresAt:{gt:new Date()}}]}}))throw new NotFoundException('Branch not found');
   const warnings=await calendarConflicts(tx,branchId,parsed);
   const total=Number(warnings[0]?.total??0);
   await tx.branchWorkingHour.deleteMany({where:{branchId}});await tx.branchWorkingHour.createMany({data:parsed.map(d=>({...d,branchId}))});
   await tx.auditLog.create({data:{actorId:actor.userId,businessId:branch.businessId,branchId,action:'BRANCH_HOURS_UPDATE',entityType:'Branch',entityId:branchId,metadata:{conflictingBookings:total}}});
   await requireMutationAuthority(tx,actor,'BUSINESS_OWNER',branch.businessId);
   return {configured:true,days:parsed.sort((a,b)=>a.dayOfWeek-b.dayOfWeek).map(d=>({dayOfWeek:d.dayOfWeek,isOff:d.isOff,openTime:clock(d.openMinute),closeTime:clock(d.closeMinute)})),conflicts:warnings.map(({total:_total,...row})=>row),conflictCount:total,conflictsTruncated:total>warnings.length,existingBookingsPreserved:true};
  });
 }
}
