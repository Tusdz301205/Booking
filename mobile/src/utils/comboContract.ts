import type { ComboMemberService, PublicCombo, PublicComboMember } from '../types/combos';
import { catalogId, integer, invalidCatalog, money, record, requiredText, text } from './catalogContract';

const memberService = (value: unknown): ComboMemberService => {
  const row = record(value);
  return Object.freeze({ name: requiredText(row.name, 160), price: money(row.price), durationMinutes: integer(row.durationMinutes, 1, 2147483647) });
};
export function publicCombo(value: unknown): PublicCombo {
  const row = record(value);
  if (row.active !== true || typeof row.updatedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(row.updatedAt)
    || !Number.isFinite(Date.parse(row.updatedAt)) || new Date(row.updatedAt).toISOString() !== row.updatedAt
    || !Array.isArray(row.members) || row.members.length < 1 || row.members.length > 100) invalidCatalog();
  const seen = new Set<string>();
  const members: PublicComboMember[] = row.members.map((value: unknown, index: number) => {
    const member = record(value), serviceId = catalogId(member.serviceId), variantId = member.variantId === null ? null : catalogId(member.variantId);
    const sortOrder = integer(member.sortOrder, 0, 99);
    if (seen.has(serviceId) || sortOrder !== index || (variantId === null ? member.variant !== null : member.variant === null)) invalidCatalog();
    seen.add(serviceId);
    return Object.freeze({ serviceId, variantId, quantity: integer(member.quantity, 1, 100), sortOrder,
      service: memberService(member.service), variant: variantId === null ? null : memberService(member.variant) });
  });
  const totalUnits = integer(row.totalUnits, 1, 100), durationMinutes = integer(row.durationMinutes, 1, 214748364700);
  if (members.reduce((sum, member) => sum + member.quantity, 0) !== totalUnits
    || members.reduce((sum, member) => sum + member.quantity * (member.variant?.durationMinutes ?? member.service.durationMinutes), 0) !== durationMinutes) invalidCatalog();
  return Object.freeze({ id: catalogId(row.id), branchId: catalogId(row.branchId), name: requiredText(row.name, 160), description: text(row.description, 4000, true),
    price: money(row.price), active: true, updatedAt: row.updatedAt, members: Object.freeze(members), totalUnits, durationMinutes });
}
