#!/usr/bin/env node
/**
 * GRID-HONEST lock (owner rule 2026-11-07: "what we see on the grid is what we have in the app").
 *
 * 1. Static: each of the four doors that word a model cell asks the ONE rule (studio-bridge/cell-truth)
 *    and carries no copy of it — the Models page, the AD's listModels, the menus (rankModels) and the
 *    run gate (key-access runGate). A "Free" price word anywhere in them fails (GPU time is not free).
 * 2. The honesty tests: src/__tests__/grid-honest-lock.test.ts — every GRID cell × key bags (all / none /
 *    only fal) × GPU up/down: page == listModels == menu == run gate; proven only from proofs.ts; every
 *    price is the Bridge price; menus offer exactly the usable cells; no "Free"/$0 on a paid or GPU cell.
 *
 * Run: npm run check:grid-honest  (also part of npm run check:bridge)
 */
import { readFileSync } from 'fs';
import { execFileSync } from 'child_process';
import path from 'path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DOORS = [
    { file: 'src/app/observability/ModelsView.tsx', must: ['matrixCellTruth', 'doorHeaderWord'], what: 'the Models page' },
    { file: 'src/lib/observability/model-matrix-shape.ts', must: ['bestTruth'], what: 'the Models page cells' },
    { file: 'src/lib/assistant-director/ad-model-catalog.ts', must: ['cellTruth(', 'doorHeaderWord'], what: "the AD's listModels" },
    { file: 'src/lib/capability-map.ts', must: ['menuRowTruth', 'unlocked: truth.usable'], what: 'the model menus (rankModels)' },
    { file: 'src/lib/menu-models.ts', must: ['setMenuFacts', 'cellBaseFacts'], what: "the menus' GRID facts" },
    { file: 'src/lib/studio-bridge/key-access.ts', must: ['export function runGate', 'gridCellRunTruth'], what: 'the run gate' },
    { file: 'src/components/vpb/ltx/use-segment-runner.ts', must: ['videoCell('], what: 'the shot run (VIDEO-GRID: videoCell = grid truth + runGate before route())' },
];
// Old private rules that must never come back in these doors.
const FORBIDDEN = [
    { re: /keys\.has\(\s*x\.model\.keyNeeded\s*\)/, why: 'a private key rule in rankModels (use cellTruth)' },
    { re: /['"`]Free['"`]/, why: 'the price word "Free" (a GPU cell says "your GPU time"; a paid cell its price)' },
    { re: /['"`](set up|not set up|your key|no key)['"`]/, why: 'old key words (use "key in this browser" / "no key in this browser")', only: ['ModelsView.tsx', 'ad-model-catalog.ts', 'model-matrix-shape.ts'] },
];

const problems = [];
for (const d of DOORS) {
    let src;
    try { src = readFileSync(path.join(root, d.file), 'utf8'); } catch (e) { problems.push(`${d.file}: can't read it (${e.message})`); continue; }
    for (const m of d.must) if (!src.includes(m)) problems.push(`${d.file} (${d.what}) no longer asks the one rule: "${m}" is missing`);
    for (const f of FORBIDDEN) {
        if (f.only && !f.only.some((o) => d.file.endsWith(o))) continue;
        const hit = src.split('\n').findIndex((l) => !/^\s*(\/\/|\*|\/\*)/.test(l) && f.re.test(l));
        if (hit >= 0) problems.push(`${d.file}:${hit + 1} (${d.what}) has ${f.why}`);
    }
}
if (problems.length) {
    console.error('✗ grid-honest: a door words model cells with its own rule:');
    for (const p of problems) console.error('  ' + p);
    process.exit(1);
}

try {
    execFileSync('npx', ['vitest', 'run', 'src/__tests__/grid-honest-lock.test.ts', '--reporter=dot'], { cwd: root, stdio: 'inherit' });
} catch {
    console.error('✗ grid-honest: the honesty tests failed (src/__tests__/grid-honest-lock.test.ts) — the cell named above says one thing on one door and another elsewhere.');
    process.exit(1);
}
console.log(`✓ grid-honest: ${DOORS.length} doors ask cellTruth; page == listModels == menus == run gate for every GRID cell.`);
