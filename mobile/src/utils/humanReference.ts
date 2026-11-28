// Display only: API commands, navigation and URLs retain their original IDs.
const UUID = /^(?:BB-)?([0-9a-f]{8})-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function bookingReference(value: unknown, startAt?: string | null): string {
  const row = value && typeof value === 'object' ? value as Record<string, unknown> : null;
  const code = row?.bookingCode || row?.bookingId || row?.id || value;
  if (typeof code !== 'string' || !code) return 'Lịch hẹn';
  const match = UUID.exec(code);
  if (!match) return code;
  const dateValue = row?.startAt || startAt;
  const date = new Date(typeof dateValue === 'string' ? dateValue : '');
  let day = '';
  if (Number.isFinite(date.getTime())) {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: '2-digit' }).formatToParts(date);
    day = ['day', 'month', 'year'].map(type => parts.find(part => part.type === type)?.value || '').join('') + '-';
  }
  return 'LH-' + day + match[1].toUpperCase();
}

export function recurringPlanReference(value: unknown): string {
  if (typeof value !== 'string' || !value) return 'Lịch định kỳ';
  const match = UUID.exec(value);
  return match ? 'KH-' + match[1].toUpperCase() : value;
}
