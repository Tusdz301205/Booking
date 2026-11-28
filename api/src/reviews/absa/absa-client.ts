import { AbsaServiceError, validatePredictResponse, type AbsaItem, type AbsaModelIdentity } from './absa.contract.js';

export interface AbsaClientOptions { serviceUrl: string; token: string; timeoutMs: number; model: AbsaModelIdentity; fetchImpl?: typeof fetch }

/** HTTP client of the local ABSA service. The deadline includes reading the response body. */
export class AbsaClient {
  constructor(private readonly options: AbsaClientOptions) {}

  private async request(path: string, init: RequestInit): Promise<unknown> {
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), this.options.timeoutMs);
    try {
      let response: Response;
      try {
        response = await (this.options.fetchImpl ?? fetch)(this.options.serviceUrl + path, { ...init, signal: controller.signal });
      } catch {
        throw controller.signal.aborted ? new AbsaServiceError('SERVICE_TIMEOUT', true) : new AbsaServiceError('SERVICE_UNAVAILABLE', true, 'fetch failed');
      }
      let body: unknown;
      try { body = await response.json(); } catch { body = undefined; }
      if (controller.signal.aborted) throw new AbsaServiceError('SERVICE_TIMEOUT', true);
      if (response.ok) return body;
      const code = (body as { error?: { code?: unknown } } | undefined)?.error?.code;
      const safe = typeof code === 'string' && /^[A-Z_]{3,48}$/.test(code) ? code : `HTTP_${response.status}`;
      if (response.status === 401) throw new AbsaServiceError('SERVICE_UNAUTHORIZED', true, 'ABSA service rejected the token');
      if (response.status >= 400 && response.status < 500) throw new AbsaServiceError('SERVICE_REJECTED_REQUEST', false, `ABSA service rejected the request (${safe})`);
      throw new AbsaServiceError(safe === 'SEGMENTER_FAILED' ? 'SEGMENTER_FAILED' : 'SERVICE_ERROR', true, `ABSA service error (${safe})`);
    } finally { clearTimeout(timer); }
  }

  async health(): Promise<unknown> { return this.request('/health', { method: 'GET', headers: { 'X-ABSA-Token': this.options.token } }); }

  async predict(rows: { id: string; text: string }[]): Promise<AbsaItem[]> {
    const body = await this.request('/v1/absa/predict', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-ABSA-Token': this.options.token }, body: JSON.stringify({ reviews: rows }) });
    return validatePredictResponse(body, rows.map(r => r.id), this.options.model);
  }
}
