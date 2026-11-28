import { PrismaService } from '../prisma/prisma.service.js';
import { ResourceScope, Role, ROLE_PERMISSIONS } from './permissions.js';

export interface Actor {
  userId: string; sessionId: string; customerId: string|null; ownerId: string|null;
  grants: { role: Role; businessId: string|null; branchId: string|null }[];
}
export interface Tenant { businessId?: string; branchId?: string; customerId?: string }

export function allowed(actor: Actor, permission: string, tenant?: Tenant): boolean {
  if (permission==='account.self' || permission==='notification.self') return !tenant;
  if (permission==='owner.onboard') return Boolean(actor.ownerId) && !tenant;
  return actor.grants.some(g=>{
    if (!ROLE_PERMISSIONS[g.role]?.includes(permission)) return false;
    if (g.role==='PLATFORM_ADMIN') return !tenant && permission.startsWith('admin.') || !tenant && permission==='reports.admin';
    if (g.role==='CUSTOMER') return Boolean(actor.customerId) && (!tenant || tenant.customerId===actor.customerId);
    if (!tenant?.businessId || tenant.businessId!==g.businessId) return false;
    if (g.role==='RECEPTIONIST') return Boolean(tenant.branchId) && tenant.branchId===g.branchId;
    return g.role==='BUSINESS_OWNER';
  });
}

export async function resolveTenant(prisma: PrismaService, scope: ResourceScope, id?: string): Promise<Tenant|null> {
  if (!id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;
  const db=prisma.client;
  if(scope.kind==='BUSINESS'){const b=await db.business.findFirst({where:{id,deletedAt:null},select:{id:true}});return b?{businessId:b.id}:null;}
  if(scope.kind==='CUSTOMER'){const c=await db.customerProfile.findUnique({where:{id},select:{id:true}});return c?{customerId:c.id}:null;}
  let branchId:string|undefined,customerId:string|undefined;
  if(scope.kind==='BRANCH')branchId=id;
  else if(scope.kind==='BOOKING'){const b=await db.booking.findUnique({where:{id},select:{branchId:true,customerId:true}});branchId=b?.branchId;customerId=b?.customerId;}
  else if(scope.kind==='SERVICE')branchId=(await db.service.findUnique({where:{id},select:{branchId:true}}))?.branchId;
  else if(scope.kind==='STAFF')branchId=(await db.staffProfile.findUnique({where:{id},select:{branchId:true}}))?.branchId;
  else if(scope.kind==='COMBO')branchId=(await db.combo.findUnique({where:{id},select:{branchId:true}}))?.branchId;
  if(!branchId)return null;
  // Customers retain access to their historical booking snapshots after a salon
  // soft-delete. Operational grants are filtered separately by live tenant state.
  const branch=await db.branch.findFirst({where:scope.kind==='BOOKING'?{id:branchId}:{id:branchId,deletedAt:null,business:{deletedAt:null}},select:{id:true,businessId:true}});
  return branch?{businessId:branch.businessId,branchId:branch.id,...(customerId?{customerId}: {})}:null;
}
