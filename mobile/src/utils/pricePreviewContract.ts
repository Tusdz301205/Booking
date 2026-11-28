import {parseWalletDeposit} from './walletContract';
import {parseDepositQuote} from './depositContract';
import type { PricePreviewInput, PricePreviewItem, PriceSelection, PublicPricePreview } from '../types/pricePreview';
import { catalogId, integer, invalidCatalog, money, moneyCents, record, requiredText } from './catalogContract';

export function pricePreviewInput(value: unknown): PricePreviewInput {
  try {
    const row = record(value);
    if (Object.keys(row).some(key => key !== 'branchId' && key !== 'selections' && key !== 'promotionCode') || !Array.isArray(row.selections) || row.selections.length < 1 || row.selections.length > 100) invalidCatalog(400);
    let count = 0;
    const selections: PriceSelection[] = row.selections.map(input => {
      const item = record(input), combo = item.comboId !== undefined;
      if (Object.keys(item).some(key => !['serviceId', 'comboId', 'variantId', 'quantity', 'staffId'].includes(key))
        || combo && (item.serviceId !== undefined || item.variantId !== undefined)) invalidCatalog(400);
      const quantity = integer(item.quantity, 1, 100); count += quantity;
      const staff = item.staffId === undefined ? {} : { staffId: catalogId(item.staffId) };
      return combo ? Object.freeze({ comboId: catalogId(item.comboId), quantity, ...staff })
        : Object.freeze({ serviceId: catalogId(item.serviceId), quantity, ...(item.variantId === undefined ? {} : { variantId: catalogId(item.variantId) }), ...staff });
    });
    if (count > 100) invalidCatalog(400);
    const promotionCode = row.promotionCode === undefined ? undefined : typeof row.promotionCode === 'string' ? row.promotionCode.trim().toUpperCase() : null;
    if (promotionCode !== undefined && (typeof promotionCode !== 'string' || !/^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(promotionCode))) invalidCatalog(400);
    return Object.freeze({ branchId: catalogId(row.branchId), selections: Object.freeze(selections), ...(promotionCode === undefined ? {} : { promotionCode }) });
  } catch { return invalidCatalog(400); }
}
const fixed = (value: unknown): string => { const amount = money(value); if (!/^\d+\.\d{2}$/.test(amount)) invalidCatalog(); return amount; };
const own = (row: Record<string, unknown>, key: string) => Object.prototype.hasOwnProperty.call(row, key);
function item(value: unknown): PricePreviewItem {
  const row = record(value), variantId = row.variantId === null ? null : catalogId(row.variantId);
  const variantNameSnapshot = variantId === null ? null : requiredText(row.variantNameSnapshot, 160);
  if (variantId === null && row.variantNameSnapshot !== null) invalidCatalog();
  const hasComboId = own(row, 'comboId'), hasComboName = own(row, 'comboNameSnapshot');
  if (hasComboId !== hasComboName) invalidCatalog();
  const combo = hasComboId ? { comboId: catalogId(row.comboId), comboNameSnapshot: requiredText(row.comboNameSnapshot, 160) } : {};
  const keys = ['promotionId', 'promotionNameSnapshot', 'promotionTypeSnapshot', 'promotionValueSnapshot'], present = keys.filter(key => own(row, key));
  let promotion: Partial<PricePreviewItem> = {};
  if (present.length) {
    if (present.length !== keys.length || row.promotionTypeSnapshot !== 'FIXED' && row.promotionTypeSnapshot !== 'PERCENT') invalidCatalog();
    const value = fixed(row.promotionValueSnapshot);
    if (row.promotionTypeSnapshot === 'PERCENT' && moneyCents(value) > 10000n) invalidCatalog();
    promotion = { promotionId: catalogId(row.promotionId), promotionNameSnapshot: requiredText(row.promotionNameSnapshot, 160), promotionTypeSnapshot: row.promotionTypeSnapshot, promotionValueSnapshot: value };
  }
  const priceOriginalSnapshot = fixed(row.priceOriginalSnapshot), discountSnapshot = fixed(row.discountSnapshot), priceFinalSnapshot = fixed(row.priceFinalSnapshot);
  if (moneyCents(priceOriginalSnapshot) - moneyCents(discountSnapshot) !== moneyCents(priceFinalSnapshot)) invalidCatalog();
  return Object.freeze({ selectionOrder: integer(row.selectionOrder, 0, 99), unitOrdinal: integer(row.unitOrdinal, 0, 99), serviceId: catalogId(row.serviceId), variantId,
    categorySnapshotId: catalogId(row.categorySnapshotId), categoryNameSnapshot: requiredText(row.categoryNameSnapshot, 160), serviceNameSnapshot: requiredText(row.serviceNameSnapshot, 160), variantNameSnapshot,
    durationSnapshot: integer(row.durationSnapshot, 1, 2147483647), ...combo, priceOriginalSnapshot, discountSnapshot, priceFinalSnapshot, ...promotion });
}
type Group = { items: PricePreviewItem[]; first: PricePreviewItem };
// Base recipe facts are constant inside a component, independently of cent
// allocation or promotion snapshots that may differ between its units.
const identity = (unit: PricePreviewItem) => JSON.stringify([unit.serviceId, unit.variantId, unit.categorySnapshotId, unit.categoryNameSnapshot, unit.serviceNameSnapshot,
  unit.variantNameSnapshot, unit.durationSnapshot, unit.comboId, unit.comboNameSnapshot, unit.priceOriginalSnapshot]);
const recipe = (group: Group) => identity(group.first) + ':' + group.items.length;
function correlate(items: readonly PricePreviewItem[], input: PricePreviewInput): void {
  const groups: Group[] = [];
  for (const unit of items) {
    let group = groups.at(-1);
    if (!group || unit.selectionOrder !== group.first.selectionOrder) {
      if (unit.selectionOrder !== groups.length || unit.unitOrdinal !== 0) invalidCatalog();
      group = { first: unit, items: [] }; groups.push(group);
    }
    if (unit.unitOrdinal !== group.items.length || identity(unit) !== identity(group.first)) invalidCatalog();
    group.items.push(unit);
  }
  let cursor = 0;
  const knownRecipes = new Map<string, readonly string[]>();
  for (const selection of input.selections) {
    const first = groups[cursor]; if (!first) invalidCatalog();
    if (selection.serviceId !== undefined) {
      if (first.first.comboId !== undefined || first.first.serviceId !== selection.serviceId || first.first.variantId !== (selection.variantId ?? null) || first.items.length !== selection.quantity) invalidCatalog();
      cursor++; continue;
    }
    if (first.first.comboId !== selection.comboId) invalidCatalog();
    let count = 1;
    while (cursor + count < groups.length && groups[cursor + count].first.comboId === selection.comboId
      && groups[cursor + count].first.serviceId !== first.first.serviceId) count++;
    const pattern = groups.slice(cursor, cursor + count);
    if (new Set(pattern.map(group => group.first.serviceId)).size !== count) invalidCatalog();
    const expected = pattern.map(recipe), known = knownRecipes.get(selection.comboId);
    if (known && JSON.stringify(known) !== JSON.stringify(expected)) invalidCatalog();
    knownRecipes.set(selection.comboId, expected);
    for (let purchase = 0; purchase < selection.quantity; purchase++) {
      const actual = groups.slice(cursor, cursor + count);
      if (actual.length !== count || actual.some((group, index) => group.first.comboId !== selection.comboId || recipe(group) !== expected[index])) invalidCatalog();
      cursor += count;
    }
  }
  if (cursor !== groups.length) invalidCatalog();
}
export function publicPricePreview(value: unknown, input: PricePreviewInput): PublicPricePreview {
  const row = record(value);
  if (!Array.isArray(row.items) || row.items.length < 1 || row.items.length > 100 || typeof row.serverNow !== 'string'
    || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(row.serverNow) || !Number.isFinite(Date.parse(row.serverNow)) || new Date(row.serverNow).toISOString() !== row.serverNow) invalidCatalog();
  if (row.bookingQuote !== undefined && (typeof row.bookingQuote !== 'string' || !/^[a-f0-9]{64}$/.test(row.bookingQuote))) invalidCatalog();
  const items = row.items.map(item);
  correlate(items, input);
  const totalOriginalAmount = fixed(row.totalOriginalAmount), totalDiscountAmount = fixed(row.totalDiscountAmount), totalEstimatedAmount = fixed(row.totalEstimatedAmount);
  const sum = (key: 'priceOriginalSnapshot' | 'discountSnapshot' | 'priceFinalSnapshot') => items.reduce((total, unit) => total + moneyCents(unit[key]), 0n);
  if (sum('priceOriginalSnapshot') !== moneyCents(totalOriginalAmount) || sum('discountSnapshot') !== moneyCents(totalDiscountAmount)
    || sum('priceFinalSnapshot') !== moneyCents(totalEstimatedAmount) || moneyCents(totalOriginalAmount) - moneyCents(totalDiscountAmount) !== moneyCents(totalEstimatedAmount)) invalidCatalog();
  const durationMinutes = integer(row.durationMinutes, 1, 214748364700);
  if (items.reduce((total, unit) => total + unit.durationSnapshot, 0) !== durationMinutes) invalidCatalog();
  return Object.freeze({ ...(row.bookingQuote === undefined ? {} : {bookingQuote:row.bookingQuote as string}), items: Object.freeze(items), totalOriginalAmount, totalDiscountAmount, totalEstimatedAmount, ...(row.deposit === undefined ? {} : {deposit:parseDepositQuote(row.deposit)}), ...(row.walletDeposit === undefined ? {} : {walletDeposit:parseWalletDeposit(row.walletDeposit)}), durationMinutes, serverNow: row.serverNow });
}
