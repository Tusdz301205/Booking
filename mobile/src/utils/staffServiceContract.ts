import type { PublicQualifiedService } from '../types/staffServices';
import { catalogId, integer, invalidCatalog, money, record, requiredText, sameId } from './catalogContract';

export function publicQualifiedService(value: unknown, staffId: string): PublicQualifiedService {
  const row = record(value), staff = catalogId(row.staffId), serviceId = catalogId(row.serviceId), service = record(row.service);
  sameId(staff, staffId);
  if (row.active !== true) invalidCatalog();
  const id = catalogId(service.id);
  sameId(id, serviceId);
  return Object.freeze({ id, staffId: staff, branchId: catalogId(service.branchId), categoryId: catalogId(service.categoryId),
    name: requiredText(service.name, 160), price: money(service.price), durationMinutes: integer(service.durationMinutes, 1, 2147483647) });
}
