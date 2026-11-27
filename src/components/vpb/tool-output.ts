/* ═══════════════════════════════════════════════════════════════
   tool-output — TOOLS-B8 (owner, 2026-11-07): the OUTPUT section every tool card
   (and the shot card's model settings, for video makers) shows: Format, Quality,
   (Tier when the maker names tiers), Size in REAL pixels, the Bridge price and the
   ProRes big-file note.

   ONE source: the engine's maker-documented `OutputOptions` (`outputOptionsFor`,
   GRID-OUT, studio-bridge/output-options.ts) — never a hand-kept list per engine.
   The three formats the owner names (MP4 H.264 / ProRes 4444 .mov / WebM) and the
   four quality words (low … maximum) are ALWAYS listed: the ones this engine can't
   do are greyed "not offered by <engine>" — never hidden. Any other format/quality
   the maker offers is listed too, under the maker's own word.

   Untouched = "Maker default" (nothing sent; the maker's own default runs). A pick is
   written into the card's `settings` (which the run sends as providerOptions, unchanged):
     outputFormat  = the maker's OWN wire word ('PRORES4444 (.mov)')
     outputQuality = the maker's quality word ('maximum')
     model         = the tier (OutputOptions.tiers are "really different models"; the fal
                     Topaz manifests read the tier as providerOptions.model)
   so a pick reaches the run request with no second copy of the run code.

   Price = the engine manifest's OWN costEstimator (`estimateCost`, studio-bridge/cost.ts)
   asked with the SAME providerOptions the run sends, for an 8 s example — never hand math.
   Pure: no React, no store.
   ═══════════════════════════════════════════════════════════════ */
import { outputOptionsFor } from '@/lib/studio-bridge/output-options';
import { pixelSize } from '@/lib/studio-bridge/pixel-table';
import { getProviderById } from '@/lib/studio-bridge/registry';
import { estimateCost } from '@/lib/studio-bridge/cost';
import { EXAMPLE_SECONDS } from '@/lib/studio-bridge/cell-price';
import { CAPABILITY_TO_JOB } from '@/lib/menu-models-builder';
import type { OutputOptions } from '@/lib/studio-bridge/types';
import type { ClipSourceFacts } from './ltx/finishing-card-run';

/** The card `settings` keys an Output pick is written under (sent as providerOptions). */
export const OUTPUT_KEYS = { format: 'outputFormat', quality: 'outputQuality', tier: 'model' } as const;
export type OutputField = keyof typeof OUTPUT_KEYS;

/** The value of the untouched "Maker default" option. */
export const MAKER_DEFAULT = '';

export interface OutputPick {
    /** Option value: the maker's own wire word (what gets sent), or the slot id when not offered. */
    id: string;
    /** Menu words. */
    label: string;
    /** Short words for the folded summary ("ProRes 4444"). */
    short: string;
    offered: boolean;
    /** Why greyed ("not offered by SeedVR2"). */
    why?: string;
}

export interface OutputPlan {
    engineName: string;
    /** false = the maker's output options were never documented for this engine. */
    documented: boolean;
    formats: OutputPick[];
    quality: OutputPick[];
    /** Empty when the maker names no tiers (the card then draws no Tier row). */
    tiers: OutputPick[];
    /** The engine's own output sizes in REAL pixels (pixel-table.ts). Empty = none published. */
    sizes: OutputPick[];
}

/** The owner's three formats, in his words, matched against the maker's own format words. */
export const STANDARD_FORMATS: ReadonlyArray<{ id: string; label: string; short: string; match: (w: string) => boolean }> = [
    { id: 'mp4-h264', label: 'MP4 H.264', short: 'MP4 H.264', match: w => /(h\.?264|x264)/i.test(w) && !/mkv/i.test(w) },
    // TOPAZ-TRIO: a ProRes 422 maker word (Topaz SDR to HDR) is NOT 4444 — it is listed under its own words instead.
    { id: 'prores-4444', label: 'ProRes 4444 .mov', short: 'ProRes 4444', match: w => /prores/i.test(w) && !/422/.test(w) },
    { id: 'webm', label: 'WebM', short: 'WebM', match: w => /webm|\bvp9\b/i.test(w) },
];

export const STANDARD_QUALITY: readonly string[] = ['low', 'medium', 'high', 'maximum'];

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

export function notOfferedBy(engineName: string): string {
    return `not offered by ${engineName}`;
}

/** Build the plan from an OutputOptions block (null = not documented → everything greyed). */
export function planFromOptions(engineName: string, o: OutputOptions | null): OutputPlan {
    const why = notOfferedBy(engineName);
    const makerFormats = o?.formats ?? [];
    const used = new Set<string>();
    const formats: OutputPick[] = STANDARD_FORMATS.map(slot => {
        const wire = makerFormats.find(w => !used.has(w) && slot.match(w));
        if (wire) { used.add(wire); return { id: wire, label: slot.label, short: slot.short, offered: true }; }
        return { id: slot.id, label: slot.label, short: slot.short, offered: false, why };
    });
    for (const w of makerFormats) if (!used.has(w)) formats.push({ id: w, label: w, short: w, offered: true });

    const makerQuality = o?.quality ?? [];
    const quality: OutputPick[] = STANDARD_QUALITY.map(q => makerQuality.includes(q)
        ? { id: q, label: cap(q), short: cap(q), offered: true }
        : { id: `quality-${q}`, label: cap(q), short: cap(q), offered: false, why });
    for (const q of makerQuality) if (!STANDARD_QUALITY.includes(q)) quality.push({ id: q, label: cap(q), short: cap(q), offered: true });

    const tiers: OutputPick[] = (o?.tiers ?? []).map(t => ({ id: t, label: t, short: t, offered: true }));

    const sizes: OutputPick[] = (o?.wireSizes ?? []).map(w => {
        const p = o ? pixelSize(o.manifestId, o.modelId, w, undefined) : null;
        return p
            ? { id: w, label: `${p.w} × ${p.h}`, short: `${p.w} × ${p.h}`, offered: true }
            : { id: w, label: `${w} (exact size shown after the first take)`, short: w, offered: false, why: 'exact size shown after the first take' };
    });

    return { engineName, documented: !!o, formats, quality, tiers, sizes };
}

/** The plan for a grid engine ({manifestId, modelId}) — reads the GRID-OUT block. */
export function outputPlan(engine: { manifestId: string; modelId: string; name: string } | null | undefined): OutputPlan {
    if (!engine) return planFromOptions('this engine', null);
    return planFromOptions(engine.name, outputOptionsFor(engine.manifestId, engine.modelId));
}

/** A browser engine (FFmpeg here) that writes ONE known format — e.g. Merge / Grade Exact
 *  encode libx264 .mp4. The other standard formats are greyed "not offered by <engine>". */
export function localOutputPlan(engineName: string, formatId: 'mp4-h264'): OutputPlan {
    const why = notOfferedBy(engineName);
    return {
        engineName, documented: true,
        formats: STANDARD_FORMATS.map(s => ({ id: s.id, label: s.label, short: s.short, offered: s.id === formatId, ...(s.id === formatId ? {} : { why }) })),
        quality: STANDARD_QUALITY.map(q => ({ id: `quality-${q}`, label: cap(q), short: cap(q), offered: false, why })),
        tiers: [],
        sizes: [],
    };
}

function listFor(plan: OutputPlan, field: OutputField): OutputPick[] {
    return field === 'format' ? plan.formats : field === 'quality' ? plan.quality : plan.tiers;
}

/** The settings patch for a pick — or null when the pick is NOT offered (a greyed option can
 *  never be picked, even if a disabled <option> is forced). MAKER_DEFAULT clears the key. */
export function applyOutputPick(
    plan: OutputPlan, settings: Record<string, unknown>, field: OutputField, id: string,
): Record<string, unknown> | null {
    const key = OUTPUT_KEYS[field];
    const next = { ...settings };
    if (id === MAKER_DEFAULT) { delete next[key]; return next; }
    const pick = listFor(plan, field).find(p => p.id === id);
    if (!pick || !pick.offered) return null;
    next[key] = pick.id;
    return next;
}

/** The pick currently stored for `field` (only if this engine still offers it), else undefined. */
export function currentPick(plan: OutputPlan, settings: Record<string, unknown> | undefined, field: OutputField): OutputPick | undefined {
    const v = settings?.[OUTPUT_KEYS[field]];
    if (typeof v !== 'string') return undefined;
    return listFor(plan, field).find(p => p.id === v && p.offered);
}

/** A stored pick the CURRENT engine doesn't offer (engine changed) — the card says so loudly. */
export function stalePicks(plan: OutputPlan, settings: Record<string, unknown> | undefined): string[] {
    const out: string[] = [];
    for (const f of ['format', 'quality', 'tier'] as OutputField[]) {
        const v = settings?.[OUTPUT_KEYS[f]];
        if (typeof v === 'string' && v !== '' && !currentPick(plan, settings, f)) out.push(`${f} "${v}"`);
    }
    return out;
}

/** `settings` with every Output pick removed — an engine switch clears them, so a pick the new
 *  engine doesn't offer is never sent to it. */
export function withoutOutputPicks(settings: Record<string, unknown> | undefined): Record<string, unknown> {
    const next = { ...(settings ?? {}) };
    for (const k of Object.values(OUTPUT_KEYS)) delete next[k];
    return next;
}

/** TOOLS-AD5: the ONE card-data patch of a tool card's engine pill (Matte, Grade, finishing): the new
 *  engine, its Output picks cleared (`withoutOutputPicks`), the old error gone. The cards' pills and the
 *  AD (setToolCard / makeToolCard → writeToolCardPicks) all write exactly this. */
export function engineSwitchPatch(
    engine: { manifestId: string; modelId: string },
    settings: Record<string, unknown> | undefined,
): { engine: { manifestId: string; modelId: string }; settings: Record<string, unknown>; error: undefined } {
    return { engine: { manifestId: engine.manifestId, modelId: engine.modelId }, settings: withoutOutputPicks(settings), error: undefined };
}

/** The shot card's Output (model settings, video makers): the SAME plan as a tool card, for the
 *  shot's picked maker. A shot run does not send output picks yet (the shot runner has no
 *  outputFormat door), so the shot shows the maker's options — greyed where the maker can't —
 *  and never offers a pick it would silently drop. `canSend` is that truth. */
export function shotOutputView(
    engine: { manifestId: string; modelId: string; name: string },
    resolution: string | undefined, aspect: string | undefined,
): { plan: OutputPlan; sizeLabel: string; canSend: false } {
    const plan = outputPlan(engine);
    const p = pixelSize(engine.manifestId, engine.modelId, resolution, aspect);
    const sizeLabel = p ? `${p.w} × ${p.h}` : `${aspect ?? 'project shape'} · exact size shown after the first take`;
    return { plan, sizeLabel, canSend: false };
}

/** Folded one-liner, e.g. "ProRes 4444 · Maximum · 3840 × 2160". */
export function outputSummary(plan: OutputPlan, settings: Record<string, unknown> | undefined, sizeLabel: string): string {
    const f = currentPick(plan, settings, 'format');
    const q = currentPick(plan, settings, 'quality');
    const t = currentPick(plan, settings, 'tier');
    const bits = [f?.short ?? 'Maker default', ...(q ? [q.short] : []), ...(t ? [t.short] : []), sizeLabel];
    return bits.join(' · ');
}

/** True when the picked format is ProRes (big files). */
export function isProRes(pick: OutputPick | undefined): boolean {
    return !!pick && /prores/i.test(pick.id);
}

/* Apple ProRes White Paper (Apple, 2022, "Target data rates"): ProRes 4444 at 1920 × 1080,
   29.97 fps ≈ 330 Mb/s; data rate scales with pixel count (3840 × 2160 ≈ 1,326 Mb/s). */
const PRORES_4444_MBPS_1080 = 330;

/** ~GB per minute of ProRes 4444 at this pixel size (≈30 fps), one decimal. */
export function proResGbPerMin(w: number, h: number): number {
    const mbps = PRORES_4444_MBPS_1080 * (w * h) / (1920 * 1080);
    return Math.round((mbps * 60 / 8 / 1000) * 10) / 10;
}

/** The big-file note the owner asked for. Size unknown → the 1920 × 1080 figure, said so. */
export function proResNote(size: { w: number; h: number } | null): string {
    const s = size ?? { w: 1920, h: 1080 };
    const at = size ? '' : ' at 1920 × 1080';
    return `large file (~${proResGbPerMin(s.w, s.h)} GB/min${at}) — saved to the Bin; counts toward cloud space`;
}

/** The capability a grid job is sent as (the first Bridge capability that maps to it). */
function capabilityOf(job: string): string {
    for (const [c, j] of Object.entries(CAPABILITY_TO_JOB)) if (j === job) return c;
    return job;
}

export interface OutputPriceResult {
    usd: number;
    seconds: number;
    /** true when `facts` carried real clip facts (THIS clip's real size/length) — false when
     *  the quote is the EXAMPLE_SECONDS/manifest-default fallback (no clip wired/known yet). */
    sized: boolean;
    width?: number;
    height?: number;
}

/** THE price of this run as the Bridge quotes it: the engine manifest's own costEstimator with
 *  the SAME providerOptions the run sends (`settings`), merged with the clip's REAL facts when
 *  given (t_052a585f, "the price of THIS clip, not an example 5 s at 1280 wide") — `facts` wins
 *  over `settings` so a stale saved `sourceWidth`/etc never outlives the clip actually wired.
 *  `facts.durationSec` (when present) replaces the EXAMPLE_SECONDS example duration. null = no
 *  single honest number (no manifest, a range, a throw). Never hand math. */
export function outputPrice(
    engine: { manifestId: string; modelId: string } | null | undefined,
    job: string,
    settings: Record<string, unknown>,
    facts?: ClipSourceFacts,
): OutputPriceResult | null {
    if (!engine) return null;
    const manifest = getProviderById(engine.manifestId);
    if (!manifest || typeof manifest.costEstimator !== 'function') return null;
    const sized = !!facts && Object.keys(facts).length > 0;
    const seconds = (sized && facts!.durationSec) ? facts!.durationSec : EXAMPLE_SECONDS;
    const providerOptions = sized ? { ...settings, ...facts } : settings;
    try {
        const est = estimateCost(manifest, {
            type: 'video', capability: capabilityOf(job), prompt: '', duration: seconds,
            providerOptions,
        } as never);
        if (!est || est.min !== est.max || !Number.isFinite(Number(est.min))) return null;
        if (Number(est.min) <= 0 && !manifest.local) return null;
        return { usd: Number(est.min), seconds, sized, width: sized ? facts!.sourceWidth : undefined, height: sized ? facts!.sourceHeight : undefined };
    } catch {
        return null;
    }
}

export function priceWords(p: OutputPriceResult | null): string {
    if (!p) return 'no price yet';
    const usd = `$${p.usd < 0.01 ? p.usd.toFixed(4) : p.usd.toFixed(2)}`;
    if (p.sized) {
        const size = p.width && p.height ? ` (${p.width}×${p.height})` : '';
        return `${usd} for this ${p.seconds} s clip${size}`;
    }
    return `${usd} for ${p.seconds} s (example size)`;
}
