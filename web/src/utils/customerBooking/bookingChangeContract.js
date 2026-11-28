// Selectively adapted from Mobile pure own change/reschedule contract; CW-T006E.
import { catalogId, integer, invalidCatalog, record, requiredText } from "./catalogContract.js";
class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}
function proposedInstant(value) {
  if (typeof value !== "string") invalidCatalog(400);
  const parts = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(Z|([+-])(\d{2}):(\d{2}))$/.exec(value);
  if (!parts || +parts[2] > 23 || +parts[3] > 59 || +parts[4] > 59 || parts[5] !== "Z" && (+parts[7] > 23 || +parts[8] > 59)) invalidCatalog(400);
  const day = /* @__PURE__ */ new Date(parts[1] + "T00:00:00.000Z"), instant = new Date(value);
  if (!Number.isFinite(+day) || day.toISOString().slice(0, 10) !== parts[1] || !Number.isFinite(+instant)) invalidCatalog(400);
  const canonical = instant.toISOString();
  if (!/^\d{4}-/.test(canonical)) invalidCatalog(400);
  return canonical;
}
function bookingChangeInput(value) {
  try {
    const row = record(value), requestType = row.requestType;
    if (requestType !== "CANCEL" && requestType !== "RESCHEDULE" || typeof row.reason !== "string") invalidCatalog(400);
    const allowed = ["requestType", "expectedBookingVersion", "reason", ...requestType === "RESCHEDULE" ? ["proposedStartAt", "proposedStaffId", "allowLateReschedule"] : []];
    if (Object.keys(row).some((key) => !allowed.includes(key))) invalidCatalog(400);
    if(row.allowLateReschedule!==undefined&&typeof row.allowLateReschedule!=='boolean')invalidCatalog(400);
    const common = { expectedBookingVersion: integer(row.expectedBookingVersion, 0, 2147483646), reason: requiredText(row.reason.normalize("NFC").trim(), 1e3) };
    return Object.freeze(requestType === "CANCEL" ? { ...common, requestType } : {
      ...common,
      requestType,
      proposedStartAt: proposedInstant(row.proposedStartAt),
      ...(row.allowLateReschedule===true?{allowLateReschedule:true}:{}),
      ...row.proposedStaffId === void 0 ? {} : { proposedStaffId: catalogId(row.proposedStaffId, 400) }
    });
  } catch {
    throw new ApiError("Th\xF4ng tin y\xEAu c\u1EA7u ch\u01B0a h\u1EE3p l\u1EC7. Vui l\xF2ng nh\u1EADp l\xFD do v\xE0 ki\u1EC3m tra l\u1EA1i l\u1ECBch h\u1EB9n.", 400);
  }
}
function bookingChangeReceipt(value, bookingId) {
  const row = record(value), target = catalogId(row.bookingId);
  if (target !== bookingId) invalidCatalog();
  return Object.freeze({ id: catalogId(row.id), bookingId: target, resultVersion: integer(row.resultVersion, 1, 2147483647) });
}
export {
  bookingChangeInput,
  bookingChangeReceipt
};
