import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

@Injectable()
export class TokenService {
  private jwt() {
    const secret = process.env.JWT_ACCESS_SECRET;
    if (!secret || Buffer.byteLength(secret) < 32) throw new Error('JWT_ACCESS_SECRET requires at least 32 bytes');
    return new JwtService({ secret, signOptions: { algorithm: 'HS256', issuer: 'beautybook-mvp48', audience: 'beautybook-clients', expiresIn: '15m' } });
  }

  signAccess(userId: string, sessionId: string): string {
    return this.jwt().sign({ sub: userId, sid: sessionId });
  }

  verifyAccess(token: string): { sub: string; sid: string } {
    const payload = this.jwt().verify<Record<string, unknown>>(token, { algorithms: ['HS256'], issuer: 'beautybook-mvp48', audience: 'beautybook-clients' });
    if (typeof payload.sub !== 'string' || typeof payload.sid !== 'string') throw new Error('Invalid access claims');
    return { sub: payload.sub, sid: payload.sid };
  }

  refreshHash(token: string): string { return createHash('sha256').update(token).digest('hex'); }

  private refreshMac(value: string): string {
    const secret = process.env.JWT_REFRESH_SECRET;
    if (!secret || Buffer.byteLength(secret) < 32) throw new Error('JWT_REFRESH_SECRET requires at least 32 bytes');
    return createHmac('sha256', secret).update('beautybook-refresh|' + value).digest('base64url');
  }

  parseRefresh(token: string): { sessionId: string; version: number } | null {
    const parts = token.split('.');
    if (parts.length !== 4 || !/^[a-f0-9-]{36}$/i.test(parts[0]) || !/^\d{1,9}$/.test(parts[1]) || !/^[A-Za-z0-9_-]{64}$/.test(parts[2]) || !/^[A-Za-z0-9_-]{43}$/.test(parts[3])) return null;
    const expected = this.refreshMac(parts.slice(0,3).join('.'));
    if (!timingSafeEqual(Buffer.from(expected), Buffer.from(parts[3]))) return null;
    return { sessionId: parts[0], version: Number(parts[1]) };
  }

  newRefresh(sessionId: string, version: number): { token: string; hash: string; expiresAt: Date } {
    const value = sessionId + '.' + version + '.' + randomBytes(48).toString('base64url');
    const token = value + '.' + this.refreshMac(value);
    return { token, hash: this.refreshHash(token), expiresAt: new Date(Date.now() + 30 * 86400000) };
  }
}
