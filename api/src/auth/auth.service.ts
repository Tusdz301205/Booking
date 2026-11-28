import { BadRequestException, ConflictException, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { isUUID } from 'class-validator';
import type { Prisma } from '../generated/prisma/client.js';
import { randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import { LoginDto } from './dto/auth.dto.js';
import { TokenService } from './token.service.js';
import { Actor } from '../common/tenant-scope.js';
import type { SessionContextQuery } from './dto/auth.dto.js';
import { canStartOwnerOnboarding } from './owner-onboarding.js';
import { consumeSecurityBudget } from './security-budget.js';

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString('hex');
  const key = await new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64*1024*1024 }, (error, result) => error ? reject(error) : resolve(result));
  });
  return `scrypt$32768$8$1$${salt}$${key.toString('hex')}`;
}

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService, private readonly tokens: TokenService) {}

  private async sessionAccess(tx: Prisma.TransactionClient, userId: string, now: Date) {
    const grants=await tx.userRole.findMany({where:{userId,OR:[{expiresAt:null},{expiresAt:{gt:now}}]},include:{role:true,business:{select:{deletedAt:true,owner:{select:{userId:true,deletedAt:true}}}},branch:{select:{businessId:true,deletedAt:true}}},orderBy:{id:'asc'}});
    const owner=await tx.businessOwnerProfile.findFirst({where:{userId,deletedAt:null},select:{id:true}});
    const customer=await tx.customerProfile.findFirst({where:{userId,deletedAt:null},select:{id:true}});
    const live=grants.filter(g=>{
      if(g.role.code==='CUSTOMER')return Boolean(customer)&&g.businessId===null&&g.branchId===null;
      if(g.role.code==='PLATFORM_ADMIN')return g.businessId===null&&g.branchId===null;
      if(!g.business||g.business.deletedAt)return false;
      if(g.role.code==='BUSINESS_OWNER')return Boolean(owner)&&g.branchId===null&&g.business.owner.userId===userId&&!g.business.owner.deletedAt;
      return g.role.code==='RECEPTIONIST'&&Boolean(g.branch)&&!g.branch!.deletedAt&&g.branch!.businessId===g.businessId;
    });
    return { owner, live };
  }

  context(actor:Actor, requested?:SessionContextQuery['workspace']) {
    return this.prisma.client.$transaction(async tx=>{
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');const now=new Date();
      const session=await tx.userSession.findFirst({where:{id:actor.sessionId,userId:actor.userId,revokedAt:null,expiresAt:{gt:now},user:{isActive:true,deletedAt:null}},select:{id:true,user:{select:{id:true,email:true,fullName:true}}}});
      if(!session)throw new UnauthorizedException('Invalid session');
      // An interactive transaction owns one PostgreSQL connection. Keep its
      // queries sequential so pg never receives a second query while the
      // previous one is still executing.
      const {owner,live}=await this.sessionAccess(tx,actor.userId,now);
      const workspace=requested??(live.some(g=>g.role.code==='CUSTOMER')?'CUSTOMER':live.some(g=>g.role.code==='PLATFORM_ADMIN')?'PLATFORM':'SALON');
      const scopes=live.filter(g=>workspace==='CUSTOMER'?g.role.code==='CUSTOMER':workspace==='PLATFORM'?g.role.code==='PLATFORM_ADMIN':['BUSINESS_OWNER','RECEPTIONIST'].includes(g.role.code));
      const onboardingRequired=workspace==='SALON'&&!scopes.length&&Boolean(owner)&&await canStartOwnerOnboarding(tx,actor.userId,owner!.id);
      if(!scopes.length&&!onboardingRequired)throw new ForbiddenException('Workspace access denied');
      return {user:session.user,sessionId:session.id,workspace,onboardingRequired,scopes:scopes.map(g=>({role:g.role.code,businessId:g.businessId,branchId:g.branchId,expiresAt:g.expiresAt}))};
    },{isolationLevel:'RepeatableRead',timeout:10000});
  }

  async logout(token?: string, binding?: { sessionId: string; accessToken?: string; cookieToken?: string }) {
    if(binding&&!isUUID(binding.sessionId))throw new BadRequestException('Invalid logout session');
    const parsed = token ? this.tokens.parseRefresh(token) : null, targetId=binding?.sessionId??parsed?.sessionId;
    if (!targetId) throw new UnauthorizedException('Invalid refresh token');
    const candidate = await this.prisma.client.userSession.findUnique({ where: { id: targetId }, select: { userId: true } });
    if (!candidate) throw new UnauthorizedException('Invalid refresh token');
    let bearerProof=false;
    if(binding?.accessToken){try{const claims=this.tokens.verifyAccess(binding.accessToken);bearerProof=claims.sid===targetId&&claims.sub===candidate.userId;}catch{/* A matching signed refresh credential may still revoke an expired access session. */}}
    if(!bearerProof&&parsed?.sessionId!==targetId)throw new UnauthorizedException('Invalid logout credential');
    await this.prisma.client.$transaction(async tx => {
      // Match password/profile/Admin mutations: User first, then Session. The
      // audit actor FK takes a User lock too, so Session-first can deadlock.
      await tx.$queryRaw`SELECT id FROM users WHERE id=${candidate.userId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM user_sessions WHERE id=${targetId}::uuid FOR UPDATE`;
      const session = await tx.userSession.findUnique({ where: { id: targetId } });
      if (!session || session.userId !== candidate.userId || !bearerProof && (!parsed || parsed.version > session.rotationVersion)) throw new UnauthorizedException('Invalid refresh token');
      if (!session.revokedAt) {
        await tx.userSession.update({ where: { id: session.id }, data: { revokedAt: new Date() } });
        await tx.auditLog.create({ data: { actorId: session.userId, action: 'AUTH_LOGOUT', entityType: 'UserSession', entityId: session.id } });
      }
    });
    const incomingCookie=binding?(binding.cookieToken?this.tokens.parseRefresh(binding.cookieToken):null):parsed;
    return { success: true, clearCookie: incomingCookie?.sessionId===targetId };
  }

  async verifyPassword(password: string, encoded?: string): Promise<boolean> {
    const parts = encoded?.split('$') ?? [];
    const valid = parts.length === 6 && parts.slice(0,4).join('$') === 'scrypt$32768$8$1' && /^[a-f0-9]{32}$/.test(parts[4]) && /^[a-f0-9]{128}$/.test(parts[5]);
    const salt = valid ? parts[4] : '0'.repeat(32);
    const derived = await new Promise<Buffer>((resolve, reject) => {
      scrypt(password, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64*1024*1024 }, (error, result) => error ? reject(error) : resolve(result));
    });
    return timingSafeEqual(derived, Buffer.from(valid ? parts[5] : '0'.repeat(128), 'hex')) && valid;
  }

  async login(dto: LoginDto) {
    await consumeSecurityBudget(this.prisma.client, 'login', dto.email.trim().toLowerCase(), 10, 900);
    const candidate = await this.prisma.client.user.findUnique({ where: { email: dto.email } });
    if (!await this.verifyPassword(dto.password, candidate?.passwordHash) || !candidate) throw new UnauthorizedException('Invalid credentials');
    return this.prisma.client.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM users WHERE id=${candidate.id}::uuid FOR UPDATE`;
      const user = await tx.user.findUnique({ where: { id: candidate.id } });
      if (!user?.isActive || !user.isEmailVerified || user.deletedAt || user.passwordHash !== candidate.passwordHash) throw new UnauthorizedException('Invalid credentials');
      return this.createSession(tx, user, dto);
    });
  }

  private async createSession(tx: Prisma.TransactionClient, user: {id:string;email:string;fullName:string}, dto: Pick<LoginDto, 'workspace'|'businessId'|'branchId'>) {
      const {live:grants,owner:ownerProfile}=await this.sessionAccess(tx,user.id,new Date());
      const workspace = dto.workspace ?? (grants.some(g => g.role.code === 'CUSTOMER') ? 'CUSTOMER' : grants.some(g => g.role.code === 'PLATFORM_ADMIN') ? 'PLATFORM' : 'SALON');
      const allowed = workspace === 'CUSTOMER' ? ['CUSTOMER'] : workspace === 'PLATFORM' ? ['PLATFORM_ADMIN'] : ['BUSINESS_OWNER','RECEPTIONIST'];
      const scopes = grants.filter(g => allowed.includes(g.role.code) && (!dto.businessId || g.businessId === dto.businessId) && (!dto.branchId || g.branchId === dto.branchId || (g.role.code === 'BUSINESS_OWNER' && g.businessId !== null)));
      const onboardingRequired = workspace==='SALON' && !scopes.length && Boolean(ownerProfile) && !dto.businessId && !dto.branchId && await canStartOwnerOnboarding(tx,user.id,ownerProfile!.id);
      if (!scopes.length && !onboardingRequired) throw new ForbiddenException('Workspace access denied');
      if (dto.branchId) {
        const branch = await tx.branch.findUnique({ where: { id: dto.branchId } });
        if (!branch || !scopes.some(g => g.businessId === branch.businessId && (g.branchId === null || g.branchId === branch.id))) throw new ForbiddenException('Workspace access denied');
      }
      const sessionId = randomUUID(), refresh = this.tokens.newRefresh(sessionId, 0);
      const accessToken = this.tokens.signAccess(user.id, sessionId);
      await tx.userSession.create({ data: { id: sessionId, userId: user.id, refreshTokenHash: refresh.hash, expiresAt: refresh.expiresAt } });
      return { accessToken, refreshToken: refresh.token, expiresIn: 900, sessionId, workspace, onboardingRequired,
        user: { id: user.id, email: user.email, fullName: user.fullName },
        scopes: scopes.map(g => ({ role: g.role.code, businessId: g.businessId, branchId: g.branchId })) };
  }

  async loginWithGoogle(identity: {sub:string;email:string;name:string;authoritative:boolean}, accountType: 'CUSTOMER'|'BUSINESS_OWNER' = 'CUSTOMER') {
    for(let attempt=0;attempt<3;attempt++) {
      try {
        return await this.prisma.client.$transaction(async tx=>{
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'google:'+identity.sub},0))`;
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'google-email:'+identity.email},0))`;
          const linked=await tx.user.findUnique({where:{googleSubject:identity.sub}});
          let user=linked??await tx.user.findUnique({where:{email:identity.email}});
          if(user) {
            await tx.$queryRaw`SELECT id FROM users WHERE id=${user.id}::uuid FOR UPDATE`;
            user=await tx.user.findUniqueOrThrow({where:{id:user.id}});
            if(!user.isActive||user.deletedAt)throw new UnauthorizedException('Tài khoản không thể đăng nhập.');
            if(user.googleSubject!==identity.sub) {
              // A verified Google email does not prove who created an existing
              // local password. Never merge an unverified account's credentials.
              if(user.googleSubject||!user.isEmailVerified||!identity.authoritative||user.email!==identity.email)throw new ConflictException('Email đã có tài khoản. Vui lòng đăng nhập bằng mật khẩu hoặc khôi phục mật khẩu.');
              user=await tx.user.update({where:{id:user.id},data:{googleSubject:identity.sub,isEmailVerified:true}});
            }
          } else {
            user=await tx.user.create({data:{email:identity.email,googleSubject:identity.sub,isEmailVerified:true,fullName:identity.name,passwordHash:await hashPassword(randomBytes(48).toString('base64url'))}});
            if(accountType==='BUSINESS_OWNER')await tx.businessOwnerProfile.create({data:{userId:user.id}});
            else {
              await tx.role.createMany({data:[{code:'CUSTOMER',name:'Customer'}],skipDuplicates:true});
              const role=await tx.role.findUniqueOrThrow({where:{code:'CUSTOMER'}});
              await tx.customerProfile.create({data:{userId:user.id}});
              await tx.userRole.create({data:{userId:user.id,roleId:role.id}});
            }
          }
          return this.createSession(tx,user,{});
        },{timeout:10000});
      } catch(error) {
        const code=error&&typeof error==='object'&&'code' in error?error.code:undefined;
        if((code==='P2002'||code==='P2034')&&attempt<2)continue;
        if(code==='P2002'||code==='P2034')throw new ConflictException('Vui lòng thử đăng nhập Google lại.');
        throw error;
      }
    }
    throw new ConflictException('Vui lòng thử đăng nhập Google lại.');
  }

  async refresh(token: string) {
    const parsed = this.tokens.parseRefresh(token);
    if (!parsed) throw new UnauthorizedException('Invalid refresh token');
    const candidate = await this.prisma.client.userSession.findUnique({ where: { id: parsed.sessionId }, select: { userId: true } });
    if (!candidate) throw new UnauthorizedException('Invalid refresh token');
    const result = await this.prisma.client.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM users WHERE id=${candidate.userId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM user_sessions WHERE id=${parsed.sessionId}::uuid FOR UPDATE`;
      const session = await tx.userSession.findUnique({ where: { id: parsed.sessionId }, include: { user: true } });
      if (!session || session.userId !== candidate.userId || session.revokedAt || session.expiresAt <= new Date()) return null;
      if (parsed.version !== session.rotationVersion || this.tokens.refreshHash(token) !== session.refreshTokenHash) {
        if (parsed.version <= session.rotationVersion) {
          await tx.userSession.update({ where: { id: session.id }, data: { revokedAt: new Date() } });
          await tx.auditLog.create({ data: { actorId: session.userId, action: 'AUTH_REFRESH_REUSE', entityType: 'UserSession', entityId: session.id } });
        }
        return null;
      }
      if (!session.user.isActive || !session.user.isEmailVerified || session.user.deletedAt) return null;
      const {live,owner}=await this.sessionAccess(tx,session.userId,new Date());
      if (!live.length && (!owner || !await canStartOwnerOnboarding(tx,session.userId,owner.id))) return null;
      const refresh = this.tokens.newRefresh(session.id, session.rotationVersion + 1);
      const accessToken = this.tokens.signAccess(session.userId, session.id);
      await tx.userSession.update({ where: { id: session.id }, data: { rotationVersion: { increment: 1 }, refreshTokenHash: refresh.hash } });
      return { accessToken, refreshToken: refresh.token, expiresIn: 900, sessionId: session.id };
    });
    if (!result) throw new UnauthorizedException('Invalid refresh token');
    return result;
  }

}
