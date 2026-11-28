import { Body, Controller, Get, Header, Headers, HttpCode, Module, Post, Query, Req, Res, UnauthorizedException, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { Public, RequirePermission } from '../common/permissions.js';
import { AuthService } from './auth.service.js';
import { ChangePasswordDto, ForgotPasswordDto, LoginDto, RefreshDto, RegisterCustomerDto, ResetPasswordDto, SessionContextQuery } from './dto/auth.dto.js';
import { Actor } from '../common/tenant-scope.js';
import { TokenService } from './token.service.js';
import { MailService } from './mail.service.js';
import { PasswordService } from './password.service.js';
import { GoogleService } from './google.service.js';
import { RecoveryService } from './recovery.service.js';
import { GoogleSignInDto, ResetPasswordCodeDto, VerifyRecoveryCodeDto } from './dto/auth.dto.js';
import { randomBytes } from 'node:crypto';
import { BrowserCookieGuard } from './browser-cookie.guard.js';
import { RegistrationService } from './registration.service.js';
import { VerifyRegistrationDto } from './dto/auth.dto.js';

@Controller('auth')
@UseGuards(ThrottlerGuard)
export class AuthController {
  constructor(private readonly auth: AuthService, private readonly passwords: PasswordService, private readonly google:GoogleService, private readonly recovery:RecoveryService, private readonly registration:RegistrationService) {}

  @Get('google/config') @Public() @Header('Cache-Control','no-store')
  @Throttle({default:{limit:60,ttl:60000}})
  googleConfig(@Req() request:{secure?:boolean;headers:{cookie?:string}},@Res({passthrough:true}) response:{cookie:(name:string,value:string,options:object)=>void}) {
    const clientId=this.google.clientId();
    if(!clientId)return {enabled:false};
    const prior=request.headers.cookie?.split(';').map(value=>value.trim()).find(value=>value.startsWith('bb_google_nonce='))?.slice('bb_google_nonce='.length);
    const nonce=prior&&/^[a-f0-9]{64}$/.test(prior)?prior:randomBytes(32).toString('hex');
    response.cookie('bb_google_nonce',nonce,{httpOnly:true,secure:process.env.NODE_ENV==='production'||Boolean(request.secure),sameSite:'strict',path:'/api/v1/auth',maxAge:600000});
    return {enabled:true,clientId,nonce};
  }

  @Post('google') @UseGuards(BrowserCookieGuard) @Public() @HttpCode(200) @Header('Cache-Control','no-store')
  @Throttle({default:{limit:10,ttl:60000}})
  async googleLogin(@Body() dto:GoogleSignInDto,@Req() request:{secure?:boolean;headers:{cookie?:string}},@Res({passthrough:true}) response:{cookie:(name:string,value:string,options:object)=>void}) {
    const nonce=request.headers.cookie?.split(';').map(value=>value.trim()).find(value=>value.startsWith('bb_google_nonce='))?.slice('bb_google_nonce='.length);
    const identity=await this.google.verify(dto.credential,nonce);
    const result=await this.auth.loginWithGoogle(identity,dto.accountType);
    response.cookie('bb_google_nonce','',{httpOnly:true,secure:process.env.NODE_ENV==='production'||Boolean(request.secure),sameSite:'strict',path:'/api/v1/auth',maxAge:0});
    response.cookie('bb_refresh',result.refreshToken,{httpOnly:true,secure:process.env.NODE_ENV==='production'||Boolean(request.secure),sameSite:'lax',path:'/api/v1/auth',maxAge:30*86400000});
    const {refreshToken:_refresh,...safe}=result;return safe;
  }

  @Post('forgot-password/code') @Public() @HttpCode(202) @Header('Cache-Control','no-store')
  @Throttle({default:{limit:5,ttl:60000}})
  forgotCode(@Body() dto:ForgotPasswordDto) {return this.recovery.request(dto.email);}

  @Post('forgot-password/code/verify') @Public() @HttpCode(200) @Header('Cache-Control','no-store')
  @Throttle({default:{limit:10,ttl:60000}})
  verifyRecoveryCode(@Body() dto:VerifyRecoveryCodeDto) {return this.recovery.verify(dto.requestId,dto.code);}

  @Post('reset-password/code') @Public() @HttpCode(200) @Header('Cache-Control','no-store')
  @Throttle({default:{limit:10,ttl:60000}})
  resetCode(@Body() dto:ResetPasswordCodeDto) {return this.recovery.reset(dto.requestId,dto.code,dto.newPassword);}

  @Get('context') @RequirePermission('account.self')
  @Throttle({default:{limit:60,ttl:60000}})
  @Header('Cache-Control','private, no-store')
  context(@Req() request:{actor:Actor},@Query() query:SessionContextQuery){return this.auth.context(request.actor,query.workspace);}

  @Post('change-password')
  @RequirePermission('account.self')
  @HttpCode(200)
  change(@Body() dto: ChangePasswordDto, @Headers('authorization') authorization?: string) {
    const match = authorization?.match(/^Bearer ([^\s]+)$/);
    if (!match) throw new UnauthorizedException('Invalid session');
    return this.passwords.change(match[1],dto.currentPassword,dto.newPassword);
  }

  @Post('forgot-password')
  @Public()
  @Throttle({default:{limit:5,ttl:60000}})
  @HttpCode(202)
  forgot(@Body() dto: ForgotPasswordDto) { return this.passwords.requestReset(dto.email); }

  @Post('reset-password')
  @Public()
  @HttpCode(200)
  reset(@Body() dto: ResetPasswordDto) { return this.passwords.reset(dto.token, dto.newPassword); }

  private credential(dto: RefreshDto, cookie?: string): string {
    if (dto.refreshToken) return dto.refreshToken;
    const raw = cookie?.split(';').map(s => s.trim()).find(s => s.startsWith('bb_refresh='))?.slice('bb_refresh='.length);
    try { if (raw) return decodeURIComponent(raw); } catch { /* Invalid cookie uses the same public failure. */ }
    throw new UnauthorizedException('Invalid refresh token');
  }

  @Post('register')
  @Public()
  @HttpCode(202) @Header('Cache-Control','no-store')
  @Throttle({default:{limit:5,ttl:60000}})
  register(@Body() dto: RegisterCustomerDto) {
    return this.registration.request(dto);
  }

  @Post('register/verify') @Public() @HttpCode(200) @Header('Cache-Control','no-store')
  @Throttle({default:{limit:10,ttl:60000}})
  verifyRegistration(@Body() dto:VerifyRegistrationDto) { return this.registration.verify(dto.requestId,dto.code); }

  @Post('login')
  @UseGuards(BrowserCookieGuard)
  @Public()
  @HttpCode(200)
  async login(@Body() dto: LoginDto, @Req() request: { secure?: boolean }, @Res({ passthrough: true }) response: { cookie: (name: string, value: string, options: object) => void }) {
    const result = await this.auth.login(dto);
    response.cookie('bb_refresh', result.refreshToken, { httpOnly: true, secure: process.env.NODE_ENV === 'production' || Boolean(request.secure), sameSite: 'lax', path: '/api/v1/auth', maxAge: 30 * 86400000 });
    if (dto.refreshTokenTransport === 'BODY') return result;
    const { refreshToken: _refresh, ...safe } = result;
    return safe;
  }

  @Post('refresh')
  @UseGuards(BrowserCookieGuard)
  @Public()
  @Throttle({default:{limit:15,ttl:60000}})
  @HttpCode(200)
  async refresh(@Body() dto: RefreshDto, @Req() request: { secure?: boolean; headers: { cookie?: string } }, @Res({ passthrough: true }) response: { cookie: (name: string, value: string, options: object) => void }) {
    const token = this.credential(dto, request.headers.cookie);
    const result = await this.auth.refresh(token);
    response.cookie('bb_refresh', result.refreshToken, { httpOnly: true, secure: process.env.NODE_ENV === 'production' || Boolean(request.secure), sameSite: 'lax', path: '/api/v1/auth', maxAge: 30*86400000 });
    if (dto.refreshTokenTransport === 'BODY' && dto.refreshToken) return result;
    const { refreshToken: _refresh, ...safe } = result;
    return safe;
  }

  @Post('logout')
  @UseGuards(BrowserCookieGuard)
  @Public()
  @Throttle({default:{limit:15,ttl:60000}})
  @HttpCode(200)
  async logout(@Body() dto: RefreshDto, @Req() request: { secure?: boolean; headers: { cookie?: string; authorization?: string; 'x-logout-session-id'?: string } }, @Res({ passthrough: true }) response: { cookie: (name: string, value: string, options: object) => void }) {
    const expected=request.headers['x-logout-session-id'];let credential:string|undefined,cookieToken:string|undefined;
    try{credential=this.credential(dto,request.headers.cookie);}catch(error){if(expected===undefined)throw error;}
    if(expected!==undefined){try{cookieToken=this.credential({},request.headers.cookie);}catch{/* An authenticated bound revocation need not have the target's browser cookie. */}}
    const result=await this.auth.logout(credential,expected===undefined?undefined:{sessionId:expected,accessToken:request.headers.authorization?.match(/^Bearer ([^\s]+)$/)?.[1],cookieToken});
    if(result.clearCookie)response.cookie('bb_refresh','',{ httpOnly: true, secure: process.env.NODE_ENV === 'production' || Boolean(request.secure), sameSite: 'lax', path: '/api/v1/auth', maxAge: 0 });
    return {success:true};
  }
}

@Module({ imports: [ThrottlerModule.forRoot([{ttl:60000,limit:8}])], controllers: [AuthController], providers: [AuthService, TokenService, MailService, PasswordService, GoogleService, RecoveryService, BrowserCookieGuard, RegistrationService], exports: [TokenService, AuthService] })
export class AuthModule {}
