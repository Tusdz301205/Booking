import { CanActivate, ExecutionContext, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '../../prisma/prisma.service.js';
import { TokenService } from '../../auth/token.service.js';
import { PERMISSION_ROUTE, PUBLIC_ROUTE, ResourceScope } from '../permissions.js';
import { Actor, allowed, resolveTenant } from '../tenant-scope.js';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly prisma: PrismaService, private readonly tokens: TokenService) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets=[context.getHandler(),context.getClass()];
    if(this.reflector.getAllAndOverride<boolean>(PUBLIC_ROUTE,targets))return true;
    const request=context.switchToHttp().getRequest<{headers:{authorization?:string};params:Record<string,string>;actor?:Actor}>();
    const bearer=request.headers.authorization?.match(/^Bearer ([^\s]+)$/);
    let claims:{sub:string;sid:string};
    try{if(!bearer)throw Error();claims=this.tokens.verifyAccess(bearer[1]);if(![claims.sub,claims.sid].every(id=>/^[0-9a-f-]{36}$/i.test(id)))throw Error();}
    catch{throw new UnauthorizedException('Invalid session');}
    const session=await this.prisma.client.userSession.findUnique({where:{id:claims.sid},include:{user:true}});
    if(!session || session.userId!==claims.sub || session.revokedAt || session.expiresAt<=new Date() || !session.user.isActive || !session.user.isEmailVerified || session.user.deletedAt)throw new UnauthorizedException('Invalid session');
    const requirement=this.reflector.getAllAndOverride<{permission:string;scope?:ResourceScope}>(PERMISSION_ROUTE,targets);
    if(!requirement)throw new ForbiddenException('Permission not declared');
    const [grants,customer,owner]=await Promise.all([
      this.prisma.client.userRole.findMany({where:{userId:claims.sub,OR:[{expiresAt:null},{expiresAt:{gt:new Date()}}]},include:{role:true,business:true,branch:true}}),
      this.prisma.client.customerProfile.findUnique({where:{userId:claims.sub},select:{id:true}}),
      this.prisma.client.businessOwnerProfile.findUnique({where:{userId:claims.sub},select:{id:true}}),
    ]);
    const actor:Actor={userId:claims.sub,sessionId:claims.sid,customerId:customer?.id??null,ownerId:owner?.id??null,
      grants:grants.filter(g=>!g.business?.deletedAt&&!g.branch?.deletedAt).map(g=>({role:g.role.code,businessId:g.businessId,branchId:g.branchId}))};
    const tenant=requirement.scope?await resolveTenant(this.prisma,requirement.scope,request.params[requirement.scope.param]):undefined;
    if(requirement.scope && !tenant)throw new NotFoundException('Resource not found');
    if(!allowed(actor,requirement.permission,tenant??undefined))throw new ForbiddenException('Permission denied');
    request.actor=actor;
    return true;
  }
}
