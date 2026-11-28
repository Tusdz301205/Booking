import { E1_MODEL, type AbsaModelIdentity } from './absa.contract.js';

export interface AbsaConfig {
  serviceUrl?: string; token?: string; workerEnabled: boolean; disabledReason?: string;
  intervalMs: number; batchSize: number; timeoutMs: number; maxAttempts: number; leaseMs: number; model: AbsaModelIdentity;
}
const int = (raw: string | undefined, fallback: number, min: number, max: number, name: string) => {
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) throw new Error(`${name} must be an integer in ${min}..${max}`);
  return value;
};

/** Reads ABSA_* settings. Never throws: a bad setting disables the worker with a reason instead of breaking the API. */
export function absaConfig(env: NodeJS.ProcessEnv = process.env): AbsaConfig {
  const base: AbsaConfig = { workerEnabled: false, intervalMs: 5000, batchSize: 16, timeoutMs: 60000, maxAttempts: 5, leaseMs: 180000, model: E1_MODEL };
  try {
    const config: AbsaConfig = { ...base,
      intervalMs: int(env.ABSA_WORKER_INTERVAL_MS, 5000, 1000, 3600000, 'ABSA_WORKER_INTERVAL_MS'),
      batchSize: int(env.ABSA_BATCH_SIZE, 16, 1, 32, 'ABSA_BATCH_SIZE'),
      timeoutMs: int(env.ABSA_REQUEST_TIMEOUT_MS, 60000, 1000, 600000, 'ABSA_REQUEST_TIMEOUT_MS'),
      maxAttempts: int(env.ABSA_MAX_ATTEMPTS, 5, 1, 20, 'ABSA_MAX_ATTEMPTS'),
      leaseMs: int(env.ABSA_LEASE_MS, 180000, 10000, 3600000, 'ABSA_LEASE_MS') };
    if (config.leaseMs <= config.timeoutMs) throw new Error('ABSA_LEASE_MS must exceed ABSA_REQUEST_TIMEOUT_MS');
    if (env.ABSA_SERVICE_URL) {
      const url = new URL(env.ABSA_SERVICE_URL);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('ABSA_SERVICE_URL must be a plain http(s) URL');
      config.serviceUrl = url.href.replace(/\/+$/, '');
    }
    config.token = env.ABSA_SERVICE_TOKEN || undefined;
    if (env.ABSA_WORKER_ENABLED !== 'true') return { ...config, disabledReason: 'ABSA_WORKER_ENABLED is not true' };
    if (env.NODE_ENV === 'test') return { ...config, disabledReason: 'disabled in tests' };
    if (!config.serviceUrl || !config.token || config.token.length < 24) return { ...config, disabledReason: 'ABSA_SERVICE_URL and ABSA_SERVICE_TOKEN (>=24 chars) are required' };
    return { ...config, workerEnabled: true };
  } catch (error) {
    return { ...base, disabledReason: error instanceof Error ? error.message : 'invalid ABSA configuration' };
  }
}
