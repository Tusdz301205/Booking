/** Keep integer VND exact without relying on native Intl support for BigInt. */
export function formatVnd(value: string): string {
  const integer = BigInt(value).toString();
  return `${integer.replace(/\B(?=(\d{3})+(?!\d))/g, '.')} đ`;
}
