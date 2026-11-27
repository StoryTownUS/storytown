#!/usr/bin/env node
/**
 * LOCKS — owner decisions can't silently slip (owner 2026-11-11). See LOCKS.md.
 *
 *   node scripts/check-locks.mjs                  run (vitest) exactly the guard files in LOCKS.md's table
 *   node scripts/check-locks.mjs --against <ref>  fail if a guard file in <ref>'s LOCKS.md table is gone from
 *                                                  this one without a "REMOVED by owner <date>" line naming it
 *
 * Rows: | Lock | Owner decision | `guard file` | What it stops |. A row whose date cell says "pending" may name a
 * file not written yet (skipped until it exists); any other missing file fails.
 */
import { readFileSync, existsSync } from 'fs';
import path from 'path';
import { execFileSync, spawnSync } from 'child_process';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

export function parseLocks(md) {
    const rows = [];
    for (const line of md.split('\n')) {
        const cells = line.split('|').map((c) => c.trim());
        if (cells.length < 6) continue;
        const files = [...cells[3].matchAll(/`([^`]+\.test\.tsx?)`/g)].map((m) => m[1]);
        for (const file of files) rows.push({ lock: cells[1], pending: /pending/i.test(cells[2]), file });
    }
    return rows;
}

const fail = (msg) => { console.error(`check:locks — ${msg}`); process.exit(1); };
const md = readFileSync(path.join(ROOT, 'LOCKS.md'), 'utf8');
const rows = parseLocks(md);
if (!rows.length) fail('LOCKS.md has no guard rows — the table is unreadable or empty.');

const at = process.argv.indexOf('--against');
if (at !== -1) {
    const ref = process.argv[at + 1];
    if (!ref) fail('--against needs a git ref');
    try { execFileSync('git', ['rev-parse', '--verify', `${ref}^{commit}`], { cwd: ROOT, stdio: 'ignore' }); }
    catch { fail(`unknown git ref "${ref}" (fetch it first)`); }
    let base;
    try { base = execFileSync('git', ['show', `${ref}:LOCKS.md`], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); }
    catch { console.log(`check:locks — ${ref} has no LOCKS.md yet; nothing to compare.`); process.exit(0); }
    const now = new Set(rows.map((r) => r.file));
    const removedLines = md.split('\n').filter((l) => /REMOVED by owner \d{4}-\d{2}-\d{2}/.test(l));
    const sneaked = parseLocks(base)
        .filter((r) => !now.has(r.file))
        .filter((r) => !removedLines.some((l) => l.includes(r.file)));
    if (sneaked.length) {
        fail(`lock row(s) removed without the owner's line:\n${sneaked.map((r) => `  - ${r.file} (${r.lock})`).join('\n')}\n` +
            'Add under "## Removed":  - `<file>` — REMOVED by owner YYYY-MM-DD: <why>');
    }
    console.log(`check:locks — no lock removed without the owner's line (vs ${ref}).`);
    process.exit(0);
}

const run = [];
for (const r of rows) {
    if (existsSync(path.join(ROOT, r.file))) run.push(r.file);
    else if (r.pending) console.log(`check:locks — pending, not written yet: ${r.file}`);
    else fail(`guard file missing: ${r.file} (lock "${r.lock}") — a lock can't vanish by deleting its test.`);
}
const res = spawnSync('npx', ['vitest', 'run', ...new Set(run)], { cwd: ROOT, stdio: 'inherit' });
process.exit(res.status ?? 1);
