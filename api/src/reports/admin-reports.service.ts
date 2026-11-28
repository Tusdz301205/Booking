import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { ApprovalStatus, BookingStatus, Prisma } from '../generated/prisma/client.js';
import { Actor } from '../common/tenant-scope.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { requireMediaSession } from '../media/media-access.js';
import { AdminBookingQuery, AdminCatalogQuery, AdminGroupKind, AdminOptionQuery } from './dto/admin-reports.dto.js';
import { bookingCohort, bookingRange, catalogCohort, categoryMatch, groupConfig, REPORT_DEFINITIONS } from './admin-report-queries.js';
@Injectable()
export class AdminReportsService {
  constructor(private readonly prisma:PrismaService){}
  options(actor:Actor,q:AdminOptionQuery,kind:AdminGroupKind){
    if(kind===AdminGroupKind.CATEGORY)throw new BadRequestException('Choose categories from the category report');
    if(q.businessId&&kind!==AdminGroupKind.BRANCH)throw new BadRequestException('Business scope is only supported for branches');
    const source=kind===AdminGroupKind.BUSINESS
      ?Prisma.sql`SELECT id,name,deleted_at IS NOT NULL AS deleted FROM businesses`
      :kind===AdminGroupKind.BRANCH
      ?Prisma.sql`SELECT br.id,br.name || ' · ' || b.name AS name,(br.deleted_at IS NOT NULL OR b.deleted_at IS NOT NULL) AS deleted FROM branches br JOIN businesses b ON b.id=br.business_id WHERE (${q.businessId??null}::uuid IS NULL OR b.id=${q.businessId??null}::uuid)`
      :Prisma.sql`SELECT cp.id,u.full_name AS name,(cp.deleted_at IS NOT NULL OR u.deleted_at IS NOT NULL) AS deleted FROM customer_profiles cp JOIN users u ON u.id=cp.user_id`;
    // Escape wildcard characters: name search treats user input literally.
    const pattern='%'+(q.search??'').trim().replace(/[\\%_]/g,'\\$&')+'%';
    return this.read(actor,async tx=>{
      const total=await tx.$queryRaw<{total:number}[]>(Prisma.sql`WITH options AS (${source}) SELECT count(*)::int total FROM options WHERE NOT deleted AND name ILIKE ${pattern}`);
      const items=await tx.$queryRaw<{id:string;name:string}[]>(Prisma.sql`WITH options AS (${source}) SELECT id,name FROM options WHERE NOT deleted AND name ILIKE ${pattern} ORDER BY name,id OFFSET ${(q.page-1)*q.limit} LIMIT ${q.limit}`);
      const selected=q.selectedId?(await tx.$queryRaw<{id:string;name:string}[]>(Prisma.sql`WITH options AS (${source}) SELECT id,name FROM options WHERE id=${q.selectedId}::uuid`))[0]??null:null;
      return {items,total:total[0].total,page:q.page,limit:q.limit,kind,selected};
    });
  }
  private read<T>(actor:Actor,run:(tx:Prisma.TransactionClient)=>Promise<T>){return this.prisma.client.$transaction(async tx=>{
    await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');const now=new Date();await requireMediaSession(tx,actor,now);
    if(!await tx.userRole.findFirst({where:{userId:actor.userId,businessId:null,branchId:null,role:{code:'PLATFORM_ADMIN'},OR:[{expiresAt:null},{expiresAt:{gt:now}}]},select:{id:true}}))throw new ForbiddenException('Administrator access required');
    return run(tx);
  },{isolationLevel:'RepeatableRead',timeout:15000});}
  overview(actor:Actor,q:AdminBookingQuery){bookingRange(q);return this.read(actor,async tx=>{
    const users=await tx.$queryRaw<{active:number;inactive:number}[]>`SELECT count(*) FILTER(WHERE is_active)::int active,count(*) FILTER(WHERE NOT is_active)::int inactive FROM users WHERE deleted_at IS NULL`;
    const businesses=await tx.business.groupBy({by:['status'],where:{deletedAt:null},_count:true}),branches=await tx.branch.groupBy({by:['status'],where:{deletedAt:null,business:{deletedAt:null}},_count:true});
    const zero=()=>Object.fromEntries(Object.values(ApprovalStatus).map(s=>[s,0])),businessStatus=zero(),branchStatus=zero();for(const row of businesses)businessStatus[row.status]=row._count;for(const row of branches)branchStatus[row.status]=row._count;
    const stats=await tx.$queryRaw<{status:BookingStatus;count:number}[]>(Prisma.sql`WITH scoped AS (${bookingCohort(q)}) SELECT status,count(*)::int count FROM scoped GROUP BY status`),byStatus=Object.fromEntries(Object.values(BookingStatus).map(s=>[s,0]));for(const row of stats)byStatus[row.status]=row.count;
    const totals=await tx.$queryRaw<{bookingCount:number;itemCount:number}[]>(Prisma.sql`WITH scoped AS (${bookingCohort(q)}) SELECT count(DISTINCT b.id)::int AS "bookingCount",count(*)::int AS "itemCount" FROM scoped b JOIN booking_services i ON i.booking_id=b.id WHERE ${categoryMatch(q)}`);
    const trend=await tx.$queryRaw<{bucket:string;bookingCount:number}[]>(Prisma.sql`WITH scoped AS (${bookingCohort(q)}) SELECT to_char(date_trunc(${q.period},start_at AT TIME ZONE 'Asia/Ho_Chi_Minh'),'YYYY-MM-DD') bucket,count(*)::int AS "bookingCount" FROM scoped GROUP BY bucket ORDER BY bucket`);
    return {filters:q,platform:{users:{total:users[0].active+users[0].inactive,...users[0]},businesses:{total:businesses.reduce((s,r)=>s+r._count,0),byStatus:businessStatus},branches:{total:branches.reduce((s,r)=>s+r._count,0),byStatus:branchStatus}},totals:totals[0],byStatus,trend,definitions:REPORT_DEFINITIONS};
  });}
  groups(actor:Actor,q:AdminBookingQuery,kind:AdminGroupKind){bookingRange(q);const g=groupConfig(kind);return this.read(actor,async tx=>{
    const common=Prisma.sql`FROM (${bookingCohort(q)}) b JOIN booking_services i ON i.booking_id=b.id ${g.join} WHERE ${categoryMatch(q)}`;
    const counts=await tx.$queryRaw<{total:number}[]>(Prisma.sql`SELECT count(*)::int total FROM(SELECT ${g.id} ${common} GROUP BY ${g.id}) groups`);
    const items=await tx.$queryRaw<{id:string;name:string;bookingCount:number;itemCount:number}[]>(Prisma.sql`SELECT ${g.id} AS id,${g.name} AS name,count(DISTINCT b.id)::int AS "bookingCount",count(*)::int AS "itemCount" ${common}
      GROUP BY ${g.id},${g.name} ORDER BY "bookingCount" DESC,"itemCount" DESC,id ASC OFFSET ${(q.page-1)*q.limit} LIMIT ${q.limit}`);
    return {items,total:counts[0].total,page:q.page,limit:q.limit,groupBy:kind,filters:q,definitions:REPORT_DEFINITIONS};
  });}
  bookings(actor:Actor,q:AdminBookingQuery){bookingRange(q);return this.read(actor,async tx=>{
    const total=await tx.$queryRaw<{total:number}[]>(Prisma.sql`WITH scoped AS (${bookingCohort(q)}) SELECT count(*)::int total FROM scoped`);
    const items=await tx.$queryRaw<{id:string;bookingCode:string;startAt:Date;endAt:Date;status:BookingStatus;businessId:string;branchId:string;customerId:string;itemCount:number}[]>(Prisma.sql`WITH scoped AS (${bookingCohort(q)}) SELECT b.id,b.booking_code AS "bookingCode",b.start_at AS "startAt",b.end_at AS "endAt",b.status,b.business_id AS "businessId",b.branch_id AS "branchId",b.customer_id AS "customerId",
      business.name AS "businessName",branch.name AS "branchName",customer.full_name AS "customerName",
      (SELECT count(*)::int FROM booking_services i WHERE i.booking_id=b.id AND ${categoryMatch(q)}) AS "itemCount",
      (SELECT coalesce(jsonb_agg(lines.label ORDER BY lines.label),'[]'::jsonb) FROM
        (SELECT DISTINCT i.service_name_snapshot AS label FROM booking_services i WHERE i.booking_id=b.id AND ${categoryMatch(q)}) lines) AS "serviceNames",
      (SELECT coalesce(jsonb_agg(lines.label ORDER BY lines.label),'[]'::jsonb) FROM
        (SELECT DISTINCT i.category_name_snapshot AS label FROM booking_services i WHERE i.booking_id=b.id AND ${categoryMatch(q)}) lines) AS "categoryNames"
      FROM scoped b JOIN businesses business ON business.id=b.business_id JOIN branches branch ON branch.id=b.branch_id
        JOIN customer_profiles profile ON profile.id=b.customer_id JOIN users customer ON customer.id=profile.user_id
      ORDER BY b.start_at DESC,b.id ASC OFFSET ${(q.page-1)*q.limit} LIMIT ${q.limit}`);
    return {items,total:total[0].total,page:q.page,limit:q.limit,filters:q,definitions:REPORT_DEFINITIONS};
  });}
  catalog(actor:Actor,q:AdminCatalogQuery){return this.read(actor,async tx=>{
    const counts=await tx.$queryRaw<{total:number;businessCount:number}[]>(Prisma.sql`WITH catalog AS (${catalogCohort(q)}) SELECT count(DISTINCT category_name)::int total,count(DISTINCT business_id)::int AS "businessCount" FROM catalog`);
    const items=await tx.$queryRaw<{categoryName:string;categoryCount:number;businessCount:number;branchCount:number;serviceCount:number}[]>(Prisma.sql`WITH catalog AS (${catalogCohort(q)}) SELECT category_name AS "categoryName",count(DISTINCT category_id)::int AS "categoryCount",count(DISTINCT business_id)::int AS "businessCount",count(DISTINCT branch_id)::int AS "branchCount",count(DISTINCT service_id)::int AS "serviceCount" FROM catalog GROUP BY category_name ORDER BY "businessCount" DESC,category_name ASC OFFSET ${(q.page-1)*q.limit} LIMIT ${q.limit}`);
    return {items,...counts[0],page:q.page,limit:q.limit,filters:q,definitions:REPORT_DEFINITIONS};
  });}
  catalogBusinesses(actor:Actor,q:AdminCatalogQuery){return this.read(actor,async tx=>{
    const total=await tx.$queryRaw<{total:number}[]>(Prisma.sql`WITH catalog AS (${catalogCohort(q)}) SELECT count(DISTINCT business_id)::int total FROM catalog`);
    const items=await tx.$queryRaw<{id:string;name:string;branchCount:number;serviceCount:number}[]>(Prisma.sql`WITH catalog AS (${catalogCohort(q)}) SELECT business_id id,business_name name,business_status status,count(DISTINCT branch_id)::int AS "branchCount",count(DISTINCT service_id)::int AS "serviceCount" FROM catalog GROUP BY business_id,business_name,business_status ORDER BY business_name ASC,business_id ASC OFFSET ${(q.page-1)*q.limit} LIMIT ${q.limit}`);
    return {items,total:total[0].total,page:q.page,limit:q.limit,filters:q,definitions:REPORT_DEFINITIONS};
  });}
}
