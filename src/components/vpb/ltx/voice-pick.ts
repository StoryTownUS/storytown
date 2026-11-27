// Pure helper: which voice engine to pass through to /api/route-voice as `preferredProvider`.
// Known voice engines pass through verbatim; anything else (unknown/undefined) is undefined so
// the server picks "best available" — NEVER silently default a known engine to v3.
// Do NOT import @/lib/ai/audio-router or @/lib/studio-bridge here — this is a client file and
// those pull server code that blanks the page.
const KNOWN_VOICE_PROVIDERS = ['fal-elevenlabs-tts', 'fal-elevenlabs-v4', 'openai'] as const;
export type KnownVoiceProvider = typeof KNOWN_VOICE_PROVIDERS[number];

export function voiceProviderFor(pick: string | undefined): KnownVoiceProvider | undefined {
    return (KNOWN_VOICE_PROVIDERS as readonly string[]).includes(pick ?? '')
        ? (pick as KnownVoiceProvider)
        : undefined;
}
