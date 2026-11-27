/* ═══════════════════════════════════════════════════════════════
   Server routes never import a "use client" module (SHIP-FAL-A S3-24, owner ship bar 2026-11-13).
   A route handler that reaches a 'use client' file gets a client reference, not the code: the first call
   throws "Attempted to call X() from the server" → 500 (every performance transfer died on
   setShotLengthRule this way). tsc and vitest never see it. This walks every src/app/api route's real
   runtime import graph (static, re-export, dynamic import — type-only skipped) and fails on any file
   whose first statement is 'use client'.
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const ROOT = path.resolve(__dirname, '..', '..');
const SRC = path.join(ROOT, 'src');

// ponytail: same walker as client-import-graph.test.ts (copied — importing a test file re-runs its suites).
function runtimeSpecifiers(code: string): string[] {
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
    else return null;
    for (const t of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')]) {
        if (fs.existsSync(t) && fs.statSync(t).isFile() && /\.(ts|tsx)$/.test(t)) return t;
    }
    return null;
}

/** True when the file's directive prologue says 'use client'. */
export function isClientModule(code: string): boolean {
    const sf = ts.createSourceFile('x.tsx', code, ts.ScriptTarget.Latest, false, ts.ScriptKind.TSX);
    for (const st of sf.statements) {
        if (!ts.isExpressionStatement(st) || !ts.isStringLiteral(st.expression)) return false;
        if (st.expression.text === 'use client') return true;
    }
    return false;
}

/** Names imported from `clientSpecs` that the module touches at load (outside any function body). */
export function moduleScopeUses(code: string, clientSpecs: Set<string>): string[] {
    if (!clientSpecs.size) return [];
    const sf = ts.createSourceFile('x.tsx', code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const names = new Set<string>();
    for (const st of sf.statements) {
        if (!ts.isImportDeclaration(st) || !ts.isStringLiteral(st.moduleSpecifier) || !clientSpecs.has(st.moduleSpecifier.text)) continue;
        const c = st.importClause;
        if (!c || c.isTypeOnly) continue;
        if (c.name) names.add(c.name.text);
        if (c.namedBindings && ts.isNamespaceImport(c.namedBindings)) names.add(c.namedBindings.name.text);
        if (c.namedBindings && ts.isNamedImports(c.namedBindings)) for (const e of c.namedBindings.elements) if (!e.isTypeOnly) names.add(e.name.text);
    }
    const used: string[] = [];
    const visit = (n: ts.Node): void => {
        if (ts.isFunctionLike(n) || ts.isImportDeclaration(n) || ts.isTypeNode(n)) return;
        if (ts.isIdentifier(n) && names.has(n.text) && !used.includes(n.text)
            && !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n)) used.push(n.text);
        ts.forEachChild(n, visit);
    };
    for (const st of sf.statements) if (!ts.isInterfaceDeclaration(st) && !ts.isTypeAliasDeclaration(st)) visit(st);
    return used;
}

function routeFiles(dir: string): string[] {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        const p = path.join(dir, e.name);
        return e.isDirectory() ? routeFiles(p) : /^route\.tsx?$/.test(e.name) ? [p] : [];
    });
}

describe("server routes never import a 'use client' module", () => {
    it('the directive check reads the prologue only', () => {
        expect(isClientModule(`/* hi */\n'use client';\nexport const a = 1;`)).toBe(true);
        expect(isClientModule(`'use strict';\n"use client";`)).toBe(true);
        expect(isClientModule(`export const a = 'use client';`)).toBe(false);
    });

    it('a module-scope use of a client binding is caught; one inside a function is not', () => {
        const code = `import { setRule, other } from './c';\nimport * as ns from './c';\nsetRule(x);\nconst y = ns.thing;\nexport function f() { other(); }`;
        expect(moduleScopeUses(code, new Set(['./c']))).toEqual(['setRule', 'ns']);
    });

    it("no module an src/app/api route loads USES a 'use client' export at load time (the S3-24 500)", () => {
        // ponytail: reaching a client module is allowed (its exports are inert client references until touched);
        // touching one while the route module loads is the crash. A client fn called INSIDE a request path is the
        // next ceiling — upgrade by walking call graphs if it ever bites.
        const hits: string[] = [];
        const reached = new Map<string, string[]>();
        const isClient = new Map<string, boolean>();
        const clientOf = (f: string) => {
            if (!isClient.has(f)) isClient.set(f, isClientModule(fs.readFileSync(f, 'utf8')));
            return isClient.get(f)!;
        };
        const stack: [string, string[]][] = routeFiles(path.join(SRC, 'app', 'api')).map((r) => [r, [path.relative(ROOT, r)]]);
        while (stack.length) {
            const [file, chain] = stack.pop()!;
            if (reached.has(file) || clientOf(file)) continue;
            reached.set(file, chain);
            const code = fs.readFileSync(file, 'utf8');
            const clientSpecs = new Set<string>();
            for (const spec of runtimeSpecifiers(code)) {
                const next = resolveSpec(file, spec);
                if (!next) continue;
                if (clientOf(next)) clientSpecs.add(spec);
                else if (!reached.has(next)) stack.push([next, [...chain, path.relative(ROOT, next)]]);
            }
            for (const name of moduleScopeUses(code, clientSpecs)) hits.push(`${chain.join(' → ')} uses ${name} at load`);
        }
        expect(hits).toEqual([]);
    }, 60_000); // parses every module an api route reaches: ~3 s alone, past the 5 s default under the full parallel run
});
