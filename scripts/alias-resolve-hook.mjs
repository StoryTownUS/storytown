// Minimal ESM resolve hook: maps the '@/...' path alias (tsconfig paths) to
// src/... so a plain `node --import` run can execute TS files outside
// Next/Vite's bundler. Used ONLY by headless dev/test scripts (the MCP tool
// server) — the app itself still resolves '@/' via Next's own config.
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const SRC_ROOT = path.resolve(import.meta.dirname, '..', 'src');

function withExt(p) {
    if (fs.existsSync(p) && fs.statSync(p).isFile()) return p; // 'capability-map.data' has a fake extension
    for (const ext of ['.ts', '.tsx', '/index.ts', '/index.tsx']) {
        if (fs.existsSync(p + ext)) return p + ext;
    }
    return p + '.ts'; // let it fail loudly if truly missing
}

export async function resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) {
        const rel = specifier.slice(2);
        const target = withExt(path.join(SRC_ROOT, rel));
        return nextResolve(pathToFileURL(target).href, context);
    }
    // Relative imports from within src/ (and scripts/) that omit their extension —
    // this repo's TS source does `from './x'`, which Node's ESM resolver requires
    // an explicit extension for.
    if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL) {
        const parentPath = fileURLToPath(context.parentURL);
        const resolved = path.resolve(path.dirname(parentPath), specifier);
        if (!fs.existsSync(resolved)) {
            const target = withExt(resolved);
            return nextResolve(pathToFileURL(target).href, context);
        }
    }
    return nextResolve(specifier, context);
}
