import type { SavedService, SavedServiceAcknowledgement, SavedServiceStatuses } from '../types/savedServices';
import { catalogId, integer, invalidCatalog, money, record, requiredText, text } from './catalogContract';

export function savedServiceIds(value: unknown): readonly string[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 100) invalidCatalog(400);
  const ids = value.map(id => catalogId(id, 400));
  if (new Set(ids).size !== ids.length) invalidCatalog(400);
  return Object.freeze(ids);
}
export function savedService(value: unknown): SavedService {
  const raw = record(value), service = record(raw.service), serviceId = catalogId(raw.serviceId);
  if (catalogId(service.id) !== serviceId || typeof raw.createdAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(raw.createdAt)
    || !Number.isFinite(Date.parse(raw.createdAt)) || new Date(raw.createdAt).toISOString() !== raw.createdAt) invalidCatalog();
  return Object.freeze({ serviceId, createdAt: raw.createdAt, service: Object.freeze({ id: serviceId, branchId: catalogId(service.branchId),
    categoryId: catalogId(service.categoryId), name: requiredText(service.name, 160), description: text(service.description, 4000, true),
    price: money(service.price), durationMinutes: integer(service.durationMinutes, 1, 2147483647) }) });
}
export function savedStatuses(value: unknown, ids: readonly string[]): SavedServiceStatuses {
  const raw = record(value);
  if (!Array.isArray(raw.items) || raw.items.length !== ids.length) invalidCatalog();
  const items = raw.items.map((entry: unknown, index: number) => {
    const item = record(entry), serviceId = catalogId(item.serviceId);
    if (serviceId !== ids[index] || (typeof item.saved !== 'boolean' && item.saved !== null)) invalidCatalog();
    return Object.freeze({ serviceId, saved: item.saved as boolean | null });
  });
  return Object.freeze({ items: Object.freeze(items) });
}
export function savedAcknowledgement(value: unknown, serviceId: string, saved: boolean): SavedServiceAcknowledgement {
  const raw = record(value);
  if (catalogId(raw.serviceId) !== serviceId || raw.saved !== saved) invalidCatalog();
  return Object.freeze({ serviceId, saved });
}
