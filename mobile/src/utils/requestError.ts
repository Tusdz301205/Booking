export class ApiError extends Error {
  constructor(message: string, public readonly status: number, public readonly payload?: unknown, public readonly retryAfterMs?: number) {
    super(message); this.name = 'ApiError';
  }
}
export class SessionChangedError extends ApiError {
  constructor() { super('Phiên đăng nhập đã thay đổi.', 401); this.name = 'SessionChangedError'; }
}
export function retryAfter(value: string | null, now = Date.now()): number | undefined {
  if (!value?.trim()) return undefined;
  const delay = /^\d+$/.test(value.trim()) ? Number(value) * 1000 : /^[A-Za-z]{3}, .+ GMT$/.test(value.trim()) ? Date.parse(value) - now : NaN;
  return Number.isFinite(delay) ? Math.max(0, delay) : undefined;
}
export function responseError(status: number, payload: unknown, retryAfterMs?: number): ApiError {
  const message = payload && typeof payload === 'object' && 'message' in payload ? (payload as { message: unknown }).message : null;
  const readable = typeof message === 'string' ? message : Array.isArray(message) && message.every(value => typeof value === 'string') ? message.join('\n') : '';
  return new ApiError(status >= 500 ? 'Chưa thể xử lý yêu cầu. Vui lòng thử lại sau.' : readable.trim() || `Yêu cầu chưa được xử lý (mã ${status}). Vui lòng thử lại.`, status, status >= 500 ? undefined : payload, retryAfterMs);
}
