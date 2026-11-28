import {parseWalletDeposit} from './walletContract.js';
import {parseDepositQuote} from './depositContract.js';
// Selectively adapted from Mobile pure contract; no Mobile runtime imports. CW-T002A.
import { catalogId, integer, invalidCatalog, money, moneyCents, record, requiredText } from "./catalogContract.js";
function pricePreviewInput(value) {
  try {
    const row = record(value);
    if (Object.keys(row).some((key) => key !== "branchId" && key !== "selections" && key !== "promotionCode") || !Array.isArray(row.selections) || row.selections.length < 1 || row.selections.length > 100) invalidCatalog(400);
    let count = 0;
    const selections = row.selections.map((input) => {
      const item2 = record(input), combo = item2.comboId !== void 0;
      if (Object.keys(item2).some((key) => !["serviceId", "comboId", "variantId", "quantity", "staffId"].includes(key)) || combo && (item2.serviceId !== void 0 || item2.variantId !== void 0)) invalidCatalog(400);
      const quantity = integer(item2.quantity, 1, 100);
      count += quantity;
      const staff = item2.staffId === void 0 ? {} : { staffId: catalogId(item2.staffId) };
      return combo ? Object.freeze({ comboId: catalogId(item2.comboId), quantity, ...staff }) : Object.freeze({ serviceId: catalogId(item2.serviceId), quantity, ...item2.variantId === void 0 ? {} : { variantId: catalogId(item2.variantId) }, ...staff });
    });
    if (count > 100) invalidCatalog(400);
    const promotionCode = row.promotionCode === undefined ? undefined : typeof row.promotionCode === 'string' ? row.promotionCode.trim().toUpperCase() : null;
    if (promotionCode !== undefined && (typeof promotionCode !== 'string' || !/^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(promotionCode))) invalidCatalog(400);
    return Object.freeze({ branchId: catalogId(row.branchId), selections: Object.freeze(selections), ...(promotionCode === undefined ? {} : {promotionCode}) });
  } catch {
    return invalidCatalog(400);
  }
}
const fixed = (value) => {
  const amount = money(value);
  if (!/^\d+\.\d{2}$/.test(amount)) invalidCatalog();
  return amount;
};
const own = (row, key) => Object.prototype.hasOwnProperty.call(row, key);
function item(value) {
  const row = record(value), variantId = row.variantId === null ? null : catalogId(row.variantId);
  const variantNameSnapshot = variantId === null ? null : requiredText(row.variantNameSnapshot, 160);
  if (variantId === null && row.variantNameSnapshot !== null) invalidCatalog();
  const hasComboId = own(row, "comboId"), hasComboName = own(row, "comboNameSnapshot");
  if (hasComboId !== hasComboName) invalidCatalog();
  const combo = hasComboId ? { comboId: catalogId(row.comboId), comboNameSnapshot: requiredText(row.comboNameSnapshot, 160) } : {};
  const keys = ["promotionId", "promotionNameSnapshot", "promotionTypeSnapshot", "promotionValueSnapshot"], present = keys.filter((key) => own(row, key));
  let promotion = {};
  if (present.length) {
    if (present.length !== keys.length || row.promotionTypeSnapshot !== "FIXED" && row.promotionTypeSnapshot !== "PERCENT") invalidCatalog();
    const value2 = fixed(row.promotionValueSnapshot);
    if (row.promotionTypeSnapshot === "PERCENT" && moneyCents(value2) > 10000n) invalidCatalog();
    promotion = { promotionId: catalogId(row.promotionId), promotionNameSnapshot: requiredText(row.promotionNameSnapshot, 160), promotionTypeSnapshot: row.promotionTypeSnapshot, promotionValueSnapshot: value2 };
  }
  const priceOriginalSnapshot = fixed(row.priceOriginalSnapshot), discountSnapshot = fixed(row.discountSnapshot), priceFinalSnapshot = fixed(row.priceFinalSnapshot);
  if (moneyCents(priceOriginalSnapshot) - moneyCents(discountSnapshot) !== moneyCents(priceFinalSnapshot)) invalidCatalog();
  return Object.freeze({
    selectionOrder: integer(row.selectionOrder, 0, 99),
    unitOrdinal: integer(row.unitOrdinal, 0, 99),
    serviceId: catalogId(row.serviceId),
    variantId,
    categorySnapshotId: catalogId(row.categorySnapshotId),
    categoryNameSnapshot: requiredText(row.categoryNameSnapshot, 160),
    serviceNameSnapshot: requiredText(row.serviceNameSnapshot, 160),
    variantNameSnapshot,
    durationSnapshot: integer(row.durationSnapshot, 1, 2147483647),
    ...combo,
    priceOriginalSnapshot,
    discountSnapshot,
    priceFinalSnapshot,
    ...promotion
  });
}
const identity = (unit) => JSON.stringify([
  unit.serviceId,
  unit.variantId,
  unit.categorySnapshotId,
  unit.categoryNameSnapshot,
  unit.serviceNameSnapshot,
  unit.variantNameSnapshot,
  unit.durationSnapshot,
  unit.comboId,
  unit.comboNameSnapshot,
  unit.priceOriginalSnapshot
]);
const recipe = (group) => identity(group.first) + ":" + group.items.length;
function correlate(items, input) {
  const groups = [];
  for (const unit of items) {
    let group = groups.at(-1);
    if (!group || unit.selectionOrder !== group.first.selectionOrder) {
      if (unit.selectionOrder !== groups.length || unit.unitOrdinal !== 0) invalidCatalog();
      group = { first: unit, items: [] };
      groups.push(group);
    }
    if (unit.unitOrdinal !== group.items.length || identity(unit) !== identity(group.first)) invalidCatalog();
    group.items.push(unit);
  }
  let cursor = 0;
  const knownRecipes = /* @__PURE__ */ new Map();
  for (const selection of input.selections) {
    const first = groups[cursor];
    if (!first) invalidCatalog();
    if (selection.serviceId !== void 0) {
      if (first.first.comboId !== void 0 || first.first.serviceId !== selection.serviceId || first.first.variantId !== (selection.variantId ?? null) || first.items.length !== selection.quantity) invalidCatalog();
      cursor++;
      continue;
    }
    if (first.first.comboId !== selection.comboId) invalidCatalog();
    let count = 1;
    while (cursor + count < groups.length && groups[cursor + count].first.comboId === selection.comboId && groups[cursor + count].first.serviceId !== first.first.serviceId) count++;
    const pattern = groups.slice(cursor, cursor + count);
    if (new Set(pattern.map((group) => group.first.serviceId)).size !== count) invalidCatalog();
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
function publicPricePreview(value, input) {
  const row = record(value);
  if (!Array.isArray(row.items) || row.items.length < 1 || row.items.length > 100 || typeof row.serverNow !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(row.serverNow) || !Number.isFinite(Date.parse(row.serverNow)) || new Date(row.serverNow).toISOString() !== row.serverNow) invalidCatalog();
  if (row.bookingQuote !== undefined && (typeof row.bookingQuote !== 'string' || !/^[a-f0-9]{64}$/.test(row.bookingQuote))) invalidCatalog();
  const items = row.items.map(item);
  correlate(items, input);
  const totalOriginalAmount = fixed(row.totalOriginalAmount), totalDiscountAmount = fixed(row.totalDiscountAmount), totalEstimatedAmount = fixed(row.totalEstimatedAmount);
  const sum = (key) => items.reduce((total, unit) => total + moneyCents(unit[key]), 0n);
  if (sum("priceOriginalSnapshot") !== moneyCents(totalOriginalAmount) || sum("discountSnapshot") !== moneyCents(totalDiscountAmount) || sum("priceFinalSnapshot") !== moneyCents(totalEstimatedAmount) || moneyCents(totalOriginalAmount) - moneyCents(totalDiscountAmount) !== moneyCents(totalEstimatedAmount)) invalidCatalog();
  const durationMinutes = integer(row.durationMinutes, 1, 214748364700);
  if (items.reduce((total, unit) => total + unit.durationSnapshot, 0) !== durationMinutes) invalidCatalog();
  return Object.freeze({ ...(row.bookingQuote === undefined ? {} : {bookingQuote:row.bookingQuote}), items: Object.freeze(items), totalOriginalAmount, totalDiscountAmount, totalEstimatedAmount, ...(row.deposit === undefined ? {} : {deposit:parseDepositQuote(row.deposit)}), ...(row.walletDeposit === undefined ? {} : {walletDeposit:parseWalletDeposit(row.walletDeposit)}), durationMinutes, serverNow: row.serverNow });
}
export {
  pricePreviewInput,
  publicPricePreview
};
