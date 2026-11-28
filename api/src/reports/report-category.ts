import { Prisma } from '../generated/prisma/client.js';

// Report labels only: do not rewrite tenant categories or purchased snapshots.
// Keep the whitelist explicit; unknown labels retain exact identity.
export function reportCategoryName(name: string | undefined): string | null {
  if (name === undefined) return null;
  return ['nail', 'làm móng'].includes(name.trim().toLowerCase()) ? 'Làm móng' : name;
}

export function reportCategorySql(column: 'c.name' | 'i.category_name_snapshot'): Prisma.Sql {
  // Only trusted column identifiers and fixed literals enter this expression.
  // Fixed literals also keep repeated SELECT/GROUP BY expressions identical.
  return Prisma.raw(`CASE WHEN lower(btrim(${column})) IN ('nail', 'làm móng') THEN 'Làm móng' ELSE ${column} END`);
}
