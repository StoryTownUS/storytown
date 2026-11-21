/* The shot card's Style LoRA slot — ONE write for the card (SegmentSettings) and the AD (setShotSettings,
   makeSegment, generateVideo). LTX-15 (2026-11-13): the AD had no LoRA door, so "one action, two doors" broke.
   A LoRA only rides on its engine family: LTX on the user's own GPU (comfyui, never the DFR Fidelity recipe,
   which has no LoRA node). Any other engine = a plain refusal, nothing written. */
import { isDfrModel } from '@/lib/dfr-engine';
import type { Segment } from '@/lib/segments';
import { BIBLE_LORA, STYLE_LORA_DEFAULT_STRENGTH, STYLE_LORA_MAX_STRENGTH, loraRef, projectLoras, shotLora } from '@/lib/project-lora';

// Lightricks' default 1.0 (owner 2026-11-19: the slider is centred on the maker's default) — ONE constant, in project-lora.
export { STYLE_LORA_DEFAULT_STRENGTH };
/** The GPU's own style LoRAs (trained Looks `storytown/`, styles `LTX/`); IC-LoRAs are tools, never styles. */
export const isStyleLoraFile = (f: string) => /^(storytown|ltx)\//i.test(f.replace(/\\/g, '/'));
/** Same file-name rule the server applies (api/generate-video). */
const SAFE_NAME = (f: string) => /^[\w./ -]+\.safetensors$/.test(f) && !f.includes('..');

/** Can this engine pick ("manifestId|modelId") take a Style LoRA? */
export function styleLoraEngineOk(pick: string | undefined): boolean {
    const [manifestId, modelId] = (pick ?? '').split('|');
    return manifestId === 'comfyui' && !isDfrModel(modelId);
}

export type StyleLoraAsk = { lora?: string | null; strength?: number };
/** Pure: the patch the slot writes, or a plain refusal. `lora: null`/'' clears it (strength too) = back to the project
 *  default; 'none' = the director's None (beats the default); 'bible:<id>' = a project LoRA (checked by the caller).
 *  `onGpu` (the GPU's LoRA list) — given → a new file must be on it. */
export function styleLoraPatch(pick: string | undefined, engineName: string, ask: StyleLoraAsk, current: Pick<Segment, 'styleLora'>,
    onGpu?: readonly string[], defaultOn = false): { patch: Pick<Segment, 'styleLora' | 'styleLoraStrength'> } | { error: string } {
    if (!styleLoraEngineOk(pick))
        return { error: `${engineName} can't load a Style LoRA — a LoRA only runs with LTX on your GPU. Switch the shot to LTX · your GPU first. Nothing changed.` };
    const patch: Pick<Segment, 'styleLora' | 'styleLoraStrength'> = {};
    if (ask.lora !== undefined) {
        const f = (ask.lora ?? '').trim();
        if (!f) return { patch: { styleLora: undefined, styleLoraStrength: undefined } };
        if (f === 'none') return { patch: { styleLora: 'none', styleLoraStrength: undefined } };
        if (!f.startsWith(BIBLE_LORA)) { // a project LoRA (by id) is checked by the caller; a file here
            if (!SAFE_NAME(f)) return { error: `"${f}" is not a LoRA file name (…/name.safetensors). Nothing changed.` };
            if (onGpu && !onGpu.includes(f)) {
                const mine = onGpu.filter(isStyleLoraFile);
                return { error: `"${f}" is not on your GPU now. ${mine.length ? `Style LoRAs on it: ${mine.join(', ')}.` : 'Your GPU lists no style LoRA (is it on?).'} Nothing changed.` };
            }
        }
        patch.styleLora = f;
    }
    if (ask.strength !== undefined) {
        if (!Number.isFinite(ask.strength) || ask.strength < 0 || ask.strength > STYLE_LORA_MAX_STRENGTH) return { error: `Style LoRA strength goes from 0 to ${STYLE_LORA_MAX_STRENGTH} (Lightricks' default ${STYLE_LORA_DEFAULT_STRENGTH}). Nothing changed.` };
        const on = patch.styleLora ?? current.styleLora;
        if (on === 'none' || (!on && !defaultOn)) return { error: 'There is no Style LoRA on this shot to set a strength for — pick one first. Nothing changed.' };
        patch.styleLoraStrength = ask.strength;
    }
    return { patch };
}

/** The slot's write: the shot (by id) → its resolved engine → the patch → useSegments.update. Read back after through
 *  the ONE resolver (`shotLora`): the result says the LoRA the shot now uses (`name`, plain) or none. */
export async function setShotStyleLora(segmentId: string, ask: StyleLoraAsk, opts: { onGpu?: readonly string[]; engineName?: string } = {}): Promise<{ ok: true; styleLora?: string; strength?: number; name?: string; line?: string } | { ok: false; error: string }> {
    const [{ useSegments }, { effectivePick }, { useProjectStore }] = await Promise.all([import('@/stores/segment-store'),
        import('@/components/vpb/ltx/segment-provider-pick'), import('@/stores/project-store')]);
    const seg = useSegments.getState().segments.find((s) => s.id === segmentId);
    if (!seg) return { ok: false, error: `There is no shot "${segmentId}".` };
    const pick = effectivePick(seg);
    const project = useProjectStore.getState().project;
    const asked = (ask.lora ?? '').trim();
    if (asked.startsWith(BIBLE_LORA) && !projectLoras(project).some((e) => loraRef(e.id) === asked))
        return { ok: false, error: 'That LoRA is not in this project\'s Story Bible. Nothing changed.' };
    const defaultOn = shotLora({ ...seg, styleLora: undefined }, project, pick)?.from === 'default';
    const r = styleLoraPatch(pick, opts.engineName ?? (pick?.split('|')[1] || 'This shot\'s engine'), ask, seg, opts.onGpu, defaultOn && !seg.styleLora);
    if ('error' in r) return { ok: false, error: r.error };
    useSegments.getState().update(segmentId, r.patch);
    const now = useSegments.getState().segments.find((s) => s.id === segmentId);
    const want = 'styleLora' in r.patch ? r.patch.styleLora : seg.styleLora;
    if (!now || now.styleLora !== want) return { ok: false, error: `The Style LoRA did not stick on shot ${segmentId}.` };
    const L = shotLora(now, useProjectStore.getState().project, pick);
    return { ok: true, styleLora: now.styleLora, strength: L ? L.strength : undefined, name: L?.name, line: L?.line };
}
