/* ═══════════════════════════════════════════════════════════════
   guide-frames — GUIDE FRAMES on a Change it card (owner GO 2026-12-09). Pure: the pins a card holds
   (`toolParams.guidePins`, identity by id), what blocks Make it, and how the pins become the picked model's own
   fields (ModelSpec.guideFrames, read through grid `guideFramesOf`). The card's strip, its Expand window,
   run-modifier (what is sent) and the AD all read these functions.
   ═══════════════════════════════════════════════════════════════ */
import type { GuideFramesSpec } from './types';

/** One guide frame on the card. `at` = seconds into the source take. `frameKey` = the exact source frame grabbed from
 *  the take (a Bin MediaKey; absent when the look came straight from the Bin / the AD). `lookKey` = its NEW look (a Bin
 *  MediaKey) — until it has one, Make it is blocked. `slot` = the fixed spot on a Start + End model. */
export interface GuidePin { id: string; at: number; frameKey?: string; lookKey?: string; slot?: 'start' | 'end' }

export const NO_LOOK_YET = 'original frame — give it a look';

/** The card's saved pins (bad rows dropped — never trusted blindly). */
export function guidePinsOf(v: unknown): GuidePin[] {
    if (!Array.isArray(v)) return [];
    return v.filter((p): p is GuidePin => !!p && typeof p === 'object' && typeof (p as GuidePin).id === 'string'
        && typeof (p as GuidePin).at === 'number' && Number.isFinite((p as GuidePin).at));
}

/** The pins this model reads: pinned → every pin (by time); Start + End → only its two spots. */
export function pinsForSpec(spec: GuideFramesSpec | undefined, pins: readonly GuidePin[]): GuidePin[] {
    if (!spec) return [];
    if (spec.kind === 'start-end') return (['start', 'end'] as const).map(s => pins.find(p => p.slot === s)).filter((p): p is GuidePin => !!p);
    return pins.filter(p => !p.slot).slice().sort((a, b) => a.at - b.at);
}

const secs = (at: number) => `${at.toFixed(2)} s`;
const pinName = (p: GuidePin) => (p.slot === 'start' ? 'The Start frame' : p.slot === 'end' ? 'The End frame' : `The guide frame at ${secs(p.at)}`);

/** The plain reason Make it is blocked by the strip, else null: a pin with no new look yet; too many; the maker's
 *  "can't combine" setting set beside pinned frames. Card and run read the same. */
export function guideBlock(spec: GuideFramesSpec | undefined, pins: readonly GuidePin[], settings?: Record<string, unknown>, engineName = 'This model'): string | null {
    const used = pinsForSpec(spec, pins);
    const bare = used.find(p => !p.lookKey);
    if (bare) return `${pinName(bare)} is still the ${NO_LOOK_YET} (Paint over it, Make it with a picture model, or Pick from the Bin).`;
    if (spec?.kind === 'pinned') {
        // LTX-FIX (live 2026-12-10: Shot Edit with no pins got a Go-ahead, then was refused): a maker that REQUIRES looks
        // blocks Make it on the card and the AD's precheck — never a Go-ahead for a run that can't be sent.
        if (spec.min && used.length < spec.min) return `${engineName} needs at least ${spec.min === 1 ? 'one guide frame' : `${spec.min} guide frames`} with its new look (pin a frame on the card's strip and give it a look).`;
        if (used.length > spec.max) return `${engineName} takes at most ${spec.max} guide frames (the maker's limit) — remove ${used.length - spec.max}.`;
        const ex = spec.excludes ? settings?.[spec.excludes] : undefined;
        if (used.length && ex !== undefined && ex !== '' && !(Array.isArray(ex) && !ex.length)) {
            return 'Guide frames are in use — the maker can\'t take a First frame look picture with them. Remove one of the two.';
        }
    }
    return null;
}

/** THE frame a pin sits on: its time × the source's real fps (rounded to the nearest frame). */
export function frameIndexOf(at: number, fps: number): number {
    return Math.round(at * fps);
}

/** A pinned model's wire: the looks + their source-frame indexes (sorted by time, same length). Loud — never clamped
 *  silently — when a pin falls outside the source or two pins land on the same frame (Luma: "unique, within the
 *  source's length"). `frames` = the source's real frame count. */
export function pinnedWire(pins: readonly GuidePin[], fps: number, frames: number, max: number): { looks: string[]; indexes: number[] } {
    if (!(fps > 0)) throw new Error('Couldn\'t read the clip\'s frame rate — guide frames need it to pin exact frames. Nothing was spent.');
    const used = pinsForSpec({ kind: 'pinned', max }, pins);
    if (used.length > max) throw new Error(`At most ${max} guide frames (the maker's limit) — this card has ${used.length}. Nothing was spent.`);
    const indexes = used.map(p => frameIndexOf(p.at, fps));
    used.forEach((p, i) => {
        if (!p.lookKey) throw new Error(`${pinName(p)} is still the ${NO_LOOK_YET}. Nothing was spent.`);
        if (indexes[i] < 0 || (frames > 0 && indexes[i] >= frames)) throw new Error(`${pinName(p)} is past the end of the clip (frame ${indexes[i]} of ${frames}) — move it. Nothing was spent.`);
        if (i && indexes[i] === indexes[i - 1]) throw new Error(`Two guide frames sit on the same frame (${indexes[i]}, ${secs(p.at)}) — move one. Nothing was spent.`);
    });
    return { looks: used.map(p => p.lookKey!), indexes };
}

/** A Start + End model's wire: its two spots' looks under the model's own setting keys (merged into the card settings). */
export function startEndSettings(spec: Extract<GuideFramesSpec, { kind: 'start-end' }>, pins: readonly GuidePin[]): Record<string, string> {
    const out: Record<string, string> = {};
    for (const p of pinsForSpec(spec, pins)) if (p.lookKey) out[p.slot === 'start' ? spec.start : spec.end] = p.lookKey;
    return out;
}

/** The card settings the strip owns (drawn on the strip, never as a second row). */
export function stripSettingKeys(spec: GuideFramesSpec | undefined): string[] {
    if (spec?.kind !== 'start-end') return [];
    return [spec.start, spec.end, spec.startStrength, spec.endStrength].filter((k): k is string => !!k);
}

/** "Guide frames: 3 pinned" · "Start + End: Start set, End empty" — the small card's line and the AD's words. */
export function guideStripWords(spec: GuideFramesSpec | undefined, pins: readonly GuidePin[]): string {
    if (!spec) return 'no guide frames (this model takes none)';
    const used = pinsForSpec(spec, pins);
    const bare = used.filter(p => !p.lookKey).length;
    const tail = bare ? ` (${bare} still the ${NO_LOOK_YET})` : '';
    if (spec.kind === 'start-end') {
        const w = (s: 'start' | 'end') => { const p = used.find(x => x.slot === s); return p ? (p.lookKey ? 'set' : 'original frame only') : 'empty'; };
        return `Start + End frames: Start ${w('start')}, End ${w('end')}`;
    }
    return `Guide frames: ${used.length} pinned (up to ${spec.max})${tail}`;
}
