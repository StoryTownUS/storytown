/* ═══════════════════════════════════════════════════════════════
   card-settings — TOPAZ-TRIO (owner GO 2026-11-23): an engine's OWN tool-card
   settings (`ModelSpec.cardSettings`) — one check, one wire write. The card's
   rows, the AD's setToolCard `settings` and the manifest's requestTransformer
   all go through these functions. Pure: no registry import (manifests
   import this file).
   CHANGE-CARDS-SETTINGS (owner GO 2026-12-09): + choice / switch / media kinds, `advanced` rows, dotted `sendAs`
   paths (a nested maker body) — the Change it cards, their Expand window, run-modifier and the AD read the SAME list.
   ═══════════════════════════════════════════════════════════════ */
import type { CardSetting } from './types';

type Slider = Extract<CardSetting, { kind: 'slider' }>;

/** The middle a slider sits on: the maker's default, else (default varies by model) the range's middle. */
export function sliderCentre(f: Slider): number {
    return f.def ?? (f.min + f.max) / 2;
}

/** null = fine; else the plain refusal (wrong type / outside the maker's range). `undefined` = cleared, always fine. */
export function cardSettingRefusal(engineName: string, f: CardSetting, v: unknown): string | null {
    if (v === undefined) return null;
    switch (f.kind) {
        case 'text': return typeof v === 'string' ? null : `${engineName}'s ${f.label} expects text, got ${JSON.stringify(v)}.`;
        case 'number': return typeof v === 'number' && Number.isFinite(v) && (!f.integer || Number.isInteger(v)) ? null
            : `${engineName}'s ${f.label} expects ${f.integer ? 'a whole number' : 'a number'}, got ${JSON.stringify(v)}.`;
        case 'switch': return typeof v === 'boolean' ? null : `${engineName}'s ${f.label} is on or off (true / false), got ${JSON.stringify(v)}.`;
        case 'choice': return f.choices.some(c => c.value === v) ? null
            : `${engineName}'s ${f.label} is one of ${f.choices.map(c => JSON.stringify(c.value)).join(', ')} (the maker's list) — ${JSON.stringify(v)} is not.`;
        case 'media': {
            const list = Array.isArray(v) ? v : [v];
            if (list.some(x => typeof x !== 'string' || !x)) return `${engineName}'s ${f.label} takes ${f.media === 'image' ? 'pictures' : f.media === 'video' ? 'clips' : 'sounds'} from the Bin, got ${JSON.stringify(v)}.`;
            return list.length > f.max ? `${engineName} takes at most ${f.max} in ${f.label} (the maker's limit) — got ${list.length}.` : null;
        }
        case 'slider':
            if (typeof v !== 'number' || !Number.isFinite(v)) return `${engineName}'s ${f.label} expects a number from ${f.min} to ${f.max}, got ${JSON.stringify(v)}.`;
            if (v < f.min || v > f.max) return `${engineName}'s ${f.label} goes from ${f.min} to ${f.max} (the maker's range) — ${v} is outside it.`;
            return null;
    }
}

/** The value as the maker's field takes it (media lists → its own shape). */
function wireValue(f: CardSetting, v: unknown): unknown {
    if (f.kind !== 'media') return v;
    const list = (Array.isArray(v) ? v : [v]) as string[];
    if (f.wire === 'one') return list[0];
    if (f.wire === 'kling-elements') return list.map(url => ({ frontal_image_url: url }));
    if (f.wire === 'url-object') return { url: list[0] };
    return list;
}

/** The wire fields for the settings the card/AD set: only the ones set (untouched = the maker's default runs), keyed by
 *  the maker's field name (`sendAs`, dotted for a nested body). A value outside the maker's range throws loudly — never
 *  clamped silently. A required media setting with nothing in it throws its own plain reason. */
export function cardSettingsWire(engineName: string, fields: readonly CardSetting[], opts: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const f of fields) {
        const v = opts[f.key];
        const empty = v === undefined || v === '' || (Array.isArray(v) && v.length === 0);
        if (empty) {
            if (f.kind === 'media' && f.required) throw new Error(`${engineName}: ${f.required} Nothing was sent.`);
            continue;
        }
        const bad = cardSettingRefusal(engineName, f, v);
        if (bad) throw new Error(bad);
        out[f.sendAs] = wireValue(f, v);
    }
    return out;
}

/** CHANGE-CARDS-SETTINGS: writes `cardSettingsWire` into the maker's body (dotted paths → nested objects) — the ONE
 *  call a manifest makes, LAST, so the maker's field carries exactly what the card set. Returns the body. */
export function applyCardSettings<T extends Record<string, unknown>>(body: T, engineName: string, fields: readonly CardSetting[] | undefined, opts: unknown): T {
    if (!fields?.length || !opts || typeof opts !== 'object') {
        // a required picture still blocks when the card sent nothing at all
        const req = fields?.find(f => f.kind === 'media' && f.required);
        if (req && req.kind === 'media') throw new Error(`${engineName}: ${req.required} Nothing was sent.`);
        return body;
    }
    for (const [path, v] of Object.entries(cardSettingsWire(engineName, fields, opts as Record<string, unknown>))) {
        const keys = path.split('.');
        let at = body as Record<string, unknown>;
        for (const k of keys.slice(0, -1)) {
            if (!at[k] || typeof at[k] !== 'object') at[k] = {};
            at = at[k] as Record<string, unknown>;
        }
        at[keys[keys.length - 1]] = v;
    }
    return body;
}

/** The plain reason Make it is blocked (a required picture not given yet), else null. Card + run read the same. */
export function cardSettingsMissing(fields: readonly CardSetting[], values: Record<string, unknown> | undefined): string | null {
    for (const f of fields) {
        if (f.kind !== 'media' || !f.required) continue;
        const v = values?.[f.key];
        if (v === undefined || v === '' || (Array.isArray(v) && v.length === 0)) return f.required;
    }
    return null;
}

/** "Keep original adhere 2" / "Keep sound off" / "maker default" — the card's and the AD's one words for a value. */
export function cardSettingValueWords(f: CardSetting, v: unknown): string {
    if (v === undefined || v === '' || (Array.isArray(v) && !v.length)) {
        if (f.kind === 'choice' && f.def !== undefined) return f.choices.find(c => c.value === f.def)?.label ?? 'maker default';
        if (f.kind === 'switch') return f.def ? 'on' : 'off';
        return f.kind === 'media' ? 'none' : 'maker default';
    }
    switch (f.kind) {
        case 'choice': return f.choices.find(c => c.value === v)?.label ?? String(v);
        case 'switch': return v ? 'on' : 'off';
        case 'media': return `${Array.isArray(v) ? v.length : 1} ${f.media === 'image' ? 'picture' : f.media === 'video' ? 'clip' : 'sound'}${Array.isArray(v) && v.length > 1 ? 's' : ''}`;
        default: return String(v);
    }
}

/** What the setting takes, in words, for the AD ("0–1", "adhere 1 … reimagine 3", "on/off", "up to 4 pictures"). */
export function cardSettingRangeWords(f: CardSetting): string {
    switch (f.kind) {
        case 'slider': return `${f.min}–${f.max}`;
        case 'text': return 'text';
        case 'number': return f.integer ? 'a whole number' : 'a number';
        case 'switch': return 'true / false';
        case 'choice': return f.choices.map(c => JSON.stringify(c.value)).join(' | ');
        case 'media': return `up to ${f.max} Bin ${f.media === 'image' ? 'pictures' : f.media === 'video' ? 'clips' : 'sounds'}${f.required ? ', required' : ''}`;
    }
}
