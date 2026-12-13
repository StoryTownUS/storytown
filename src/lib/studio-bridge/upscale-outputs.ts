/* ═══════════════════════════════════════════════════════════════
   upscale-outputs.ts — SOURCE-SIZE TRUTH (owner 2026-12-08, after proof runs on a 1472 × 624 take: the pay card said
   1280 × 720, Gemini was refused "target must be higher than the source", Crystal came back 1914 × 810).
   THE one list of what an upscale engine can make from THIS clip — every Upscale… row, the Upscale card's Size list,
   its default, the AD and the pay card read it. Input = the clip's MEASURED pixels (ltx/source-size `sourceSizeOf`),
   never the size the shot asked for or the project's shape. Output rows keep the source's own shape.
   Rules per engine come from its manifest (`ModelSpec.upscaleRule`, copied from the maker docs). No hand list here.
   ═══════════════════════════════════════════════════════════════ */
import type { ModelSpec } from './types';
import { getProviderById } from './registry';
import { pxWords } from './upres-ladder';
import { upscaledPx } from './pixel-table';

export interface Px { w: number; h: number }
export interface UpscaleOutput {
    w: number; h: number;
    /** "1914 × 810 · 1.3×" / "3840 × 1628 · 4k" — real pixels first. */
    label: string;
    /** Factor engines: the factor sent. */
    factor?: number;
    /** Enum engines: the maker's own size word sent (providerOptions.upscaleTarget). */
    target?: string;
    /** false = the maker's doc doesn't say the exact pixels → "size confirmed after first run". */
    confirmed: boolean;
}

export const SIZE_AFTER_RUN = 'size confirmed after first run';
const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
/** The standard sizes a row may land on — width-match (1280 … 7680) and height-match (720 … 4320). */
const EDGES: ReadonlyArray<[number, number]> = [[1280, 720], [1920, 1080], [2560, 1440], [3840, 2160], [7680, 4320]];

/** The maker's top as a box in the source's orientation: short side ≤ max, long side ≤ max × 16/9 (4K = 3840 × 2160). */
export function fitsBox(o: Px, maxShort: number): boolean {
    return Math.min(o.w, o.h) <= maxShort && Math.max(o.w, o.h) <= Math.round(maxShort * 16 / 9);
}

/** The largest size in the source's shape that fits a 16:9 box of this short side (what "1080p" most likely means for a
 *  wide clip). Used only for unconfirmed enum rows. */
function boxFit(src: Px, short: number): Px {
    const landscape = src.w >= src.h;
    const [bw, bh] = landscape ? [Math.round(short * 16 / 9), short] : [short, Math.round(short * 16 / 9)];
    const s = Math.min(bw / src.w, bh / src.h);
    return { w: even(src.w * s), h: even(src.h * s) };
}

const fmtFactor = (f: number) => `${+f.toFixed(2)}×`;

/** Every output ONE engine can make from this measured source, smallest first. [] = none (already as big as it goes). */
export function upscaleOutputsFor(spec: Pick<ModelSpec, 'upscaleRule' | 'upscaleMaxShortEdge'> | undefined, src: Px): UpscaleOutput[] {
    const max = spec?.upscaleMaxShortEdge ?? 2160;
    const rule = spec?.upscaleRule;
    const bigger = (o: Px) => o.w > src.w && o.h > src.h;
    const out: UpscaleOutput[] = [];
    const push = (o: UpscaleOutput) => { if (bigger(o) && fitsBox(o, max) && !out.some(x => x.w === o.w && x.h === o.h && x.target === o.target)) out.push(o); };
    if (!rule) {
        // ponytail: an engine with no declared rule (your GPU recipes) — the short-edge ladder in the source's shape,
        // marked unconfirmed until its manifest/GPU row says how it sizes.
        for (const [, h] of EDGES) { const s = h / Math.min(src.w, src.h); const o = { w: even(src.w * s), h: even(src.h * s) }; push({ ...o, label: `${pxWords(o.w, o.h)} · ${SIZE_AFTER_RUN}`, confirmed: false }); }
    } else if (rule.kind === 'factors') {
        for (const f of rule.factors) { const o = { w: Math.round(src.w * f), h: Math.round(src.h * f) }; push({ ...o, factor: f, label: `${pxWords(o.w, o.h)} · ${fmtFactor(f)}${rule.snaps ? ` · ${SIZE_AFTER_RUN}` : ''}`, confirmed: !rule.snaps }); }
    } else if (rule.kind === 'range') {
        const factors = new Set<number>();
        for (const [w, h] of EDGES) {
            const [lw, sh] = src.w >= src.h ? [w, h] : [h, w]; // long-side match + short-side match, source's orientation
            // A rounding engine (it floors) gets the factor rounded UP, so it still reaches the edge (1080 / 624 → 1.7308).
            const f4 = (x: number) => (rule.round ? Math.ceil(x * 1e4) / 1e4 : +x.toFixed(4));
            factors.add(f4(lw / Math.max(src.w, src.h))); factors.add(f4(sh / Math.min(src.w, src.h)));
        }
        for (let f = Math.ceil(rule.min); f <= rule.max && f <= 8; f++) factors.add(f);
        for (const f of [...factors].filter(f => f >= rule.min && f <= rule.max)) {
            const o = upscaledPx(src, f, rule.round); // what the engine REALLY returns (Crystal 2546, not 2548)
            push({ ...o, factor: f, label: `${pxWords(o.w, o.h)} · ${fmtFactor(f)}${rule.snaps ? ` · ${SIZE_AFTER_RUN}` : ''}`, confirmed: !rule.snaps });
        }
    } else {
        for (const v of rule.values) {
            const o = boxFit(src, v.short);
            const box = src.w >= src.h ? { w: Math.round(v.short * 16 / 9), h: v.short } : { w: v.short, h: Math.round(v.short * 16 / 9) };
            if (rule.biggerOnBothSides && !(box.w > src.w && box.h > src.h)) continue;
            if (v.short > max) continue;
            if (!(o.w > src.w && o.h > src.h)) continue;
            out.push({ ...o, target: v.wire, label: `${v.wire} · about ${pxWords(o.w, o.h)} · ${SIZE_AFTER_RUN}`, confirmed: false });
        }
    }
    return out.sort((a, b) => a.w * a.h - b.w * b.h);
}

/** By engine id (`manifestId|modelId`). */
export function upscaleOutputs(menuId: string, src: Px): UpscaleOutput[] {
    const [m, id] = menuId.split('|');
    return upscaleOutputsFor(getProviderById(m)?.models.find(x => x.id === id), src);
}

/** The row a saved card pick (width × height [+ target]) is — null = that pick is not something this engine makes
 *  from this clip (the card shows it as a stale pick and refuses to run it). */
export function upscaleRowOf(rows: readonly UpscaleOutput[], pick: { w: number; h: number; target?: unknown }): UpscaleOutput | null {
    return rows.find(r => r.w === pick.w && r.h === pick.h && (r.target === undefined || pick.target === undefined || r.target === pick.target)) ?? null;
}
