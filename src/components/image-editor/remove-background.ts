/**
 * remove-background.ts — THE one Remove background call (Studio Bridge, capability
 * 'remove-background'). Used by the AI tab's Rem BG button AND Layers → Cut out.
 *
 * BYOK: keys come only from `getProviderConfig()` (the user's key bag) — never process.env, never logged.
 */
import { getProviderConfig } from '@/lib/providerStore';
import { getAuthHeaders } from '@/lib/getAuthHeaders';
import { recordUsageFromResponse } from '@/lib/fetchAI';
import { ensureDataUrl } from '@/lib/image-utils';
import { pickedImageEngine } from '@/lib/image-make';
import { pickedModelOptions } from '@/lib/picture-settings';
import { useImageEngine } from '@/stores/image-engine-store';
import { bridgeError } from './bridge-error';

type Req = Record<string, unknown>;
export interface RemoveBackgroundOpts {
    /** The provider the user picked for Remove BG (Studio Bridge `preferredProvider`). */
    preferredProvider?: string;
    /** Adds the picked model's providerOptions (exact model id + picture settings). */
    withModel?: (r: Req) => Req;
    /** The fetch to use (the editor passes its timeout fetch). Default: fetch + 125 s timeout. */
    fetchImpl?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
}

const TIMEOUT_MS = 125_000;
const timeoutFetch = async (input: RequestInfo | URL, init: RequestInit = {}) => {
    try {
        return await fetch(input, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (err) {
        if (err instanceof DOMException && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
            throw new Error('The image service took too long — try again or pick a different provider.');
        }
        throw err;
    }
};

/** Sends `imageDataUrl` to the bridge → the cut-out picture's url (data: or https:) + the full answer. */
export async function removeBackground(imageDataUrl: string, opts: RemoveBackgroundOpts = {}): Promise<{ url: string; data: Record<string, unknown> }> {
    const withModel = opts.withModel ?? ((r: Req) => r);
    const response = await (opts.fetchImpl ?? timeoutFetch)('/api/studio-bridge', {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify({
            request: withModel({ type: 'image', capability: 'remove-background', prompt: '', image: imageDataUrl }),
            preferredProvider: opts.preferredProvider || undefined,
            providerKeys: getProviderConfig(),
        }),
    });
    if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw bridgeError(err, `Remove background failed (${response.status})`);
    }
    const data = await response.json();
    recordUsageFromResponse(data);
    // Lost-clip fix follow-up (t_2185e90a, Hole #3): HTTP 200 {pending:true, ...} means
    // the job is still running and already billed — never a quiet "returned no image".
    if (data.pending) throw new Error(data.message as string);
    const url = data.outputBase64 ? ensureDataUrl(data.outputBase64) : (data.cdnUrl || data.outputUrl || data.url || '');
    if (!url) throw new Error('Remove background returned no image data');
    return { url, data };
}

/** The Remove BG engine the image tool has picked (same Model menu as the AI tab's Rem BG). */
export function pickedRemoveBackgroundOpts(): RemoveBackgroundOpts {
    const eng = pickedImageEngine('remove-background');
    return {
        preferredProvider: eng?.providerId || undefined,
        withModel: (r) => {
            if (!eng) return r;
            const picked = pickedModelOptions(eng, useImageEngine.getState().promptByModel[eng.providerId]);
            if (!picked) return r;
            return { ...r, providerOptions: { ...((r.providerOptions as Req | undefined) || {}), ...picked } };
        },
    };
}
