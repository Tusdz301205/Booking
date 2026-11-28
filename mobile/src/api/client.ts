import { API_BASE_URL } from '../config/api';
import type { CustomerSession } from '../types/auth';
import { customerCan, customerSession, CustomerSessionError, renewedCustomerSession } from '../utils/customerSession';
import { ApiError, SessionChangedError, responseError, retryAfter } from '../utils/requestError';
import { withRequestDeadline } from '../utils/requestDeadline';
export { ApiError, SessionChangedError } from '../utils/requestError';

export type SessionLease = Readonly<{ generation: number; userId: string | null; sessionId: string | null }>;
type RefreshHandler = (session: CustomerSession, lease: SessionLease) => Promise<CustomerSession>;
let generation = 0, session: CustomerSession | null = null, refreshHandler: RefreshHandler | null = null;
let refreshFlight: { generation: number; promise: Promise<void> } | null = null;
const listeners = new Set<() => void>();
export const getApiSession = () => session;
export const getApiSessionGeneration = () => generation;
export const captureApiSession = (): SessionLease => Object.freeze({ generation, userId: session?.user.id ?? null, sessionId: session?.sessionId ?? null });
export const isApiSessionCurrent = (lease: SessionLease): boolean => lease.generation === generation && lease.userId === (session?.user.id ?? null) && lease.sessionId === (session?.sessionId ?? null);
export function assertApiSessionCurrent(lease: SessionLease): void { if (!isApiSessionCurrent(lease)) throw new SessionChangedError(); }
export function subscribeApiSession(listener: () => void): () => void { listeners.add(listener); return () => { listeners.delete(listener); }; }
function notify(): void { for (const listener of listeners) listener(); }
export function replaceApiSession(value: unknown, expected?: SessionLease): CustomerSession {
  if (expected) assertApiSessionCurrent(expected);
  const next = customerSession(value); generation += 1; refreshFlight = null; session = next; notify(); return next;
}
export function clearApiSession(expected?: SessionLease): boolean {
  if (expected && !isApiSessionCurrent(expected)) return false;
  generation += 1; refreshFlight = null; session = null; notify(); return true;
}
export function setApiRefreshHandler(handler: RefreshHandler): () => void {
  refreshHandler = handler; return () => { if (refreshHandler === handler) refreshHandler = null; };
}
function target(path: string): string {
  try {
    // React Native's URL implementation does not normalize dot segments.
    for (const part of path.split('?')[0].split('/')) {
      const decoded = decodeURIComponent(part);
      if (decoded === '.' || decoded === '..' || /[\\/]/.test(decoded)) throw new Error();
    }
    const base = new URL(API_BASE_URL), url = new URL(API_BASE_URL + path);
    if (!/^https?:$/.test(base.protocol) || base.username || base.password || base.search || base.hash || !path.startsWith('/') || path.startsWith('//') || /[\\#\s]/.test(path) || url.origin !== base.origin || !url.pathname.startsWith(base.pathname.replace(/\/$/, '') + '/')) throw new Error();
    return url.href;
  } catch { throw new ApiError('Địa chỉ yêu cầu không hợp lệ.', 400); }
}
async function send<T>(path: string, init: RequestInit, proof?: { accessToken: string | null; lease: SessionLease; responseType?: 'json' | 'blob' }): Promise<T> {
  const current = () => { if (proof) assertApiSessionCurrent(proof.lease); };
  current(); const url = target(path), headers = new Headers(init.headers);
  headers.delete('Authorization'); headers.delete('Cookie'); headers.delete('Proxy-Authorization');
  if (proof?.accessToken) headers.set('Authorization', `Bearer ${proof.accessToken}`);
  if (init.body && !headers.has('Content-Type') && typeof init.body === 'string') headers.set('Content-Type', 'application/json');
  // Resources supplying a signal own their cancellation/deadline. Preserve
  // that exact signal; standalone calls receive a bounded default lifetime.
  const execute = async (signal?: AbortSignal | null): Promise<T> => {
    let response: Response;
    try { response = await fetch(url, { ...init, signal, credentials: 'omit', headers }); }
    catch { current(); throw new ApiError('Không kết nối được. Hãy kiểm tra mạng rồi thử lại.', 0); }
    current();
    if (response.ok && proof?.responseType === 'blob') { const blob = await response.blob(); current(); return blob as T; }
    let raw: string;
    try { raw = await response.text(); }
    catch { current(); throw new ApiError('Kết nối bị gián đoạn khi nhận phản hồi.', 0); }
    current(); let payload: unknown;
    try { payload = raw ? JSON.parse(raw) : undefined; }
    catch { if (response.ok) throw new ApiError('Chưa đọc được phản hồi. Vui lòng thử lại.', 502); }
    if (!response.ok) throw responseError(response.status, payload, retryAfter(response.headers.get('Retry-After')));
    return payload as T;
  };
  if (init.signal) return execute(init.signal);
  try { return await withRequestDeadline(execute); }
  catch (error) { current(); throw error; }
}
// Anonymous catalog reads intentionally do not acquire a private session lease.
export const publicRequest = <T>(path: string, init: RequestInit = {}): Promise<T> => send<T>(path, init);
export const credentialRequest = <T>(path: string, init: RequestInit, lease: SessionLease): Promise<T> => send<T>(path, init, { accessToken: null, lease });
// Used for login/refresh context proof before its candidate session is published.
export const sessionProofRequest = <T>(path: string, init: RequestInit, accessToken: string, lease: SessionLease): Promise<T> => send<T>(path, init, { accessToken, lease });
async function refresh(lease: SessionLease): Promise<void> {
  assertApiSessionCurrent(lease);
  if (refreshFlight?.generation === generation) return refreshFlight.promise;
  if (!session || !refreshHandler) { clearApiSession(lease); throw new ApiError('Vui lòng đăng nhập lại để tiếp tục.', 401); }
  const previous = session, handler = refreshHandler;
  const promise = (async () => {
    try {
      const next = await handler(previous, lease); assertApiSessionCurrent(lease);
      session = renewedCustomerSession(next, next, previous); notify();
    } catch (error) {
      assertApiSessionCurrent(lease);
      if (error instanceof CustomerSessionError || error instanceof ApiError && [401, 403].includes(error.status)) clearApiSession(lease);
      throw error;
    }
  })();
  const flight = { generation, promise }; refreshFlight = flight;
  try { await promise; } finally { if (refreshFlight === flight) refreshFlight = null; }
}
export async function apiRequest<T>(path: string, init: RequestInit = {}, capability = 'account.self', responseType: 'json' | 'blob' = 'json'): Promise<T> {
  const request = { ...init, headers: new Headers(init.headers) };
  const lease = captureApiSession();
  const current = () => { assertApiSessionCurrent(lease); if (request.signal?.aborted) throw new ApiError('Yêu cầu đã dừng.', 0); };
  const permitted = () => { current(); if (!session || !customerCan(session, capability)) throw new ApiError('Vui lòng đăng nhập bằng tài khoản khách hàng.', 403); };
  permitted(); const initialSession = session!, initialToken = initialSession.accessToken;
  try { const result = await send<T>(path, request, { accessToken: initialToken, lease, responseType }); current(); return result; }
  catch (error) {
    current();
    if (!(error instanceof ApiError) || error.status !== 401 || path.startsWith('/auth/') || request.body != null && typeof request.body !== 'string') throw error;
    // A refresh can sign the same JWT within one second; compare publications.
    try { if (session === initialSession) await refresh(lease); }
    catch (refreshError) { current(); throw refreshError; }
    permitted();
    const retrySession = session!;
    try { const result = await send<T>(path, request, { accessToken: retrySession.accessToken, lease, responseType }); current(); return result; }
    catch (retryError) {
      current();
      if (retryError instanceof ApiError && retryError.status === 401 && session === retrySession) clearApiSession(lease);
      throw retryError;
    }
  }
}
export function withQuery(path: string, query: Record<string, string | number | boolean | null | undefined>): string {
  const params = new URLSearchParams(); for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  return params.size ? path + '?' + params.toString() : path;
}
