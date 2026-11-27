'use client';
/* ═══════════════════════════════════════════════════════════════
   Directive #76 — how a look reaches the render.

   One place decides it, so the Storyboard and anything that
   generates later cannot disagree about what the film's look
   means. The shot's own description is never overwritten: a look
   conditions how a shot is rendered, it does not replace what
   the shot is.
   ═══════════════════════════════════════════════════════════════ */
import { getMedia } from '@/lib/media-store';
import { lookKind, type LookPreset } from '@/stores/look-store';

/* The two graphs a look can pin. These are the manifest contract ids in
   workflows/styled-generation/manifest.json and workflows/style-transfer/manifest.json.
   ponytail: named here rather than resolved by capability over the workflow list —
   that's a fetch to learn two constants, and a wrong id fails loudly ("Workflow 'x'
   is not registered") rather than quietly. */
const LORA_GRAPH = 'flux-lora-styled-v1';
const REFERENCE_GRAPH = 'redux-style-v1';

export interface LookPlan {
    /** The prompt to render with — the shot's description, conditioned by the look. */
    prompt: string;
    /** Set when the look pins a local recipe; absent means "render as usual". */
    graph?: { workflowId: string; inputs: Record<string, string | number> };
}

/** The look cannot travel to the chosen engine. Thrown before anything is spent. */
export class LookEngineError extends Error {}

async function toDataUri(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result as string);
        r.onerror = () => reject(new Error('Could not read the reference image.'));
        r.readAsDataURL(blob);
    });
}

/**
 * Work out what the film's look does to this render.
 * Throws LookEngineError when the look can't reach the chosen engine — the caller
 * must surface that instead of dropping the look and rendering something else.
 */
export async function planLook(
    look: LookPreset | null,
    prompt: string,
    engine: { isLocal: boolean; name: string },
    size: { width: number; height: number },
): Promise<LookPlan> {
    if (!look) return { prompt };

    // Callers hand us the project's frame helper's return value, which carries a
    // human-readable note as well — only the pixels belong in a graph.
    const dims = { width: size.width, height: size.height };
    const kind = lookKind(look);
    // The signature is words, so it rides with either of the others and survives
    // any engine switch.
    const signed = look.signature?.trim() ? `${prompt}, ${look.signature.trim()}` : prompt;
    if (kind === 'signature') return { prompt: signed };

    if (!engine.isLocal) {
        throw new LookEngineError(
            kind === 'lora'
                ? `${engine.name} can't carry “${look.name}” — a trained look is a weights file only the local box will load. `
                  + `Switch the engine back to ComfyUI to keep the look, or clear the film's look to render on ${engine.name}.`
                : `${engine.name} can't carry “${look.name}” — its style reference only crosses through the local style-transfer graph. `
                  + `Switch the engine back to ComfyUI to keep the look, or clear the film's look to render on ${engine.name}.`,
        );
    }

    if (kind === 'lora') {
        if (!look.loraName) {
            throw new LookEngineError(`“${look.name}” has no trained file on it — re-save it in Look Space.`);
        }
        // It rides along: loads into the graph, trigger leads the prompt.
        const text = look.trigger && !signed.toLowerCase().includes(look.trigger.toLowerCase())
            ? `${look.trigger}, ${signed}`
            : signed;
        return {
            prompt: text,
            graph: { workflowId: LORA_GRAPH, inputs: { text, lora_name: look.loraName, ...dims } },
        };
    }

    // reference — this one chooses the recipe.
    const blob = look.referenceKey ? await getMedia(look.referenceKey) : null;
    if (!blob) {
        throw new LookEngineError(
            `The reference picture for “${look.name}” is gone from the vault — re-save the look in Look Space.`,
        );
    }
    return {
        prompt: signed,
        graph: {
            workflowId: REFERENCE_GRAPH,
            inputs: { image: await toDataUri(blob), text: signed, ...dims },
        },
    };
}
