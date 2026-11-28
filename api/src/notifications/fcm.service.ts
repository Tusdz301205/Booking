import { Injectable } from '@nestjs/common';
import { GoogleAuth } from 'google-auth-library';
import { pushMessage } from './push-policy.js';

export class FcmFailure extends Error {
  constructor(readonly code: string, readonly retryable: boolean, readonly invalidToken = false, readonly retryAfterMs = 0) { super(code); }
}
export function fcmFailure(status: number, body: unknown, retryAfter?: string | null) {
  const error = body && typeof body === 'object' ? (body as { error?: { details?: { errorCode?: string }[] } }).error : undefined;
  const code = error?.details?.find(detail => typeof detail.errorCode === 'string')?.errorCode;
  const after = retryAfter ? (/^\d+$/.test(retryAfter) ? Number(retryAfter) * 1000 : Date.parse(retryAfter) - Date.now()) : 0;
  // INVALID_ARGUMENT may mean a bad payload, not a revoked device token.
  return new FcmFailure(code === 'UNREGISTERED' ? 'UNREGISTERED' : `FCM_${status}`, status === 429 || status >= 500,
    code === 'UNREGISTERED', Number.isFinite(after) ? Math.max(0, Math.min(86400000, after)) : 0);
}
@Injectable()
export class FcmService {
  private readonly auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/firebase.messaging'] });
  async send(input: Parameters<typeof pushMessage>[0] & { validUntil?: Date }) {
    const startedAt = Date.now();
    const project = process.env.FCM_PROJECT_ID;
    if (!project || !/^[a-z][a-z0-9-]{4,61}[a-z0-9]$/.test(project)) throw new FcmFailure('FCM_NOT_CONFIGURED', false);
    let accessToken: string | null | undefined;
    try { accessToken = await this.auth.getAccessToken(); } catch { throw new FcmFailure('FCM_CREDENTIALS', true); }
    if (!accessToken) throw new FcmFailure('FCM_CREDENTIALS', true);
    if (input.validUntil && +input.validUntil <= Date.now()) throw new FcmFailure('PUSH_DEADLINE', true);
    let response: Response;
    try { response = await fetch(`https://fcm.googleapis.com/v1/projects/${project}/messages:send`, {
      method: 'POST', signal: AbortSignal.timeout(10000),
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify(pushMessage({ ...input, ttlSeconds: Math.max(0, input.ttlSeconds - Math.ceil((Date.now() - startedAt) / 1000)) })),
    }); } catch { throw new FcmFailure('FCM_NETWORK', true); }
    if (!response.ok) {
      const body: unknown = await response.json().catch(() => null);
      throw fcmFailure(response.status, body, response.headers.get('retry-after'));
    }
  }
}
