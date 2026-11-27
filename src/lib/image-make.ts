/* ═══════════════════════════════════════════════════════════════
   makePicture — the image tool's ONE request to the Studio Bridge (2026-10-18).
   ───────────────────────────────────────────────────────────────
   "The AD picture tool should be the same image tool that we used to create all the other
   pictures" (the owner). The Image editor's Generate / Area edit and the AD's generateImage
   both call THIS — same engine pick (the image tool's Model menu), same references, same
   shape + resolution, same bridge route, same usage meter. One function, two doors.
   ═══════════════════════════════════════════════════════════════ */

import { getProviderConfig } from '@/lib/providerStore';
import { getAuthHeaders } from '@/lib/getAuthHeaders';
import { recordUsageFromResponse } from '@/lib/fetchAI';
import { ensureDataUrl } from '@/lib/image-utils';
import { useImageEngine } from '@/stores/image-engine-store';
import { defaultPictureResolution } from '@/lib/image-tools/picture-cell';
import { fitShape, trimUrlToShape } from '@/lib/shape-fit';
import { getEditorProviderOptions, resolveEnginePick, type EditorProviderOption } from '@/components/image-editor-providers';
import type { Capability } from '@/lib/studio-bridge/types';
import type { JobTarget } from '@/lib/job-status/job-status';
import { startJob, finishJob, failJob } from '@/stores/job-status-store';

export interface MakePictureInput {
    capability?: Capability;            // 'text-to-image' (Generate) | 'inpaint' (Area edit)
    prompt: string;
    image?: string;                      // data URI of the picture being edited (Area edit only)
    references?: Array<{ type: 'reference'; label: string; dataUrl: string }>;
    mask?: string;                       // data:image/png;base64 — WHITE = edit
    aspectRatio?: string;
    /** shapes-menu: the EXACT shape wanted when `aspectRatio` is already the engine's nearest (makeImageCell's send). */
    trimTo?: string;
    resolution?: '1K' | '2K' | '4K';
    engine?: EditorProviderOption;       // omit = the image tool's own pick for this capability
    /** A your-GPU picture recipe's maker settings → providerOptions.makerSettings (comfyui buildRecipeInputs). */
    makerSettings?: import('@/lib/maker-settings').MakerChoices;
    signal?: AbortSignal;
    /** Honest job progress: what this picture is for + its target by id (default: "a new picture", its own id). */
    job?: { what: string; target: JobTarget };
    /** Turn a failed answer into the caller's own error (the image tool's plain-English BridgeError). */
    toError?: (body: { error?: string; friendly?: string }, status: number) => Error;
}
export interface MakePictureResult {
    url: string;                         // data: or https: — display/download, NOT a durable value
    data: Record<string, unknown>;       // the bridge's full answer (metadata.sent, _usage…)
    engine?: EditorProviderOption;
    /** shapes-menu: "made at 21:9 (6336×2688), trimmed to 2.39:1 (6336×2651)" when the answer was trimmed (`url` = the trimmed one). */
    shapeNote?: string;
}

/** The image tool's chosen engine for a capability (same as its Model menu + the storyboard's). */
export function pickedImageEngine(capability: Capability = 'text-to-image'): EditorProviderOption | undefined {
    const stored = useImageEngine.getState().byCapability[capability] || '';
    return resolveEnginePick(getEditorProviderOptions(capability), stored);
}

export class MakePictureError extends Error {
    friendly?: string;
    constructor(message: string, friendly?: string) { super(message); this.friendly = friendly; }
}

export async function makePicture(input: MakePictureInput): Promise<MakePictureResult> {
    const capability = input.capability ?? 'text-to-image';
    const engine = input.engine ?? pickedImageEngine(capability);
    // The ONE job list: every picture made through here is listed (time + the user's own usual time for this model).
    const jobId = `pic:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    startJob({ id: jobId, kind: 'picture', engine: engine?.modelName ?? 'the picture engine',
        what: input.job?.what ?? (capability === 'inpaint' ? 'an area edit' : 'a new picture'),
        target: input.job?.target ?? { kind: 'picture', id: jobId },
        estimate: { channel: 'image', ...(engine?.modelId ? { model: engine.modelId } : {}) } });
    try {
        const out = await sendPicture(input, capability, engine);
        finishJob(jobId);
        return out;
    } catch (e) {
        failJob(jobId, e instanceof Error ? e.message : String(e), 'unknown');
        throw e;
    }
}

async function sendPicture(input: MakePictureInput, capability: Capability, engine: EditorProviderOption | undefined): Promise<MakePictureResult> {
    // shapes-menu (owner 2026-11-25): a NEW picture gets the exact shape — the engine's own shape, else its nearest then
    // trimmed in the browser (lib/shape-fit). Nothing close enough → refused here, BEFORE the paid call. An area edit
    // (inpaint) keeps its source's pixels — never fitted.
    const target = input.trimTo ?? input.aspectRatio;
    const fit = capability === 'text-to-image' && engine && target ? fitShape(engine, target) : null;
    if (fit && 'error' in fit) throw new MakePictureError(fit.error);
    const aspectRatio = fit ? fit.request : input.aspectRatio;
    const request: Record<string, unknown> = {
        type: 'image',
        capability,
        prompt: input.prompt,
        ...(input.image ? { image: input.image } : {}),
        ...(input.references?.length ? { allReferenceImages: input.references } : {}),
        ...(input.mask ? { mask: input.mask } : {}),
        aspectRatio,
        resolution: input.resolution ?? defaultPictureResolution(engine), // the engine's TOP size — the SAME default the pay card prices (picture-cell)
    };
    // Send the exact model picked (the bridge honours providerOptions.model) — the model that runs is the one on screen.
    if (engine && engine.modelId !== engine.providerId) request.providerOptions = { model: engine.modelId };
    if (input.makerSettings && Object.keys(input.makerSettings).length) request.providerOptions = { ...(request.providerOptions ?? {}), makerSettings: input.makerSettings };
    let response: Response;
    try {
        response = await fetch('/api/studio-bridge', {
            method: 'POST',
            headers: await getAuthHeaders(),
            body: JSON.stringify({ request, preferredProvider: engine?.providerId || undefined, providerKeys: getProviderConfig() }),
            // Finite, a little longer than the server's ~110 s, so the server's own loud error wins when there is one.
            signal: input.signal ?? AbortSignal.timeout(125_000),
        });
    } catch (err) {
        if (err instanceof DOMException && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
            throw new MakePictureError('The image service took too long — try again or pick a different provider.');
        }
        throw err;
    }
    if (!response.ok) {
        const err = await response.json().catch(() => ({})) as { error?: string; friendly?: string };
        if (input.toError) throw input.toError(err, response.status);
        throw new MakePictureError(err.friendly || err.error || `Picture failed (${response.status})`, err.friendly);
    }
    const data = await response.json() as Record<string, unknown>;
    // Lost-clip fix follow-up (t_2185e90a, Hole #3): HTTP 200 {pending:true, ...} means
    // the bridge's poll loop gave up — the job is STILL RUNNING and already billed, not
    // a quiet failure. Never silently read it as "no image returned".
    if (data.pending) throw new MakePictureError(data.message as string);
    recordUsageFromResponse(data);
    const url = data.outputBase64 ? ensureDataUrl(data.outputBase64 as string)
        : (data.cdnUrl as string) || (data.outputUrl as string) || (data.url as string) || '';
    if (!url) throw new MakePictureError('The picture model returned no image.');
    if (fit?.trim) {
        const t = await trimUrlToShape(url, fit.request, fit.target);
        return { url: t.url, data, engine, shapeNote: t.note };
    }
    return { url, data, engine };
}
