// Scalar mappings come from the current schema, replacing the old 48-model copy.
export interface FieldSpec {
  name: string;
  column: string;
  type: string;
  nullable: boolean;
  enumValues?: string[];
}
export interface TableSpec {
  model: string | null;
  schema: string;
  table: string;
  fields: FieldSpec[];
}

export function schemaTables(schema: string): TableSpec[] {
  const enums = new Map([...schema.matchAll(/^enum (\w+) \{([^}]+)\}/gm)].map(m =>
    [m[1], m[2].split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith('//'))]));
  const scalarTypes = new Set(['String', 'Int', 'BigInt', 'Float', 'Decimal', 'Boolean', 'DateTime', 'Json', ...enums.keys()]);
  const models = [...schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)];
  const names = new Set(models.map(m => m[1]));
  return models.map(m => {
    const fields: FieldSpec[] = [];
    for (const line of m[2].split(/\r?\n/)) {
      const text = line.trim();
      if (!text || text.startsWith('//') || text.startsWith('@@')) continue;
      const field = /^(\w+)\s+(\w+)(\?|\[\])?(.*)$/.exec(text);
      if (!field || !scalarTypes.has(field[2]) && !names.has(field[2])) throw new Error(`Unsupported schema field in ${m[1]}`);
      if (names.has(field[2])) continue;
      if (field[3] === '[]') throw new Error(`Scalar lists require a seed converter: ${m[1]}.${field[1]}`);
      fields.push({ name: field[1], column: /@map\("([^"]+)"\)/.exec(field[4])?.[1] ?? field[1],
        type: field[2], nullable: field[3] === '?', ...(enums.has(field[2]) ? { enumValues: enums.get(field[2]) } : {}) });
    }
    return { model: m[1], schema: /@@schema\("([^"]+)"\)/.exec(m[2])?.[1] ?? 'public',
      table: /@@map\("([^"]+)"\)/.exec(m[2])?.[1] ?? m[1], fields };
  });
}

// AI remains a SQL-owned module. Its original DDL is versioned in migrations.
export const aiTable: TableSpec = {
  model: null, schema: 'glowme_ml', table: 'review_absa_analyses',
  fields: [
    ['id', 'String', false], ['review_id', 'String', false], ['model_id', 'String', false],
    ['checkpoint_sha256', 'String', false], ['taxonomy_version', 'String', false],
    ['preprocessing_version', 'String', false], ['status', 'String', false], ['source', 'String', false],
    ['attempts', 'Int', false], ['available_at', 'DateTime', false], ['locked_until', 'DateTime', true],
    ['error_retryable', 'Boolean', false], ['error_code', 'String', true], ['error_detail', 'String', true],
    ['text_sha256', 'String', true], ['service_quality', 'String', true], ['staff_attitude', 'String', true],
    ['wait_time', 'String', true], ['price', 'String', true], ['probabilities', 'Json', true],
    ['n_tokens', 'Int', true], ['truncated', 'Boolean', true], ['requested_at', 'DateTime', false],
    ['started_at', 'DateTime', true], ['completed_at', 'DateTime', true],
    ['created_at', 'DateTime', false], ['updated_at', 'DateTime', false],
  ].map(([column, type, nullable]) => ({ name: column as string, column: column as string, type: type as string, nullable: nullable as boolean })),
};
