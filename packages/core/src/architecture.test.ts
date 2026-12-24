// Enforces the architecture rules in CLAUDE.md and spec section 5.4.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'node_modules' || entry.name === 'dist' ? [] : sourceFiles(path);
    return /\.(ts|tsx)$/.test(entry.name) ? [path] : [];
  });
}

/** Package names imported by non-test source files under a folder. */
function imports(folder: string): string[] {
  const found = new Set<string>();
  for (const file of sourceFiles(join(ROOT, folder))) {
    if (/\.test\.tsx?$/.test(file)) continue;
    const text = readFileSync(file, 'utf8');
    for (const match of text.matchAll(/(?:from|import)\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      const specifier = (match[1] ?? match[2])!;
      if (!specifier.startsWith('.')) found.add(specifier);
    }
  }
  return [...found].sort();
}

const dependencies = (folder: string) =>
  Object.keys(
    (JSON.parse(readFileSync(join(ROOT, folder, 'package.json'), 'utf8')) as { dependencies?: object }).dependencies ?? {},
  ).sort();

describe('architecture', () => {
  it('core is plain TypeScript: no server, interface, database or Node imports', () => {
    expect(imports('packages/core/src')).toEqual(['@ffr/records', 'zod']);
    expect(dependencies('packages/core')).toEqual(['@ffr/records', 'zod']);
  });

  it('the contract stands alone', () => {
    expect(imports('packages/contract/src')).toEqual(['@ffr/records', 'zod']);
    expect(dependencies('packages/contract')).toEqual(['@ffr/records', 'zod']);
    expect(imports('packages/records/src')).toEqual(['zod']);
  });

  it('the interface reaches the application only through the contract', () => {
    const used = imports('apps/web/src');
    expect(used).toContain('@ffr/contract');
    expect(used.filter((name) => name.startsWith('@ffr/'))).toEqual(['@ffr/contract']);
    expect(dependencies('apps/web').filter((name) => name.startsWith('@ffr/'))).toEqual(['@ffr/contract']);
  });

  it('only the storage package talks to the database', () => {
    for (const folder of ['packages/core/src', 'packages/records/src', 'packages/contract/src', 'apps/server/src', 'apps/web/src']) {
      expect(imports(folder).filter((name) => /drizzle|pglite/.test(name))).toEqual([]);
    }
  });

  it('only the server shell talks to the model provider', () => {
    for (const folder of ['packages/core/src', 'packages/records/src', 'packages/contract/src', 'packages/storage/src', 'apps/web/src']) {
      expect(imports(folder).filter((name) => name.includes('anthropic'))).toEqual([]);
    }
  });
});
