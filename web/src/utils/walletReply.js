const invalid = () => {throw Object.assign(new Error('Dữ liệu ví chưa hợp lệ. Hãy tải lại ví.'), {code: 'INVALID_WALLET_REPLY'});};
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value) ? value : invalid();
const isAmount = value => typeof value === 'string' && /^(?:0|[1-9][0-9]{0,18})$/.test(value);
const amount = value => isAmount(value) ? value : invalid();
const text = (value, maximum = 200) => typeof value === 'string' && value.length > 0 && value.length <= maximum && !/[\u0000-\u001f]/.test(value) ? value : invalid();
const choice = (value, choices) => choices.includes(value) ? value : invalid();
const instant = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value)) ? value : invalid();
const rows = (value, maximum = 20) => Array.isArray(value) && value.length <= maximum ? value : invalid();
const flag = value => value === undefined || typeof value === 'boolean' ? value : invalid();
const distinct = items => {if (new Set(items.map(item => item.id)).size !== items.length) invalid(); return Object.freeze(items);};

export function formatWalletMoney(value) {
  const raw = typeof value === 'bigint' && value >= 0n ? value.toString() : value;
  return isAmount(raw) ? new Intl.NumberFormat('vi-VN').format(BigInt(raw)) + ' đ' : '—';
}

export function parseWalletTopUp(value, scope = 'LIVE_LAB') {
  const item = object(value);
  const provider = choice(item.provider, scope === 'LIVE_LAB' ? ['SEPAY_LIVE'] : ['MOCK', 'SEPAY', 'SEPAY_TEST', 'SEPAY_LIVE']);
  let qrUrl = null;
  if (item.qrUrl != null) {
    qrUrl = text(item.qrUrl, 4096);
    let url;
    try {url = new URL(qrUrl);} catch {invalid();}
    if (url.protocol !== 'https:' || url.username || url.password) invalid();
  }
  const receiver = item.receiverSnapshot == null ? null : object(item.receiverSnapshot);
  if (qrUrl && !receiver) invalid();
  const receipts = item.receipts === undefined ? [] : rows(item.receipts, 1000).map(value => {
    const receipt = object(value);
    return Object.freeze({id: text(receipt.id, 128), reviewReason: receipt.reviewReason == null ? null : text(receipt.reviewReason, 1000)});
  });
  return Object.freeze({id: text(item.id, 128), provider, amountVnd: amount(item.amountVnd), code: text(item.code, 128),
    status: choice(item.status, ['PENDING', 'SUCCESS', 'FAILED', 'EXPIRED']), expiresAt: instant(item.expiresAt), qrUrl,
    receiverSnapshot: receiver ? Object.freeze({accountName: text(receiver.accountName), bankCode: text(receiver.bankCode, 32), accountNumber: text(receiver.accountNumber, 64)}) : null,
    receipts: distinct(receipts)});
}

/** Project the complete customer-wallet DTO before any balance or QR reaches render. */
export function parseWalletReply(value) {
  const data = object(value), wallet = object(data.wallet), scope = choice(wallet.scope, ['LIVE_LAB', 'DEMO']);
  if (data.internalTest !== false || data.simulation !== (scope === 'DEMO') || !Number.isSafeInteger(data.total) || data.total < 0) invalid();
  const history = rows(data.history).map(value => {
    const item = object(value);
    const availableAfterVnd = item.availableAfterVnd == null ? null : amount(item.availableAfterVnd);
    const heldAfterVnd = item.heldAfterVnd == null ? null : amount(item.heldAfterVnd);
    if ((availableAfterVnd === null) !== (heldAfterVnd === null)) invalid();
    return Object.freeze({id: text(item.id, 128), kind: choice(item.kind, ['TOPUP', 'HOLD', 'REFUND', 'RELEASE']),
      amountVnd: amount(item.amountVnd), createdAt: instant(item.createdAt), availableAfterVnd, heldAfterVnd});
  });
  if (history.length > data.total) invalid();
  let topUpLimits = null;
  if (data.topUpLimits != null) {
    const limits = object(data.topUpLimits);
    topUpLimits = Object.freeze({minimum: amount(limits.minimum), maximum: amount(limits.maximum)});
    if (BigInt(topUpLimits.minimum) < 1n || BigInt(topUpLimits.minimum) > BigInt(topUpLimits.maximum)) invalid();
  }
  const topUpAvailable = flag(data.topUpAvailable);
  if (topUpAvailable && !topUpLimits) invalid();
  return Object.freeze({internalTest: false, simulation: data.simulation, topUpAvailable, topUpProvider: choice(data.topUpProvider??(scope==='DEMO'?'MOCK':'SEPAY_LIVE'),['MOCK','SEPAY_TEST','SEPAY_LIVE']), topUpLimits,
    wallet: Object.freeze({scope, availableVnd: amount(wallet.availableVnd), heldVnd: amount(wallet.heldVnd)}),
    history: distinct(history), topUps: distinct(rows(data.topUps).map(item => parseWalletTopUp(item, scope))), total: data.total});
}

export function parseWalletTopUpReply(value) {
  const data = object(value);
  if (data.internalTest !== false || typeof data.simulation !== 'boolean') invalid();
  return Object.freeze({internalTest: false, simulation: data.simulation, topUp: parseWalletTopUp(data.topUp,data.simulation?'DEMO':'LIVE_LAB')});
}
