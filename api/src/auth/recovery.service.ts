import { BadRequestException, HttpException, Injectable, Logger, OnModuleDestroy, ServiceUnavailableException } from '@nestjs/common';
import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import { hashPassword } from './auth.service.js';
import { MailService } from './mail.service.js';

@Injectable()
export class RecoveryService implements OnModuleDestroy {
  private readonly logger=new Logger(RecoveryService.name);
  private readonly pending=new Set<Promise<void>>();
  constructor(private readonly prisma:PrismaService,private readonly mail:MailService) {prisma.beforeDisconnect(()=>this.onModuleDestroy());}
  private hash(value:string) {
    const secret=process.env.JWT_REFRESH_SECRET;
    if(!secret||Buffer.byteLength(secret)<32)throw new Error('Recovery secret is not configured');
    return createHmac('sha256',secret).update('recovery:v1:'+value).digest('hex');
  }
  async request(email:string) {
    try {this.mail.assertConfigured();}catch {throw new ServiceUnavailableException('Email khôi phục chưa được cấu hình. Vui lòng thử lại sau.');}
    const emailHash=this.hash('email:'+email),id=randomUUID(),code=String(randomInt(0,1000000)).padStart(6,'0');
    const challenge=await this.prisma.client.$transaction(async tx=>{
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${emailHash},0))`;
      const now=new Date();
      const recent=await tx.passwordResetCode.findFirst({where:{emailHash,createdAt:{gt:new Date(now.getTime()-60000)}},orderBy:{createdAt:'desc'}});
      if(recent)return {id:recent.id,userId:null};
      const count=await tx.passwordResetCode.count({where:{emailHash,createdAt:{gt:new Date(now.getTime()-3600000)}}});
      if(count>=5)throw new HttpException('Bạn đã yêu cầu quá nhiều mã. Vui lòng thử lại sau.',429);
      const user=await tx.user.findUnique({where:{email}});
      if(user)await tx.$queryRaw`SELECT id FROM users WHERE id=${user.id}::uuid FOR UPDATE`;
      const current=user?await tx.user.findUnique({where:{id:user.id}}):null;
      await tx.passwordResetCode.updateMany({where:{emailHash,consumedAt:null},data:{consumedAt:now}});
      return tx.passwordResetCode.create({data:{id,emailHash,userId:current?.isActive&&!current.deletedAt?current.id:null,codeHash:this.hash(id+':'+code),expiresAt:new Date(now.getTime()+600000)},select:{id:true,userId:true}});
    });
    if(challenge.userId) {
      const job=this.mail.sendPasswordCode(email,code).catch(async()=>{
        this.logger.error('Recovery email delivery failed. Check SMTP configuration.');
        try {await this.prisma.client.passwordResetCode.updateMany({where:{id:challenge.id,consumedAt:null},data:{consumedAt:new Date()}});}catch {this.logger.error('Could not invalidate undelivered recovery code.');}
      });
      this.pending.add(job);void job.finally(()=>this.pending.delete(job));
    }
    return {accepted:true,requestId:challenge.id,expiresIn:600,resendAfter:60};
  }
  async reset(id:string,code:string,newPassword:string) {
    return this.redeem(id,code,newPassword);
  }
  async verify(id:string,code:string) {
    return this.redeem(id,code);
  }
  private async redeem(id:string,code:string,newPassword?:string) {
    const candidate=await this.prisma.client.passwordResetCode.findUnique({where:{id},select:{userId:true}});
    if(!candidate)throw new BadRequestException('Mã không hợp lệ hoặc đã hết hạn. Vui lòng yêu cầu mã mới.');
    const success=await this.prisma.client.$transaction(async tx=>{
      if(candidate.userId)await tx.$queryRaw`SELECT id FROM users WHERE id=${candidate.userId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM password_reset_codes WHERE id=${id}::uuid FOR UPDATE`;
      const challenge=await tx.passwordResetCode.findUnique({where:{id},include:{user:true}});
      const now=new Date();
      if(!challenge||challenge.consumedAt||challenge.expiresAt<=now||challenge.attempts>=5)return false;
      const valid=timingSafeEqual(Buffer.from(challenge.codeHash,'hex'),Buffer.from(this.hash(id+':'+code),'hex'))&&Boolean(challenge.user?.isActive&&!challenge.user.deletedAt);
      await tx.passwordResetCode.update({where:{id},data:{attempts:{increment:1},...(!valid&&challenge.attempts===4?{consumedAt:now}:{})}});
      // Return failures so the attempt counter commits instead of rolling back.
      if(!valid||!challenge.userId)return false;
      if(newPassword===undefined) {
        // Exchange the one-use email code for a high-entropy reset credential.
        // Verification alone never changes the password or revokes sessions.
        const token=randomBytes(32).toString('hex');
        await tx.passwordResetCode.updateMany({where:{userId:challenge.userId,consumedAt:null},data:{consumedAt:now}});
        await tx.accountToken.updateMany({where:{userId:challenge.userId,type:'RESET_PASSWORD',consumedAt:null},data:{consumedAt:now}});
        await tx.accountToken.create({data:{userId:challenge.userId,type:'RESET_PASSWORD',tokenHash:createHash('sha256').update(token).digest('hex'),expiresAt:challenge.expiresAt}});
        return {token,expiresIn:Math.max(1,Math.floor((challenge.expiresAt.getTime()-now.getTime())/1000))};
      }
      const passwordHash=await hashPassword(newPassword);
      await tx.user.update({where:{id:challenge.userId},data:{passwordHash,isEmailVerified:true}});
      await tx.passwordResetCode.updateMany({where:{userId:challenge.userId,consumedAt:null},data:{consumedAt:now}});
      await tx.accountToken.updateMany({where:{userId:challenge.userId,type:'RESET_PASSWORD',consumedAt:null},data:{consumedAt:now}});
      await tx.userSession.updateMany({where:{userId:challenge.userId,revokedAt:null},data:{revokedAt:now}});
      await tx.auditLog.create({data:{actorId:challenge.userId,action:'AUTH_PASSWORD_RESET',entityType:'User',entityId:challenge.userId}});
      return {success:true};
    },{timeout:10000});
    if(!success)throw new BadRequestException('Mã không hợp lệ hoặc đã hết hạn. Vui lòng yêu cầu mã mới.');
    return success;
  }
  async onModuleDestroy() {await Promise.all(this.pending);}
}
