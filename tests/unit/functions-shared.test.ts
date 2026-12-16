import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const copies = ['money.ts', 'finance-metrics.ts', 'bodywork.ts', 'hr.ts'];

describe('functions/src/shared es copia exacta de src/lib', () => {
  it.each(copies)('%s', (name) => {
    const original = readFileSync(join(root, 'src/lib', name), 'utf8');
    const copy = readFileSync(join(root, 'functions/src/shared', name), 'utf8');
    expect(copy === original, `functions/src/shared/${name} difiere de src/lib/${name}. Corre: cp src/lib/${name} functions/src/shared/${name}`).toBe(true);
  });
});
