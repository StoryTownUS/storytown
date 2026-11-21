/**
 * Writes workflows/<recipe>/maker-diff.json: the differences from LTX's official file we KEEP, each with a plain reason
 * (job maker-official-match). Only differences a rule below names are written; everything else stays a failure of
 * src/__tests__/maker-official-match.test.ts until our graph is fixed (scripts/ltx-recipes/maker/official.py).
 * Each entry carries the exact LTX + our values, so a later change still fails the lock.
 *   node scripts/ltx-recipes/maker-diff.ts            (all recipes; prints what is still unexplained)
 * Allowed kinds: setting (a user setting, makerDefault = LTX's value) · app (media, prompt, seed, size, length, file
 * names the app supplies) · doc (a documented exception, with its doc) · node (a whole node LTX's file has / lacks).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAKER_NODE_DOCS, nodeDocsSource, officialSource } from '../../src/lib/maker-official-map.ts';
import { PAIRS, rawDiffs, readOurs, readOfficial, settingMap, type Diff, type MakerDiffEntry, type Lit } from './official-compare.ts';
import { RULES } from './maker-diff-rules.ts';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..');

/** Writes one top-level manifest key as a text edit in the file's own (Python json.dumps) layout, so nothing else moves.
 *  Strings / arrays / objects only (JSON.stringify and json.dumps lay those out the same). */
function writeKey(recipe: string, name: string, value: unknown, after: string) {
    const p = join(ROOT, 'workflows', recipe, 'manifest.json');
    const old = readFileSync(p, 'utf8');
    const lines = old.split('\n');
    const unit = (lines[1].length - lines[1].trimStart().length) || 1;
    const pad = ' '.repeat(unit);
    const ascii = /^[\x00-\x7f]*$/.test(old);
    const body = JSON.stringify({ [name]: value }, null, unit).split('\n').slice(1, -1)
        .map((l) => (ascii ? l.replace(/[\u0080-\uffff]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`) : l));
    body[body.length - 1] += ',';
    const start = lines.findIndex((l) => l.startsWith(`${pad}"${name}": `));
    if (start >= 0) {
        let end = start;
        if (/[[{]$/.test(lines[start])) end = lines.findIndex((l, i) => i > start && /^[\]}],?$/.test(l.slice(unit)) && l.startsWith(pad) && !l.startsWith(pad + ' '));
        lines.splice(start, end - start + 1, ...body);
    } else {
        const at = lines.findIndex((l) => l.startsWith(`${pad}"${after}":`));
        if (at < 0) throw new Error(`${recipe}: manifest.json has no top-level "${after}" line to put "${name}" after`);
        let end = at;
        if (/[[{]$/.test(lines[at])) end = lines.findIndex((l, i) => i > at && /^[\]}],?$/.test(l.slice(unit)) && l.startsWith(pad) && !l.startsWith(pad + ' '));
        lines.splice(end + 1, 0, ...body);
    }
    const out = lines.join('\n');
    JSON.parse(out);                                    // loud: never write a broken manifest
    if (out !== old) writeFileSync(p, out);
}

const only = process.argv.slice(2);
let left = 0;
for (const pair of PAIRS.filter((p) => !only.length || only.includes(p.recipe))) {
    const diffs = rawDiffs(pair);
    const g = readOurs(pair.recipe);
    const off = readOfficial(pair.official);
    const manifest = JSON.parse((await import('node:fs')).readFileSync(join(ROOT, 'workflows', pair.recipe, 'manifest.json'), 'utf8'));
    const settingAt = settingMap(pair, g);
    const kept: MakerDiffEntry[] = [];
    const open: Diff[] = [];
    for (const d of diffs) {
        let hit: { kind: MakerDiffEntry['kind']; reason: string; doc?: string } | null = null;
        for (const r of RULES) {
            hit = r({ recipe: pair.recipe, d, g, off, manifest, official: pair.official, settingAt });
            if (hit) break;
        }
        if (!hit) { open.push(d); continue; }
        kept.push({ nodeId: d.nodeId, input: d.input, official: d.official as Lit, ours: d.ours as Lit, kind: hit.kind, reason: hit.reason, ...(hit.doc ? { doc: hit.doc } : {}) });
    }
    writeKey(pair.recipe, 'source', { file: `vendor/ltx-official/${pair.official}`, revision: officialSource(pair.official).revision, doc: pair.doc, basis: 'official' }, 'workflowFile');
    const p = join(ROOT, 'workflows', pair.recipe, 'maker-diff.json');
    writeFileSync(p, JSON.stringify({ recipe: pair.recipe, official: pair.official, generatedBy: 'scripts/ltx-recipes/maker-diff.ts', differences: kept }, null, 2) + '\n');
    // the plain reasons the settings panel shows ("N differences from LTX's recipe"): each reason once, with its count
    const reasons = new Map<string, { reason: string; doc?: string; places: number }>();
    for (const e of kept) {
        const r = reasons.get(e.reason) ?? { reason: e.reason, ...(e.doc ? { doc: e.doc } : {}), places: 0 };
        r.places += 1;
        reasons.set(e.reason, r);
    }
    writeKey(pair.recipe, 'makerDifferences', [...reasons.values()], 'source');
    left += open.length;
    if (open.length) {
        console.log(`\n######## ${pair.recipe} vs ${pair.official}: ${open.length} not explained`);
        for (const d of open) console.log(`  ${d.nodeId}${d.offId && d.offId !== d.nodeId ? ` (LTX ${d.offId})` : ''} ${d.cls} · ${d.input} · LTX ${JSON.stringify(d.official)?.slice(0, 90)} · ours ${JSON.stringify(d.ours)?.slice(0, 90)}`);
    }
}
// recipes with no official file: the source says so (basis node-docs); their defaults are checked by the lock
for (const r of MAKER_NODE_DOCS.filter((x) => !only.length || only.includes(x.recipe))) writeKey(r.recipe, 'source', nodeDocsSource(r), 'workflowFile');
console.log(`\n${left} differences not explained (fix the graph or add a rule)`);
