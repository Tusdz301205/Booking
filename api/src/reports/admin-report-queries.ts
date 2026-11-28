import { BadRequestException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { AdminBookingQuery, AdminCatalogQuery, AdminGroupKind } from './dto/admin-reports.dto.js';
import { reportCategoryName, reportCategorySql } from './report-category.js';
export function bookingRange(q: AdminBookingQuery) {
  const from=new Date(q.from),to=new Date(q.to);
  if(!Number.isFinite(+from)||!Number.isFinite(+to)||+from>=+to||+to-+from>366*86400000)throw new BadRequestException('Provide a positive range up to 366 days');
  return {from,to};
}
export function categoryMatch(q: AdminCatalogQuery, historical=true) {
  const name=reportCategoryName(q.categoryName);
  return historical ? Prisma.sql`(${q.categoryId??null}::uuid IS NULL OR i.category_snapshot_id=${q.categoryId??null}::uuid) AND (${name}::text IS NULL OR ${reportCategorySql('i.category_name_snapshot')}=${name})`
    : Prisma.sql`(${q.categoryId??null}::uuid IS NULL OR c.id=${q.categoryId??null}::uuid) AND (${name}::text IS NULL OR ${reportCategorySql('c.name')}=${name})`;
}
export function bookingCohort(q: AdminBookingQuery) {
  const {from,to}=bookingRange(q);
  return Prisma.sql`SELECT b.id,b.booking_code,b.customer_id,b.branch_id,br.business_id,b.status,b.start_at,b.end_at FROM bookings b JOIN branches br ON br.id=b.branch_id
    WHERE b.start_at>=${from} AND b.start_at<${to} AND (${q.businessId??null}::uuid IS NULL OR br.business_id=${q.businessId??null}::uuid)
      AND (${q.branchId??null}::uuid IS NULL OR b.branch_id=${q.branchId??null}::uuid) AND (${q.customerId??null}::uuid IS NULL OR b.customer_id=${q.customerId??null}::uuid)
      AND (${q.status??null}::text IS NULL OR b.status::text=${q.status??null})
      AND EXISTS(SELECT 1 FROM booking_services i WHERE i.booking_id=b.id AND ${categoryMatch(q)})`;
}
export function catalogCohort(q: AdminCatalogQuery) {
  return Prisma.sql`SELECT c.id AS category_id,${reportCategorySql('c.name')} AS category_name,b.id AS business_id,b.name AS business_name,b.status::text AS business_status,br.id AS branch_id,s.id AS service_id
    FROM services s JOIN service_categories c ON c.id=s.category_id JOIN branches br ON br.id=s.branch_id JOIN businesses b ON b.id=br.business_id
    WHERE s.deleted_at IS NULL AND c.deleted_at IS NULL AND br.deleted_at IS NULL
      AND b.deleted_at IS NULL
      AND (EXISTS(SELECT 1 FROM districts d JOIN provinces p ON p.id=d.province_id WHERE d.id=br.district_id AND p.code='HCM')
        OR EXISTS(SELECT 1 FROM wards w JOIN provinces p ON p.id=w.province_id WHERE w.id=br.ward_id AND p.code='HCM'))
      AND (${q.businessId??null}::uuid IS NULL OR b.id=${q.businessId??null}::uuid) AND (${q.branchId??null}::uuid IS NULL OR br.id=${q.branchId??null}::uuid) AND ${categoryMatch(q,false)}`;
}
const groups={
  categories:{id:reportCategorySql('i.category_name_snapshot'),name:reportCategorySql('i.category_name_snapshot'),join:Prisma.empty},
  businesses:{id:Prisma.raw('b.business_id'),name:Prisma.raw('r.name'),join:Prisma.raw('JOIN businesses r ON r.id=b.business_id')},
  branches:{id:Prisma.raw('b.branch_id'),name:Prisma.raw('r.name'),join:Prisma.raw('JOIN branches r ON r.id=b.branch_id')},
  customers:{id:Prisma.raw('b.customer_id'),name:Prisma.raw('r.full_name'),join:Prisma.raw('JOIN customer_profiles cp ON cp.id=b.customer_id JOIN users r ON r.id=cp.user_id')},
};
export function groupConfig(kind: AdminGroupKind){if(!Object.hasOwn(groups,kind))throw new BadRequestException('Invalid report grouping');return groups[kind];}
export const REPORT_DEFINITIONS={
  timezone:'Asia/Ho_Chi_Minh',cohort:'Planned Booking.startAt in [from,to); persisted states including cancelled/deleted history; optional filters intersect',
  bookingCount:'Each distinct Booking once; category group sums may exceed cohort total for multi-category bookings',
  itemCount:'Matching purchased BookingService units; category filters restrict units and include each matching booking once',
  category:'Purchased category snapshot grouped by explicit report aliases (Nail/Làm móng => Làm móng); unknown labels remain exact; categoryId still matches immutable categorySnapshotId',
  catalog:'Current nondeleted services and categories in nondeleted HCMC businesses/branches, including pending/suspended/rejected and nonbookable services; same explicit report aliases as historical groups',
  labels:'Business/branch/customer names are current retained labels; category booking labels are immutable purchased snapshots',
  platform:'Global current nondeleted user/business/branch totals, independent of booking range and filters',
  trend:'Occupied HCMC calendar buckets; missing buckets zero; no automatic lifecycle changes',
};
