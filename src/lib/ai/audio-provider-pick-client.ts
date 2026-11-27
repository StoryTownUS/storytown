/**
 * Browser-safe door to the audio router's OWN engine choice (bestAudioProviderFor).
 * The router itself is server-only, so we ask /api/audio-provider-pick with the user's
 * key bag (BYOK, same as every generate route). Returns null when unknown — callers then
 * ASK instead of guessing a price. Outside a browser (headless MCP child) → null (asks).
 */
/** Every sound engine the director's keys can run for `job` (router order). Throws on a failed read. */
export async function fetchAudioProviders(job: string): Promise<string[]> {
    if (typeof window === 'undefined') throw new Error('no browser');
    const { getProviderConfig } = await import('@/lib/providerStore');
    const res = await fetch('/api/audio-provider-pick', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ job, providerKeys: getProviderConfig(), all: true }),
    });
    if (!res.ok) throw new Error(`Sound engine list failed (${res.status})`);
    return ((await res.json()) as { providers?: string[] }).providers ?? [];
}

export async function fetchBestAudioProvider(job: string): Promise<string | null> {
    if (typeof window === 'undefined') return null;
    // Send the RAW provider config — exactly what every generate call sends as providerKeys
    // (use-vpb-generation). The server builds the key bag ONCE; pre-building it here
    // double-converted the names and the server saw no keys at all.
    const { getProviderConfig } = await import('@/lib/providerStore');
    const providerKeys = getProviderConfig();
    const res = await fetch('/api/audio-provider-pick', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ job, providerKeys }),
    });
    if (!res.ok) throw new Error(`Sound engine lookup failed (${res.status})`);
    const data = (await res.json()) as { provider?: string | null };
    return data.provider ?? null;
}
