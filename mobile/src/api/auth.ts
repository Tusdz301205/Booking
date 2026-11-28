import type { CustomerRegistration, CustomerSession, NativeTokens, SessionIdentity } from '../types/auth';
import { customerContext, customerSession, CustomerSessionError, nativeTokens } from '../utils/customerSession';
import { apiRequest, assertApiSessionCurrent, captureApiSession, clearApiSession, credentialRequest, sessionProofRequest } from './client';
import type { SessionLease } from './client';
import { ApiError } from '../utils/requestError';

// A credential receipt is not permission to mount private Customer screens.
// Persist its rotated tokens before loading context, then publish only the verified session.
export type CustomerCredentialReceipt = Readonly<{ tokens: NativeTokens; identity: SessionIdentity; lease: SessionLease }>;
export type RecoveryCodeReceipt = Readonly<{ accepted: true; requestId: string; expiresIn: number; resendAfter: number }>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const post = (body: object): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });
function emailAddress(value: string): string {
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError('Vui lòng nhập email hợp lệ.', 400);
  return email;
}
function password(value: string, minimum: number): string {
  if (value.length < minimum || value.length > 128) throw new ApiError(`Mật khẩu phải có từ ${minimum} đến 128 ký tự.`, 400);
  return value;
}
function receipt(tokens: unknown, identity: SessionIdentity, lease: SessionLease): CustomerCredentialReceipt {
  assertApiSessionCurrent(lease);
  const projected = nativeTokens(tokens, identity.sessionId);
  if (!UUID.test(identity.userId)) throw new CustomerSessionError();
  return Object.freeze({ tokens: projected, identity: Object.freeze({ userId: identity.userId, sessionId: projected.sessionId }), lease: Object.freeze({ ...lease }) });
}
function success(value: unknown): Readonly<{ success: true }> {
  if (!value || typeof value !== 'object' || !('success' in value) || value.success !== true) throw new ApiError('Chưa xác minh được kết quả. Vui lòng kiểm tra lại.', 502);
  return Object.freeze({ success: true });
}

export const authApi = {
  async login(email: string, suppliedPassword: string, lease: SessionLease = captureApiSession()): Promise<CustomerCredentialReceipt> {
    const result = await credentialRequest<unknown>('/auth/login', post({ email: emailAddress(email), password: password(suppliedPassword, 1), workspace: 'CUSTOMER', refreshTokenTransport: 'BODY' }), lease);
    const candidate = customerSession(result);
    return receipt(candidate, { userId: candidate.user.id, sessionId: candidate.sessionId }, lease);
  },
  async register(fullName: string, email: string, suppliedPassword: string, lease: SessionLease = captureApiSession()): Promise<CustomerRegistration> {
    const name = fullName.trim(), normalizedEmail = emailAddress(email);
    if (name.length < 2 || name.length > 120) throw new ApiError('Họ và tên phải có từ 2 đến 120 ký tự.', 400);
    const raw = await credentialRequest<unknown>('/auth/register', post({ fullName: name, email: normalizedEmail, password: password(suppliedPassword, 10), accountType: 'CUSTOMER' }), lease);
    const result = raw as Partial<CustomerRegistration> | null;
    if (!result || result.accepted !== true || typeof result.requestId !== 'string' || !UUID.test(result.requestId) || !Number.isInteger(result.expiresIn) || result.expiresIn! < 1 || result.expiresIn! > 3600 || !Number.isInteger(result.resendAfter) || result.resendAfter! < 0 || result.resendAfter! > result.expiresIn!) throw new ApiError('Invalid registration receipt', 502);
    return Object.freeze({accepted:true,requestId:result.requestId,expiresIn:result.expiresIn!,resendAfter:result.resendAfter!});
  },
  async verifyRegistration(requestId: string, code: string, lease: SessionLease = captureApiSession()): Promise<Readonly<{ success: true }>> {
    if (!UUID.test(requestId) || !/^\d{6}$/.test(code)) throw new ApiError('Enter the 6 digit email verification code', 400);
    return success(await credentialRequest<unknown>('/auth/register/verify', post({requestId,code}), lease));
  },
  async refresh(previous: CustomerCredentialReceipt): Promise<CustomerCredentialReceipt> {
    const lease = previous.lease, current = receipt(previous.tokens, previous.identity, lease);
    const tokens = await credentialRequest<unknown>('/auth/refresh', post({ refreshToken: current.tokens.refreshToken, refreshTokenTransport: 'BODY' }), lease);
    return receipt(tokens, current.identity, lease);
  },
  async loadContext(credentials: CustomerCredentialReceipt): Promise<CustomerSession> {
    const lease = credentials.lease, current = receipt(credentials.tokens, credentials.identity, lease);
    const raw = await sessionProofRequest<unknown>('/auth/context?workspace=CUSTOMER', { method: 'GET' }, current.tokens.accessToken, lease);
    return Object.freeze({ ...current.tokens, ...customerContext(raw, Date.now(), current.identity) });
  },
  async logout(target: NativeTokens, lease: SessionLease = captureApiSession()): Promise<Readonly<{ success: true }>> {
    const captured = nativeTokens(target);
    return success(await sessionProofRequest<unknown>('/auth/logout', { ...post({ refreshToken: captured.refreshToken, refreshTokenTransport: 'BODY' }), headers: { 'X-Logout-Session-Id': captured.sessionId } }, captured.accessToken, lease));
  },
  async forgotPassword(email: string, lease: SessionLease = captureApiSession()): Promise<Readonly<{ accepted: true }>> {
    const raw = await credentialRequest<unknown>('/auth/forgot-password', post({ email: emailAddress(email) }), lease);
    if (!raw || typeof raw !== 'object' || !('accepted' in raw) || raw.accepted !== true) throw new ApiError('Chưa xác minh được yêu cầu đặt lại mật khẩu.', 502);
    return Object.freeze({ accepted: true });
  },
  async resetPassword(token: string, newPassword: string, lease: SessionLease = captureApiSession()): Promise<Readonly<{ success: true }>> {
    if (!/^[a-f0-9]{64}$/.test(token)) throw new ApiError('Liên kết đặt lại mật khẩu không hợp lệ.', 400);
    return success(await credentialRequest<unknown>('/auth/reset-password', post({ token, newPassword: password(newPassword, 10) }), lease));
  },
  async requestRecoveryCode(email: string, lease: SessionLease = captureApiSession()): Promise<RecoveryCodeReceipt> {
    const raw = await credentialRequest<unknown>('/auth/forgot-password/code', post({ email: emailAddress(email) }), lease);
    const result = raw as Partial<RecoveryCodeReceipt> | null;
    if (!result || result.accepted !== true || typeof result.requestId !== 'string' || !UUID.test(result.requestId) || !Number.isInteger(result.expiresIn) || result.expiresIn! < 1 || result.expiresIn! > 3600 || !Number.isInteger(result.resendAfter) || result.resendAfter! < 0 || result.resendAfter! > result.expiresIn!) throw new ApiError('Chưa xác minh được yêu cầu gửi mã. Vui lòng thử lại.', 502);
    return Object.freeze({ accepted: true, requestId: result.requestId, expiresIn: result.expiresIn!, resendAfter: result.resendAfter! });
  },
  async resetWithCode(requestId: string, code: string, newPassword: string, lease: SessionLease = captureApiSession()): Promise<Readonly<{ success: true }>> {
    if (!UUID.test(requestId) || !/^\d{6}$/.test(code)) throw new ApiError('Vui lòng nhập mã xác nhận gồm 6 chữ số.', 400);
    return success(await credentialRequest<unknown>('/auth/reset-password/code', post({ requestId, code, newPassword: password(newPassword, 10) }), lease));
  },
  async changePassword(currentPassword: string, newPassword: string, lease: SessionLease = captureApiSession(), options: Readonly<{ signal?: AbortSignal }> = {}): Promise<Readonly<{ success: true }>> {
    const owner = Object.freeze({ ...lease }), signal = options.signal;
    const current = () => { assertApiSessionCurrent(owner); if (signal?.aborted) throw new ApiError('Đã dừng yêu cầu đổi mật khẩu.', 0); };
    current();
    if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') throw new ApiError('Mật khẩu chưa hợp lệ.', 400);
    let raw: unknown;
    try { raw = await apiRequest<unknown>('/auth/change-password', { ...post({ currentPassword: password(currentPassword, 1), newPassword: password(newPassword, 10) }), signal }); }
    catch (error) { current(); throw error; }
    current(); const result = success(raw); current();
    // The actual server revokes all sessions only after a successful change.
    clearApiSession(owner);
    return result;
  },
};
