import { authApi } from '../api/auth';
import type { CustomerCredentialReceipt } from '../api/auth';
import { assertApiSessionCurrent, captureApiSession, clearApiSession, getApiSession, isApiSessionCurrent, replaceApiSession, setApiRefreshHandler, subscribeApiSession } from '../api/client';
import type { SessionLease } from '../api/client';
import type { CustomerRegistration, CustomerSession, NativeTokens } from '../types/auth';
import { customerCan, CustomerSessionError } from '../utils/customerSession';
import { clearAuthCredentials, loadAuthCredentials, saveAuthCredentials } from '../utils/authStorage';
import { ApiError, SessionChangedError } from '../utils/requestError';

type Phase = 'RESTORING' | 'GUEST' | 'BUSY' | 'AUTHENTICATED' | 'RECOVERY';
export type CustomerAuthSnapshot = Readonly<{ phase: Phase; session: CustomerSession | null; error: string | null; canRetry: boolean; registeredEmail: string | null }>;
type Pending = { receipt: CustomerCredentialReceipt; saved: boolean };
let snapshot: CustomerAuthSnapshot = Object.freeze({ phase: 'RESTORING', session: null, error: null, canRetry: false, registeredEmail: null });
let pending: Pending | null = null, initialized = false, initialFlight: Promise<void> | null = null, working = false, operation = 0, internal = false;
let retryRestore = false, retryDelete = false;
const listeners = new Set<() => void>();
function update(patch: Partial<CustomerAuthSnapshot>): void { snapshot = Object.freeze({ ...snapshot, ...patch }); for (const listener of listeners) listener(); }
function current(owner: number, lease: SessionLease): void { if (owner !== operation) throw new SessionChangedError(); assertApiSessionCurrent(lease); }
function mutate<T>(work: () => T): T { internal = true; try { return work(); } finally { internal = false; } }
function begin(phase: Phase = 'BUSY'): number {
  if (working) throw new ApiError('Một yêu cầu đăng nhập đang được xử lý. Vui lòng chờ.', 409);
  working = true; const owner = ++operation; update({ phase, error: null, canRetry: false }); return owner;
}
function finish(owner: number): void { if (owner === operation) working = false; }
function asReceipt(session: CustomerSession, lease: SessionLease): CustomerCredentialReceipt {
  return Object.freeze({ tokens: session, identity: Object.freeze({ userId: session.user.id, sessionId: session.sessionId }), lease });
}
function publish(session: CustomerSession, owner: number, lease: SessionLease): void {
  current(owner, lease); mutate(() => replaceApiSession(session, lease)); pending = null; retryRestore = false;
  update({ phase: 'AUTHENTICATED', session: getApiSession(), error: null, canRetry: false });
}
async function erase(owner: number, message: string | null): Promise<void> {
  if (owner !== operation) throw new SessionChangedError();
  pending = null; retryRestore = false; mutate(() => clearApiSession()); const lease = captureApiSession();
  update({ phase: 'GUEST', session: null, error: message, canRetry: false });
  try { await clearAuthCredentials(lease); current(owner, lease); retryDelete = false; }
  catch (error) {
    current(owner, lease); retryDelete = true;
    update({ phase: 'RECOVERY', session: null, error: error instanceof Error ? error.message : 'Chưa xóa được phiên đã lưu.', canRetry: true }); throw error;
  }
}
async function rotate(owner: number): Promise<void> {
  if (!pending) throw new CustomerSessionError(); const source = pending.receipt;
  try {
    const next = await authApi.refresh(source); current(owner, source.lease); pending = { receipt: next, saved: false };
  } catch (error) {
    current(owner, source.lease);
    await erase(owner, 'Chưa xác minh được kết quả làm mới phiên. Vui lòng đăng nhập lại.');
    throw error;
  }
}
async function resolvePending(owner: number, allowRotation: boolean): Promise<CustomerSession> {
  if (!pending) throw new CustomerSessionError(); let active = pending;
  current(owner, active.receipt.lease);
  if (!active.saved) { await saveAuthCredentials(active.receipt, active.receipt.lease); current(owner, active.receipt.lease); active.saved = true; }
  try { return await authApi.loadContext(active.receipt); }
  catch (error) {
    current(owner, active.receipt.lease);
    if (!(error instanceof ApiError) || error.status !== 401 || !allowRotation) throw error;
    await rotate(owner); active = pending!;
    await saveAuthCredentials(active.receipt, active.receipt.lease); current(owner, active.receipt.lease); active.saved = true;
    return authApi.loadContext(active.receipt);
  }
}
async function failure(error: unknown, owner: number, source: 'login' | 'session' = 'session'): Promise<void> {
  if (owner !== operation || error instanceof SessionChangedError) throw error;
  if (error instanceof CustomerSessionError || error instanceof ApiError && [401, 403].includes(error.status)) {
    // A rejected credential request has not created a session yet. Preserve
    // the distinction from a revoked/invalid context without echoing server data.
    const message = source === 'login' && error instanceof ApiError
      ? error.status === 401
        ? 'Email hoặc mật khẩu chưa đúng. Vui lòng kiểm tra lại.'
        : 'Không thể đăng nhập vào ứng dụng khách hàng bằng tài khoản này.'
      : 'Phiên khách hàng không còn hợp lệ. Vui lòng đăng nhập lại.';
    await erase(owner, message);
  } else update({ phase: pending || retryRestore || retryDelete ? 'RECOVERY' : 'GUEST', session: null, error: error instanceof Error ? error.message : 'Chưa thể xác thực. Vui lòng thử lại.', canRetry: Boolean(pending || retryRestore || retryDelete) });
  throw error;
}
function install(): void {
  if (initialized) return; initialized = true;
  subscribeApiSession(() => {
    if (internal) return;
    const session = getApiSession();
    if (session) { ++operation; working = false; pending = null; retryRestore = false; update({ phase: 'AUTHENTICATED', session, error: null, canRetry: false }); }
    else {
      ++operation; working = false; pending = null; retryRestore = false; const lease = captureApiSession();
      update({ phase: 'GUEST', session: null, error: null, canRetry: false });
      void clearAuthCredentials(lease).catch(error => { if (isApiSessionCurrent(lease)) { retryDelete = true; update({ phase: 'RECOVERY', error: error.message, canRetry: true }); } });
    }
  });
  setApiRefreshHandler(async (session, lease) => {
    const recovering = pending && isApiSessionCurrent(pending.receipt.lease) && pending.receipt.identity.userId === session.user.id && pending.receipt.identity.sessionId === session.sessionId;
    const owner = begin(); update({ session: null });
    if (!recovering) pending = { receipt: asReceipt(session, lease), saved: true };
    try { if (!recovering) await rotate(owner); const next = await resolvePending(owner, Boolean(recovering)); current(owner, lease); return next; }
    catch (error) { await failure(error, owner); throw error; }
    finally { finish(owner); }
  });
}
async function restore(): Promise<void> {
  install(); const owner = begin('RESTORING'), lease = captureApiSession(); retryRestore = true;
  try {
    if (retryDelete) { await clearAuthCredentials(lease); current(owner, lease); retryDelete = false; }
    const stored = await loadAuthCredentials(lease); current(owner, lease);
    if (!stored) { retryRestore = false; update({ phase: 'GUEST', session: null, error: null, canRetry: false }); return; }
    pending = { receipt: Object.freeze({ tokens: stored.tokens, identity: stored.identity, lease }), saved: true };
    const session = await resolvePending(owner, true); publish(session, owner, lease);
  } catch (error) { await failure(error, owner); }
  finally { finish(owner); }
}
export const customerAuth = {
  getSnapshot: (): CustomerAuthSnapshot => snapshot,
  subscribe(listener: () => void): () => void { listeners.add(listener); return () => { listeners.delete(listener); }; },
  initialize(): Promise<void> { install(); if (!initialFlight) initialFlight = restore(); return initialFlight; },
  clearError(): void { if (snapshot.error !== null) update({ error: null }); },
  tryProjectName(fullName: string, lease: SessionLease): boolean {
    // Credential rotation persists tokens before verifying context. A profile
    // projection must never publish a competing session during that interval.
    // Refuse, rather than queue, a receipt obtained before rotation/recovery.
    const session = getApiSession(), name = fullName.trim();
    const length = Array.from(name).length - (name.match(/[^\uFE0F\uFE0E][\uFE0F\uFE0E]/gu)?.length ?? 0);
    if (working || snapshot.phase !== 'AUTHENTICATED' || !isApiSessionCurrent(lease)
      || !session || !customerCan(session, 'account.self', lease.userId ?? undefined)
      || snapshot.session !== session || length < 2 || length > 120) return false;
    if (session.user.fullName === name) return true;
    mutate(() => replaceApiSession({ ...session, user: { ...session.user, fullName: name } }, lease));
    update({ session: getApiSession() }); return true;
  },
  updateName(fullName: string, lease: SessionLease): void {
    assertApiSessionCurrent(lease);
    if (working || snapshot.phase !== 'AUTHENTICATED') throw new ApiError('Phiên khách hàng đang được kiểm tra. Vui lòng thử lại.', 409);
    const name = fullName.trim(), session = getApiSession();
    if (!session || name.length < 2 || name.length > 120) throw new ApiError('Họ và tên phải có từ 2 đến 120 ký tự.', 400);
    mutate(() => replaceApiSession({ ...session, user: { ...session.user, fullName: name } }, lease));
    update({ session: getApiSession() });
  },
  async login(email: string, password: string): Promise<void> {
    install(); const owner = begin(); pending = null; retryRestore = false; mutate(() => clearApiSession()); const lease = captureApiSession(); update({ session: null });
    try {
      retryDelete = true; await clearAuthCredentials(lease); current(owner, lease); retryDelete = false;
      const receipt = await authApi.login(email, password, lease); current(owner, lease); pending = { receipt, saved: false };
      const session = await resolvePending(owner, false); publish(session, owner, lease);
    } catch (error) { await failure(error, owner, pending ? 'session' : 'login'); }
    finally { finish(owner); }
  },
  async register(fullName: string, email: string, password: string): Promise<CustomerRegistration> {
    install(); const owner = begin(); pending = null; retryRestore = false; mutate(() => clearApiSession()); const lease = captureApiSession(); update({ session: null });
    try {
      retryDelete = true; await clearAuthCredentials(lease); current(owner, lease); retryDelete = false;
      const ack = await authApi.register(fullName, email, password, lease); current(owner, lease);
      update({ phase: 'GUEST', registeredEmail: null, error: null }); return ack;
    } catch (error) { await failure(error, owner); throw error; }
    finally { finish(owner); }
  },
  async retry(): Promise<void> {
    install();
    if (!pending) return restore();
    const owner = begin(), lease = pending.receipt.lease;
    try { const session = await resolvePending(owner, true); publish(session, owner, lease); }
    catch (error) { await failure(error, owner); }
    finally { finish(owner); }
  },
  async logout(): Promise<void> {
    install(); const target: NativeTokens | null = pending?.receipt.tokens ?? getApiSession(); ++operation; working = false; const owner = operation;
    pending = null; retryRestore = false; mutate(() => clearApiSession()); const lease = captureApiSession();
    update({ phase: 'GUEST', session: null, registeredEmail: null, error: null, canRetry: false });
    const deleted = clearAuthCredentials(lease), revoked = target ? authApi.logout(target, lease).then(() => true, () => false) : Promise.resolve(true);
    try {
      await deleted; current(owner, lease); retryDelete = false;
      const confirmed = await revoked; current(owner, lease);
      if (!confirmed) update({ error: 'Đã đăng xuất trên thiết bị. Chưa xác nhận được thu hồi phiên từ máy chủ.' });
    } catch (error) {
      if (owner !== operation) return;
      retryDelete = true; update({ phase: 'RECOVERY', session: null, error: error instanceof Error ? error.message : 'Chưa xóa được phiên đã lưu.', canRetry: true }); throw error;
    }
  },
};
