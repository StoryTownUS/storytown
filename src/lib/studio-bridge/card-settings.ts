/* ═══════════════════════════════════════════════════════════════
   card-settings — TOPAZ-TRIO (owner GO 2026-11-23): an engine's OWN tool-card
   settings (`ModelSpec.cardSettings`) — one check, one wire write. The card's
   rows, the AD's setToolCard `settings` and the manifest's requestTransformer
   all go through these two functions. Pure: no registry import (manifests
   import this file).
   ═══════════════════════════════════════════════════════════════ */
import type { CardSetting } from './types';

/** The middle a slider sits on: the maker's default, else (default varies by model) the range's middle. */
export function sliderCentre(f: Extract<CardSetting, { kind: 'slider' }>): number {
    return f.def ?? (f.min + f.max) / 2;
}

/** null = fine; else the plain refusal (wrong type / outside the maker's range). `undefined` = cleared, always fine. */
export function cardSettingRefusal(engineName: string, f: CardSetting, v: unknown): string | null {
    if (v === undefined) return null;
    if (f.kind === 'text') return typeof v === 'string' ? null : `${engineName}'s ${f.label} expects text, got ${JSON.stringify(v)}.`;
    if (typeof v !== 'number' || !Number.isFinite(v)) return `${engineName}'s ${f.label} expects a number from ${f.min} to ${f.max}, got ${JSON.stringify(v)}.`;
    if (v < f.min || v > f.max) return `${engineName}'s ${f.label} goes from ${f.min} to ${f.max} (the maker's range) — ${v} is outside it.`;
    return null;
}

/** The wire fields for the settings the card/AD set: only the ones set (untouched = the maker's default runs).
 *  A value outside the maker's range throws loudly — never clamped silently. */
export function cardSettingsWire(engineName: string, fields: readonly CardSetting[], opts: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const f of fields) {
        const v = opts[f.key];
        if (v === undefined || v === '') continue;
        const bad = cardSettingRefusal(engineName, f, v);
        if (bad) throw new Error(bad);
        out[f.sendAs] = v;
    }
    return out;
}
