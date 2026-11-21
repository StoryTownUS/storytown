/**
 * Our LTX recipe graphs vs Lightricks' OFFICIAL files, value by value (job maker-official-match, 2026-11-15).
 * Used by src/__tests__/maker-official-match.test.ts (the lock) and runnable for the full list:
 *   node scripts/ltx-recipes/official-compare.ts [recipe …]      (prints every unlisted difference)
 *
 * 1. readOfficial(): a UI-format file (nested subgraphs too) -> flat nodes `outer:inner` with inputs BY NAME, using
 *    vendor/ltx-official/nodes/widget-order.json (read from the pinned node sources). Promoted subgraph widgets take the
 *    outer node's value, as ComfyUI does. control_after_generate extras ("fixed", "randomize" …) are skipped.
 *    An API-format file (HF Foley card) is read as is.
 *    A model file compares by file name (the folder it sits in on a machine is not the recipe).
 * 2. compareRecipe(): official node id -> our node id (same id, or the pair's nodeMap) -> every literal input compared.
 *    A difference passes only when workflows/<recipe>/maker-diff.json lists it (same official + ours values).
 *    Missing / extra nodes the same way (input "*"). Settings rows: makerDefault must equal the official value.
 * Pure node: fs only. No ids by position anywhere.
 */
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAKER_OFFICIAL_MAP, NODE_DOCS_FILE, nodeDocsSource, type MakerNodeDocsRecipe, type MakerOfficialPair } from '../../src/lib/maker-official-map.ts';

export type Lit = string | number | boolean | null;
export type In = { lit: Lit } | { link: string };
export interface FlatNode { id: string; cls: string; title?: string; inputs: Record<string, In> }

export interface MakerDiffEntry {
    nodeId: string;            // OUR node id ("*" rows: the official id for a missing node, ours for an extra one)
    input: string;             // input name, or "*" = the whole node is missing / extra
    official: Lit;             // LTX's value (class name for "*" rows; null = LTX has no such node)
    ours: Lit;                 // our value (class name for "*" rows; null = we have no such node)
    kind: 'setting' | 'app' | 'doc' | 'node';
    reason: string;            // plain words a filmmaker can read
    doc?: string;              // required for kind "doc"
}
export interface MakerDiffFile { recipe: string; official: string; differences: MakerDiffEntry[] }

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..');
const VENDOR = join(ROOT, 'vendor', 'ltx-official');
const CTRL = new Set(['fixed', 'increment', 'decrement', 'randomize']);
const UI_ONLY = new Set(['Note', 'MarkdownNote', 'Reroute', 'PrimitiveNode', 'GetNode', 'SetNode']);
/** Nodes that only show / save (never change what the model makes) — still compared, but allowed as "node" diffs. */
/** Pure number converters a setting passes through unchanged (float fps -> int fps). */
const CONVERT = new Set(['LTXFloatToInt', 'CM_FloatToInt']);
export const PRIMS = new Set(['PrimitiveInt', 'PrimitiveFloat', 'PrimitiveBoolean', 'PrimitiveString', 'PrimitiveStringMultiline']);

type W = { n: string; t: string; upload?: boolean; opts?: Record<string, W[]> };
let TABLE: Record<string, { widgets: W[] }> | null = null;
function table() {
    TABLE ??= JSON.parse(readFileSync(join(VENDOR, 'nodes', 'widget-order.json'), 'utf8')).classes;
    return TABLE!;
}

type UiLink = { origin: number; slot: number };
type UiNode = {
    id: number; type: string; mode?: number; title?: string; widgets_values?: unknown;
    inputs?: { name: string; link: number | null; widget?: { name: string } }[]; outputs?: unknown[];
};
type UiGraph = { nodes: UiNode[]; links?: unknown[]; inputs?: { name: string; type: string }[]; id?: string };

const WIDGET_TYPES = new Set(['INT', 'FLOAT', 'STRING', 'BOOLEAN', 'COMBO']);
const scalar = (v: unknown): v is Lit => v === null || ['string', 'number', 'boolean'].includes(typeof v);

/** widgets_values -> { inputName: value } using the class's widget order. Throws (plain words) when it doesn't fit. */
export function widgetNames(cls: string, wv: unknown, where: string): Record<string, Lit> {
    const out: Record<string, Lit> = {};
    if (wv && !Array.isArray(wv) && typeof wv === 'object') {          // VHS-style: already keyed
        for (const [k, v] of Object.entries(wv as Record<string, unknown>)) if (scalar(v)) out[k] = v;
        return out;
    }
    const vals = (wv as unknown[] | undefined) ?? [];
    if (!vals.length) return out;
    const t = table()[cls];
    if (!t) throw new Error(`${where}: no widget order for node type ${cls} (add it to scripts/ltx-recipes/widget-order.py)`);
    let i = 0;
    const walk = (ws: W[], prefix: string) => {
        for (const w of ws) {
            if (i >= vals.length) return;                                // older file: trailing widgets not saved
            const v = vals[i++];
            const name = prefix + w.n;
            if (scalar(v) && w.t !== 'UI') out[name] = v;
            if ((w.t === 'INT' || w.t === 'COMBO') && typeof vals[i] === 'string' && CTRL.has(vals[i] as string)) i++;
            // the upload button / audio player save a value too ("image", or null for LoadAudio's player + button)
            if (w.upload) while (i < vals.length && (vals[i] === null || ['image', 'video', 'audio'].includes(vals[i] as string))) i++;
            if (w.t === 'DYN') {
                const sub = w.opts?.[String(v)];
                if (!sub) throw new Error(`${where}: ${cls}.${w.n} = ${JSON.stringify(v)} is not one of its options ${Object.keys(w.opts ?? {}).join(', ')}`);
                walk(sub, `${name}.`);
            }
        }
    };
    walk(t.widgets, '');
    if (i < vals.length) {
        throw new Error(`${where}: ${cls} saves ${vals.length} widget values but its definition has room for ${i} ` +
            `(${JSON.stringify(vals).slice(0, 200)}) — the widget-order table doesn't fit this file`);
    }
    return out;
}

function linksOf(g: UiGraph): Map<number, UiLink> {
    const m = new Map<number, UiLink>();
    for (const l of g.links ?? []) {
        if (Array.isArray(l)) m.set(l[0] as number, { origin: l[1] as number, slot: l[2] as number });
        else { const o = l as { id: number; origin_id: number; origin_slot: number }; m.set(o.id, { origin: o.origin_id, slot: o.origin_slot }); }
    }
    return m;
}

/** A UI-format (or API-format) official file -> flat API-like nodes, ids as ComfyUI's frontend converts them. */
export function readOfficial(file: string): Map<string, FlatNode> {
    const raw = JSON.parse(readFileSync(join(VENDOR, file), 'utf8'));
    const out = new Map<string, FlatNode>();
    if (!raw.nodes) {                                                    // API format
        for (const [id, n] of Object.entries(raw as Record<string, { class_type: string; inputs: Record<string, unknown>; _meta?: { title?: string } }>)) {
            const inputs: Record<string, In> = {};
            for (const [k, v] of Object.entries(n.inputs)) inputs[k] = Array.isArray(v) ? { link: String(v[0]) } : { lit: v as Lit };
            out.set(id, { id, cls: n.class_type, title: n._meta?.title, inputs });
        }
        return out;
    }
    const subs = new Map<string, UiGraph>((raw.definitions?.subgraphs ?? []).map((s: UiGraph) => [s.id, s]));
    type Ctx = (slot: number) => In | null;
    type Level = { g: UiGraph; prefix: string; ctx: Ctx | null; where: string; links: Map<number, UiLink>; byId: Map<number, UiNode>; kids: Map<number, Level> };
    const level = (g: UiGraph, prefix: string, ctx: Ctx | null, where: string): Level =>
        ({ g, prefix, ctx, where, links: linksOf(g), byId: new Map(g.nodes.map((n) => [n.id, n])), kids: new Map() });

    /** The inner level of subgraph instance node n (its promoted widgets / outer links feed the subgraph inputs). */
    const child = (L: Level, n: UiNode, sg: UiGraph): Level => {
        const hit = L.kids.get(n.id);
        if (hit) return hit;
        const here = `${L.where} node ${n.id} (${n.type})`;
        // promoted widgets: the outer node's widgets_values, in subgraph-input order. Which inputs carry one differs
        // by frontend version: every widget-typed subgraph input, or only those the outer node shows as a widget
        // (its input entry has `widget`; an input it doesn't list at all counts). Take the rule whose count fits.
        const wv = (Array.isArray(n.widgets_values) ? n.widgets_values : []) as unknown[];
        const ins = sg.inputs ?? [];
        const rules = [
            (s: { name: string; type: string }) => WIDGET_TYPES.has(s.type),
            (s: { name: string; type: string }) => { const o = n.inputs?.find((x) => x.name === s.name); return o ? !!o.widget : WIDGET_TYPES.has(s.type); },
            (s: { name: string; type: string }) => !!n.inputs?.find((x) => x.name === s.name)?.widget,
        ].map((r) => ins.map((s, k) => (r(s) ? k : -1)).filter((k) => k >= 0));
        const widgetSlots = wv.length ? rules.find((r) => r.length === wv.length) : [];
        if (!widgetSlots) {
            throw new Error(`${here}: ${wv.length} promoted values fit none of the subgraph "${(sg as { name?: string }).name}" widget layouts (${rules.map((r) => r.length).join(' / ')})`);
        }
        const fits = (t: string, v: unknown) => (t === 'BOOLEAN' ? typeof v === 'boolean' : t === 'INT' || t === 'FLOAT' ? typeof v === 'number' : typeof v === 'string');
        const ctx: Ctx = (slot) => {
            const s = ins[slot];
            const outerIn = n.inputs?.find((x) => x.name === s?.name);
            if (outerIn?.link != null) return resolve(L, outerIn.link);
            const k = widgetSlots.indexOf(slot);
            // a promoted value that doesn't fit its slot (a stale file) = keep the inner node's own value
            if (k >= 0 && k < wv.length && scalar(wv[k]) && fits(s.type, wv[k])) return { lit: wv[k] as Lit };
            return null;
        };
        const kid = level(sg, `${L.prefix}${n.id}:`, ctx, `${L.where} › ${(sg as { name?: string }).name ?? n.type}`);
        L.kids.set(n.id, kid);
        return kid;
    };

    /** Where a link really comes from, as ComfyUI's converter sees it: through reroutes, legacy PrimitiveNodes,
     *  subgraph inputs (-> the outer side), subgraph outputs (-> the inner node) and bypassed nodes (-> their input). */
    const resolve = (L: Level, linkId: number, depth = 0): In | null => {
        if (depth > 60) throw new Error(`${L.where}: link ${linkId} loops`);
        const l = L.links.get(linkId);
        if (!l) throw new Error(`${L.where}: link ${linkId} has no source`);
        if (l.origin === -10) {
            if (!L.ctx) throw new Error(`${L.where}: link ${linkId} reads a subgraph input outside a subgraph`);
            return L.ctx(l.slot);
        }
        const src = L.byId.get(l.origin);
        if (!src) throw new Error(`${L.where}: link ${linkId} comes from missing node ${l.origin}`);
        if (src.type === 'Reroute') {
            const up = src.inputs?.[0]?.link;
            return up == null ? null : resolve(L, up, depth + 1);
        }
        if (src.type === 'PrimitiveNode') {
            const v = (src.widgets_values as unknown[] | undefined)?.[0];
            return { lit: scalar(v) ? v : null };
        }
        const sg = subs.get(src.type);
        if (sg) {
            const kid = child(L, src, sg);
            const outLink = (sg as { outputs?: { linkIds?: number[] }[] }).outputs?.[l.slot]?.linkIds?.[0];
            if (outLink == null) return null;
            return resolve(kid, outLink, depth + 1);
        }
        if ((src.mode ?? 0) === 4) {                                     // bypassed: the matching-type input passes through
            const t = (src.outputs?.[l.slot] as { type?: string } | undefined)?.type;
            const through = src.inputs?.find((x) => (x as { type?: string }).type === t && x.link != null);
            return through ? resolve(L, through.link!, depth + 1) : null;
        }
        return { link: `${L.prefix}${l.origin}` };
    };

    const walk = (L: Level) => {
        for (const n of L.g.nodes) {
            if ((n.mode ?? 0) !== 0 || UI_ONLY.has(n.type)) continue;
            const id = `${L.prefix}${n.id}`;
            const here = `${L.where} node ${n.id} (${n.type})`;
            const sg = subs.get(n.type);
            if (sg) { walk(child(L, n, sg)); continue; }
            const inputs: Record<string, In> = {};
            for (const [k, v] of Object.entries(widgetNames(n.type, n.widgets_values, here))) inputs[k] = { lit: v };
            for (const s of n.inputs ?? []) {
                if (s.link == null) continue;
                const r = resolve(L, s.link);
                const key = s.widget?.name ?? s.name;
                if (r) inputs[key] = r;             // null = an unset subgraph input: the node keeps its own widget value
                else if (!s.widget) delete inputs[key];
            }
            out.set(id, { id, cls: n.type, title: n.title, inputs });
        }
    };
    walk(level(raw as UiGraph, '', null, file));
    return out;
}

export type ApiNode = { class_type: string; inputs: Record<string, unknown>; _meta?: { title?: string } };
export type ApiGraph = Record<string, ApiNode>;
export function readOurs(recipe: string): ApiGraph {
    return JSON.parse(readFileSync(join(ROOT, 'workflows', recipe, 'workflow.json'), 'utf8'));
}

const isLink = (v: unknown): v is [string, number] => Array.isArray(v) && v.length === 2 && typeof v[0] === 'string';
/** A wired input that comes straight from a primitive node -> that primitive's value (both sides). */
function oursValue(g: ApiGraph, v: unknown, depth = 0): { lit: Lit } | { link: string } {
    if (!isLink(v)) return { lit: v as Lit };
    const src = g[v[0]];
    if (src && PRIMS.has(src.class_type) && depth < 10) return oursValue(g, src.inputs.value, depth + 1);
    return { link: v[0] };
}
function officialValue(off: Map<string, FlatNode>, v: In, depth = 0): In {
    if ('lit' in v) return v;
    const src = off.get(v.link);
    if (src && PRIMS.has(src.cls) && depth < 10 && src.inputs.value) return officialValue(off, src.inputs.value, depth + 1);
    return v;
}
/** A model FILE is the same file whatever folder the loader lists it under (2.3 graphs say `ltxv/ltx2/<file>`). */
const MODEL_FILE = /\.(safetensors|pt|pth|onnx|gguf|ckpt|bin)$/i;
const base = (v: Lit) => (typeof v === 'string' && MODEL_FILE.test(v) ? v.split(/[\\/]/).pop()! : v);
const same = (a: Lit, b: Lit) => base(a) === base(b) || (typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) < 1e-9);
const show = (v: Lit) => (typeof v === 'string' ? JSON.stringify(v.length > 90 ? `${v.slice(0, 87)}…` : v) : String(v));

export interface Diff { nodeId: string; offId: string; cls: string; input: string; official: Lit; ours: Lit; why: string }

/** Every difference between the recipe and its official file (before maker-diff.json is applied). */
export function rawDiffs(pair: MakerOfficialPair, g: ApiGraph = readOurs(pair.recipe)): Diff[] {
    const off = readOfficial(pair.official);
    const toOurs = (offId: string) => pair.nodeMap?.[offId] ?? offId;
    const mapped = new Set<string>();
    const diffs: Diff[] = [];
    for (const [offId, o] of off) {
        const id = toOurs(offId);
        const u = g[id];
        if (!u || u.class_type !== o.cls) {
            diffs.push({ nodeId: offId, offId, cls: o.cls, input: '*', official: o.cls, ours: u ? u.class_type : null,
                why: u ? `LTX's node is a ${o.cls}, ours (${id}) is a ${u.class_type}` : `LTX's file has this node; ours doesn't` });
            continue;
        }
        mapped.add(id);
        const names = new Set([...Object.keys(o.inputs), ...Object.keys(u.inputs)]);
        for (const name of names) {
            const ov = o.inputs[name] ? officialValue(off, o.inputs[name]) : undefined;
            const has = Object.prototype.hasOwnProperty.call(u.inputs, name);
            const uv = has ? oursValue(g, u.inputs[name]) : undefined;
            if (!ov) continue;                                               // LTX's file doesn't set it: nothing to compare
            if ('link' in ov) {
                if (uv && 'lit' in uv && !isLink(u.inputs[name])) diffs.push({ nodeId: id, offId, cls: o.cls, input: name, official: `(wired from ${ov.link})`, ours: uv.lit, why: 'LTX wires this input; ours is a fixed value' });
                continue;
            }
            if (!uv) { diffs.push({ nodeId: id, offId, cls: o.cls, input: name, official: ov.lit, ours: null, why: 'ours does not set it' }); continue; }
            if ('link' in uv) { diffs.push({ nodeId: id, offId, cls: o.cls, input: name, official: ov.lit, ours: `(wired from ${uv.link})`, why: 'LTX has a fixed value; ours is wired from another node' }); continue; }
            if (!same(ov.lit, uv.lit)) diffs.push({ nodeId: id, offId, cls: o.cls, input: name, official: ov.lit, ours: uv.lit, why: 'different value' });
        }
    }
    const claimed = new Set([...off.keys()].map(toOurs));            // a class swap at the same id is reported once (above)
    for (const [id, u] of Object.entries(g)) {
        if (!mapped.has(id) && !claimed.has(id)) {
            diffs.push({ nodeId: id, offId: '', cls: u.class_type, input: '*', official: null, ours: u.class_type, why: `ours has this node; LTX's file doesn't` });
        }
    }
    return diffs;
}

export function readManifest(recipe: string) {
    return JSON.parse(readFileSync(join(ROOT, 'workflows', recipe, 'manifest.json'), 'utf8'));
}

export function loadMakerDiff(recipe: string): MakerDiffFile | null {
    const p = join(ROOT, 'workflows', recipe, 'maker-diff.json');
    return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null;
}

/** Our input is fed by the node a manifest role writes, through our own text nodes (trigger word, prefix, switch). */
const TEXT_PASS = new Set(['StringReplace', 'StringConcatenate', 'PrimitiveString', 'PrimitiveStringMultiline', 'ComfySwitchNode',
    'PrimitiveInt', 'PrimitiveFloat', 'ComfyMathExpression', 'LTXFloatToInt', 'CM_FloatToInt']);
export function fedByRole(g: ApiGraph, roles: { nodeId: string; role?: string }[], wanted: RegExp, nodeId: string, input: string, depth = 0): boolean {
    const v = g[nodeId]?.inputs[input];
    if (!isLink(v) || depth > 6) return false;
    const src = String(v[0]);
    const r = roles.find((i) => i.nodeId === src)?.role;
    if (r && wanted.test(r)) return true;
    const n = g[src];
    return !!n && TEXT_PASS.has(n.class_type) && Object.keys(n.inputs).some((k) => fedByRole(g, roles, wanted, src, k, depth + 1));
}

const key = (d: { nodeId: string; input: string }) => `${d.nodeId}\u0000${d.input}`;

type Setting = { key: string; makerDefault: Lit; targets?: { nodeId: string; fieldName: string }[]; options?: { value: Lit; writes?: { nodeId: string; fieldName: string; value?: Lit }[] }[] };
/** The graph writes a setting makes at its maker default (its targets + the default option's fixed writes). */
function settingWrites(s: Setting): { nodeId: string; fieldName: string; value: Lit }[] {
    const writes = (s.targets ?? []).map((t) => ({ ...t, value: s.makerDefault }));
    for (const o of s.options ?? []) if (same(o.value, s.makerDefault)) for (const w of o.writes ?? []) writes.push({ nodeId: w.nodeId, fieldName: w.fieldName, value: w.value ?? o.value });
    return writes;
}
/** Where a write really lands: a target on a primitive / pure converter lands on every node input it feeds. */
function landings(g: ApiGraph, nodeId: string, field: string, depth = 0): { nodeId: string; input: string }[] {
    const n = g[nodeId];
    if (depth < 10 && n && ((PRIMS.has(n.class_type) && field === 'value') || CONVERT.has(n.class_type))) {
        const fed = Object.entries(g).flatMap(([id, m]) => Object.entries(m.inputs).filter(([, v]) => isLink(v) && v[0] === nodeId).map(([inp]) => ({ nodeId: id, input: inp })));
        if (fed.length) return [{ nodeId, input: field }, ...fed.flatMap((f) => (PRIMS.has(g[f.nodeId]?.class_type) || CONVERT.has(g[f.nodeId]?.class_type) ? landings(g, f.nodeId, 'value', depth + 1) : [f]))];
    }
    return [{ nodeId, input: field }];
}
/** node·input -> the setting that writes it (directly or through primitives), with the value it writes by default. */
export function settingMap(pair: MakerOfficialPair, g = readOurs(pair.recipe), manifest: { settings?: Setting[] } = readManifest(pair.recipe)): Map<string, { key: string; makerDefault: Lit }> {
    const out = new Map<string, { key: string; makerDefault: Lit }>();
    for (const s of manifest.settings ?? []) for (const w of settingWrites(s)) for (const l of landings(g, w.nodeId, w.fieldName)) out.set(key(l), { key: s.key, makerDefault: w.value });
    return out;
}

/** Plain failure lines for one recipe: unlisted differences, stale / wrong list entries, settings defaults. */
/** `over` = an in-memory graph / manifest instead of the files (the lock's break-it-on-purpose tests). */
export function check(pair: MakerOfficialPair, over: { graph?: ApiGraph; manifest?: unknown } = {}): string[] {
    const fails: string[] = [];
    const tag = `${pair.recipe} vs ${pair.official}`;
    let diffs: Diff[];
    try { diffs = rawDiffs(pair, over.graph ?? readOurs(pair.recipe)); } catch (e) { return [`${tag}: ${(e as Error).message}`]; }
    const md = loadMakerDiff(pair.recipe);
    const listed = new Map((md?.differences ?? []).map((e) => [key(e), e]));
    if (md && md.official !== pair.official) fails.push(`${tag}: maker-diff.json says official "${md.official}" (the map says "${pair.official}")`);
    const manifest = (over.manifest ?? readManifest(pair.recipe)) as {
        inputs?: { nodeId: string; fieldName: string; role?: string }[];
        settings?: Setting[];
    };
    const g = over.graph ?? readOurs(pair.recipe);
    const off = readOfficial(pair.official);
    const fromOurs = new Map<string, string>();
    for (const k of off.keys()) fromOurs.set(pair.nodeMap?.[k] ?? k, k);

    for (const s of manifest.settings ?? []) {
        for (const w of settingWrites(s)) {
            for (const l of landings(g, w.nodeId, w.fieldName)) {
                const offId = fromOurs.get(l.nodeId);
                const o = offId ? off.get(offId) : undefined;
                if (!o || o.cls !== g[l.nodeId]?.class_type) {
                    if (!listed.has(key({ nodeId: l.nodeId, input: '*' }))) {
                        fails.push(`${tag} · setting ${s.key} lands on node ${l.nodeId}.${l.input}, which LTX's file doesn't have (list the node in maker-diff.json)`);
                    }
                    continue;
                }
                const ovIn = o.inputs[l.input] ? officialValue(off, o.inputs[l.input]) : undefined;
                if (!ovIn || !('lit' in ovIn)) continue;
                if (!same(ovIn.lit, w.value)) {
                    const e = listed.get(key(l));
                    if (!(e && e.kind === 'doc' && e.doc)) {
                        fails.push(`${tag} · setting ${s.key} · node ${l.nodeId}.${l.input} · LTX default ${show(ovIn.lit)} · our default ${show(w.value)} — the maker default must be LTX's value (or a documented exception in maker-diff.json)`);
                    }
                }
            }
        }
    }
    const roleAt = new Set((manifest.inputs ?? []).map((i) => key({ nodeId: i.nodeId, input: i.fieldName })));
    // media / save names / seeds / drawn paths by input name; size, length and prompt only when a manifest input feeds them
    const APP_FIELDS = new Set(['image', 'video', 'file', 'audio', 'filename_prefix', 'noise_seed', 'seed', 'points_store', 'coordinates']);
    const seen = new Set<string>();
    for (const d of diffs) {
        const k = key(d);
        seen.add(k);
        const e = listed.get(k);
        const line = `${tag} · node ${d.nodeId}${d.offId && d.offId !== d.nodeId ? ` (LTX ${d.offId})` : ''} (${d.cls}) · ${d.input === '*' ? 'whole node' : d.input} · LTX ${show(d.official)} · ours ${show(d.ours)} — ${d.why}`;
        if (!e) { fails.push(`${line}. Fix our graph, or list it in workflows/${pair.recipe}/maker-diff.json with a reason.`); continue; }
        if (!same(e.official, d.official) || !same(e.ours, d.ours)) {
            fails.push(`${line}. maker-diff.json lists LTX ${show(e.official)} · ours ${show(e.ours)} — the listed values are stale.`);
            continue;
        }
        if (!e.reason?.trim()) fails.push(`${line}. maker-diff.json gives no reason.`);
        if (e.kind === 'doc' && !e.doc?.trim()) fails.push(`${line}. A documented exception needs its doc.`);
        if (e.kind === 'setting') {
            const s = settingMap(pair, g, manifest).get(k);
            if (!s) fails.push(`${line}. Listed as a user setting, but no manifest settings row lands on ${d.nodeId}.${d.input}.`);
            else if (!same(s.makerDefault, d.official)) fails.push(`${line}. Listed as a user setting, but setting ${s.key}'s makerDefault ${show(s.makerDefault)} is not LTX's ${show(d.official)}.`);
        }
        if (e.kind === 'app' && !roleAt.has(k) && !APP_FIELDS.has(d.input) && !fedByRole(g, manifest.inputs ?? [], /^(prompt|motion_prompt|seed|width|height|short_side|duration|length|frames|out_width|out_height|source_\w+)$/, d.nodeId, d.input)) {
            fails.push(`${line}. Listed as app-supplied, but ${d.nodeId}.${d.input} is no manifest input and not a media / prompt / seed / size / length field.`);
        }
        if (e.kind === 'node' && d.input !== '*') fails.push(`${line}. kind "node" is only for a whole missing / extra node.`);
    }
    for (const e of md?.differences ?? []) {
        if (!seen.has(key(e))) fails.push(`${tag} · maker-diff.json lists node ${e.nodeId} · ${e.input}, but that difference is gone — delete the entry.`);
    }
    return fails;
}

export const PAIRS = MAKER_OFFICIAL_MAP;

/** A recipe with NO official file (MAKER_NODE_DOCS): source basis 'node-docs', and every setting's makerDefault = the
 *  node's documented default (vendor/ltx-official/nodes/node-defaults.json, read from the pinned node source) or a
 *  value in a vendored official file, or a listed doc value. Where the node is in the graph, the setting must reach it. */
export function checkNodeDocs(r: MakerNodeDocsRecipe, over: { graph?: ApiGraph; manifest?: unknown } = {}): string[] {
    const tag = `${r.recipe} (no official file — built from node docs)`;
    const fails: string[] = [];
    const table = JSON.parse(readFileSync(join(ROOT, NODE_DOCS_FILE), 'utf8')) as { classes: Record<string, { defaults: Record<string, Lit> }> };
    const g = over.graph ?? readOurs(r.recipe);
    const m = (over.manifest ?? readManifest(r.recipe)) as { settings?: Setting[]; source?: unknown };
    if (JSON.stringify(m.source) !== JSON.stringify(nodeDocsSource(r))) {
        fails.push(`${tag} · manifest.source must be ${JSON.stringify(nodeDocsSource(r))} (basis "node-docs"), is ${JSON.stringify(m.source)}`);
    }
    if (!Object.values(g).some((n) => n.class_type === r.node)) fails.push(`${tag} · the graph has no ${r.node} node`);
    const keys = (m.settings ?? []).map((x) => x.key);
    for (const k of keys) if (!r.defaults[k]) fails.push(`${tag} · setting ${k} has no documented default in MAKER_NODE_DOCS (node input, official file value, or doc)`);
    for (const k of Object.keys(r.defaults)) if (!keys.includes(k)) fails.push(`${tag} · MAKER_NODE_DOCS names setting ${k}, which the manifest doesn't have`);
    for (const s of m.settings ?? []) {
        const d = r.defaults[s.key];
        if (!d) continue;
        let want: Lit;
        let got: Lit = s.makerDefault;
        if ('node' in d) {
            const def = table.classes[d.node]?.defaults?.[d.input];
            if (def === undefined) { fails.push(`${tag} · setting ${s.key}: ${d.node}.${d.input} has no default in ${NODE_DOCS_FILE} (re-run scripts/ltx-recipes/node-defaults.py)`); continue; }
            want = def;
            if (d.perFps && typeof got === 'number') got = Math.round(got * d.perFps);
            const at = Object.entries(g).filter(([, n]) => n.class_type === d.node).map(([id]) => id);
            const reached = at.some((id) => (s.targets ?? []).some((t) => (t.nodeId === id && t.fieldName === d.input)
                || landings(g, t.nodeId, t.fieldName).some((l) => (l.nodeId === id && l.input === d.input)
                    || (g[l.nodeId]?.class_type === 'ComfyMathExpression' && isLink(g[id].inputs[d.input]) && (g[id].inputs[d.input] as [string, number])[0] === l.nodeId))));
            if (at.length && !reached) fails.push(`${tag} · setting ${s.key} never reaches ${d.node}.${d.input} in the graph`);
        } else if ('official' in d) {
            const v = readOfficial(d.official).get(d.nodeId)?.inputs[d.input];
            if (!v || !('lit' in v)) { fails.push(`${tag} · setting ${s.key}: ${d.official} node ${d.nodeId}.${d.input} has no literal value`); continue; }
            want = v.lit;
        } else {
            if (!d.doc?.trim()) fails.push(`${tag} · setting ${s.key}: a documented value needs its doc`);
            want = d.value as Lit;
        }
        if (!same(want, got)) fails.push(`${tag} · setting ${s.key} · documented default ${show(want)} · our default ${show(s.makerDefault)}${'perFps' in d && d.perFps ? ` (× ${d.perFps} fps = ${show(got)} frames)` : ''}`);
    }
    return fails;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {   // run as a script (not imported)
    const only = process.argv.slice(2);
    let n = 0;
    for (const p of PAIRS.filter((x) => !only.length || only.includes(x.recipe))) {
        const f = check(p);
        n += f.length;
        console.log(`\n######## ${p.recipe}  vs  ${p.official}   (${f.length})`);
        if (process.env.SUMMARY) { const nodes = f.filter((l) => l.includes('· whole node ·')).length; console.log(`  nodes ${nodes}  values ${f.length - nodes}`); continue; }
        for (const l of f) console.log('  ' + l.replace(`${p.recipe} vs ${p.official} · `, ''));
    }
    console.log(`\n${n} unlisted differences`);
}
