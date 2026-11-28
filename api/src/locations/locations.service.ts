import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { addressKit } from './addresskit.js';
export interface LocationQuery { page: number; limit: number; search?: string; provinceId?: string }
@Injectable()
export class LocationsService {
  constructor(private readonly prisma: PrismaService) {}
  async publicWards(query: LocationQuery) {
    const catalog = await addressKit.wards('79');
    const names = new Map(catalog.items.map(row => [row.code, row.name]));
    const normalize = (name: string) => name.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi');
    const byName = new Map<string, string[]>();
    for (const row of catalog.items) { const key = normalize(row.name); byName.set(key, [...(byName.get(key) ?? []), row.name]); }
    // Return existing internal IDs so service/branch filters keep their FK contract.
    // Only current AddressKit identities are discoverable; legacy rows stay intact.
    const rows = await this.prisma.client.ward.findMany({
      where: { province: { code: 'HCM' } },
      select: { id: true, code: true, name: true, provinceId: true },
    });
    const term = query.search?.trim().toLocaleLowerCase('vi') ?? '';
    // Older catalog codes (HCM-001, ...) are internal, not national codes.
    // Accept only an unambiguous exact normalized official name; never guess by substring.
    const items = rows.flatMap(row => {
      const matches = byName.get(normalize(row.name));
      const name = names.get(row.code) ?? (matches?.length === 1 ? matches[0] : undefined);
      return name ? [{ ...row, name }] : [];
    })
      .filter(row => !term || row.name.toLocaleLowerCase('vi').includes(term) || row.code.includes(term))
      .sort((a, b) => a.name.localeCompare(b.name, 'vi') || a.id.localeCompare(b.id));
    return { items: items.slice((query.page - 1) * query.limit, query.page * query.limit), total: items.length, page: query.page, limit: query.limit };
  }
  async provinces(query: LocationQuery) {
    const where = { code: 'HCM', ...(query.search ? { name: { contains: query.search, mode: 'insensitive' as const } } : {}) };
    const [items, total] = await this.prisma.client.$transaction([
      this.prisma.client.province.findMany({ where, select: { id: true, code: true, name: true }, skip: (query.page - 1) * query.limit, take: query.limit, orderBy: { id: 'asc' } }),
      this.prisma.client.province.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    return { items, total, page: query.page, limit: query.limit };
  }
  async districts(query: LocationQuery) {
    return this.prisma.client.$transaction(async tx => {
      const province = await tx.province.findFirst({ where: { code: 'HCM', ...(query.provinceId ? { id: query.provinceId } : {}) }, select: { id: true } });
      if (!province) {
        if (query.provinceId) throw new NotFoundException('Province not available');
        return { items: [], total: 0, page: query.page, limit: query.limit };
      }
      const where = { provinceId: province.id, ...(query.search ? { OR: [{ name: { contains: query.search, mode: 'insensitive' as const } }, { code: { contains: query.search, mode: 'insensitive' as const } }] } : {}) };
      const items = await tx.district.findMany({ where, select: { id: true, code: true, name: true, provinceId: true }, skip: (query.page - 1) * query.limit, take: query.limit, orderBy: [{ name: 'asc' }, { id: 'asc' }] });
      const total = await tx.district.count({ where });
      return { items, total, page: query.page, limit: query.limit };
    }, { isolationLevel: 'RepeatableRead' });
  }
  async wards(query: LocationQuery) {
    const province = await this.prisma.client.province.findFirst({ where: { code: 'HCM', ...(query.provinceId ? { id: query.provinceId } : {}) }, select: { id: true } });
    if (!province) {
      if (query.provinceId) throw new NotFoundException('Province not available');
      return { items: [], total: 0, page: query.page, limit: query.limit };
    }
    const where = { provinceId: province.id, ...(query.search ? { OR: [{ name: { contains: query.search, mode: 'insensitive' as const } }, { code: { contains: query.search, mode: 'insensitive' as const } }] } : {}) };
    const [items, total] = await this.prisma.client.$transaction([
      this.prisma.client.ward.findMany({ where, select: { id: true, code: true, name: true, provinceId: true }, skip: (query.page - 1) * query.limit, take: query.limit, orderBy: [{ name: 'asc' }, { id: 'asc' }] }),
      this.prisma.client.ward.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    return { items, total, page: query.page, limit: query.limit };
  }
}
