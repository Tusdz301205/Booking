import { BadRequestException } from '@nestjs/common';

export function normalizePromotionCode(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw new BadRequestException('Invalid promotion code');
  const code = value.trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(code)) throw new BadRequestException('Mã ưu đãi cần 3–32 ký tự: chữ, số, dấu gạch ngang hoặc gạch dưới.');
  return code;
}
