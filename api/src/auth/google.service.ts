import { Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { OAuth2Client } from 'google-auth-library';
import { isEmail } from 'class-validator';

@Injectable()
export class GoogleService {
  private readonly client=new OAuth2Client();
  clientId() {
    const value=process.env.GOOGLE_CLIENT_ID?.trim();
    return value&&/^[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(value)?value:null;
  }
  async verify(credential:string,nonce:string|undefined) {
    const clientId=this.clientId();
    if(!clientId)throw new ServiceUnavailableException('Đăng nhập Google chưa được cấu hình.');
    if(!nonce||!/^[a-f0-9]{64}$/.test(nonce))throw new UnauthorizedException('Phiên Google đã hết hạn. Tải lại trang và thử lại.');
    try {
      const ticket=await this.client.verifyIdToken({idToken:credential,audience:clientId});
      const payload=ticket.getPayload();
      const claims=payload as (typeof payload&{nonce?:string});
      if(!claims||claims.nonce!==nonce||!claims.sub||claims.sub.length>255||claims.email_verified!==true||!claims.email||!isEmail(claims.email)||claims.email.length>254)throw new Error('Invalid Google identity');
      const email=claims.email.toLowerCase();
      return {sub:claims.sub,email,name:(claims.name?.trim()||email.split('@')[0]).slice(0,120),authoritative:email.endsWith('@gmail.com')||Boolean(claims.hd)};
    } catch {throw new UnauthorizedException('Không xác minh được tài khoản Google. Vui lòng thử lại.');}
  }
}
