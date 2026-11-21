/* ═══════════════════════════════════════════════════════════════
   Client import graph lock (GRID-HONEST review fix, 2026-11-07).
   The browser bundle must never reach the server video router, the
   Bridge router or Node-only modules. tsc and vitest stay green when
   that happens; only the browser build breaks (blank app, every page
   500: "Can't resolve 'child_process'"). This walks the real import
   graph from client entry points — static imports, re-exports AND
   dynamic `import('…')` (a dynamic import is bundled too) — and fails
   on any forbidden file or Node built-in. `import type` / `export type`
   are skipped (erased at build, never bundled).
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const ROOT = path.resolve(__dirname, '..', '..');
const SRC = path.join(ROOT, 'src');

const ENTRIES = [
    'src/lib/assistant-director/ad-tools.ts',
    'src/lib/studio-bridge/cell-price.ts',
    'src/app/observability/ModelsView.tsx',
    'src/components/vpb/ltx/segment-provider-pick.ts',
    // Every other client-reachable file the GRID-HONEST branch added or changed.
    'src/lib/capability-keys.ts',
    'src/lib/capability-map.ts',
    'src/lib/menu-models.ts',
    'src/lib/observability/model-matrix-shape.ts',
    'src/lib/observability/model-matrix.ts',
    'src/lib/studio-bridge/browser-truth.ts',
    'src/lib/studio-bridge/cell-facts.ts',
    'src/lib/studio-bridge/cell-truth.ts',
    'src/lib/studio-bridge/key-access.ts',
    'src/lib/assistant-director/ad-model-catalog.ts',
];

const FORBIDDEN_FILES = [
    'src/lib/ai/video-router.ts',
    'src/lib/studio-bridge/routing.ts',
    'src/lib/studio-bridge/audio-transcode.ts',
];
const FORBIDDEN_BUILTINS = new Set(['fs', 'fs/promises', 'child_process', 'node:fs', 'node:fs/promises', 'node:child_process']);

/** Runtime import specifiers of one file, read from the TypeScript AST (so comments, strings and
 *  `typeof import('x')` type queries never count): static `import … from`, side-effect `import '…'`,
 *  `export … from`, and dynamic `import('…')`. Type-only forms are skipped (erased at build).
 *  A lazy `require()` is NOT an import (provider-utils' window-guarded diagLog is one, on main). */
export function runtimeSpecifiers(code: string): string[] {
    const sf = ts.createSourceFile('x.tsx', code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const out: string[] = [];
    const visit = (n: ts.Node) => {
        if (ts.isImportDeclaration(n) && ts.isStringLiteral(n.moduleSpecifier)) {
            const c = n.importClause;
            const typeOnly = !!c && (c.isTypeOnly || (!c.name && !!c.namedBindings && ts.isNamedImports(c.namedBindings)
                && c.namedBindings.elements.length > 0 && c.namedBindings.elements.every(e => e.isTypeOnly)));
            if (!typeOnly) out.push(n.moduleSpecifier.text);
        } else if (ts.isExportDeclaration(n) && n.moduleSpecifier && ts.isStringLiteral(n.moduleSpecifier)) {
            const typeOnly = n.isTypeOnly || (!!n.exportClause && ts.isNamedExports(n.exportClause)
                && n.exportClause.elements.length > 0 && n.exportClause.elements.every(e => e.isTypeOnly));
            if (!typeOnly) out.push(n.moduleSpecifier.text);
        } else if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword) {
            const a = n.arguments[0];
            if (a && (ts.isStringLiteral(a) || ts.isNoSubstitutionTemplateLiteral(a))) out.push(a.text);
        }
        ts.forEachChild(n, visit);
    };
    visit(sf);
    return out;
}

function resolveSpec(fromFile: string, spec: string): string | null {
    let base: string;
    if (spec.startsWith('@/')) base = path.join(SRC, spec.slice(2));
    else if (spec.startsWith('.')) base = path.resolve(path.dirname(fromFile), spec);
    else return null;                                              // a package / built-in
    const tries = [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')];
    for (const t of tries) if (fs.existsSync(t) && fs.statSync(t).isFile() && /\.(ts|tsx)$/.test(t)) return t;
    return null;                                                    // json / css / missing — not code we walk
}

interface Hit { file: string; via: string[] }

function walk(entry: string): { reached: Map<string, string[]>; builtins: Hit[] } {
    const reached = new Map<string, string[]>();                   // file → chain from entry
    const builtins: Hit[] = [];
    const start = path.join(ROOT, entry);
    const stack: [string, string[]][] = [[start, [entry]]];
    while (stack.length) {
        const [file, chain] = stack.pop()!;
        if (reached.has(file)) continue;
        reached.set(file, chain);
        const code = fs.readFileSync(file, 'utf8');
        for (const spec of runtimeSpecifiers(code)) {
            if (FORBIDDEN_BUILTINS.has(spec)) { builtins.push({ file: spec, via: chain }); continue; }
            const next = resolveSpec(file, spec);
            if (next && !reached.has(next)) stack.push([next, [...chain, path.relative(ROOT, next)]]);
        }
    }
    return { reached, builtins };
}

describe('client import graph — no server router / Node built-ins in the browser bundle', () => {
    it('the walker sees static, re-export and dynamic imports, and skips type-only ones, comments and strings', () => {
        const specs = runtimeSpecifiers([
            `import { a } from './a';`,
            `import type { B } from './b';`,
            `import { type C } from './c';`,
            `export { d } from './d';`,
            `export type { E } from './e';`,
            `const f = await import('./f');`,
            `import './g';`,
            `// import { h } from './h';`,
            `const msg = "import '@/never/counted'";`,
            `let t: typeof import('fs');`,
        ].join('\n'));
        expect(specs.sort()).toEqual(['./a', './d', './f', './g']);
    });

    for (const entry of ENTRIES) {
        it(`${entry} never reaches the server router or fs / child_process`, () => {
            const { reached, builtins } = walk(entry);
            const bad: string[] = [];
            for (const f of FORBIDDEN_FILES) {
                const chain = reached.get(path.join(ROOT, f));
                if (chain) bad.push(`${f}  ←  ${chain.join(' → ')}`);
            }
            for (const b of builtins) bad.push(`'${b.file}'  ←  ${b.via.join(' → ')}`);
            expect(bad, `client code pulls server-only code into the browser:\n${bad.join('\n')}`).toEqual([]);
        }, 30_000); // a whole-graph walk: ad-tools.ts alone takes 3.5–5.6 s when the machine is busy (was flaking at the 5 s default)
    }
});
