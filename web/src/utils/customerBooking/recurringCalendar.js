// Selectively adapted from Mobile pure recurring contract; CW-T006A.
import { integer, invalidCatalog, record } from "./catalogContract.js";
function day(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value + "T00:00:00Z")) || (/* @__PURE__ */ new Date(value + "T00:00:00Z")).toISOString().slice(0, 10) !== value) invalidCatalog(400);
  return value;
}
function recurringCalendar(value) {
  try {
    const row = record(value);
    if (Object.keys(row).some((key) => !["frequency", "startDate", "preferredTime", "occurrenceCount", "endDate"].includes(key)) || !["WEEKLY", "BIWEEKLY", "MONTHLY"].includes(row.frequency) || typeof row.preferredTime !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(row.preferredTime)) invalidCatalog(400);
    const startDate = day(row.startDate), endDate = row.endDate === void 0 ? void 0 : day(row.endDate);
    const frequency = row.frequency, occurrenceCount = integer(row.occurrenceCount, 1, 12);
    if (endDate !== void 0 && endDate < startDate) invalidCatalog(400);
    const base = /* @__PURE__ */ new Date(startDate + "T00:00:00Z"), starts = [];
    for (let ordinal = 0; ordinal < occurrenceCount; ordinal++) {
      const date = new Date(base);
      if (frequency === "MONTHLY") {
        date.setUTCMonth(base.getUTCMonth() + ordinal, 1);
        const last = new Date(date);
        last.setUTCMonth(date.getUTCMonth() + 1, 0);
        date.setUTCDate(Math.min(base.getUTCDate(), last.getUTCDate()));
      } else date.setUTCDate(base.getUTCDate() + ordinal * (frequency === "WEEKLY" ? 7 : 14));
      const localDay = date.toISOString().slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(localDay) || endDate !== void 0 && localDay > endDate) invalidCatalog(400);
      const start = (/* @__PURE__ */ new Date(localDay + "T" + row.preferredTime + ":00+07:00")).toISOString();
      if (!/^\d{4}-/.test(start)) invalidCatalog(400);
      starts.push(start);
    }
    return Object.freeze({
      frequency,
      startDate,
      preferredTime: row.preferredTime,
      occurrenceCount,
      ...endDate === void 0 ? {} : { endDate },
      starts: Object.freeze(starts)
    });
  } catch {
    return invalidCatalog(400);
  }
}
export {
  recurringCalendar
};
