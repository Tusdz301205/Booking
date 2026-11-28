const MONEY = /^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/;
const UUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

export function promotionTargets(form) {
  if (!['ALL', 'SELECTED'].includes(form.targetMode)) throw new Error('Chọn đối tượng áp dụng hợp lệ.');
  const ids = values => {
    if (!Array.isArray(values) || values.some(id => typeof id !== 'string' || !UUID.test(id))) throw new Error('Đối tượng áp dụng chưa hợp lệ.');
    const result = values.map(id => id.toLowerCase());
    if (new Set(result).size !== result.length) throw new Error('Đối tượng áp dụng bị trùng.');
    return result;
  };
  const serviceIds = ids(form.serviceIds), comboIds = ids(form.comboIds), count = serviceIds.length + comboIds.length;
  if (count > 100 || (form.targetMode === 'ALL' ? count !== 0 : count === 0)) throw new Error('Chế độ chọn cụ thể cần từ 1 đến 100 dịch vụ/combo; toàn bộ phạm vi không có lựa chọn riêng.');
  return {targetMode: form.targetMode, serviceIds, comboIds};
}

export function promotionInstant(value) {
  const parts = /^(\d{4}-\d{2}-\d{2})T((?:[01]\d|2[0-3]):[0-5]\d)(?::([0-5]\d)(?:\.(\d{1,3}))?)?$/.exec(value);
  if (!parts || Number(value.slice(0, 4)) < 1) throw new Error('Chọn ngày và giờ hợp lệ tại TP. Hồ Chí Minh.');
  const local = `${parts[1]}T${parts[2]}:${parts[3] ?? '00'}.${(parts[4] ?? '').padEnd(3, '0')}`, instant = new Date(local + '+07:00');
  if (!Number.isFinite(+instant) || new Date(+instant + 7 * 3600000).toISOString().slice(0, -1) !== local) throw new Error('Ngày hoặc giờ chưa hợp lệ.');
  return local + '+07:00';
}

export function promotionLocal(value) {
  const date = new Date(value);
  return Number.isFinite(+date) ? new Date(+date + 7 * 3600000).toISOString().slice(0, -1).replace(/\.000$/, '') : '';
}

export function promotionMetadata(form) {
  const name = form.name.trim(), value = form.value.trim();
  if (!name || name.length > 160) throw new Error('Tên khuyến mãi cần từ 1 đến 160 ký tự.');
  if (!['FIXED', 'PERCENT'].includes(form.type) || !MONEY.test(value)) throw new Error('Nhập giá trị giảm hợp lệ, tối đa 999999999999.99 với hai chữ số thập phân.');
  const [whole, fraction = ''] = value.split('.'), cents = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  if (form.type === 'PERCENT' && cents > 10000n) throw new Error('Phần trăm giảm cần từ 0 đến 100.');
  if (typeof form.active !== 'boolean' || typeof form.autoApply !== 'boolean') throw new Error('Trạng thái khuyến mãi chưa hợp lệ.');
  const startsAt = promotionInstant(form.startsAt), endsAt = promotionInstant(form.endsAt);
  if (+new Date(endsAt) <= +new Date(startsAt)) throw new Error('Thời điểm kết thúc phải sau thời điểm bắt đầu.');
  const code = (form.code ?? '').trim().toUpperCase();
  if (code && !/^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(code)) throw new Error('Mã cần 3–32 ký tự gồm chữ, số, dấu gạch ngang hoặc gạch dưới.');
  return {name, type: form.type, value, startsAt, endsAt, active: form.active, autoApply: form.autoApply, ...(form.code === undefined ? {} : {code:code || null})};
}
