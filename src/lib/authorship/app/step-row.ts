/* ONE RECORD step 2: the readable STEP that goes to the server log next to a decision's fingerprint (migration 024).
   THE only place deciding what leaves the device: step name, you/AD, which things BY ID, device time, AI maker/model.
   Never words, prompts, pictures, names, and never a ref's content fingerprint (`c`). Anything doubtful is dropped
   (null / left out), never sent. The server route runs `cleanStepRow` too (same rules) and nulls what doesn't pass. */

import type { Entry } from '../types.ts';

export interface StepRef { role: string; id: string }
export interface StepRow {
    step: string | null;
    by_actor: 'you' | 'ad' | null;
    step_refs: StepRef[] | null;
    device_at: string | null;
    provider: string | null;
    model: string | null;
}

const STEP = /^[a-z]+\.[a-z_]+$/; // = 024's CHECK
const ROLE = /^[a-z][a-z_]{0,31}$/;
/* A generated id: opaque characters only (no spaces), and at least one digit — every id the app makes carries a time,
   a counter or a UUID; a plain word ("rosie") doesn't. `auto-…` Bible ids are BUILT FROM A NAME (project-store
   auto-extraction: `auto-${name}`), so they never leave, digits or not. */
const ID = /^[A-Za-z0-9_.:@#-]{1,128}$/;
const AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$/;
const PLAIN = /^[A-Za-z0-9 ._:/@+()[\]-]+$/; // a maker / model name ("fal", "FLUX.2 [pro]"), no punctuation of prose

const str = (v: unknown): v is string => typeof v === 'string';
export const opaqueId = (id: unknown): id is string => str(id) && ID.test(id) && /\d/.test(id) && !id.startsWith('auto-');
const plain = (v: unknown, max: number) => (str(v) && v.length <= max && PLAIN.test(v) ? v : null);

/** Field by field: what passes the rules, else null (refs: only good {role,id} pairs, max 16). */
export function cleanStepRow(x: Partial<Record<keyof StepRow, unknown>>): StepRow {
    const refs = Array.isArray(x.step_refs)
        ? x.step_refs.filter((r): r is StepRef => !!r && str((r as StepRef).role) && ROLE.test((r as StepRef).role) && opaqueId((r as StepRef).id))
            .slice(0, 16).map(r => ({ role: r.role, id: r.id }))
        : [];
    return {
        step: str(x.step) && x.step.length <= 64 && STEP.test(x.step) ? x.step : null,
        by_actor: x.by_actor === 'you' || x.by_actor === 'ad' ? x.by_actor : null,
        step_refs: refs.length ? refs : null,
        device_at: str(x.device_at) && AT.test(x.device_at) && !Number.isNaN(Date.parse(x.device_at)) ? x.device_at : null,
        provider: plain(x.provider, 64),
        model: plain(x.model, 128),
    };
}

/** The step row for one ledger entry. */
export function stepRowOf(e: Entry): StepRow {
    return cleanStepRow({
        step: e.type, by_actor: e.by, device_at: e.at,
        step_refs: (e.refs ?? []).map(r => ({ role: r.role, id: r.id })),
        provider: e.provider?.name ?? null, model: e.provider?.model ?? null,
    });
}
