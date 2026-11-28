import { SetMetadata } from '@nestjs/common';

export const PUBLIC_ROUTE = 'beautybook.public';
export const Public = () => SetMetadata(PUBLIC_ROUTE, true);

export const PERMISSION_ROUTE = 'beautybook.permission';
export type ResourceScope = { kind: 'BRANCH'|'BUSINESS'|'CUSTOMER'|'BOOKING'|'SERVICE'|'STAFF'|'COMBO'; param: string };
export type Role = 'CUSTOMER'|'BUSINESS_OWNER'|'RECEPTIONIST'|'PLATFORM_ADMIN';
export const ROLE_PERMISSIONS: Readonly<Record<Role,readonly string[]>> = Object.freeze({
  CUSTOMER: Object.freeze(['account.self','customer.booking','customer.review','customer.saved','customer.profile','notification.self']),
  BUSINESS_OWNER: Object.freeze(['account.self','owner.onboard','business.manage','branch.read','branch.manage','catalog.manage','staff.manage','booking.read','booking.confirm','booking.reject','booking.checkin','booking.cancel','booking.noShow','booking.complete','change.review','promotion.manage','media.manage','media.publish','media.readPrivate','reports.owner','notification.self']),
  RECEPTIONIST: Object.freeze(['account.self','branch.read','booking.read','booking.confirm','booking.reject','booking.checkin','booking.noShow','change.review','notification.self']),
  PLATFORM_ADMIN: Object.freeze(['account.self','admin.accounts','admin.approve','admin.notifications','reports.admin','notification.self']),
});
export const RequirePermission = (permission: string, scope?: ResourceScope) => SetMetadata(PERMISSION_ROUTE,{permission,scope});
