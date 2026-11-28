import type { PublicServiceVariant } from '../types/serviceVariants';
import { catalogId, integer, invalidCatalog, money, record, requiredText, sameId } from './catalogContract';

export function publicServiceVariant(value: unknown, serviceId: string): PublicServiceVariant {
  const row = record(value), parent = catalogId(row.serviceId);
  sameId(parent, serviceId);
  if (row.active !== true || row.deletedAt !== null || typeof row.code !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(row.code)
    || typeof row.updatedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(row.updatedAt)
    || !Number.isFinite(Date.parse(row.updatedAt)) || new Date(row.updatedAt).toISOString() !== row.updatedAt) invalidCatalog();
  return Object.freeze({ id: catalogId(row.id), serviceId: parent, code: row.code, name: requiredText(row.name, 160),
    price: money(row.price), durationMinutes: integer(row.durationMinutes, 1, 2147483647), active: true, updatedAt: row.updatedAt });
}
