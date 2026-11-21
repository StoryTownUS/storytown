/**
 * Which model really made a picture take — read from the RESPONSE, never assumed from the request.
 *
 * The Studio Bridge returns the GenerationResult; its `metadata.model` is the model that ANSWERED
 * (for Google that is Gemini's own `modelVersion`, see manifests/nano-banana.ts responseTransformer).
 * The take's recipe records that answer. The model we ASKED for is kept beside it, and when the two
 * differ the take carries a plain warning (the "Nano Banana 2 ran while the menu said Pro" bug family).
 *
 * Pure: no store, no fetch — `use-vpb-generation.ts` calls it, `VpbShotCard.tsx` shows the result.
 */

export interface TakeModelRecord {
    /** The model id the request asked for (only when the request named one explicitly). */
    modelAsked?: string;
    /** The model id the response says answered. Absent when the response didn't say. */
    modelAnswered?: string;
    /** Plain sentence for the take when asked ≠ answered (or the answer is unknown). */
    modelWarning?: string;
}

/** Gemini sometimes reports `models/<id>` — compare bare ids. */
function bareModelId(id: unknown): string | undefined {
    if (typeof id !== 'string') return undefined;
    const t = id.trim().replace(/^models\//, '');
    return t || undefined;
}

/**
 * @param bridgeResponse the JSON body /api/studio-bridge returned (a GenerationResult)
 * @param asked the model id put in the request (`providerOptions.model`), or undefined if none was named
 */
export function takeModelFromResponse(bridgeResponse: unknown, asked: string | undefined): TakeModelRecord {
    const meta = (bridgeResponse && typeof bridgeResponse === 'object')
        ? (bridgeResponse as { metadata?: { model?: unknown } }).metadata
        : undefined;
    const modelAnswered = bareModelId(meta?.model);
    const modelAsked = bareModelId(asked);
    const out: TakeModelRecord = {};
    if (modelAsked) out.modelAsked = modelAsked;
    if (modelAnswered) out.modelAnswered = modelAnswered;
    if (modelAsked && !modelAnswered) {
        out.modelWarning = `Asked for ${modelAsked}, but the picture service didn't say which model answered.`;
    } else if (modelAsked && modelAnswered && modelAsked !== modelAnswered) {
        out.modelWarning = `Asked for ${modelAsked}, but ${modelAnswered} answered.`;
    }
    return out;
}
