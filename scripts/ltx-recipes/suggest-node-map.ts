/**
 * Helper (not a lock): PROPOSE the explicit nodeMap for a recipe whose builder gave nodes other ids than the official file.
 * Matches only nodes of the same class, scored by: our title naming the official node ("(template 348)", "(2ST 5544)"),
 * equal literal inputs, and neighbours already matched. The output is reviewed by hand and pasted into
 * src/lib/maker-official-map.ts — the lock then uses that explicit table (never this guess).
 *   node scripts/ltx-recipes/suggest-node-map.ts <recipe>
 */
import { readOfficial, readOurs, PAIRS, type In, type Lit } from './official-compare.ts';

const recipe = process.argv[2];
const pair = PAIRS.find((p) => p.recipe === recipe);
if (!pair) throw new Error(`no pair for ${recipe}`);
const off = readOfficial(pair.official);
const g = readOurs(recipe);
const map = new Map<string, string>();       // official -> ours
const used = new Set<string>();
for (const [id, o] of off) if (g[id] && g[id].class_type === o.cls) { map.set(id, id); used.add(id); }

const lits = (ins: Record<string, In | unknown>, ours: boolean) => {
    const out: Record<string, Lit> = {};
    for (const [k, v] of Object.entries(ins)) {
        if (ours) { if (!Array.isArray(v)) out[k] = v as Lit; }
        else if (v && typeof v === 'object' && 'lit' in (v as In)) out[k] = (v as { lit: Lit }).lit;
    }
    return out;
};
const srcs = (ins: Record<string, unknown>, ours: boolean) => Object.entries(ins).flatMap(([k, v]) =>
    ours ? (Array.isArray(v) ? [[k, String(v[0])]] : []) : (v && typeof v === 'object' && 'link' in (v as In) ? [[k, (v as { link: string }).link]] : []));

for (let round = 0; round < 4; round++) {
    const cands: { o: string; u: string; s: number }[] = [];
    for (const [oid, o] of off) {
        if (map.has(oid)) continue;
        const ol = lits(o.inputs, false);
        const os = srcs(o.inputs, false);
        for (const [uid, u] of Object.entries(g)) {
            if (used.has(uid) || u.class_type !== o.cls) continue;
            let s = 0;
            const title = u._meta?.title ?? '';
            const hint = title.match(/\((?:template|2ST|1ST|A2V|T2A|official|MT|UC)?\s*([\d:]+)\)/)?.[1];
            if (hint && (oid === hint || oid.endsWith(`:${hint}`))) s += 50;
            const last = (x: string) => x.split(':').pop();
            if (last(oid) === last(uid)) s += 40;                       // same inner id, subgraph prefix dropped by a builder
            const ul = lits(u.inputs, true);
            for (const [k, v] of Object.entries(ol)) if (k in ul && ul[k] === v && v !== '' && v !== 0 && v !== 1) s += 2;
            const us = new Map(srcs(u.inputs, true) as [string, string][]);
            for (const [k, src] of os as [string, string][]) if (map.get(src) && us.get(k) === map.get(src)) s += 8;
            // downstream: who reads this node (official) vs who reads ours
            for (const [rid, r] of off) for (const [k, v] of Object.entries(r.inputs)) {
                if ('link' in v && v.link === oid && map.get(rid)) {
                    const ru = g[map.get(rid)!];
                    const w = ru?.inputs[k];
                    if (Array.isArray(w) && String(w[0]) === uid) s += 8;
                }
            }
            if (o.title && title && title.trim().toLowerCase() === o.title.trim().toLowerCase()) s += 60;   // same title beats a reused inner id
            else if (o.title && title && title.toLowerCase().includes(o.title.toLowerCase())) s += 4;
            cands.push({ o: oid, u: uid, s });
        }
    }
    cands.sort((a, b) => b.s - a.s);
    for (const c of cands) {
        if (map.has(c.o) || used.has(c.u)) continue;
        if (c.s < (round < 3 ? 8 : 5)) continue;        // confident pairs only; a weak guess stays unmatched
        map.set(c.o, c.u); used.add(c.u);
    }
}
const out: Record<string, string> = {};
for (const [o, u] of map) if (o !== u) out[o] = u;
console.log(JSON.stringify(out, null, 1));
const missing = [...off.keys()].filter((k) => !map.has(k)).map((k) => `${k} ${off.get(k)!.cls}`);
const extra = Object.keys(g).filter((k) => !used.has(k)).map((k) => `${k} ${g[k].class_type}`);
console.error(`unmatched official: ${missing.join(', ') || '-'}\nunmatched ours: ${extra.join(', ') || '-'}`);
