const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const MONEY = /^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/;
export function moneyCents(value) {
  if (typeof value !== 'string' || !MONEY.test(value)) throw new Error('Giá từ 0 đến 999999999999.99, tối đa hai chữ số thập phân.');
  const [whole, fraction = ''] = value.split('.');return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
}
export function formatComboCents(value) {
  const fraction = value % 100n;
  return (value / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (fraction ? ',' + fraction.toString().padStart(2, '0') : '') + ' ₫';
}
export function comboPayload(form) {
  const name = form.name.trim(), description = form.description.trim(), price = form.price.trim();
  if (!name || name.length > 160) throw new Error('Tên combo từ 1 đến 160 ký tự.');
  if (description.length > 4000) throw new Error('Mô tả tối đa 4000 ký tự.');
  moneyCents(price);
  if (typeof form.active !== 'boolean') throw new Error('Chọn trạng thái combo.');
  if (!Array.isArray(form.members) || !form.members.length || form.members.length > 100 || new Set(form.members.map(item => item.serviceId)).size !== form.members.length) throw new Error('Chọn từ 1 đến 100 dịch vụ khác nhau.');
  const members = form.members.map((item, sortOrder) => {
    if (!UUID.test(item.serviceId) || item.variantId && !UUID.test(item.variantId)) throw new Error('Dịch vụ hoặc lựa chọn chưa hợp lệ.');
    if (!/^\d+$/.test(String(item.quantity)) || Number(item.quantity) < 1 || Number(item.quantity) > 100) throw new Error('Số lượng mỗi dịch vụ là số nguyên từ 1 đến 100.');
    return {serviceId: item.serviceId, ...(item.variantId ? {variantId: item.variantId} : {}), quantity: Number(item.quantity), sortOrder};
  });
  if (members.reduce((sum, item) => sum + item.quantity, 0) > 100) throw new Error('Tổng số lượt dịch vụ không quá 100.');
  return {name, description, price, active: form.active, members};
}
export function comboSummary(form) {
  let original = 0n, durationMinutes = 0, totalUnits = 0;
  for (const member of form.members) {
    if (!/^\d+$/.test(String(member.quantity)) || Number(member.quantity) < 1 || Number(member.quantity) > 100) return null;
    const option = member.variantId ? member.variant : member.service;
    if (!option || !Number.isInteger(option.durationMinutes) || option.durationMinutes < 1) return null;
    try {original += moneyCents(String(option.price)) * BigInt(member.quantity);} catch {return null;}
    durationMinutes += option.durationMinutes * Number(member.quantity);totalUnits += Number(member.quantity);
  }
  let price = null;try {price = moneyCents(form.price.trim());} catch {/* The service totals are still useful before a combo price is entered. */}
  return {original, price, saving: price === null ? null : original > price ? original - price : 0n, aboveOriginal: price !== null && price > original, durationMinutes, totalUnits};
}
