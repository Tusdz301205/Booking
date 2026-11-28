import { ApiError } from './requestError';

export const REQUEST_TIMEOUT_MS = 15000;

/** Bound headers and body consumption, including transports that ignore abort. */
export function withRequestDeadline<T>(work: (signal: AbortSignal) => Promise<T>, parent?: AbortSignal | null, timeoutMs = REQUEST_TIMEOUT_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const controller = new AbortController();
    let settled = false, timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (error: { reason: unknown } | null, value?: T) => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      parent?.removeEventListener('abort', cancel);
      if (error) reject(error.reason); else resolve(value as T);
    };
    const cancel = () => {
      controller.abort();
      finish({ reason: new ApiError('Yêu cầu đã dừng.', 0) });
    };
    if (parent?.aborted) { cancel(); return; }
    parent?.addEventListener('abort', cancel, { once: true });
    timer = setTimeout(() => {
      controller.abort();
      finish({ reason: new ApiError('Yêu cầu quá thời gian chờ. Hãy kiểm tra lại kết quả rồi thử lại.', 408) });
    }, timeoutMs);
    try { work(controller.signal).then(value => finish(null, value), reason => finish({ reason })); }
    catch (reason) { finish({ reason }); }
  });
}
