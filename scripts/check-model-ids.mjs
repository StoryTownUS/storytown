#!/usr/bin/env node
/**
 * Model ids live in the Bridge (grid-locks PART 2, owner GO 2026-12-08). Run by `npm run check:bridge` (CI).
 *
 * The owner steers by the Models page, built from the Studio Bridge GRID. A model list kept anywhere else drifts from
 * it silently. This check fails when a string in src/ OUTSIDE src/lib/studio-bridge/ (tests excluded) looks like a maker
 * model / endpoint id ("model id outside the Bridge"):
 *   • an exact id a manifest uses (model ids, fal endpoints, retired ids),
 *   • `<owner>/…` for every maker owner our manifests use (fal `fal-ai/…`, `bytedance/…`, OpenRouter `google/…`, …),
 *   • `<family>-<digit>…` for every model family our manifests use (`gpt-4o`, `claude-3-5-sonnet`, `kling-v2-1` …).
 * The patterns are GENERATED from the registry into scripts/model-id-patterns.json (never a hand list):
 *   UPDATE_MODEL_IDS=1 npx vitest run model-ids-outside-bridge
 *
 * Today's offenders are frozen per file in scripts/model-ids-baseline.json — a file may only go DOWN.
 *   node scripts/check-model-ids.mjs              check
 *   node scripts/check-model-ids.mjs --update     lower the baseline after a clean-up (refuses to raise)
 *   node scripts/check-model-ids.mjs --init       freeze the FIRST baseline (refused once the file exists)
 *   node scripts/check-model-ids.mjs --against <ref>  fail if the baseline grew vs <ref>
 * What each offending file is for: docs/model-lists-outside-bridge.md.
 */
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import { stripComments } from './check-bridge-door.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE = path.join(ROOT, 'scripts', 'model-ids-baseline.json');
const PATTERNS_FILE = path.join(ROOT, 'scripts', 'model-id-patterns.json');

const SKIP = [/^src\/lib\/studio-bridge\//, /^src\/__tests__\//, /\.test\.tsx?$/, /\/fixtures\//, /^src\/vendor\//,
    /^src\/lib\/maker-guides\//]; // the makers' own prompt-guide text names their model ids; no code calls them
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
let compiled = null;
function patterns() {
    if (compiled) return compiled;
    if (!existsSync(PATTERNS_FILE)) throw new Error('check-model-ids: scripts/model-id-patterns.json is missing — UPDATE_MODEL_IDS=1 npx vitest run model-ids-outside-bridge');
    const p = JSON.parse(readFileSync(PATTERNS_FILE, 'utf8'));
    compiled = {
        ids: new Set(p.ids),
        owner: new RegExp(`^(?:${p.owners.map(esc).join("|")})/[A-Za-z0-9]`),
        family: new RegExp(`^(?:${p.families.map(esc).join('|')})[-_](?:[a-z]+[-_])*v?\\d`),
    };
    return compiled;
}

/** The id-looking strings in one file (comments ignored). Exported for the lock test. */
export function modelIdsIn(text) {
    const { ids, owner, family } = patterns();
    const out = [];
    for (const m of stripComments(text).matchAll(/['"`]([A-Za-z0-9][\w.:\-/]*)/g)) {
        const s = m[1];
        if (/\.(safetensors|json|png|jpe?g|mp4|ts|tsx)$/.test(s)) continue; // a file name, not a model id
        if (ids.has(s) || owner.test(s) || family.test(s)) out.push(s);
    }
    return out;
}

function walk(dir, acc = []) {
    for (const name of readdirSync(dir)) {
        const p = path.join(dir, name);
        if (statSync(p).isDirectory()) walk(p, acc);
        else if (/\.(ts|tsx|mjs|js)$/.test(name)) acc.push(p);
    }
    return acc;
}

export function scan() {
    const hits = {};
    for (const abs of walk(path.join(ROOT, 'src'))) {
        const rel = path.relative(ROOT, abs).split(path.sep).join('/');
        if (SKIP.some((r) => r.test(rel))) continue;
        const ids = modelIdsIn(readFileSync(abs, 'utf8'));
        if (ids.length) hits[rel] = ids;
    }
    return hits;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();

function main() {
    const sortObj = (o) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));
    const total = (o) => Object.values(o).reduce((a, b) => a + b, 0);
    const base = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, 'utf8')) : {};
    const ai = process.argv.indexOf('--against');
    if (ai !== -1) {
        const ref = process.argv[ai + 1];
        if (!ref) throw new Error('check-model-ids: --against needs a git ref');
        let refBase;
        try { refBase = JSON.parse(execFileSync('git', ['show', `${ref}:scripts/model-ids-baseline.json`], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })); }
        catch { console.log(`✓ model-ids: ${ref} has no baseline yet — first freeze.`); process.exit(0); }
        const grown = Object.entries(base).filter(([f, n]) => n > (refBase[f] ?? 0)).map(([f, n]) => `${f}: ${refBase[f] ?? 0} (at ${ref}) → ${n}`);
        if (grown.length) { console.error(`✗ model-ids: scripts/model-ids-baseline.json grew vs ${ref} — it may only shrink:\n  ${grown.join('\n  ')}`); process.exit(1); }
        console.log(`✓ model-ids --against ${ref}: baseline did not grow (${total(base)} vs ${total(refBase)}).`);
        process.exit(0);
    }
    const hits = scan();
    const now = Object.fromEntries(Object.entries(hits).map(([f, ids]) => [f, ids.length]));
    if (process.argv.includes('--init')) {
        if (existsSync(BASELINE)) { console.error('✗ model-ids: --init only freezes the FIRST baseline; it exists — use --update (lower only).'); process.exit(1); }
        writeFileSync(BASELINE, JSON.stringify(sortObj(now), null, 1) + '\n');
        console.log(`model-ids: first baseline frozen (${total(now)} ids in ${Object.keys(now).length} files).`);
        process.exit(0);
    }
    const worse = Object.entries(now).filter(([f, n]) => n > (base[f] ?? 0));
    if (worse.length) {
        console.error('✗ model id outside the Bridge. Model / endpoint ids live ONLY in src/lib/studio-bridge/ (manifests, GRID,');
        console.error('  pricing, pixel tables, proofs, retired-models). Read the list from the GRID / registry instead.\n');
        for (const [f, n] of worse) console.error(`  ${f}: ${base[f] ?? 0} → ${n}   (${[...new Set(hits[f])].join(', ')})`);
        process.exit(1);
    }
    const better = Object.entries(base).filter(([f, n]) => (now[f] ?? 0) < n);
    if (process.argv.includes('--update')) {
        writeFileSync(BASELINE, JSON.stringify(sortObj(now), null, 1) + '\n');
        console.log(`model-ids: baseline lowered (${total(base)} → ${total(now)} ids, ${Object.keys(now).length} files).`);
        process.exit(0);
    }
    if (better.length) {
        console.log(`✓ model-ids: ${better.length} file(s) cleaned — run \`node scripts/check-model-ids.mjs --update\` to lock the gain:`);
        for (const [f, n] of better) console.log(`  ${f}: ${n} → ${now[f] ?? 0}`);
    } else console.log(`✓ model-ids: no new model ids outside the Bridge (${total(now)} known in ${Object.keys(now).length} files, may only shrink).`);
}
