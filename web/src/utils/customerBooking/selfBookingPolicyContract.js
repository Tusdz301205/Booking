// Selectively adapted from Mobile pure contract; no Mobile runtime imports. CW-T002A.
import { catalogId, integer, invalidCatalog, record, requiredText } from "./catalogContract.js";
class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}
function selfBookingPolicyScope(value) {
  if (!value || typeof value !== "object" || Array.isArray(value) || !Object.prototype.hasOwnProperty.call(value, "branchId") || !Object.prototype.hasOwnProperty.call(value, "businessId") || Object.keys(value).some((key) => !["branchId", "businessId"].includes(key))) invalidCatalog(400);
  const source = value;
  return Object.freeze({ branchId: catalogId(source.branchId, 400), businessId: catalogId(source.businessId, 400) });
}
function instant(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString() !== value) invalidCatalog();
  return value;
}
function selfBookingPolicy(value, scope) {
  const row = record(value), businessId = catalogId(row.businessId);
  if (businessId !== scope.businessId) throw new ApiError("C\u01A1 s\u1EDF \u0111\xE3 thay \u0111\u1ED5i. Vui l\xF2ng t\u1EA3i l\u1EA1i th\xF4ng tin \u0111\u1EB7t l\u1ECBch.", 409);
  const lateCancellations = integer(row.lateCancellations, 0, Number.MAX_SAFE_INTEGER), noShows = integer(row.noShows, 0, Number.MAX_SAFE_INTEGER);
  const score = integer(row.score, 0, Number.MAX_SAFE_INTEGER);
  const warningLevel = score >= 3 ? "WARNING_LEVEL_2" : score === 2 ? "WARNING_LEVEL_1" : "NORMAL";
  let restriction = null;
  if (row.restriction !== null) {
    const stored = record(row.restriction), startsAt = instant(stored.startsAt), endsAt = instant(stored.endsAt);
    if (typeof stored.active !== "boolean" || Date.parse(startsAt) >= Date.parse(endsAt)) invalidCatalog();
    restriction = Object.freeze({ active: stored.active, startsAt, endsAt });
  }
  const active = restriction?.active ?? false;
  if (row.windowDays !== 90 || row.warningLevel !== warningLevel || row.selfBookingAllowed !== !active || row.acknowledgmentRequired !== (score === 3 && !active)) invalidCatalog();
  return Object.freeze({
    branchId: scope.branchId,
    businessId,
    businessName: requiredText(row.businessName),
    windowDays: 90,
    lateCancellations,
    noShows,
    score,
    warningLevel,
    acknowledgmentRequired: row.acknowledgmentRequired,
    selfBookingAllowed: row.selfBookingAllowed,
    restriction
  });
}
export {
  selfBookingPolicy,
  selfBookingPolicyScope
};
