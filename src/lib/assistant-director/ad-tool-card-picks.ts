/* ═══════════════════════════════════════════════════════════════
   ad-tool-card-picks — TOOLS-AD5 (2026-11-08). The ONE place a tool card's PICKS
   (engine, Output section, the card's own knobs; Grade's free Exact colour controls)
   are checked and written, for BOTH AD doors:
     • `setToolCard` — set the picks, never run (nothing made, nothing charged);
     • `makeToolCard` — the same write, then the card's own run function.
   Every write goes through the canvas's `deps.updateCardData` with the SAME patch the
   card's own control writes (engine pill = `engineSwitchPatch`;
   Exact controls through `gradeExactWrite`, the function the Grade card's Colour/Look
   rows call). All checks run BEFORE any write: a refusal never leaves a half-set card.
   Moved here unchanged from ad-muybridge-tools.ts: the engine lists, settings/Output
   validation and the words helpers (makeToolCard + setToolCard share them).
   ═══════════════════════════════════════════════════════════════ */
import { currentEngine } from '@/lib/studio-bridge/retired-models';
import { toolEngines, type ToolEnginesOptions } from '@/lib/studio-bridge/tool-engines';
import { browserTruthContext } from '@/lib/studio-bridge/browser-truth';
import { doorTruth, doorPriceWords } from './ad-model-catalog';
import { FINISHING_CARDS, FINISHING_KINDS, finishingSpecForNodeType, type FinishingKind } from '@/components/vpb/finishing-cards';
import { GRADE_CARD, GRADE_EXACT_ENGINE, GRADE_EXACT_ID, GRADE_EXACT_LABEL, gradeExactWrite, isExactGradeEngine, isLutAsset } from '@/components/vpb/grade-card';
import type { GridJob } from '@/lib/studio-bridge/grid';
import { cardSettingsFor } from '@/lib/studio-bridge/output-options';
import { cardSettingRefusal, cardSettingValueWords, cardSettingRangeWords } from '@/lib/studio-bridge/card-settings';
import { outputPlan, applyOutputPick, currentPick, engineSwitchPatch, MAKER_DEFAULT, type OutputPlan, type OutputField, type OutputPick } from '@/components/vpb/tool-output';
import {
    MERGE_MODES, MERGE_MODE_LABELS, DEFAULT_MERGE_SETTINGS, validateMergeSettings,
    type MergeMode, type MergeSettings,
} from '@/lib/compose-merge/merge-graph';
import { GRADE_COLOUR_KEYS, GRADE_COLOUR_LABELS, gradeSettingsFrom, validateGradeSettings, isNeutralGrade, type GradeColourKey } from '@/lib/compose-grade/grade-graph';

/** The canvas's graph accessors for running a tool card — exactly the deps the card's own "Make it"
 *  hands `runMatteCard` / `runMergeCard`. Registered by the canvas while mounted (muybridge-handle). */
export interface ToolCardRunDeps {
    getNodes(): Array<{ id: string; type?: string; data?: Record<string, unknown> }>;
    getEdges(): Array<{ source: string; target: string; targetHandle?: string | null }>;
    updateCardData(cardId: string, patch: Record<string, unknown>): void;
    clipKeyOfNode(nodeId: string): string | undefined;
}

export type ToolCardKind = 'matte' | 'merge' | 'grade' | FinishingKind;
/* TOOLS-D3 (+TOOLS-H2 grade): the ONE kind list — never a second hand list (test checks this literally). */
export const TOOL_CARD_KINDS: readonly ToolCardKind[] = ['matte', 'merge', 'grade', ...FINISHING_KINDS];
export function toolCardKindOf(node: { type?: string } | undefined): ToolCardKind | null {
    if (node?.type === 'matteNode') return 'matte';
    if (node?.type === 'mergeNode') return 'merge';
    if (node?.type === GRADE_CARD.nodeType) return 'grade';
    return finishingSpecForNodeType(node?.type)?.kind ?? null;
}
export const engineId = (e: { manifestId: string; modelId: string }) => `${e.manifestId}|${e.modelId}`;

/** Any job's grid engines with the AD's price words — THE list the card's engine pills show.
 *  Generic over `job` (TOOLS-D3) so Matte and the three finishing cards share ONE function —
 *  never a copy per kind. `opts` (TOOLS-H2) lets Grade narrow to video-only cells, the SAME
 *  `toolEngines(job, ctx, {medium:'video'})` filter `MuybridgeGradeNode.tsx` reads — a picture-only
 *  colour-correction engine must never show up for a clip. */
export function jobEngines(job: GridJob, opts?: ToolEnginesOptions): Array<{ id: string; name: string; door: string; usable: boolean; reason: string; price: string; manifestId: string; modelId: string; outputs: string }> {
    const ctx = browserTruthContext();
    return toolEngines(job, ctx, opts).map((e) => {
        const tr = doorTruth(e.cell, job, ctx);
        const plan = outputPlan({ manifestId: e.manifestId, modelId: e.modelId, name: e.name });
        const outputs = plan.formats.filter((p) => p.offered).map((p) => p.short).join('/');
        return { id: engineId(e), name: e.name, door: e.doorName, usable: e.truth.usable, reason: e.truth.reason, price: doorPriceWords(e.cell, job, tr), manifestId: e.manifestId, modelId: e.modelId, outputs };
    });
}
/** Matte's own engines — kept as a named alias so the existing call sites below read the same. */
export const matteEngines = () => jobEngines('video-matte');
/** Grade's own engines (TOOLS-H2) — AI-look cells for a CLIP only (medium:'video'); the Exact
 *  colour tool is never in this list (it has no grid cell; the AD picks it by GRADE_EXACT_ID or the word "exact" — TOOLS-AD5). */
export const gradeEngines = () => jobEngines(GRADE_CARD.job, { medium: 'video' });
// TOOLS-D4: ONE short "outputs:" clause per line (the AD's context folds on long lists) — the engine's
// own offered OUTPUT formats (outputPlan), never a hand-kept list. "maker default only" = nothing offered.
// F-4 (owner: no prices outside Settings → Usage): engine labels in step lines / errors carry NO price — the AD's
// "how much?" answer is lookUpPrice's card line.
export const engineList = (rows: ReturnType<typeof matteEngines>) =>
    rows.length ? rows.map((r) => `${r.name} (${r.door}${r.usable ? '' : ` — ${r.reason}`}, outputs: ${r.outputs || 'maker default only'}) id ${r.id}`).join('; ') : 'none in the app yet';

/* F-5/F-6 (paid live run 2026-11-23: "topaz-precision", "topaz-sdr-to-hdr" refused → the AD guessed again and then
   claimed SDR → HDR "is its own tool, not Grade"): the ONE engine matcher every door that takes an engine uses. It
   matches against the card's REAL engine rows only: the exact id, then the id / model id / display name (with or
   without its "(…)" part) ignoring case, then a near id — every word of it in ONE row's id + name. Never a guess
   between two rows: two hits = a miss that names them. */
const words = (t: string): string[] => t.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
export function findEngineRow<R extends { id: string; name: string; modelId: string }>(rows: readonly R[], raw: string): R | undefined {
    const want = raw.trim();
    if (!want) return undefined;
    const exact = rows.find((r) => r.id === want);
    if (exact) return exact;
    const low = want.toLowerCase();
    const named = rows.filter((r) => [r.id, r.modelId, r.name, r.name.replace(/\s*\([^)]*\)\s*$/, '')].some((x) => x.trim().toLowerCase() === low));
    if (named.length === 1) return named[0];
    const w = words(want);
    if (!w.length) return undefined;
    const near = rows.filter((r) => { const have = new Set(words(`${r.id} ${r.name}`)); return w.every((x) => have.has(x)); });
    return near.length === 1 ? near[0] : undefined;
}
/** rehearsal 3 G6 (2026-11-28): the engine a makeToolCard call WILL run — the named one matched exactly as
 *  writeToolCardPicks matches it (findEngineRow over the card's own rows, name OR id), else the card's own pick.
 *  The pay card's price line reads THIS, never only an "id|id" (a name used to fall back to the card's OLD engine). */
export function engineToRun(node: { type?: string; data?: Record<string, unknown> } | undefined, want: unknown): { manifestId: string; modelId: string } | undefined {
    const kind = toolCardKindOf(node);
    const w = typeof want === 'string' ? want.trim() : '';
    if (kind && kind !== 'merge' && w) {
        const rows = kind === 'matte' ? matteEngines() : kind === 'grade' ? gradeEngines() : jobEngines(FINISHING_CARDS[kind].job);
        const e = findEngineRow(rows, w);
        if (e) return { manifestId: e.manifestId, modelId: e.modelId };
        if (w.includes('|')) { const [manifestId, modelId] = w.split('|'); return currentEngine({ manifestId, modelId }); }
        return undefined; // a name that matches no engine: run() refuses it — never price the old one
    }
    const e = node?.data?.engine as { manifestId?: string; modelId?: string } | undefined;
    // UPRES LADDER: a saved maker-retired engine prices as its replacement — the one the run sends (retired-models.ts).
    return e?.manifestId && e.modelId ? currentEngine({ manifestId: e.manifestId, modelId: e.modelId }) : undefined;
}
/** The miss words: the card's real engines by display name (+ id), no price (F-4). */
export function engineNames(rows: ReadonlyArray<{ id: string; name: string; door: string; usable: boolean; reason: string }>): string {
    return rows.length ? rows.map((r) => `${r.name} (${r.door}${r.usable ? '' : ` — ${r.reason}`}) id ${r.id}`).join('; ') : 'none in the app yet';
}

/** TOOLS-D4: the card `settings` keys `makeToolCard` is allowed to write for each kind — exactly the
 *  knobs that kind's OWN card draws (FINISHING_CARDS flags for the three finishing cards; Matte always
 *  draws one Strength row; Grade's AI engine draws Prompt+Strength — TOOLS-H2; its Exact colour tool's
 *  Lift/Gamma/… knobs live in card data `grade`, set by GRADE_EXACT_SETTING_KEYS below — TOOLS-AD5). Never a hand-kept list that can drift from the card.
 *  Merge is NOT in here — it has its own typed knobs (mode/opacity/edgeSoften/edgeGrow/x/y/scale) with
 *  real ranges, so it is validated by `validateMergeSettings` (TOOLS-H3) instead of a flat name list. */
export const KNOWN_SETTINGS_KEYS: Readonly<Record<Exclude<ToolCardKind, 'merge'>, readonly string[]>> = {
    matte: ['strength'],
    grade: ['strength', 'prompt'],
    refine: ['strength', 'width', 'height', 'prompt'],
    upscale: ['width', 'height'],
    decompress: ['strength'],
};

/* TOOLS-H3: the Merge card's own controls — ONE spec (`@/lib/compose-merge/merge-graph`) the card
 * itself reads (`MuybridgeMergeNode.tsx`'s `patchSettings`) and the AD reads here. Same stored units
 * as the card writes: opacity 0..1, scale ×1 (the card only SHOWS them as %). */
export const MERGE_SETTING_KEYS = ['mode', 'opacity', 'edgeSoften', 'edgeGrow', 'x', 'y', 'scale', 'despill', 'despillMix', 'despillExpand', 'screenShrink'] as const;
/** Test-only export: lets `ad-tool-card-settings.test.ts` prove the AD's accepted keys equal the
 *  card's own control spec without duplicating the list in the test. */
export const MERGE_SETTINGS_KEYS_FOR_TEST = MERGE_SETTING_KEYS;

/** Apply the Merge card's OWN controls — same stored units + same validation
 *  (`validateMergeSettings`) the card's own "Make it" would hit, writing through the SAME
 *  `settings` field `MuybridgeMergeNode`'s `patchSettings` writes. Unknown key or an out-of-range
 *  value (incl. an unknown Mode) → a loud plain refusal naming the allowed keys/range/modes;
 *  never a partial write. */
export function applyMergeSettingsPatch(
    current: Partial<MergeSettings>,
    raw: unknown,
): { ok: true; settings: MergeSettings; changed: boolean } | { ok: false; message: string } {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
        return { ok: false, message: 'settings must be an object of setting name \u2192 value (e.g. {"opacity": 0.5}).' };
    }
    const merged: MergeSettings = { ...DEFAULT_MERGE_SETTINGS, ...current };
    let changed = false;
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
        if (!(MERGE_SETTING_KEYS as readonly string[]).includes(k)) {
            return { ok: false, message: `"${k}" is not a Merge control. Merge's controls: ${MERGE_SETTING_KEYS.join(', ')}.` };
        }
        // Review fix (Axon): the AD is told the modes by their card names ("Soft light"), the card stores
        // ids ("soft-light") — accept either, case-insensitive, so a label never loops on a refusal.
        let val = v;
        if (k === 'mode' && typeof v === 'string') {
            const want = v.trim().toLowerCase();
            const hit = MERGE_MODES.find((m) => m === want || MERGE_MODE_LABELS[m].toLowerCase() === want);
            if (hit) val = hit;
        }
        if (k === 'despill' && typeof v === 'string') val = v.trim().toLowerCase(); // "Green" → green (rehearsal 5)
        (merged as unknown as Record<string, unknown>)[k] = val;
        changed = true;
    }
    try {
        validateMergeSettings(merged);
    } catch (err) {
        return { ok: false, message: err instanceof Error ? err.message : String(err) };
    }
    return { ok: true, settings: merged, changed };
}

/** The Merge picks currently on the card, in words, for the result/ask lines — only the ones that
 *  differ from the default (so an untouched Merge card stays silent, same spirit as `pickedWords`).
 *  `only` (TOOLS-AD2, the ask line): name exactly these controls, even when set back to the default. */
export function mergeSettingsWords(settings: MergeSettings, only?: ReadonlySet<string>): string {
    const bits: string[] = [];
    const say = (k: string, differs: boolean) => (only ? only.has(k) : differs);
    if (say('mode', settings.mode !== DEFAULT_MERGE_SETTINGS.mode)) bits.push(MERGE_MODE_LABELS[settings.mode as MergeMode]);
    if (say('opacity', settings.opacity !== DEFAULT_MERGE_SETTINGS.opacity)) bits.push(`opacity ${Math.round(settings.opacity * 100)}%`);
    if (say('edgeSoften', settings.edgeSoften !== DEFAULT_MERGE_SETTINGS.edgeSoften)) bits.push(`edge soften ${settings.edgeSoften}px`);
    if (say('edgeGrow', settings.edgeGrow !== DEFAULT_MERGE_SETTINGS.edgeGrow)) bits.push(`edge grow ${settings.edgeGrow}px`);
    const moved = settings.x !== DEFAULT_MERGE_SETTINGS.x || settings.y !== DEFAULT_MERGE_SETTINGS.y;
    if (only ? only.has('x') || only.has('y') : moved) bits.push(`position ${settings.x}x${settings.y}`);
    if (say('scale', settings.scale !== DEFAULT_MERGE_SETTINGS.scale)) bits.push(`scale ${Math.round(settings.scale * 100)}%`);
    if (say('despill', settings.despill !== DEFAULT_MERGE_SETTINGS.despill)) bits.push(`remove green spill ${settings.despill ?? 'off'}`);
    if (say('despillMix', settings.despillMix !== DEFAULT_MERGE_SETTINGS.despillMix)) bits.push(`spill mix ${settings.despillMix}`);
    if (say('despillExpand', settings.despillExpand !== DEFAULT_MERGE_SETTINGS.despillExpand)) bits.push(`spill expand ${settings.despillExpand}`);
    if (say('screenShrink', settings.screenShrink !== DEFAULT_MERGE_SETTINGS.screenShrink)) bits.push(`screen edge shrink ${settings.screenShrink}px`);
    return bits.join(', ');
}

/** The engine info `outputPlan` needs, resolved from a job's engine rows (so the plan's labels/words
 *  match what the Engine row and listModels already show — never a second name table). */
export function engineInfoFor(job: GridJob, engine: { manifestId: string; modelId: string } | undefined): { manifestId: string; modelId: string; name: string } | undefined {
    if (!engine) return undefined;
    const row = jobEngines(job).find((r) => r.manifestId === engine.manifestId && r.modelId === engine.modelId);
    return { manifestId: engine.manifestId, modelId: engine.modelId, name: row?.name ?? engine.manifestId };
}

export function outputPicksOf(plan: OutputPlan, field: OutputField): OutputPick[] {
    return field === 'format' ? plan.formats : field === 'quality' ? plan.quality : plan.tiers;
}

/** TOOLS-H7: the AD names an Output pick by the words the card shows ("ProRes 4444", "ProRes 4444 .mov")
 *  or by the maker's wire word ("PRORES4444 (.mov)"). Resolve it to the OFFERED pick whose id, short or
 *  label equals the word (trimmed, case-insensitive) and return that pick's id. No exact match → undefined
 *  (the caller refuses loudly); never a "nearest" option, never a greyed one. */
export function resolveOutputPickId(plan: OutputPlan, field: OutputField, raw: string): string | undefined {
    const want = raw.trim().toLowerCase();
    if (!want) return undefined;
    const offered = outputPicksOf(plan, field).filter((p) => p.offered);
    const hit = offered.find((p) => [p.id, p.short, p.label].some((w) => w.trim().toLowerCase() === want));
    if (hit) return hit.id;
    // F-7 (paid live run 2026-11-23: "prores" refused by an error that listed "prores (10-bit ProRes 422 HQ .mov)"):
    // a maker word "<wire> (<what it is>)" is also picked by its wire word alone — or the words in the brackets —
    // when exactly ONE offered pick has it. Generic for every engine's options.
    const parts = (w: string) => { const m = /^(.*?)\s*\(([^)]*)\)\s*$/.exec(w.trim()); return m ? [m[1], m[2]] : []; };
    const near = offered.filter((p) => [p.id, p.short, p.label].some((w) => parts(w).some((x) => x.trim().toLowerCase() === want)));
    return near.length === 1 ? near[0].id : undefined;
}

/** TOOLS-D4: apply `args.settings` (the card's OWN knobs) + `args.outputFormat/outputQuality/outputTier`
 *  (the SAME `outputPlan`/`applyOutputPick` doors the card's Output section uses) onto `currentSettings`.
 *  Unknown setting key or an output pick the engine doesn't offer → `ok:false` naming what IS known/offered;
 *  never substitutes, never writes a partial patch. */
export function applyCardSettingsAndOutput(
    kind: Exclude<ToolCardKind, 'merge'>,
    engineInfo: { manifestId: string; modelId: string; name: string } | undefined,
    currentSettings: Record<string, unknown>,
    args: { settings?: unknown; outputFormat?: unknown; outputQuality?: unknown; outputTier?: unknown },
): { ok: true; settings: Record<string, unknown>; changed: boolean } | { ok: false; message: string } {
    let next = { ...currentSettings };
    let changed = false;
    if (args.settings !== undefined) {
        if (typeof args.settings !== 'object' || args.settings === null || Array.isArray(args.settings)) {
            return { ok: false, message: 'settings must be an object of setting name \u2192 value (e.g. {"strength": 1.4}).' };
        }
        // TOPAZ-TRIO: + the picked engine's OWN settings (ModelSpec.cardSettings) — the same rows the card draws.
        const own = cardSettingsFor(engineInfo?.manifestId, engineInfo?.modelId);
        const known = [...(KNOWN_SETTINGS_KEYS[kind] ?? []), ...own.map((f) => f.key).filter((k) => !(KNOWN_SETTINGS_KEYS[kind] ?? []).includes(k))];
        for (const [k, v] of Object.entries(args.settings as Record<string, unknown>)) {
            if (!known.includes(k)) {
                return { ok: false, message: known.length ? `"${k}" is not a setting on this card. This card's settings: ${known.join(', ')}.` : 'This card has no settings to set.' };
            }
            const field = own.find((f) => f.key === k);
            const bad = field ? cardSettingRefusal(engineInfo?.name ?? 'This engine', field, v) : null;
            if (bad) return { ok: false, message: bad };
            next[k] = v;
            changed = true;
        }
    }
    const plan: OutputPlan = outputPlan(engineInfo ?? null);
    for (const [field, raw] of [['format', args.outputFormat], ['quality', args.outputQuality], ['tier', args.outputTier]] as const) {
        if (raw === undefined) continue;
        const word = String(raw);
        // MAKER_DEFAULT ('') clears the pick, same as the card's "maker default" option.
        const id = word === MAKER_DEFAULT ? MAKER_DEFAULT : resolveOutputPickId(plan, field, word);
        const applied = id === undefined ? null : applyOutputPick(plan, next, field, id);
        if (applied === null) {
            const offered = outputPicksOf(plan, field).filter((p) => p.offered).map((p) => (p.short === p.id ? p.short : `${p.short} (${p.id})`));
            return { ok: false, message: offered.length ? `${plan.engineName} doesn't offer ${field} "${word}". It offers: ${offered.join(', ')}.` : `${plan.engineName} doesn't offer any ${field} picks.` };
        }
        next = applied;
        changed = true;
    }
    return { ok: true, settings: next, changed };
}

/** The picks the AD is naming in the ask question / result line (\"2x, ProRes 4444\") — resolved through
 *  the SAME `outputPlan` the Output section reads, when an engine is known; raw words otherwise. */
export function describeRequestedPicks(
    engineInfo: { manifestId: string; modelId: string; name: string } | undefined,
    args: { settings?: unknown; outputFormat?: unknown; outputQuality?: unknown; outputTier?: unknown },
): string {
    const bits: string[] = [];
    if (args.settings && typeof args.settings === 'object' && !Array.isArray(args.settings)) {
        for (const [k, v] of Object.entries(args.settings as Record<string, unknown>)) bits.push(`${k} ${v}`);
    }
    const plan = engineInfo ? outputPlan(engineInfo) : null;
    for (const [field, raw] of [['format', args.outputFormat], ['quality', args.outputQuality], ['tier', args.outputTier]] as const) {
        if (raw === undefined) continue;
        const id = plan ? resolveOutputPickId(plan, field, String(raw)) : undefined;
        const pick = plan && id !== undefined ? outputPicksOf(plan, field).find((p) => p.id === id) : undefined;
        bits.push(pick ? pick.short : String(raw));
    }
    return bits.join(', ');
}

/** The picks CURRENTLY on the card's settings, in words — for the result message after a run.
 *  Custom knobs (strength/width+height/prompt) first, then the Output picks (format/quality/tier). */
export function pickedWords(kind: Exclude<ToolCardKind, 'merge'>, engineInfo: { manifestId: string; modelId: string; name: string } | undefined, settings: Record<string, unknown>): string {
    const bits: string[] = [];
    const known = KNOWN_SETTINGS_KEYS[kind] ?? [];
    if (known.includes('width') && known.includes('height') && typeof settings.width === 'number' && typeof settings.height === 'number') {
        bits.push(`${settings.width}×${settings.height}`);
    }
    if (known.includes('strength') && typeof settings.strength === 'number') bits.push(`strength ${(settings.strength as number).toFixed(2)}`);
    if (known.includes('prompt') && typeof settings.prompt === 'string' && settings.prompt) bits.push(settings.prompt as string);
    for (const f of cardSettingsFor(engineInfo?.manifestId, engineInfo?.modelId)) {
        const v = settings[f.key];
        if (f.kind === 'text' ? typeof v === 'string' && v && !known.includes(f.key) : v !== undefined) bits.push(f.kind === 'text' ? String(v) : `${f.label.toLowerCase()} ${cardSettingValueWords(f, v)}`);
    }
    if (engineInfo) {
        const plan = outputPlan(engineInfo);
        const f = currentPick(plan, settings, 'format');
        const q = currentPick(plan, settings, 'quality');
        const t = currentPick(plan, settings, 'tier');
        for (const p of [f, q, t]) if (p) bits.push(p.short);
    }
    return bits.join(', ');
}


/* ─── TOOLS-AD5: the ONE picks write (setToolCard + makeToolCard) ─── */

/** The picks an AD call may carry — the SAME optional params makeToolCard has always taken. */
export interface ToolCardPickArgs {
    engine?: unknown;
    settings?: unknown;
    outputFormat?: unknown;
    outputQuality?: unknown;
    outputTier?: unknown;
}
type CardNode = { id: string; type?: string; data?: Record<string, unknown> };
type Engine = { manifestId: string; modelId: string };

/** A card's display name ("Matte", "Grade", "Upscale"…). */
export function toolCardName(kind: ToolCardKind): string {
    return kind === 'matte' ? 'Matte' : kind === 'merge' ? 'Merge' : kind === 'grade' ? GRADE_CARD.name : FINISHING_CARDS[kind].name;
}

/** Grade's free Exact controls the AD may set — the card's Colour rows + Look (LUT, Strength).
 *  `lut` is the LUT pick (a Bin .cube by its name or key; "" or "none" = no LUT). */
export const GRADE_EXACT_SETTING_KEYS = [...GRADE_COLOUR_KEYS, 'lut', 'lutStrength'] as const;

/** Does this call carry any pick at all? (an empty engine string is "no pick"). */
export function hasToolCardPicks(args: ToolCardPickArgs): boolean {
    return (typeof args.engine === 'string' && args.engine.trim() !== '')
        || args.settings !== undefined || args.outputFormat !== undefined || args.outputQuality !== undefined || args.outputTier !== undefined;
}

/** Is `raw` the Grade card's Exact engine (its id, or the word "exact")? */
export function isExactGradeWord(raw: string): boolean {
    const w = raw.trim().toLowerCase();
    return w === GRADE_EXACT_ID || w === 'exact' || w === GRADE_EXACT_LABEL.toLowerCase();
}

/** Is Exact EXPLICITLY the card's engine (picked in the pill or by the AD)? Unlike the card's own
 *  `isExactGradeEngine`, no pick at all is NOT Exact here — the AD never silently runs Exact (TOOLS-H2). */
export function isExactGradePicked(engine: { manifestId?: string; modelId?: string } | undefined): boolean {
    return !!engine && isExactGradeEngine(engine);
}


/** Grade Exact: apply `settings` through `gradeExactWrite` (the card's own write), checked with the
 *  card's own `validateGradeSettings`. Unknown key / out of range / unknown LUT → plain refusal. */
async function applyGradeExactSettings(
    current: Record<string, unknown> | undefined,
    raw: Record<string, unknown>,
): Promise<{ ok: true; grade: Record<string, unknown> } | { ok: false; message: string }> {
    let next: Record<string, unknown> = { ...(current ?? {}) };
    for (const [k, v] of Object.entries(raw)) {
        if (k === 'lut' || k === 'lutKey') {
            const word = v == null ? '' : String(v).trim();
            if (word === '' || word.toLowerCase() === 'none') { next = gradeExactWrite(next, 'lutKey', undefined); continue; }
            const { readBinAssets } = await import('@/lib/bin-store');
            const luts = readBinAssets().filter(isLutAsset);
            const want = word.toLowerCase();
            const hit = luts.find((a) => a.mediaKey === word || (a.label ?? '').trim().toLowerCase() === want);
            if (!hit) {
                return { ok: false, message: luts.length
                    ? `"${word}" is not a LUT in the Bin. LUTs in the Bin: ${luts.map((a) => a.label ?? a.mediaKey).join(', ')}.`
                    : `There are no LUTs (.cube files) in the Bin yet, so "${word}" can't be picked. Add one with the Grade card's LUT row (Add a LUT…) first.` };
            }
            next = gradeExactWrite(next, 'lutKey', hit.mediaKey);
            continue;
        }
        if (!(GRADE_EXACT_SETTING_KEYS as readonly string[]).includes(k)) {
            return { ok: false, message: `"${k}" is not one of Grade's Exact controls. Exact controls: ${GRADE_EXACT_SETTING_KEYS.join(', ')}.` };
        }
        const label = k === 'lutStrength' ? 'LUT strength' : GRADE_COLOUR_LABELS[k as GradeColourKey];
        if (typeof v !== 'number' || !Number.isFinite(v)) {
            return { ok: false, message: `Grade: ${label} must be a number (got ${JSON.stringify(v)}).` };
        }
        // The card's sliders step by whole numbers and store "untouched" (colour 0, LUT strength 100) as no key —
        // same here, so the AD's write is byte-for-byte the card's.
        const n = Math.round(v);
        next = gradeExactWrite(next, k, (k === 'lutStrength' ? n === 100 : n === 0) ? undefined : n);
    }
    try {
        validateGradeSettings(gradeSettingsFrom(next));
    } catch (err) {
        return { ok: false, message: err instanceof Error ? err.message : String(err) };
    }
    if (next.lutStrength !== undefined && !next.lutKey) {
        return { ok: false, message: 'Grade: LUT strength only works with a LUT picked — set lut (a .cube in the Bin) too, or leave the strength.' };
    }
    return { ok: true, grade: next };
}

/**
 * TOOLS-AD5 — THE write of a tool card's picks, for both AD doors (setToolCard = set only;
 * makeToolCard = this, then the card's own run). Every check runs FIRST; then ONE
 * `deps.updateCardData(cardId, patch)` with the SAME fields the card's own controls write:
 *   engine → `engineSwitchPatch` (the engine pill: new engine, Output picks cleared),
 *   knobs/Output → `settings` (Settings + Output rows), Merge → `settings` (patchSettings),
 *   Grade Exact → `grade` via `gradeExactWrite` (the Colour/Look rows).
 * A refusal writes nothing. A card still making a kept (paid) job takes no new picks.
 */
export async function writeToolCardPicks(
    kind: ToolCardKind,
    node: CardNode,
    args: ToolCardPickArgs,
    deps: Pick<ToolCardRunDeps, 'updateCardData'> & Partial<Pick<ToolCardRunDeps, 'getNodes' | 'getEdges' | 'clipKeyOfNode'>>,
): Promise<{ ok: true; changed: boolean; engine?: Engine } | { ok: false; message: string }> {
    if (!hasToolCardPicks(args)) return { ok: true, changed: false };
    if (kind !== 'merge') args = await withWholeSize(kind, node, args, deps);
    const cardId = node.id;
    const name = toolCardName(kind);
    const wantsEngine = typeof args.engine === 'string' && args.engine.trim() !== '';
    const wantsOutput = args.outputFormat !== undefined || args.outputQuality !== undefined || args.outputTier !== undefined;

    if (kind === 'merge') {
        if (wantsEngine) return { ok: false, message: 'The Merge card has no engine to pick — it always runs on this computer, free.' };
        if (wantsOutput) return { ok: false, message: 'The Merge card has no Output picks to set — it always writes MP4 H.264 in this browser.' };
        const patch = applyMergeSettingsPatch((node.data?.settings as Partial<MergeSettings>) ?? {}, args.settings);
        if (!patch.ok) return { ok: false, message: patch.message };
        if (patch.changed) deps.updateCardData(cardId, { settings: patch.settings });
        return { ok: true, changed: patch.changed };
    }

    if (node.data?.pending) {
        const who = kind === 'matte' ? 'A matte job' : kind === 'grade' ? 'A Grade job' : 'A job';
        return { ok: false, message: `${who} is already being made on this card with its earlier settings — check it first (call makeToolCard with only cardId and checkOnly:true); new engine/Settings/Output picks would not apply to that job.` };
    }

    const job: GridJob = kind === 'matte' ? 'video-matte' : kind === 'grade' ? GRADE_CARD.job : FINISHING_CARDS[kind].job;
    const patch: Record<string, unknown> = {};
    const current = node.data?.engine as Engine | undefined;
    let engineNow: Engine | undefined = current;
    let engineName: string | undefined;
    if (wantsEngine) {
        const want = (args.engine as string).trim();
        let picked: Engine | undefined;
        if (kind === 'grade' && isExactGradeWord(want)) {
            picked = { ...GRADE_EXACT_ENGINE };
        } else {
            const rows = kind === 'matte' ? matteEngines() : kind === 'grade' ? gradeEngines() : jobEngines(job);
            const e = findEngineRow(rows, want);
            if (!e) {
                const list = kind === 'grade' ? `${GRADE_EXACT_LABEL} id ${GRADE_EXACT_ID}; ${engineNames(rows)}` : engineNames(rows);
                const head = kind === 'matte' ? `"${want}" is not a matte engine in the app.`
                    : kind === 'grade' ? `"${want}" is not a Grade engine for a clip in the app.`
                        : `"${want}" is not an engine for ${name} in the app.`;
                return { ok: false, message: `${head} The ${name} card's engines (every one of these IS on the ${name} card): ${list}. Use the name or id exactly as listed.` };
            }
            if (!e.usable) return { ok: false, message: `${e.name} can't run here: ${e.reason}` };
            picked = { manifestId: e.manifestId, modelId: e.modelId };
            engineName = e.name;
        }
        const same = kind === 'grade'
            ? isExactGradePicked(picked) ? isExactGradePicked(current) : !!current && engineId(current) === engineId(picked)
            : !!current && engineId(current) === engineId(picked);
        if (!same) {
            // The card's engine pill — the SAME patch (engineSwitchPatch: new engine, Output picks cleared).
            Object.assign(patch, engineSwitchPatch(picked, node.data?.settings as Record<string, unknown> | undefined));
        }
        engineNow = picked;
    }
    const settingsBase = (patch.settings as Record<string, unknown> | undefined) ?? ((node.data?.settings as Record<string, unknown>) ?? {});

    if (kind === 'grade' && isExactGradePicked(engineNow)) {
        // The free Exact colour tool: its controls live in card data `grade`, never in `settings`.
        if (wantsOutput) return { ok: false, message: `${GRADE_EXACT_LABEL} has no Output picks — it always writes MP4 H.264 in this browser.` };
        if (args.settings !== undefined) {
            if (typeof args.settings !== 'object' || args.settings === null || Array.isArray(args.settings)) {
                return { ok: false, message: 'settings must be an object of setting name \u2192 value (e.g. {"lift": 10}).' };
            }
            const raw = args.settings as Record<string, unknown>;
            const ai = Object.keys(raw).filter((k) => KNOWN_SETTINGS_KEYS.grade.includes(k));
            if (ai.length) {
                return { ok: false, message: `${ai.join(', ')} ${ai.length > 1 ? 'are' : 'is'} for Grade's AI looks — this card is on ${GRADE_EXACT_LABEL}, whose controls are ${GRADE_EXACT_SETTING_KEYS.join(', ')}. To use an AI look, pick its engine (Grade engines: ${engineList(gradeEngines())}).` };
            }
            const g = await applyGradeExactSettings(node.data?.grade as Record<string, unknown> | undefined, raw);
            if (!g.ok) return { ok: false, message: g.message };
            patch.grade = g.grade;
        }
    } else {
        // A Grade Exact control named while an AI engine is on the card → say how to reach it.
        if (kind === 'grade' && args.settings && typeof args.settings === 'object' && !Array.isArray(args.settings)) {
            const exactKeys = Object.keys(args.settings as Record<string, unknown>).filter((k) => (GRADE_EXACT_SETTING_KEYS as readonly string[]).includes(k) || k === 'lutKey');
            if (exactKeys.length) {
                return { ok: false, message: `"${exactKeys[0]}" is one of the Exact colour controls, but this card is on an AI look; its settings: ${KNOWN_SETTINGS_KEYS.grade.join(', ')}. To set ${exactKeys.join(', ')}, pick engine Exact (id ${GRADE_EXACT_ID}) in the same call.` };
            }
        }
        const info = engineNow
            ? { manifestId: engineNow.manifestId, modelId: engineNow.modelId, name: engineName ?? (kind === 'grade' ? gradeEngines() : jobEngines(job)).find((r) => r.manifestId === engineNow!.manifestId && r.modelId === engineNow!.modelId)?.name ?? engineNow.manifestId }
            : undefined;
        const s = applyCardSettingsAndOutput(kind, info, settingsBase, args);
        if (!s.ok) return { ok: false, message: s.message };
        if (s.changed) patch.settings = s.settings;
    }
    const changed = Object.keys(patch).length > 0;
    if (changed) deps.updateCardData(cardId, patch);
    return { ok: true, changed, ...(wantsEngine && engineNow ? { engine: engineNow } : {}) }; // G-2: the id picked, for the read-back
}

/** rehearsal 4 (Leo: the AD set Upscale {height: 720}; the card showed no Size and the price ignored it): a Size given
 *  by ONE side (720p = its height) gets the other side from the wired clip's real shape (even pixels), so the card
 *  SHOWS the chosen size and the pay card prices it (SeedVR2's factor plan, fal-seedvr.ts G9). No clip facts → as is. */
async function withWholeSize<A extends ToolCardPickArgs>(kind: Exclude<ToolCardKind, 'merge'>, node: CardNode, args: A,
    deps: Partial<Pick<ToolCardRunDeps, 'getNodes' | 'getEdges' | 'clipKeyOfNode'>>): Promise<A> {
    const s = args.settings as Record<string, unknown> | undefined;
    if (!s || typeof s !== 'object' || Array.isArray(s) || !KNOWN_SETTINGS_KEYS[kind].includes('width')) return args;
    const w = Number(s.width), h = Number(s.height);
    if ((w > 0) === (h > 0) || !deps.getNodes || !deps.getEdges) return args;
    const fc = await import('@/components/vpb/ltx/finishing-card-run');
    const key = fc.findFinishingInputKey(deps.getNodes() as never, deps.getEdges() as never, node.id, deps.clipKeyOfNode);
    const f = key ? await fc.clipSourceFacts(key, {}).catch(() => ({} as Record<string, number | undefined>)) : {};
    const sw = Number(f.sourceWidth), sh = Number(f.sourceHeight);
    if (!(sw > 0 && sh > 0)) return args;
    const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
    return { ...args, settings: { ...s, ...(h > 0 ? { width: even(h * sw / sh), height: h } : { width: w, height: even(w * sh / sw) }) } };
}

const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);

/** TOOLS-AD5: what the card SHOWS now, in its own words — read back from the card node, never
 *  from the call's args. Engine (maker name), Output, then each knob as the card labels it. */
export async function toolCardShownWords(kind: ToolCardKind, node: CardNode): Promise<string> {
    const settings = (node.data?.settings as Record<string, unknown>) ?? {};
    if (kind === 'merge') {
        const s: MergeSettings = { ...DEFAULT_MERGE_SETTINGS, ...(settings as Partial<MergeSettings>) };
        return `Mode ${MERGE_MODE_LABELS[s.mode as MergeMode] ?? s.mode} · Opacity ${Math.round(s.opacity * 100)}% · Edge soften ${s.edgeSoften}px · `
            + `Edge shrink / grow ${s.edgeGrow}px · Position X ${s.x} Y ${s.y} · Scale ${Math.round(s.scale * 100)}% · `
            + `Remove green spill ${s.despill ?? 'off'}${s.despill === 'off' ? '' : ` (FFmpeg despill, mix ${s.despillMix}, expand ${s.despillExpand}) · Screen edge shrink ${s.screenShrink}px`} · Output MP4 H.264 (this browser)`;
    }
    const engine = node.data?.engine as Engine | undefined;
    if (kind === 'grade' && isExactGradePicked(engine)) {
        const raw = (node.data?.grade as Record<string, unknown>) ?? {};
        const gs = gradeSettingsFrom(raw);
        const moved = GRADE_COLOUR_KEYS.filter((k) => gs[k] !== 0).map((k) => `${GRADE_COLOUR_LABELS[k]} ${signed(gs[k])}`);
        const lutKey = typeof raw.lutKey === 'string' && raw.lutKey ? raw.lutKey : undefined;
        let look = 'no LUT';
        if (lutKey) {
            const { readBinAssets } = await import('@/lib/bin-store');
            const label = readBinAssets().find((a) => a.mediaKey === lutKey)?.label ?? lutKey;
            look = `LUT ${label} at ${gs.lutStrength}%`;
        }
        const neutral = isNeutralGrade(gs, !!lutKey) ? ' (nothing to change yet)' : '';
        return `Engine ${GRADE_EXACT_LABEL} · Colour: ${moved.length ? moved.join(', ') : 'neutral'} · Look: ${look}${neutral} · Output MP4 H.264 (this browser)`;
    }
    const job: GridJob = kind === 'matte' ? 'video-matte' : kind === 'grade' ? GRADE_CARD.job : FINISHING_CARDS[kind].job;
    if (!engine) return kind === 'grade' ? `Engine: none picked yet (pick "exact" for the free ${GRADE_EXACT_LABEL} colour, or an AI look)` : 'Engine: none picked yet';
    const row = (kind === 'grade' ? gradeEngines() : jobEngines(job)).find((r) => r.manifestId === engine.manifestId && r.modelId === engine.modelId);
    const info = { manifestId: engine.manifestId, modelId: engine.modelId, name: row?.name ?? engine.manifestId };
    const plan = outputPlan(info);
    const out = (['format', 'quality', 'tier'] as const).map((f) => currentPick(plan, settings, f)?.short).filter(Boolean);
    const bits: string[] = [`Engine ${info.name}${row ? ` (${row.door})` : ''}`, `Output ${out.length ? out.join(', ') : 'maker default'}`];
    const known = KNOWN_SETTINGS_KEYS[kind] ?? [];
    if (known.includes('width') && typeof settings.width === 'number' && typeof settings.height === 'number') bits.push(`Size ${settings.width} × ${settings.height}`);
    if (known.includes('strength')) bits.push(`Strength ${typeof settings.strength === 'number' ? (settings.strength as number).toFixed(2) : 'default'}`);
    if (known.includes('prompt')) bits.push(`Prompt ${typeof settings.prompt === 'string' && settings.prompt ? `"${settings.prompt}"` : '(empty)'}`);
    // TOPAZ-TRIO: the engine's OWN rows, as the card labels them.
    for (const f of cardSettingsFor(engine.manifestId, engine.modelId)) {
        if (known.includes(f.key)) continue;
        const v = settings[f.key];
        bits.push(f.kind === 'text' ? `${f.label} (setting ${f.key}) ${typeof v === 'string' && v ? `"${v}"` : '(empty)'}` : `${f.label} (setting ${f.key}, ${cardSettingRangeWords(f)}) ${cardSettingValueWords(f, v)}`);
    }
    return bits.join(' · ');
}
