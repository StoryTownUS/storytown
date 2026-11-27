/* LOCK — PRODUCTION BUILD PASSES (owner GO 2026-11-14). See LOCKS.md row 2026-11-14.
   `tsc --noEmit` passed while `next build --webpack` failed: Next's per-file route check
   (next/dist/build/webpack/plugins/next-types-plugin) only allows Next's own export names in
   app/ page / layout / route files — any helper, list or type-guard exported from one is a
   build error ("VIDEO_PROVIDER_CATALOG is not assignable to never"). Helpers live in a sibling
   module (e.g. `route-helpers.ts`) and the route imports them.
   Same build also rejects a 'use client' / 'use server' directive that isn't the file's first
   statement (an import slipped above it). Both are caught here in ~1 s without a full build;
   the full proof is `npm run check:build`. */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

const ROOT = join(__dirname, '..', '..');
const APP = join(ROOT, 'src', 'app');

// Mirrors next-types-plugin's checkFields<Diff<{...}>> lists (Next 16.4).
const COMMON = ['config', 'generateStaticParams', 'instant', 'prefetch', 'ensureStatic', 'unstable_dynamicStaleTime',
  'revalidate', 'dynamic', 'dynamicParams', 'fetchCache', 'preferredRegion', 'runtime', 'maxDuration'];
const ROUTE_OK = new Set([...COMMON, 'GET', 'HEAD', 'OPTIONS', 'POST', 'PUT', 'DELETE', 'PATCH']);
const PAGE_OK = new Set([...COMMON, 'default', 'unstable_paramMatching', 'unstable_generateParamMatching',
  'metadata', 'generateMetadata', 'viewport', 'generateViewport']);

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) { if (!e.name.startsWith('_')) walk(join(dir, e.name), out); } // _private folders aren't routes
    else if (/^(page|layout|route)\.(ts|tsx|js|jsx|mjs)$/.test(e.name)) out.push(join(dir, e.name));
  }
  return out;
}

/** Runtime (value) export names — type-only exports don't exist at runtime, so Next ignores them. */
function valueExports(sf: ts.SourceFile): string[] {
  const names: string[] = [];
  const has = (n: ts.Node, k: ts.SyntaxKind) => ts.canHaveModifiers(n) && !!ts.getModifiers(n)?.some((m) => m.kind === k);
  for (const st of sf.statements) {
    if (ts.isExportAssignment(st)) { names.push('default'); continue; }
    if (ts.isExportDeclaration(st)) {
      if (st.isTypeOnly) continue;
      if (!st.exportClause) { names.push(`* from ${st.moduleSpecifier?.getText(sf)}`); continue; }
      if (ts.isNamedExports(st.exportClause))
        for (const el of st.exportClause.elements) if (!el.isTypeOnly) names.push(el.name.text);
      continue;
    }
    if (!has(st, ts.SyntaxKind.ExportKeyword)) continue;
    if (ts.isInterfaceDeclaration(st) || ts.isTypeAliasDeclaration(st)) continue;
    if (has(st, ts.SyntaxKind.DefaultKeyword)) { names.push('default'); continue; }
    if (ts.isVariableStatement(st))
      for (const d of st.declarationList.declarations) names.push(d.name.getText(sf));
    else if ((ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st) || ts.isEnumDeclaration(st)) && st.name)
      names.push(st.name.text);
  }
  return names;
}

function srcFiles(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) { if (e.name !== 'node_modules' && e.name !== '__tests__') srcFiles(join(dir, e.name), out); }
    else if (/\.(ts|tsx)$/.test(e.name) && !e.name.endsWith('.d.ts')) out.push(join(dir, e.name));
  }
  return out;
}

describe('LOCK: production build passes (2026-11-14)', () => {
  it('app/ page, layout and route files export only the names Next allows', () => {
    const bad: string[] = [];
    for (const f of walk(APP)) {
      const ok = /[/\\]route\.[^.]+$/.test(f) ? ROUTE_OK : PAGE_OK;
      const sf = ts.createSourceFile(f, readFileSync(f, 'utf8'), ts.ScriptTarget.Latest, true);
      for (const n of valueExports(sf)) if (!ok.has(n)) bad.push(`${relative(ROOT, f)}: ${n}`);
    }
    expect(bad, 'move these into a sibling module and import them').toEqual([]);
  });

  it("a 'use client' / 'use server' file directive is the file's first statement", () => {
    const bad: string[] = [];
    for (const f of srcFiles(join(ROOT, 'src'))) {
      const text = readFileSync(f, 'utf8');
      if (!/^\s*['"]use (client|server)['"]/m.test(text)) continue;
      const sf = ts.createSourceFile(f, text, ts.ScriptTarget.Latest, false);
      sf.statements.forEach((st, i) => {
        if (i > 0 && ts.isExpressionStatement(st) && ts.isStringLiteral(st.expression)
          && /^use (client|server)$/.test(st.expression.text)
          && !sf.statements.slice(0, i).every((p) => ts.isExpressionStatement(p) && ts.isStringLiteral(p.expression)))
          bad.push(relative(ROOT, f));
      });
    }
    expect(bad, "move the directive above every import").toEqual([]);
  });

  it('the guard actually sees exports (self-check)', () => {
    const sf = ts.createSourceFile('x.ts', `export const GET = 1; export const helper = 2; export type T = 1;
      export { a as b }; export default 3; export async function POST() {}`, ts.ScriptTarget.Latest, true);
    expect(valueExports(sf)).toEqual(['GET', 'helper', 'b', 'default', 'POST']);
  });
});
