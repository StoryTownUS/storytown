/* ═══════════════════════════════════════════════════════════════
   cell-price — THE Bridge price function for a GRID cell (GRID-HONEST).
   One number per (cell, job): the door's own costEstimator (`estimateCost`)
   asked with the SAME providerOptions the shot run sends, at the cell's
   SMALLEST real size; video per second (8 s example / 8), pictures per
   picture, the rest per run. No exact estimate → the door's LISTED price for
   the model (marked listed). Nothing → null ("no price yet"). Never a $0 on
   a paid door. The page, the AD and the menus all word THIS value through
   cellTruth's priceLabel — no price math anywhere else.
   Moved here from observability/model-matrix.ts (which re-exports it).
   ═══════════════════════════════════════════════════════════════ */

import type { Capability, ProviderManifest, Resolution } from './types';
import { getProviderById } from './registry';
import { estimateCost } from './cost';
import { VIDEO_PRICING, videoCostUsd } from './video-pricing';
import type { GridCell, GridJob } from './grid';
import { CAPABILITY_TO_JOB } from '@/lib/menu-models-builder';
import { shotProviderOptions } from '@/lib/ai/video-provider-options';  // node-free (NOT video-router: that drags routing/child_process into the browser)
import { cellBaseFacts } from './cell-facts';
import type { CellFacts, PriceUnit } from './cell-truth';
import { soundExampleUsd } from './sound-cell';

/** Example length for the price lines (owner: "an 8 s example"). */
export const EXAMPLE_SECONDS = 8;

export const VIDEO_JOBS = new Set<GridJob>(['text-to-video', 'image-to-video', 'first-last-frame', 'keyframes', 'extend', 'video-to-video', 'audio-to-video', 'retake', 'reframe', 'upscale-video', 'hdr', 'lipsync', 'colorize', 'video-matte', 'finish-draft'] as GridJob[]); // finish-draft (owner 2026-12-08): the maker's finish is billed per second like every row — never "$9.10 per run" // video-matte: G8 — billed per second of input (was an 8 s "per run" $0.80)
export const PICTURE_JOBS = new Set<GridJob>(['text-to-image', 'image-edit', 'upscale-image', 'remove-background'] as GridJob[]);
export const AUDIO_JOBS = new Set<GridJob>(['text-to-speech', 'text-to-music', 'text-to-sfx', 'audio-to-audio', 'video-to-audio'] as GridJob[]);

/** The capability a job is priced as (the first Bridge capability that maps to it). */
function capabilityFor(job: GridJob): Capability | null {
    for (const [cap, j] of Object.entries(CAPABILITY_TO_JOB)) if (j === job) return cap as Capability;
    return null;
}

/** '2160p'/'4K' → '4k', '2K' → '1440p', '480P' → '480p'. Anything else (picture sizes) as given. */
export function normSize(s: string): string {
    const l = s.trim().toLowerCase();
    if (l === '2160p' || l === '4k') return '4k';
    if (l === '2k') return '1440p';
    return /^\d+p$/.test(l) ? l : s.trim();
}
const SIZE_ORDER = ['360p', '480p', '540p', '720p', '768p', '1080p', '1440p', '4k'];
const sizeRank = (s: string) => { const i = SIZE_ORDER.indexOf(s); return i < 0 ? 99 : i; };

/** Sizes the cells declare for these jobs (menu entry job specs), smallest first. */
export function declaredSizes(cells: readonly GridCell[], jobs: ReadonlySet<GridJob>): string[] {
    const out = new Set<string>();
    for (const c of cells) for (const j of c.menuModel?.jobs ?? []) {
        if (!jobs.has(j.job)) continue;
        for (const r of j.resolutions ?? []) if (r !== 'auto' && r !== 'custom') out.add(normSize(r));
    }
    return [...out].sort((a, b) => sizeRank(a) - sizeRank(b));
}

/** ONE price through the Bridge price door. null = no honest single number (no manifest, a range
 *  — the estimator's "varies by model" fallback —, a throw such as "no 4k tier", or a paid door
 *  saying $0). Never a second price table. */
export function priceThroughBridge(manifest: ProviderManifest | undefined, modelId: string, job: GridJob, size: string | undefined): number | null {
    if (!manifest || typeof manifest.costEstimator !== 'function') return null;
    const capability = capabilityFor(job);
    if (!capability) return null;
    const kind = VIDEO_JOBS.has(job) ? 'video' : PICTURE_JOBS.has(job) ? 'image' : AUDIO_JOBS.has(job) ? 'audio' : 'video';
    const providerOptions = kind === 'video'
        ? shotProviderOptions({ modelId } as Parameters<typeof shotProviderOptions>[0])
        : (modelId === manifest.id ? undefined : { model: modelId });
    try {
        const est = estimateCost(manifest, {
            type: kind,
            capability,
            prompt: '',
            ...(kind === 'audio' ? { duration: EXAMPLE_SECONDS } : {}),
            ...(kind === 'video' ? { duration: EXAMPLE_SECONDS } : {}),
            ...(size ? { resolution: size as Resolution } : {}),
            ...(providerOptions ? { providerOptions } : {}),
        } as never);
        if (!est || est.min !== est.max) return null;
        const v = Number(est.min);
        if (!Number.isFinite(v)) return null;
        if (v <= 0 && !manifest.local) return null;
        return v;
    } catch {
        // A door's estimator that throws (e.g. "no 4k tier") has no honest number at that size: null = "no price yet".
        return null;
    }
}

export const unitOfJob = (job: GridJob): PriceUnit => (job === 'text-to-speech' ? '1k chars' : VIDEO_JOBS.has(job) ? 's' : PICTURE_JOBS.has(job) ? 'picture' : 'run');

export interface CellPrice { price: number | null; priceUnit: PriceUnit; priceListed: boolean; size: string | null }

/** THE price of one cell for one job (smallest declared size that prices; else the listed price). */
export function cellPrice(cell: GridCell, job: GridJob): CellPrice {
    const unit = unitOfJob(job);
    // SOUND-GRID: a sound / lip-sync cell has ONE price path — the audio price table through the sound decider
    // (sound-cell.ts), the same number the pay card quotes and the run bills. Voice per 1,000 characters,
    // lip-sync per second, music / SFX per 8 s run. Not in the table → no price (never the door's guess).
    if (AUDIO_JOBS.has(job) || job === 'lipsync') {
        const v = soundExampleUsd(cell.menuId, job);
        if (v == null || (v <= 0 && cell.door.manifestId !== 'comfyui')) return { price: null, priceUnit: unit, priceListed: false, size: null };
        return { price: unit === 's' ? +(v / EXAMPLE_SECONDS).toFixed(4) : v, priceUnit: unit, priceListed: false, size: null };
    }
    const manifest = getProviderById(cell.door.manifestId);
    const sizes = declaredSizes([cell], new Set([job]));
    for (const s of sizes.length ? sizes : [undefined]) {
        const total = priceThroughBridge(manifest, cell.doorModelId, job, s);
        if (total == null) continue;
        if (manifest?.models.find((m) => m.id === cell.doorModelId)?.pricedPerRun) return { price: total, priceUnit: 'run', priceListed: false, size: s ?? null };
        return { price: unit === 's' ? +(total / EXAMPLE_SECONDS).toFixed(4) : total, priceUnit: unit, priceListed: false, size: s ?? null };
    }
    // VIDEO-GRID: a router cell (no Bridge manifest — "perf-transfer-router:…") is priced
    // from the ONE video table by its own model id, when the maker's rate is on file there (H3 Max Recast).
    if (!manifest && unit === 's' && VIDEO_PRICING[cell.doorModelId]) {
        for (const s of sizes.length ? sizes : [undefined]) {
            const total = videoCostUsd(cell.doorModelId, EXAMPLE_SECONDS, s);
            if (total > 0) return { price: +(total / EXAMPLE_SECONDS).toFixed(4), priceUnit: unit, priceListed: false, size: s ?? null };
        }
    }
    // No exact estimate: the price the door LISTS for this model (grid `price` = the manifest model's costPerUnit).
    if (cell.price != null && cell.price > 0) return { price: cell.price, priceUnit: 'run', priceListed: true, size: null };
    return { price: null, priceUnit: unit, priceListed: false, size: null };
}

/** Every fact cellTruth needs for this cell, priced for `job` (default: the cell's first job). */
export function cellFacts(cell: GridCell, job: GridJob = cell.jobs[0]): CellFacts {
    const base = cellBaseFacts(cell);
    if (!job) return base;
    const p = cellPrice(cell, job);
    return { ...base, price: p.price, priceUnit: p.priceUnit, priceListed: p.priceListed };
}
