import { Prisma } from '../../src/generated/prisma/client.ts';
import type { FieldSpec, TableSpec } from './schema.ts';

export type SeedRow = Record<string, unknown>;

export function decodeCopy(value: string): string | null {
  if (value === '\\N') return null;
  const input = Buffer.from(value, 'utf8'), bytes: number[] = [];
  for (let i = 0; i < input.length; i++) {
    if (input[i] !== 92) { bytes.push(input[i]); continue; }
    if (++i >= input.length) throw new Error('Incomplete COPY escape');
    const rest = input.subarray(i).toString('latin1');
    const octal = /^[0-7]{1,3}/.exec(rest)?.[0], hex = /^x([0-9a-fA-F]{1,2})/.exec(rest);
    if (octal) { bytes.push(parseInt(octal, 8) & 255); i += octal.length - 1; }
    else if (hex) { bytes.push(parseInt(hex[1], 16)); i += hex[0].length - 1; }
    else bytes.push(({ 116: 9, 110: 10, 114: 13, 98: 8, 102: 12, 118: 11 } as Record<number, number>)[input[i]] ?? input[i]);
  }
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Uint8Array.from(bytes));
}

function timestamp(value: string): string {
  const normalized = /^\d{4}-\d\d-\d\d$/.test(value) ? value + 'T00:00:00.000Z'
    : value.replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00').replace(/([+-]\d{2})(\d{2})$/, '$1:$2');
  const date = new Date(normalized);
  if (!Number.isFinite(date.getTime())) throw new Error('Invalid DateTime in snapshot');
  return date.toISOString();
}

export function copyValue(raw: string | null, field: FieldSpec): unknown {
  if (raw === null) {
    if (!field.nullable) throw new Error(`NULL in required field ${field.name}`);
    return null;
  }
  if (field.enumValues) {
    if (!field.enumValues.includes(raw)) throw new Error(`Invalid enum for ${field.name}`);
    return raw;
  }
  switch (field.type) {
    case 'DateTime': return timestamp(raw);
    case 'Boolean':
      if (!['t', 'f'].includes(raw)) throw new Error(`Invalid boolean for ${field.name}`);
      return raw === 't';
    case 'Int': {
      const value = Number(raw);
      if (!/^-?\d+$/.test(raw) || !Number.isInteger(value) || value < -2147483648 || value > 2147483647) throw new Error(`Invalid Int for ${field.name}`);
      return value;
    }
    case 'Float': {
      const value = Number(raw);
      if (!raw.trim() || !Number.isFinite(value)) throw new Error(`Invalid Float for ${field.name}`);
      return value;
    }
    case 'BigInt': {
      if (!/^-?\d+$/.test(raw) || BigInt(raw) < -(2n ** 63n) || BigInt(raw) >= 2n ** 63n) throw new Error(`Invalid BigInt for ${field.name}`);
      return BigInt(raw).toString();
    }
    case 'Decimal': {
      const value = new Prisma.Decimal(raw);
      if (!value.isFinite()) throw new Error(`Invalid Decimal for ${field.name}`);
      return value.toString();
    }
    // JSON text distinguishes SQL NULL from the JSON value null.
    case 'Json': JSON.parse(raw); return raw;
    default: return raw;
  }
}

export function prismaRow(row: SeedRow, table: TableSpec): SeedRow {
  return Object.fromEntries(table.fields.map(field => {
    const value = row[field.name];
    const json = field.type === 'Json' && value !== null ? JSON.parse(value as string) : undefined;
    return [field.name, value === null ? field.type === 'Json' ? Prisma.DbNull : null
      : field.type === 'Json' ? json === null ? Prisma.JsonNull : json
      : field.type === 'DateTime' ? new Date(value as string)
      : field.type === 'BigInt' ? BigInt(value as string)
      : field.type === 'Decimal' ? new Prisma.Decimal(value as string) : value];
  }));
}

export function canonicalValue(value: unknown, field: FieldSpec): unknown {
  if (value === null) return null;
  if (field.type === 'DateTime') return timestamp(String(value));
  if (field.type === 'Decimal') return new Prisma.Decimal(String(value)).toString();
  if (field.type === 'BigInt') return BigInt(String(value)).toString();
  if (field.type === 'Json') return stableJson(typeof value === 'string' ? JSON.parse(value) : value);
  return value;
}

export function stableJson(value: unknown): string {
  const ordered = (v: unknown): unknown => Array.isArray(v) ? v.map(ordered)
    : v !== null && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, ordered(x)])) : v;
  return JSON.stringify(ordered(value));
}
