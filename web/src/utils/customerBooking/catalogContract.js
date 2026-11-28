// Selectively adapted from Mobile pure contract; no Mobile runtime imports. CW-T002A.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MONEY = /^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/;
function characterLength(value) {
  return value.length - (value.match(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g)?.length ?? 0) - (value.match(/[^\uFE0F\uFE0E][\uFE0F\uFE0E]/g)?.length ?? 0);
}
function invalidCatalog(status = 502) {
  throw Object.assign(new Error(status === 400 ? "B\u1ED9 l\u1ECDc ho\u1EB7c m\xE3 danh m\u1EE5c kh\xF4ng h\u1EE3p l\u1EC7." : "D\u1EEF li\u1EC7u danh m\u1EE5c ch\u01B0a h\u1EE3p l\u1EC7. Vui l\xF2ng th\u1EED l\u1EA1i."), { status });
}
function record(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalidCatalog();
  return value;
}
function catalogId(value, status = 502) {
  if (typeof value !== "string" || !UUID.test(value)) invalidCatalog(status);
  return value.toLowerCase();
}
function text(value, max = 5e3, nullable = false) {
  if (nullable && value === null) return null;
  if (typeof value !== "string" || characterLength(value) > max || !nullable && !value.trim()) invalidCatalog();
  return value;
}
function requiredText(value, max = 5e3) {
  return text(value, max);
}
function integer(value, min, max) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) invalidCatalog();
  return value;
}
function money(value, status = 502) {
  if (typeof value !== "string" || !MONEY.test(value)) invalidCatalog(status);
  return value;
}
function moneyCents(value) {
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
}
export {
  catalogId,
  integer,
  invalidCatalog,
  money,
  moneyCents,
  record,
  requiredText,
  text
};
