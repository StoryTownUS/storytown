'use client';
/* Story Town: the film already declares its SHAPE. Look Space asks the filmmaker for
   the reference and the prompt; the frame comes from the project's shape, so nobody is
   asked for a width. There is no film resolution (owner 2026-11-25).

   ponytail: a look test is made at the box's top test size, a 1080 short edge. A look is
   a preset you save and re-apply, not a delivery frame, and PuLID/Flux at 3840×2160 will
   OOM a 24GB card long before it teaches you anything about the look. These recipes have
   no maker size list to read. Raise TEST_MAX_SHORT_EDGE when the box grows. */
import { useOutputAspect } from '@/stores/output-aspect-store';
import type { Wf } from './look-nodes';

const TEST_MAX_SHORT_EDGE = 1080;

export function projectFrameSize(): { width: number; height: number; note: string } {
    const aspect = useOutputAspect.getState().aspect ?? '16:9';
    const short = TEST_MAX_SHORT_EDGE;
    const [aw, ah] = aspect.split(':').map(Number);
    const ratio = (aw > 0 && ah > 0) ? aw / ah : 16 / 9;
    const round16 = (n: number) => Math.max(256, Math.round(n / 16) * 16);
    const { width, height } = ratio >= 1
        ? { width: round16(short * ratio), height: round16(short) }
        : { width: round16(short), height: round16(short / ratio) };
    return { width, height, note: `${width} × ${height} — the film's ${aspect} shape` };
}

/* Dials, not boxes. Every one of these has a real range and a default the recipe itself
   states, so the card shows a slider that always sits somewhere sensible — there is no
   way to type a number that breaks the render. Defaults are quoted from the manifests:
   weight "Default 0.9", strength "Default 1.0 (full style)". */
export const KNOB_RANGE: Record<string, { min: number; max: number; step: number; def: number }> = {
    weight:         { min: 0, max: 1, step: 0.05, def: 0.9 },
    strength:       { min: 0, max: 1, step: 0.05, def: 1.0 },
    strength_model: { min: 0, max: 1, step: 0.05, def: 1.0 },
};

/** Fields the recipe card never asks about, because the project already answers them. */
export const INHERITED_FIELDS = new Set(['width', 'height']);

/** Everything the filmmaker shouldn't have to type. Real answers still win. */
export function defaultsFor(wf: Wf | null): Record<string, string | number> {
    if (!wf) return {};
    const { width, height } = projectFrameSize();
    const out: Record<string, string | number> = {};
    for (const i of wf.inputs) {
        if (i.fieldName === 'width') out.width = width;
        else if (i.fieldName === 'height') out.height = height;
        else if (i.fieldName === 'noise_seed' || i.fieldName === 'seed') {
            out[i.fieldName] = Math.floor(Math.random() * 2_000_000_000);
        }
        else if (KNOB_RANGE[i.fieldName]) out[i.fieldName] = KNOB_RANGE[i.fieldName].def;
    }
    return out;
}
