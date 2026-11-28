import type { CustomerContext, CustomerScope, CustomerSession, CustomerUser, NativeTokens, SessionIdentity } from '../types/auth';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const CUSTOMER_CAPABILITIES = Object.freeze(['account.self', 'customer.booking', 'customer.review', 'customer.saved', 'customer.profile', 'notification.self'] as const);
export class CustomerSessionError extends Error {
  constructor() { super('Phiên khách hàng không hợp lệ hoặc đã hết quyền. Vui lòng đăng nhập lại.'); this.name = 'CustomerSessionError'; }
}
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new CustomerSessionError();
  return value as Record<string, unknown>;
}
function id(value: unknown): string { if (typeof value !== 'string' || !UUID.test(value)) throw new CustomerSessionError(); return value; }
function text(value: unknown): string { if (typeof value !== 'string' || !value.trim()) throw new CustomerSessionError(); return value; }
function customerUser(value: unknown): CustomerUser {
  const user = record(value);
  return Object.freeze({ id: id(user.id), email: text(user.email), fullName: text(user.fullName) });
}

export function customerContext(value: unknown, now = Date.now(), expected?: SessionIdentity): CustomerContext {
  const input = record(value), sessionId = id(input.sessionId), user = customerUser(input.user);
  if (!Number.isFinite(now) || input.workspace !== 'CUSTOMER' || input.onboardingRequired != null && input.onboardingRequired !== false || !Array.isArray(input.scopes) || !input.scopes.length) throw new CustomerSessionError();
  if (expected && (expected.sessionId !== sessionId || expected.userId !== user.id)) throw new CustomerSessionError();
  const scopes = input.scopes.map((value): CustomerScope => {
    const scope = record(value), expiry = scope.expiresAt;
    if (scope.role !== 'CUSTOMER' || scope.businessId != null || scope.branchId != null || expiry != null && (typeof expiry !== 'string' || !(Date.parse(expiry) > now))) throw new CustomerSessionError();
    return Object.freeze({ role: 'CUSTOMER', businessId: null, branchId: null, expiresAt: expiry == null ? null : expiry as string });
  });
  return Object.freeze({ user, sessionId, workspace: 'CUSTOMER', onboardingRequired: false, scopes: Object.freeze(scopes) });
}
export function nativeTokens(value: unknown, expectedSessionId?: string): NativeTokens {
  const input = record(value), sessionId = id(input.sessionId);
  if (expectedSessionId !== undefined && expectedSessionId !== sessionId || typeof input.expiresIn !== 'number' || !Number.isSafeInteger(input.expiresIn) || input.expiresIn <= 0) throw new CustomerSessionError();
  return Object.freeze({ accessToken: text(input.accessToken), refreshToken: text(input.refreshToken), expiresIn: input.expiresIn, sessionId });
}
export function customerSession(value: unknown, now = Date.now()): CustomerSession {
  return Object.freeze({ ...nativeTokens(value), ...customerContext(value, now) });
}
// Refresh itself has no user/scopes. Re-read context with the new access token.
export function renewedCustomerSession(tokens: unknown, context: unknown, previous: CustomerSession, now = Date.now()): CustomerSession {
  const identity = { userId: previous.user.id, sessionId: previous.sessionId };
  return Object.freeze({ ...nativeTokens(tokens, identity.sessionId), ...customerContext(context, now, identity) });
}
export function customerCan(context: CustomerContext | null, capability: string, subjectUserId?: string, now = Date.now()): boolean {
  if (!CUSTOMER_CAPABILITIES.some(value => value === capability)) return false;
  try { const current = customerContext(context, now); return subjectUserId === undefined || subjectUserId === current.user.id; }
  catch { return false; }
}
