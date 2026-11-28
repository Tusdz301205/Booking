import type { PublicCatalogDetail } from '../types/catalogDetail';
import type { PublicPromotion, PublicPromotionPage, PublicPromotionScope, PublicPromotionTarget } from '../types/promotions';
import { catalogId, catalogPage, invalidCatalog, money, moneyCents, record, requiredText, sameId } from './catalogContract';
import type { CatalogQuery } from './catalogContract';
import { publicCombo } from './comboContract';

// Capture primitive identities before awaiting transport. A caller cannot swap
// the primary object during a request and relax the returned target checks.
export function publicPromotionScope(primary: PublicCatalogDetail): PublicPromotionScope {
  try {
    const row = record(primary), branch = record(row.branch), business = record(row.business);
    const branchId = catalogId(branch.id), businessId = catalogId(business.id);
    sameId(catalogId(branch.businessId), businessId);
    if (branch.timezone !== 'Asia/Ho_Chi_Minh') invalidCatalog(400);
    if (row.kind === 'branch') return Object.freeze({ kind: 'branch', id: branchId, branchId, businessId, serviceIds: Object.freeze([]) });
    if (row.kind === 'service') {
      const service = record(row.service), id = catalogId(service.id);
      sameId(catalogId(service.branchId), branchId);
      return Object.freeze({ kind: 'service', id, branchId, businessId, serviceIds: Object.freeze([id]) });
    }
    if (row.kind === 'combo') {
      const combo = publicCombo(row.combo); sameId(combo.branchId, branchId);
      return Object.freeze({ kind: 'combo', id: combo.id, branchId, businessId, serviceIds: Object.freeze(combo.members.map(item => item.serviceId)) });
    }
  } catch { invalidCatalog(400); }
  return invalidCatalog(400);
}
function iso(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
    || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString() !== value) invalidCatalog();
  return value;
}
function targets(value: unknown): readonly PublicPromotionTarget[] {
  if (!Array.isArray(value) || value.length > 100) invalidCatalog();
  const items = value.map(input => { const row = record(input); return Object.freeze({ id: catalogId(row.id), name: requiredText(row.name, 160) }); });
  if (items.some((item, index) => index > 0 && items[index - 1].id >= item.id)) invalidCatalog();
  return Object.freeze(items);
}
function promotion(value: unknown, scope: PublicPromotionScope, serverNow: string, includeCodes = false): PublicPromotion {
  const row = record(value), businessId = catalogId(row.businessId), branchId = row.branchId === null ? null : catalogId(row.branchId);
  sameId(businessId, scope.businessId); if (branchId !== null) sameId(branchId, scope.branchId);
  const type = row.type, targetMode = row.targetMode, amount = money(row.value);
  if ((type !== 'FIXED' && type !== 'PERCENT') || !/^\d+\.\d{2}$/.test(amount) || (type === 'PERCENT' && moneyCents(amount) > 10000n)
    || (includeCodes ? typeof row.autoApply !== 'boolean' : row.autoApply !== true) || (targetMode !== 'ALL' && targetMode !== 'SELECTED')) invalidCatalog();
  const startsAt = iso(row.startsAt), endsAt = iso(row.endsAt);
  if (startsAt > serverNow || endsAt <= serverNow || endsAt <= startsAt) invalidCatalog();
  const serviceTargets = targets(row.serviceTargets), comboTargets = targets(row.comboTargets), count = serviceTargets.length + comboTargets.length;
  if (targetMode === 'ALL' ? count !== 0 : count < 1 || count > 100) invalidCatalog();
  if (scope.kind !== 'branch' && serviceTargets.some(target => !scope.serviceIds.includes(target.id))) invalidCatalog();
  if (scope.kind === 'service' && comboTargets.length || scope.kind === 'combo' && comboTargets.some(target => target.id !== scope.id)) invalidCatalog();
  const code = row.code == null ? null : requiredText(row.code,32);
  if (code !== null && !/^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(code)) invalidCatalog();
  return Object.freeze({ ...(includeCodes ? {code} : {}), id: catalogId(row.id), businessId, branchId, name: requiredText(row.name, 160), type, value: amount, startsAt, endsAt,
    autoApply: row.autoApply as boolean, targetMode, serviceTargets, comboTargets });
}
export function publicPromotionPage(value: unknown, query: CatalogQuery, scope: PublicPromotionScope, includeCodes = false): PublicPromotionPage {
  const raw = record(value), serverNow = iso(raw.serverNow);
  if (raw.pricing !== 'CANDIDATES_ONLY') invalidCatalog();
  const page = catalogPage(raw, query, item => promotion(item, scope, serverNow, includeCodes));
  if (page.items.length !== Math.min(page.limit, Math.max(0, page.total - (page.page - 1) * page.limit))) invalidCatalog();
  if (page.items.some((item, index) => index > 0 && (page.items[index - 1].startsAt < item.startsAt
    || page.items[index - 1].startsAt === item.startsAt && page.items[index - 1].id >= item.id))) invalidCatalog();
  return Object.freeze({ ...page, serverNow, pricing: 'CANDIDATES_ONLY' });
}
