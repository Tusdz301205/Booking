import { apiRequest, assertApiSessionCurrent, captureApiSession, getApiSession } from './client';
import type { SessionLease } from './client';
import type { ProfilePatch } from '../types/profile';
import { ownProfile, profilePatch, profileReceipt } from '../utils/profileContract';
import { customerCan } from '../utils/customerSession';
import { ApiError } from '../utils/requestError';

type Options = Readonly<{ signal?: AbortSignal }>;
async function request(method: 'GET' | 'PATCH', lease: SessionLease, options: Options, input?: ProfilePatch) {
  const owner = Object.freeze({ generation: lease.generation, userId: lease.userId, sessionId: lease.sessionId }), signal = options.signal;
  const current = () => { assertApiSessionCurrent(owner);
    if (!owner.userId || !customerCan(getApiSession(), 'account.self', owner.userId)) throw new ApiError('Vui lòng đăng nhập bằng tài khoản khách hàng.', 403);
    if (signal?.aborted) throw new ApiError('Đã dừng yêu cầu hồ sơ.', 0);
  };
  current(); const patch = method === 'PATCH' ? profilePatch(input) : undefined; let raw: unknown;
  try { raw = await apiRequest<unknown>('/users/me/profile', { method, signal, ...(patch ? { body: JSON.stringify(patch) } : {}) }, 'account.self'); }
  catch (error) { current(); throw error; }
  current(); return patch ? profileReceipt(raw, owner.userId!, patch) : ownProfile(raw, owner.userId!);
}
export const profileApi = Object.freeze({
  get: (lease: SessionLease = captureApiSession(), options: Options = {}) => request('GET', lease, options),
  update: (input: ProfilePatch, lease: SessionLease = captureApiSession(), options: Options = {}) => request('PATCH', lease, options, input),
});
