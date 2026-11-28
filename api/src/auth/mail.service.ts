import { Injectable } from '@nestjs/common';
import nodemailer from 'nodemailer';

@Injectable()
export class MailService {
  async sendRegistrationCode(email:string, code:string, existing:boolean):Promise<void> {
    this.assertConfigured();
    const port=Number(process.env.SMTP_PORT??587);
    const transport=nodemailer.createTransport({host:process.env.SMTP_HOST!,port,secure:port===465,requireTLS:port!==465&&(process.env.SMTP_HOST==='smtp.gmail.com'||process.env.NODE_ENV==='production'),auth:process.env.SMTP_USER&&process.env.SMTP_PASSWORD?{user:process.env.SMTP_USER,pass:process.env.SMTP_PASSWORD}:undefined,connectionTimeout:10000,greetingTimeout:10000,socketTimeout:15000,logger:false,debug:false});
    try {
      const text=existing?'Email này đã có tài khoản GlowMe. Hãy đăng nhập hoặc dùng chức năng quên mật khẩu để xác minh email và khôi phục quyền truy cập. Nếu không yêu cầu, hãy bỏ qua email này.':`Mã xác minh đăng ký GlowMe của bạn: ${code}\nMã có hiệu lực 10 phút và chỉ dùng một lần. Chỉ nhập mã nếu chính bạn vừa đăng ký. Không chia sẻ mã. Nếu không yêu cầu, hãy bỏ qua email này.`;
      const result=await transport.sendMail({from:process.env.SMTP_FROM,to:email,subject:'GlowMe — Xác minh đăng ký tài khoản',text});
      if(!result.accepted.length)throw new Error('Email not accepted');
    } catch {throw new Error('Registration verification email could not be delivered');}
    finally {transport.close();}
  }
  assertConfigured() {
    const {SMTP_HOST:host,SMTP_FROM:from,SMTP_USER:user,SMTP_PASSWORD:password}=process.env;
    const port=Number(process.env.SMTP_PORT??587);
    if(!host||!from||/REPLACE_WITH/i.test(host+from)||!Number.isInteger(port)||port<1||port>65535||(host==='smtp.gmail.com'&&(!user||!password)))throw new Error('SMTP is not configured');
  }

  async sendPasswordCode(email:string,code:string):Promise<void> {
    this.assertConfigured();
    const host=process.env.SMTP_HOST!,port=Number(process.env.SMTP_PORT??587);
    const transport=nodemailer.createTransport({host,port,secure:port===465,requireTLS:port!==465&&(host==='smtp.gmail.com'||process.env.NODE_ENV==='production'),auth:process.env.SMTP_USER&&process.env.SMTP_PASSWORD?{user:process.env.SMTP_USER,pass:process.env.SMTP_PASSWORD}:undefined,connectionTimeout:10000,greetingTimeout:10000,socketTimeout:15000,logger:false,debug:false});
    try {
      const result=await transport.sendMail({from:process.env.SMTP_FROM,to:email,subject:'GlowMe — Mã xác nhận đặt lại mật khẩu',text:`Mã xác nhận đặt lại mật khẩu GlowMe của bạn là: ${code}\n\nMã có hiệu lực trong 10 phút và chỉ dùng một lần. Không chia sẻ mã này với bất kỳ ai.\nNếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua email này.`});
      if(!result.accepted.length)throw new Error('Email not accepted');
    } catch {throw new Error('Recovery code email could not be delivered');}
    finally {transport.close();}
  }

  async sendPasswordReset(email: string, token: string): Promise<void> {
    const host = process.env.SMTP_HOST, from = process.env.SMTP_FROM;
    const port = Number(process.env.SMTP_PORT ?? 587);
    const rawUrl = process.env.PASSWORD_RESET_URL;
    if (!host || !from || !rawUrl || !Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Password recovery email is not configured');
    let resetUrl: URL;
    try { resetUrl = new URL(rawUrl); } catch { throw new Error('Invalid password recovery URL'); }
    if (!['https:','http:'].includes(resetUrl.protocol) || (process.env.NODE_ENV === 'production' && resetUrl.protocol !== 'https:')) throw new Error('Invalid password recovery URL');
    resetUrl.searchParams.set('token', token);
    const auth = process.env.SMTP_USER && process.env.SMTP_PASSWORD ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } : undefined;
    const transport = nodemailer.createTransport({ host, port, secure: port === 465, requireTLS: process.env.NODE_ENV === 'production' && port !== 465, auth, connectionTimeout: 5000, socketTimeout: 5000, greetingTimeout: 5000, logger: false, debug: false });
    try {
      const sent = await transport.sendMail({ from, to: email, subject: 'GlowMe — Đặt lại mật khẩu', text: 'Yêu cầu đặt lại mật khẩu GlowMe. Liên kết có hiệu lực trong 15 phút:\n' + resetUrl.href + '\nNếu không yêu cầu, bạn có thể bỏ qua email này.' });
      if (!sent.accepted.length) throw new Error('Password recovery email was not accepted');
    } catch { throw new Error('Password recovery email could not be delivered'); }
    finally { transport.close(); }
  }
}
