/* ═══════════════════════════════════════════════════════════════
   ONE ENGINE NAME RESOLVER (owner GO 2026-11-14, after the live A100 test) — docs/ad/engine-names.md.
   Every door that turns words or an id into an engine calls `resolveEngine`: the pay card / run (video-cell
   `matchVideoRows`), the AD's setVideoEngine / pickShotEngine / makeShot (`engineRowFor`), saved shot picks
   (exact id or alias first, the SAME `pickNames` as `findPickModel`). Every door that SAYS an engine says
   `engineLabel` (the card's `plainModelName`, "· your GPU" for a GPU row; "<name> · <door>" for a cloud row).
   A refusal lists candidates with `closestEngines` (≤ 8 lines "name — id" + "N more"), never one block.
   Round-trip law: whatever listVideoEngines hands the AD (id, gpu:<machine>|id, alias, name, "name — via door")
   is accepted back here. Lock: engine-names-lock.test.ts.
   ═══════════════════════════════════════════════════════════════ */
import { barePick, pickNames, plainModelName, isGpuModel, LTX_GPU_BASE, type KeyName } from '@/lib/capability-map';

/** What the resolver needs to know of a row: the model's own fields + the door it comes through. */
export interface EngineView { manifestId: string; modelId: string; name: string; aliases?: string[]; keyNeeded?: KeyName | string; door: string }

/** A row's names before 2026-11-14 that are no longer its one name — still accepted (AD words, saved notes).
 *  "LTX-2.5 22B Distilled · your GPU" named BOTH single-stage GPU rows until then (the AD couldn't tell them apart);
 *  it now means the t2v/i2v row (the Make box's Standard LTX). */
export const OLD_ENGINE_NAMES: Readonly<Record<string, readonly string[]>> = {
    'comfyui|ltx-2.5-text-image-to-video-v2': [LTX_GPU_BASE, `${LTX_GPU_BASE} · Single-Stage`],
    // T1 (GPU smoke 2026-11-15): renamed "Two-Stage (ComfyUI template…)" — it never was single stage; the old words still open it.
    'comfyui|ltx-2.5-i2v-single-stage-distilled': [`${LTX_GPU_BASE} · Single-Stage (picture only)`, 'LTX-2.5 local i2v (single stage)'],
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
// Joining words never name an engine: "Cinema Studio 4.0 via Higgsfield direct" = "Higgsfield Cinema Studio 4.0".
const bare = (s: string) => norm(s.replace(/\b(via|through|thru|on|with|using|from|direct|the|engine|model)\b/gi, ' '));
const idOf = (v: EngineView) => `${v.manifestId}|${v.modelId}`;
const asModel = (v: EngineView) => ({ name: v.name, manifestId: v.manifestId, keyNeeded: v.keyNeeded as KeyName | undefined });

/** THE words for an engine: GPU → the card name ("LTX-2.5 22B Distilled · Two-Stage · your GPU"); cloud → "<name> · <door>". */
export function engineLabel(v: EngineView): string {
    return isGpuModel(asModel(v)) ? plainModelName(asModel(v)) : `${v.name} · ${v.door}`;
}

/** Every spelling of a row's NAME (bare-normalized): the card name, it without "· your GPU", the research name, the
 *  research name without its bracket / door prefix (H-RUN-88), old names — each alone and with its door either side. */
export function engineSpellings(v: EngineView): string[] {
    const card = plainModelName(asModel(v));
    const d = v.door, dd = d.replace(/\.\w+$/, '');
    const short = v.name.replace(/\s*\([^)]*\)/g, '').replace(new RegExp(`^${dd.replace(/[^\w ]/g, '')}\\s+`, 'i'), '').trim();
    const names = [card, card.replace(/\s*·\s*your GPU$/, ''), v.name, short, ...(OLD_ENGINE_NAMES[idOf(v)] ?? [])];
    return [...new Set(names.flatMap((n) => [n, `${n} ${d}`, `${d} ${n}`, `${n} ${dd}`, `${dd} ${n}`]).map(bare))];
}

/** "our cloud GPU", "the GPU I rented", "my GPU", "the pod", "your GPU", "RunPod" — the director's OWN GPU, never a paid service. */
const GPU_PHRASE = String.raw`(?:\b(?:on|in|with|using|through|via)\s+)?(?:\b(?:our|my|the|your)\s+)?(?:\bown\s+)?(?:\b(?:cloud|rented|runpod|local)\s+)?\b(?:gpu|pod)\b(?:\s+(?:i|we)\s+rented\b)?|\brunpod\b`;
const GPU_WORDS = new RegExp(GPU_PHRASE, 'i');
const GPU_WORDS_ALL = new RegExp(GPU_PHRASE, 'gi');

/** Pure (tested): the rows `want` names. 1. exact id / alias (`gpu:<machine>|` stripped — the saved-pick rule);
 *  2. a bare door id with one engine; an id-shaped word (`a|b`, or `isDoorId`) stops here — never a sibling found
 *  through words (SHIP R-1); 3. the full name one row has (card / research / "name via door"), then any spelling of
 *  the name (± door, joining words ignored); 4. a door alone.
 *  More than one row back = ambiguous: the caller refuses and lists them (`closestEngines`). */
export function resolveEngine<R>(rows: readonly R[], want: string, view: (r: R) => EngineView, isDoorId: (w: string) => boolean = () => false): R[] {
    const w = barePick(want.trim());
    if (!w) return [];
    const byId = rows.find((r) => pickNames(view(r), w));
    if (byId) return [byId];
    // R1 (GPU smoke 2026-11-15): "on our cloud GPU" picked LTX's PAID online service (ltx-direct). Words that name the
    // director's own GPU narrow the search to the your-GPU rows — never a cloud row; the rest of the words pick among them.
    if (GPU_WORDS.test(w) && !rows.every((r) => !isGpuModel(asModel(view(r))))) {
        const gpu = rows.filter((r) => isGpuModel(asModel(view(r))));
        const whole = gpu.length < rows.length ? resolveEngine(gpu, w, view, isDoorId) : []; // a full card name ("… · your GPU")
        if (whole.length) return whole;
        const rest = w.replace(GPU_WORDS_ALL, ' ').replace(/[\s·,–—-]+$/, '').trim();
        if (!bare(rest)) return gpu;
        const noGpu = (n: string) => n.replace(GPU_WORDS_ALL, ' ').replace(/[\s·,–—-]+$/, '').trim();
        const hits = resolveEngine(gpu, rest, (r) => { const v = view(r); return { ...v, name: noGpu(v.name) }; }, isDoorId);
        if (hits.length) return hits;
        const words = rest.toLowerCase().split(/[^a-z0-9.]+/).filter((x) => x.length > 1 && !/^(on|in|the|our|my|with|using|via|engine|model)$/.test(x));
        return gpu.filter((r) => { const v = view(r); const hay = `${v.name} ${plainModelName(asModel(v))}`.toLowerCase(); return words.every((x) => hay.includes(x)); });
    }
    const byDoor = rows.filter((r) => view(r).manifestId === w);
    if (byDoor.length === 1) return byDoor;
    // KR4-6 (Klotho rerun 4: "fal-kling-v4|kling-4.0" refused twice, though fal-kling-v4 is one engine): an `a|b` that is no
    // id → the door `a` in THIS list: its one engine, else the one(s) its name `b` names (several → the caller
    // asks); `b` naming none of them → nothing. A door not in this list → nothing — never a sibling through `b` (SHIP R-1).
    const pipe = w.indexOf('|');
    if (pipe > 0 && !/\s/.test(w)) {
        const door = rows.filter((r) => view(r).manifestId === w.slice(0, pipe));
        if (door.length <= 1) return door;
        return resolveEngine(door, w.slice(pipe + 1).replace(/[-_/]+/g, ' '), view);
    }
    if (!/\s/.test(w) && (isDoorId(w) || byDoor.length > 0)) return byDoor;
    const b = bare(w);
    if (!b) return [];
    // The FULL name as a list showed it (card name, research name, "<name> — via <door>") names its one row first —
    // "Seedance 2.0" is the fal row even though "Seedance 2.0 (via OpenRouter)" shortens to the same words.
    const full = (v: EngineView) => [plainModelName(asModel(v)), v.name, `${v.name} ${v.door}`].map(bare);
    const exact = rows.filter((r) => full(view(r)).includes(b));
    if (exact.length === 1) return exact;
    const named = rows.filter((r) => engineSpellings(view(r)).includes(b));
    if (named.length) return named;
    const doorAlone = rows.filter((r) => { const d = view(r).door; return [d, d.replace(/\.\w+$/, '')].some((k) => bare(k) === b); });
    if (doorAlone.length) return doorAlone;
    // KR4-6: the words as people say them ("kling 3 pro", "MiniMax Turbo") — every said word is in the row's name or door
    // (3 = 3.0, v4 = 4) AND the last word said ends the maker's name: the tier word ends a name, so "Kling 4.0" never
    // lands on Kling 4.0 Flash (exact model, never a cheaper tier). Several rows → the caller asks which.
    const said = looseWords(w);
    if (!said.length) return [];
    return rows.filter((r) => {
        const v = view(r), names = [v.name, plainModelName(asModel(v))].map(looseWords);
        const have = new Set([...names.flat(), ...looseWords(v.door)]);
        return said.every((x) => have.has(x)) && names.some((n) => n[n.length - 1] === said[said.length - 1]);
    });
}

/** GUARD Q2 (KC12-5, Klotho check 12: '"that engine" is not an engine that…' — a made-up id had no name to say): an
 *  id-shaped word no row has ("fal-minimax-h3-max-reference|minimax-h3-max") → the ONE engine its words name, each `|`
 *  half in turn (the door half first, a leading "fal-" dropped), else undefined. Refusals and the chat say THAT name. */
export function engineFromIdWords<R>(rows: readonly R[], want: string, view: (r: R) => EngineView): R | undefined {
    const w = want.trim();
    if (!w || /\s/.test(w) || !/[|_-]/.test(w)) return undefined;
    for (const half of w.split('|')) {
        const words = half.replace(/^(?:fal|gpu)-/i, '').replace(/[-_/]+/g, ' ').trim();
        const hits = words ? resolveEngine(rows, words, view) : [];
        if (hits.length === 1) return hits[0];
    }
    return undefined;
}

const LOOSE_FILLER = new Set(['via', 'through', 'thru', 'on', 'with', 'using', 'from', 'direct', 'the', 'a', 'an', 'engine', 'model', 'please', 'one']);
/** Pure: a name's words, loosely ("Kling v3.0 Pro" → kling 3 pro). */
export function looseWords(s: string): string[] {
    return s.toLowerCase().split(/[^a-z0-9.]+/).map((x) => x.replace(/^v(?=\d)/, '').replace(/(\.0)+$/, '').replace(/^\.+|\.+$/g, ''))
        .filter((x) => x && !LOOSE_FILLER.has(x));
}

/** Pure (tested): a refusal's candidates — the ≤ `max` rows closest to `want` (shared words; ready first), one per
 *  line "- <label> — <id>", then "N more (listVideoEngines)". Never a 40-engine block. */
export function closestEngines<R>(rows: readonly R[], want: string, view: (r: R) => EngineView, ready: (r: R) => boolean = () => true, max = 8): string {
    const words = new Set(want.toLowerCase().split(/[^a-z0-9.]+/).filter((x) => x.length > 1));
    const score = (r: R) => { const v = view(r); const hay = `${idOf(v)} ${engineLabel(v)} ${v.name}`.toLowerCase(); return [...words].filter((x) => hay.includes(x)).length; };
    const ranked = rows.map((r, i) => ({ r, i, s: score(r), ok: ready(r) ? 0 : 1 }))
        .sort((a, b) => b.s - a.s || a.ok - b.ok || a.i - b.i).slice(0, max);
    const lines = ranked.map(({ r }) => `- ${engineLabel(view(r))} — ${idOf(view(r))}`);
    const more = rows.length - ranked.length;
    return `${lines.join('\n')}${more > 0 ? `\n${more} more (listVideoEngines)` : ''}`;
}
