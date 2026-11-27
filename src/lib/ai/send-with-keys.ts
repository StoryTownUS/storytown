'use client';

import { getProviderConfig } from '../providerStore';
import { getLLMKeyBag, getSelectedBrain } from '../llm/llm-keys-client';
import { getAuthHeaders } from '@/lib/getAuthHeaders';

/**
 * POST to a server API route with provider keys automatically attached.
 * Use this for any route that eventually calls a router.
 *
 * Usage:
 *   const result = await postWithKeys('/api/route-video', {
 *       capability: 'image-to-video',
 *       prompt: '...',
 *   });
 */
export async function postWithKeys<T = unknown>(
    url: string,
    body: Record<string, unknown>,
): Promise<T> {
    const config = getProviderConfig();

    // Strip non-key fields before sending
    const { preferredCloud: _, comfyEnabled, ...keys } = config;

    // Inject auth headers so server-side usage recorder can identify the user
    const authHeaders = await getAuthHeaders();

    const res = await fetch(url, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
            ...body,
            ...getLLMKeyBag(),
            brain: getSelectedBrain(),
            providerKeys: {
                ...keys,
                // Send comfyEnabled as string so keyBag can handle it
                comfyEnabled: comfyEnabled ? 'true' : undefined,
            },
        }),
    });

    if (!res.ok) {
        const err = await res.json().catch(() => ({ error: res.statusText }));
        throw new Error(err.error || `Request failed: ${res.status}`);
    }

    const data = await res.json();

    // Record usage from the response if available
    try {
        const { recordUsageFromResponse } = await import('@/lib/fetchAI');
        recordUsageFromResponse(data as Record<string, unknown>);
    } catch { /* best-effort */ }

    return data as T;
}
