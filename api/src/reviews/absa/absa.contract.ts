// Contract between NestJS and the PhoBERT Beauty v2 inference service (training_results/service).
// The taxonomy, label set and their ORDER are those of the trained checkpoint and must never change here.
export const ABSA_ASPECTS = ['SERVICE_QUALITY', 'STAFF_ATTITUDE', 'WAIT_TIME', 'PRICE'] as const;
export type AbsaAspect = typeof ABSA_ASPECTS[number];
export const ABSA_LABELS = ['NOT_MENTIONED', 'POS', 'NEG', 'NEU'] as const;
export type AbsaLabel = typeof ABSA_LABELS[number];
export const ABSA_SENTIMENTS = ['POS', 'NEG', 'NEU'] as const;
export type AbsaSentiment = typeof ABSA_SENTIMENTS[number];
/** Fixed identifier → SQL column map (identifiers are never taken from user input). */
export const ASPECT_COLUMNS: Readonly<Record<AbsaAspect, string>> = { SERVICE_QUALITY: 'service_quality', STAFF_ATTITUDE: 'staff_attitude', WAIT_TIME: 'wait_time', PRICE: 'price' };

export interface AbsaModelIdentity { id: string; checkpointSha256: string; taxonomyVersion: string; preprocessingVersion: string }
/** Final seed 42 checkpoint after T1/T2 PASS; retain the E1_MODEL export for existing consumers. */
export const E1_MODEL: AbsaModelIdentity = Object.freeze({
  id: 'phobert-beauty-v2', checkpointSha256: '6146252c727eb76b966621f3496c422ba2590f782923386e300cf4dbb2f6b7cc',
  taxonomyVersion: 'beauty-4-v1', preprocessingVersion: 'prep-v1',
});

export type AbsaLabels = Record<AbsaAspect, AbsaLabel>;
export type AbsaProbabilities = Record<AbsaAspect, Record<AbsaLabel, number>>;
export interface AbsaPrediction { id: string; status: 'ok'; labels: AbsaLabels; probabilities: AbsaProbabilities; nTokens: number; truncated: boolean }
export interface AbsaItemError { id: string; status: 'error'; code: string }
export type AbsaItem = AbsaPrediction | AbsaItemError;

/** Deterministic per-review input problems: retrying cannot help. */
export const TERMINAL_ITEM_ERRORS = new Set(['EMPTY_TEXT', 'INVALID_TYPE', 'INVALID_ENCODING', 'INVALID_CONTROL_CHARACTER', 'TEXT_TOO_LONG', 'SEGMENTATION_EMPTY', 'NO_TEXT']);

export class AbsaServiceError extends Error {
  constructor(readonly code: string, readonly retryable: boolean, message = code) { super(message); }
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const sameKeys = (v: Record<string, unknown>, keys: readonly string[]) => Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
const invalid = (detail: string): never => { throw new AbsaServiceError('INVALID_RESPONSE', true, `Invalid ABSA service response: ${detail}`); };

/** Strictly validate a /v1/absa/predict response against the requested ids and the pinned model identity. */
export function validatePredictResponse(body: unknown, requestedIds: readonly string[], expected: AbsaModelIdentity = E1_MODEL): AbsaItem[] {
  if (!isObject(body) || !isObject(body.model) || !Array.isArray(body.items)) invalid('shape');
  const model = (body as { model: Record<string, unknown> }).model;
  if (model.id !== expected.id || model.checkpoint_sha256 !== expected.checkpointSha256) {
    throw new AbsaServiceError('MODEL_IDENTITY_MISMATCH', true, 'ABSA service runs a different model/checkpoint than the pinned Beauty v2 seed 42');
  }
  if (model.taxonomy_version !== expected.taxonomyVersion || model.preprocessing_version !== expected.preprocessingVersion
    || JSON.stringify(model.aspects) !== JSON.stringify(ABSA_ASPECTS) || JSON.stringify(model.labels) !== JSON.stringify(ABSA_LABELS)) {
    throw new AbsaServiceError('MODEL_IDENTITY_MISMATCH', true, 'ABSA service taxonomy/label/preprocessing contract differs');
  }
  const items = (body as { items: unknown[] }).items;
  if (items.length !== requestedIds.length) invalid('item count');
  const wanted = new Set(requestedIds), seen = new Set<string>();
  return items.map(raw => {
    if (!isObject(raw) || typeof raw.id !== 'string' || !wanted.has(raw.id) || seen.has(raw.id)) invalid('unknown or duplicate id');
    const item = raw as Record<string, unknown> & { id: string };
    seen.add(item.id);
    if (item.status === 'error') {
      const code = isObject(item.error) ? item.error.code : undefined;
      if (typeof code !== 'string' || !/^[A-Z_]{3,48}$/.test(code)) invalid('error code');
      return { id: item.id, status: 'error', code: code as string };
    }
    if (item.status !== 'ok' || !isObject(item.labels) || !isObject(item.probabilities) || !sameKeys(item.labels, ABSA_ASPECTS) || !sameKeys(item.probabilities, ABSA_ASPECTS)) invalid('labels');
    const labels = {} as AbsaLabels, probabilities = {} as AbsaProbabilities;
    for (const aspect of ABSA_ASPECTS) {
      const label = (item.labels as Record<string, unknown>)[aspect], probs = (item.probabilities as Record<string, unknown>)[aspect];
      if (typeof label !== 'string' || !(ABSA_LABELS as readonly string[]).includes(label) || !isObject(probs) || !sameKeys(probs, ABSA_LABELS)) invalid('aspect label');
      const values = ABSA_LABELS.map(l => (probs as Record<string, unknown>)[l]);
      if (values.some(v => typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1)) invalid('probability range');
      const nums = values as number[];
      if (Math.abs(nums.reduce((s, v) => s + v, 0) - 1) > 1e-3) invalid('probabilities do not sum to 1');
      if (ABSA_LABELS[nums.indexOf(Math.max(...nums))] !== label) invalid('label is not the argmax');
      labels[aspect] = label as AbsaLabel;
      probabilities[aspect] = Object.fromEntries(ABSA_LABELS.map((l, i) => [l, nums[i]])) as Record<AbsaLabel, number>;
    }
    if (!Number.isInteger(item.n_tokens) || (item.n_tokens as number) < 1 || typeof item.truncated !== 'boolean') invalid('token metadata');
    return { id: item.id, status: 'ok', labels, probabilities, nTokens: item.n_tokens as number, truncated: item.truncated as boolean };
  });
}
