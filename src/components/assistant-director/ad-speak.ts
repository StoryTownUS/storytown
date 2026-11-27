'use client';

/* AD read-aloud (Settings → Assistant Director → Speaking).
   Speaks the AD's replies through the user's own voice engine via the
   Studio Bridge voice route (/api/route-voice → ElevenLabs / OpenAI / …).
   Playback only — nothing is saved to the Bin (a reply read aloud is not
   a production asset). Loud: a failure says why, once, in a toast. */

import { getProviderConfig } from '@/lib/providerStore';
import { getAuthHeaders } from '@/lib/getAuthHeaders';

/** Strip what shouldn't be spoken: markdown marks, code/picture blocks, links. */
export function speakableText(raw: string): string {
    return raw
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/[*_`#>]+/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 3000);
}

/** The user's voice keys, in the shape /api/route-voice expects (BYOK — never env). */
function voiceKeys(): Record<string, string> {
    const cfg = getProviderConfig() as unknown as Record<string, string | undefined>;
    const out: Record<string, string> = {};
    for (const k of ['openaiKey', 'elevenlabsKey', 'minimaxKey', 'stabilityKey', 'falKey', 'googleKey']) {
        if (cfg[k]) out[k] = cfg[k] as string;
    }
    return out;
}

export function hasVoiceEngine(): boolean {
    const k = voiceKeys();
    return !!(k.openaiKey || k.elevenlabsKey || k.minimaxKey);
}

let current: HTMLAudioElement | null = null;

/** Stop whatever the AD is saying. */
export function stopSpeaking(): void {
    current?.pause();
    current = null;
}

/** Speak text with the user's voice engine. Resolves when playback starts; throws loudly on failure. */
export async function speak(text: string, voiceId?: string): Promise<{ provider: string }> {
    const clean = speakableText(text);
    if (!clean) return { provider: '' };
    if (!hasVoiceEngine()) {
        throw new Error('Reading aloud needs a voice key (OpenAI, ElevenLabs or MiniMax) — add one in Settings → Access.');
    }
    const res = await fetch('/api/route-voice', {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify({
            capability: 'text-to-speech',
            text: clean,
            voiceId: voiceId || undefined,
            providerKeys: voiceKeys(),
            task: 'assistant-director-read-aloud',
        }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error || `Couldn't read that aloud (HTTP ${res.status}).`);
    const url: string | undefined = data?.audioUrl;
    if (!url) throw new Error('The voice engine sent back no audio.');
    stopSpeaking();
    const audio = new Audio(url);
    current = audio;
    await audio.play();
    return { provider: String(data?.provider ?? '') };
}
