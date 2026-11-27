/* run-map-1: builds `run-map-tool-code.json` — AD tool key → the file + function it lives in — from the SOURCE
   (TypeScript's own parser, never hand-typed). NODE ONLY (reads files); never imported by the app.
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
