import { ApiError } from './requestError';
import type { PublicPage } from '../types/catalog';

type Row = Record<string, unknown>;
export type CatalogQuery = Record<string, string | number> & { page: number; limit: number };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MONEY = /^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/;
// Match the Backend's validator isLength: surrogate pairs and presentation
// selectors attached to a character do not consume a second character.
function characterLength(value: string): number {
  return value.length - (value.match(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g)?.length ?? 0)
    - (value.match(/[^\uFE0F\uFE0E][\uFE0F\uFE0E]/g)?.length ?? 0);
}
export function invalidCatalog(status = 502): never {
  throw new ApiError(status === 400 ? 'Bộ lọc hoặc mã danh mục không hợp lệ.' : 'Dữ liệu danh mục chưa hợp lệ. Vui lòng thử lại.', status);
}
export function record(value: unknown): Row {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalidCatalog();
  return value as Row;
}
export function catalogId(value: unknown, status = 502): string {
  if (typeof value !== 'string' || !UUID.test(value)) invalidCatalog(status);
  return value.toLowerCase();
}
export function text(value: unknown, max = 5000, nullable = false): string | null {
  if (nullable && value === null) return null;
  if (typeof value !== 'string' || characterLength(value) > max || (!nullable && !value.trim())) invalidCatalog();
  return value;
}
export function requiredText(value: unknown, max = 5000): string { return text(value, max) as string; }
export function integer(value: unknown, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) invalidCatalog();
  return value;
}
export function money(value: unknown, status = 502): string {
  if (typeof value !== 'string' || !MONEY.test(value)) invalidCatalog(status);
  return value;
}
export function moneyCents(value: string): bigint {
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
}

// Reject retired filter names instead of silently presenting unfiltered results.
export function catalogQuery(input: unknown, ids: readonly string[] = [], searchMax = 120, prices = false, search = true): CatalogQuery {
  if (!input || typeof input !== 'object' || Array.isArray(input)) invalidCatalog(400);
  const source = input as Row;
  const allowed = ['page', 'limit', ...(search ? ['search'] : []), ...ids, ...(prices ? ['minPrice', 'maxPrice', 'sort'] : [])];
  if (Object.keys(source).some(key => !allowed.includes(key))) invalidCatalog(400);
  const own = (key: string) => Object.prototype.hasOwnProperty.call(source, key) ? source[key] : undefined;
  const page = own('page') ?? 1, limit = own('limit') ?? 20;
  for (const [value, max] of [[page, 100000], [limit, 100]] as const) {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > max) invalidCatalog(400);
  }
  // Explicit null is not an omitted filter.
  if (own('page') === null || own('limit') === null) invalidCatalog(400);
  const query: CatalogQuery = { page: page as number, limit: limit as number };
  if (own('search') !== undefined) {
    const value = own('search');
    if (typeof value !== 'string' || !value.trim() || characterLength(value.trim()) > searchMax) invalidCatalog(400);
    query.search = value.trim();
  }
  for (const key of ids) if (own(key) !== undefined) query[key] = catalogId(own(key), 400);
  if (prices) {
    for (const key of ['minPrice', 'maxPrice']) if (own(key) !== undefined) query[key] = money(own(key), 400);
    if (query.minPrice !== undefined && query.maxPrice !== undefined && moneyCents(String(query.minPrice)) > moneyCents(String(query.maxPrice))) invalidCatalog(400);
    const sort = own('sort') === undefined ? 'name' : own('sort');
    if (sort !== 'name' && sort !== 'price-asc' && sort !== 'price-desc') invalidCatalog(400);
    query.sort = sort;
  }
  return Object.freeze(query);
}

export function catalogPage<T extends { id: string }>(value: unknown, query: CatalogQuery, project: (raw: unknown) => T): PublicPage<T> {
  const raw = record(value);
  const page = integer(raw.page, 1, 100000), limit = integer(raw.limit, 1, 100), total = integer(raw.total, 0, Number.MAX_SAFE_INTEGER);
  if (page !== query.page || limit !== query.limit || !Array.isArray(raw.items) || raw.items.length > limit) invalidCatalog();
  const items = raw.items.map(project), offset = (page - 1) * limit;
  if (total < items.length || (items.length > 0 && total < offset + items.length) || new Set(items.map(item => item.id)).size !== items.length) invalidCatalog();
  return Object.freeze({ items: Object.freeze(items), total, page, limit });
}
export function sameId(actual: string, expected: string | number | undefined): void {
  if (expected !== undefined && actual !== expected) invalidCatalog();
}
