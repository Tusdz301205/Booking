export const DEFAULT_REQUEST_TIMEOUT_MS = 30000;

// Cover both transport and response consumption. Abort alone does not settle
// a transport/polyfill that ignores its signal, so also race the operation.
export async function withRequestDeadline(run, {signal, timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS} = {}) {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new Error('Invalid request timeout');
  const cancelled = () => Object.assign(new Error('Yêu cầu đã được hủy.'), {name: 'AbortError', code: 'REQUEST_ABORTED'});
  if (signal?.aborted) throw cancelled();
  const controller = new AbortController();
  let rejectAbort;
  const interrupted = new Promise((_, reject) => {rejectAbort = reject;});
  const abort = error => {controller.abort(error); rejectAbort(error);};
  const onAbort = () => abort(cancelled());
  const timer = setTimeout(() => abort(Object.assign(new Error('Máy chủ phản hồi quá lâu. Vui lòng kiểm tra kết nối và thử lại.'), {name: 'TimeoutError', code: 'REQUEST_TIMEOUT'})), timeoutMs);
  signal?.addEventListener('abort', onAbort, {once: true});
  try {
    return await Promise.race([run(controller.signal), interrupted]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}
