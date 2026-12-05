/* run-map-1: builds `run-map-tool-code.json` — AD tool key → the file + function it lives in — from the SOURCE
   (TypeScript's own parser, never hand-typed). NODE ONLY (reads files); never imported by the app.
   xray-link: each entry also names the X-Ray PART the tool runs in (buildToolPartMap, below).
   Regenerate: RUN_MAP_WRITE=1 npx vitest run src/__tests__/run-map-record-lock.test.ts
   The lock test fails while the committed JSON differs from a fresh build. */

import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

export interface CodeRef { file: string; symbol: string; line: number }

/** Where each AD tool is declared under `dir`. Repo-relative paths, sorted keys. Two shapes, as the code has them:
 *  1. an object literal `{ key: '<k>' | KEY_CONST, …, run … }`;
 *  2. a factory call `const setTrackMute = trackSwitch('setTrackMute', …)` / `fieldTool({ key: 'setLogline', … })`
 *     — only for keys in `wanted` (the registry's keys; a bare string argument is not a tool otherwise). */
export function buildToolCodeMap(repoRoot: string, wanted: ReadonlySet<string> = new Set(), dir = 'src/lib/assistant-director'): Record<string, CodeRef> {
    const out: Record<string, CodeRef> = {};
    const abs = path.join(repoRoot, dir);
    for (const name of fs.readdirSync(abs).sort()) {
        if (!name.endsWith('.ts') || name.endsWith('.test.ts') || name.endsWith('.d.ts')) continue;
        const file = `${dir}/${name}`;
        const src = ts.createSourceFile(file, fs.readFileSync(path.join(abs, name), 'utf8'), ts.ScriptTarget.Latest, true);
        const lineOf = (n: ts.Node) => src.getLineAndCharacterOfPosition(n.getStart()).line + 1;
        const put = (k: string, ref: CodeRef) => { if (!out[k]) out[k] = ref; };
        // `const MORE_TOOLS_KEY = 'listMoreTools'` → a `key: MORE_TOOLS_KEY` reads as the string.
        const consts = new Map<string, string>();
        const textOf = (e: ts.Expression | undefined): string | null =>
            !e ? null : ts.isStringLiteralLike(e) ? e.text : ts.isIdentifier(e) ? consts.get(e.text) ?? null : null;
        const holder = (node: ts.Node): string | null => {
            let up: ts.Node | undefined = node.parent;
            while (up && !ts.isVariableDeclaration(up) && !ts.isSourceFile(up)) up = up.parent;
            return up && ts.isVariableDeclaration(up) && ts.isIdentifier(up.name) ? up.name.text : null;
        };
        const keyProp = (o: ts.ObjectLiteralExpression) => o.properties.find((p): p is ts.PropertyAssignment =>
            ts.isPropertyAssignment(p) && ts.isIdentifier(p.name) && p.name.text === 'key');
        const visit = (node: ts.Node): void => {
            if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && ts.isStringLiteralLike(node.initializer)) {
                consts.set(node.name.text, node.initializer.text);
            }
            if (ts.isObjectLiteralExpression(node)) {
                const key = keyProp(node);
                const run = node.properties.find((p) => p.name && ts.isIdentifier(p.name) && p.name.text === 'run');
                const k = key ? textOf(key.initializer) : null;
                if (key && run && k) {
                    // symbol: `run: someFn` → someFn; else the variable holding the tool; else the key.
                    const symbol = ts.isPropertyAssignment(run) && ts.isIdentifier(run.initializer) ? run.initializer.text : holder(node) ?? k;
                    put(k, { file, symbol, line: lineOf(key) });
                }
            }
            if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && ts.isCallExpression(node.initializer)) {
                for (const a of node.initializer.arguments) {
                    const k = ts.isObjectLiteralExpression(a) ? textOf(keyProp(a)?.initializer) : textOf(a);
                    if (k && wanted.has(k)) put(k, { file, symbol: node.name.text, line: lineOf(node) });
                }
            }
            ts.forEachChild(node, visit);
        };
        visit(src);
    }
    return Object.fromEntries(Object.keys(out).sort().map((k) => [k, out[k]]));
}

/* ── xray-link (X-Ray step 1): tool → the app PART it runs in ──
   One action, two doors: an AD tool's run calls the button's own function. Follow the tool's code (its object
   literal, then same-file helpers and other AD files it imports) to the first app functions it calls OUTSIDE the
   AD, and name the X-Ray system (xray/systems.json) whose `paths` own those files — the longest path wins, the
   same rule as xray/tools/systems.mjs matchesFor(). Nearest calls win; ties → the part called most, then first. */

export interface ToolPart {
    /** X-Ray system id (xray/systems.json). */
    part: string;
    /** Its plain name from systems.json ("Muybridge canvas") — what the Run map shows. */
    partName: string;
    /** The app file + function the door calls (the AD file itself when the tool runs inside the AD). */
    partFile: string;
    partSymbol: string;
}
export type ToolCodeEntry = CodeRef & ToolPart;
interface XRaySystemPaths { id: string; name: string; paths: string[] }
/** The AD itself never names where a tool runs (every door lives there). */
const NOT_A_PART = new Set(['assistant-director']);
/** How telling a call is: 0 = an app function, 1 = a store (mostly read for names / ids), 2 = shared helpers
 *  (app shell). The best tier found wins; the walk goes deeper until it finds an app function. */
const tierOf = (f: { file: string; part: string }) => (f.part === 'app-shell' ? 2 : f.file.startsWith('src/stores/') ? 1 : 0);
const AD_DIR = 'src/lib/assistant-director/';

export function partOfFile(file: string, systems: readonly XRaySystemPaths[]): string | null {
    let best: { id: string; len: number } | null = null;
    for (const s of systems) for (const p of s.paths) if (file.startsWith(p) && (!best || p.length > best.len)) best = { id: s.id, len: p.length };
    return best?.id ?? null;
}

export function buildToolPartMap(repoRoot: string, code: Record<string, CodeRef>, systems: readonly XRaySystemPaths[]): Record<string, ToolCodeEntry> {
    const sources = new Map<string, ts.SourceFile | null>();
    const load = (file: string) => {
        if (!sources.has(file)) {
            const abs = path.join(repoRoot, file);
            sources.set(file, fs.existsSync(abs) ? ts.createSourceFile(file, fs.readFileSync(abs, 'utf8'), ts.ScriptTarget.Latest, true) : null);
        }
        return sources.get(file)!;
    };
    const resolve = (from: string, spec: string): string | null => {
        const base = spec.startsWith('@/') ? `src/${spec.slice(2)}` : spec.startsWith('.') ? path.posix.join(path.posix.dirname(from), spec) : null;
        if (!base) return null; // a package
        for (const f of [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`]) if (/\.tsx?$/.test(f) && fs.existsSync(path.join(repoRoot, f))) return f;
        return null;
    };
    /** name → where it comes from in `file`: an import (file + exported name) or a top-level declaration node. */
    const scopes = new Map<string, Map<string, { from: string; name: string } | ts.Node>>();
    const scopeOf = (file: string) => {
        if (scopes.has(file)) return scopes.get(file)!;
        const m = new Map<string, { from: string; name: string } | ts.Node>();
        const src = load(file);
        for (const st of src?.statements ?? []) {
            if (ts.isImportDeclaration(st) && ts.isStringLiteral(st.moduleSpecifier) && !st.importClause?.isTypeOnly) {
                const to = resolve(file, st.moduleSpecifier.text);
                const b = st.importClause?.namedBindings;
                if (to && b && ts.isNamedImports(b)) for (const el of b.elements) if (!el.isTypeOnly) m.set(el.name.text, { from: to, name: (el.propertyName ?? el.name).text });
                if (to && st.importClause?.name) m.set(st.importClause.name.text, { from: to, name: 'default' });
            } else if (ts.isFunctionDeclaration(st) && st.name) m.set(st.name.text, st);
            else if (ts.isVariableStatement(st)) for (const d of st.declarationList.declarations) if (ts.isIdentifier(d.name)) m.set(d.name.text, d);
        }
        scopes.set(file, m);
        return m;
    };
    const nodeAtLine = (file: string, line: number): ts.Node | null => {
        const src = load(file);
        if (!src) return null;
        let hit: ts.Node | null = null;
        const visit = (n: ts.Node): void => {
            if (hit) return;
            const at = src.getLineAndCharacterOfPosition(n.getStart()).line + 1;
            if (at === line && (ts.isObjectLiteralExpression(n.parent) || ts.isVariableDeclaration(n))) {
                hit = ts.isVariableDeclaration(n) ? n : n.parent; // `key:` line → its object; factory → the declaration
                // The object's own `run` is what the click does (its ask / precheck / words only read).
                const run = ts.isObjectLiteralExpression(hit) ? hit.properties.find((q) => q.name && ts.isIdentifier(q.name) && q.name.text === 'run') : undefined;
                if (run) hit = run;
                return;
            }
            ts.forEachChild(n, visit);
        };
        visit(src);
        return hit;
    };

    const out: Record<string, ToolCodeEntry> = {};
    for (const [key, ref] of Object.entries(code)) {
        const start = nodeAtLine(ref.file, ref.line);
        // Walk outward in rings (depth): ring 0 = the tool's own code, ring 1 = helpers it calls, …
        const seen = new Set<ts.Node>();
        let ring: { file: string; node: ts.Node }[] = start ? [{ file: ref.file, node: start }] : [];
        let found: { file: string; symbol: string; part: string }[] = [];
        for (let depth = 0; depth < 5 && ring.length && !found.some((f) => tierOf(f) === 0); depth++) {
            const next: { file: string; node: ts.Node }[] = [];
            for (const { file, node } of ring) {
                if (seen.has(node)) continue;
                seen.add(node);
                const scope = scopeOf(file);
                const ids: string[] = [];
                const collect = (n: ts.Node): void => {
                    if (ts.isIdentifier(n)) ids.push(n.text);
                    // `await import('@/x')` (the AD loads most app code lazily): the names taken from it, else the module.
                    if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword && n.arguments[0] && ts.isStringLiteralLike(n.arguments[0])) {
                        const to = resolve(file, n.arguments[0].text);
                        let up: ts.Node = n.parent;
                        while (ts.isAwaitExpression(up) || ts.isParenthesizedExpression(up)) up = up.parent;
                        const names = ts.isVariableDeclaration(up) && ts.isObjectBindingPattern(up.name)
                            ? up.name.elements.map((e) => (e.propertyName && ts.isIdentifier(e.propertyName) ? e.propertyName.text : ts.isIdentifier(e.name) ? e.name.text : ''))
                            : ts.isPropertyAccessExpression(up) ? [up.name.text] : [];
                        const part = to ? partOfFile(to, systems) : null;
                        if (to?.startsWith(AD_DIR)) for (const nm of names) { const d = scopeOf(to).get(nm); if (d && 'kind' in d) next.push({ file: to, node: d }); }
                        else if (to && part && !NOT_A_PART.has(part)) found.push({ file: to, symbol: names[0] ?? path.posix.basename(to).replace(/\.tsx?$/, ''), part });
                    }
                    ts.forEachChild(n, collect);
                };
                collect(node);
                for (const id of ids) {
                    const s = scope.get(id);
                    if (!s) continue;
                    if ('kind' in s) { next.push({ file, node: s }); continue; }
                    const part = partOfFile(s.from, systems);
                    if (s.from.startsWith(AD_DIR)) {
                        const decl = scopeOf(s.from).get(s.name);
                        if (decl && 'kind' in decl) next.push({ file: s.from, node: decl });
                    } else if (part && !NOT_A_PART.has(part)) found.push({ file: s.from, symbol: s.name, part });
                }
            }
            ring = next;
        }
        const nameOf = (id: string) => systems.find((x) => x.id === id)?.name ?? id;
        if (!found.length) { out[key] = { ...ref, part: 'assistant-director', partName: nameOf('assistant-director'), partFile: ref.file, partSymbol: ref.symbol }; continue; }
        const best = Math.min(...found.map(tierOf));
        found = found.filter((f) => tierOf(f) === best);
        const count = new Map<string, number>();
        for (const f of found) count.set(f.part, (count.get(f.part) ?? 0) + 1);
        const top = Math.max(...count.values());
        const pick = found.find((f) => count.get(f.part) === top)!;
        out[key] = { ...ref, part: pick.part, partName: nameOf(pick.part), partFile: pick.file, partSymbol: pick.symbol };
    }
    return out;
}
