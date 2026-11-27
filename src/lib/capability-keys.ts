/* Which capability-map keys the user has, read from their own key bag (never process.env).
   Only presence is read — values never leave this function. */
import { getProviderConfig } from '@/lib/providerStore';
import type { KeyName } from '@/lib/capability-map';
import { browserGpuAnswers } from '@/lib/studio-bridge/browser-truth';

export function userKeySet(): ReadonlySet<KeyName> {
    if (typeof window === 'undefined') return new Set();
    const c = getProviderConfig();
    const has = (v?: string) => !!(v && v.trim());
    const out = new Set<KeyName>();
    if (has(c.falKey)) out.add('fal');
    if (has(c.googleKey)) out.add('google');
    if (has(c.ltxDirectKey)) out.add('ltx');
    if (has(c.runwayKey)) out.add('runway');
    if (has(c.klingKey)) out.add('kling');
    if (has(c.lumaKey)) out.add('luma');
    if (has(c.openrouterKey)) out.add('openrouter');
    if (has(c.replicateKey)) out.add('replicate');
    if (has(c.elevenlabsKey)) out.add('elevenlabs');
    if (has(c.openaiKey)) out.add('openai');
    // GRID-HONEST: the GPU "key" is held only while the ComfyUI health check ANSWERS (never just an address).
    if (has(c.comfyUrl) && browserGpuAnswers(c as unknown as Record<string, unknown>)) out.add('comfyui');
    if (has(c.hedraKey)) out.add('hedra');
    if (has(c.syncLabsKey)) out.add('synclabs');
    if (has(c.higgsfieldKey)) out.add('higgsfield');
    if (has(c.bflKey)) out.add('bfl');
    if (has(c.stabilityKey)) out.add('stability');
    if (has(c.minimaxKey)) out.add('minimax');
    if (has(c.sunoKey)) out.add('suno');
    return out;
}
