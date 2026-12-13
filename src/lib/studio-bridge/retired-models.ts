/* ═══════════════════════════════════════════════════════════════
   retired-models — THE one list of models their makers retired / deprecated, with the maker's named
   replacement (owner GO 2026-11-24, job retired-models-swap; same pattern as the TTS-1 → GPT-4o mini TTS
   swap in sound-cell DEPRECATED_PICKS).

   A saved / spoken pick of a `from` id opens on `to`, and the card / menu SAYS `note` first — never a
   silent swap. The old model is gone from the manifests and the menus; its id keeps resolving here so a
   saved project never breaks (identity by id). Every row cites the maker's own page (`source`).
   Lock: src/__tests__/retired-models-swap.test.ts (+ model-names-docs-lock). PURE + client-safe.
   ═══════════════════════════════════════════════════════════════ */

export interface RetiredModel {
    /** "manifestId|modelId" ids that may still be saved (the manifest model id AND the grid cell id when they differ). */
    from: readonly string[];
    /** The old menu / AD words for it ("GPT-Image-2") — a spoken pick resolves too. */
    names: readonly string[];
    /** The "manifestId|modelId" that runs now (a registered model). */
    to: string;
    /** The plain line said first on the card / menu. */
    note: string;
    /** The maker's page that names the retirement + replacement. */
    source: string;
}

export const RETIRED_MODELS: readonly RetiredModel[] = [
    {
        // OpenAI: gpt-image-2 deprecated Nov 10, 2026, shutdown Feb 10, 2027; replacement "gpt-image-2.6-sunburst or
        // gpt-image-2.6-flare" (no per-model mapping). Sunburst = "detailed visual work" — gpt-image-2 was the
        // "state-of-the-art ... high-quality" model, so the quality one; Flare = "fast iteration". Same token prices.
        from: ['openai|gpt-image-2'],
        names: ['GPT-Image-2', 'GPT Image 2', 'gpt-image-2', 'GPT-Image-2 · OpenAI'],
        to: 'openai|gpt-image-2.6-sunburst',
        note: 'GPT-Image-2 was deprecated by OpenAI on Nov 10, 2026 (shuts down Feb 10, 2027); now using GPT-Image-2.6 Sunburst',
        source: 'https://developers.openai.com/api/docs/deprecations',
    },
    {
        // ElevenLabs deprecated table: eleven_turbo_v2_5 → eleven_flash_v2_5 ("functionally equivalent"), no removal date.
        from: ['elevenlabs|eleven_turbo_v2_5'],
        names: ['Eleven Turbo v2.5', 'Turbo v2.5', 'eleven_turbo_v2_5', 'Eleven Turbo v2.5 · ElevenLabs'],
        to: 'elevenlabs|eleven_flash_v2_5',
        note: 'Eleven Turbo v2.5 was deprecated by ElevenLabs (no removal date); now using Eleven Flash v2.5',
        source: 'https://elevenlabs.io/docs/models',
    },
    {
        // ElevenLabs: "The eleven_text_to_sound_v2 model is deprecated and will be removed on March 1, 2027." → eleven_text_to_sound_v3.
        from: ['elevenlabs|eleven_text_to_sound_v2'],
        names: ['eleven_text_to_sound_v2', 'ElevenLabs Sound Effects · ElevenLabs'],
        to: 'elevenlabs|eleven_text_to_sound_v3',
        note: 'ElevenLabs Sound Effects v2 was deprecated by ElevenLabs (removed Mar 1, 2027); now using SFX v3',
        source: 'https://elevenlabs.io/docs/models',
    },
    {
        // fal: "This model will be removed on February 1, 2027. Migrate to ElevenLabs Sound Effects V3".
        from: ['fal-elevenlabs-sfx|sound-effects-v2', 'fal-elevenlabs-sfx|fal-ai/elevenlabs/sound-effects/v2'],
        names: ['ElevenLabs Sound Effects v2', 'ElevenLabs Sound Effects v2 · fal.ai', 'ElevenLabs Sound Effects V2'],
        to: 'fal-elevenlabs-sfx|fal-ai/elevenlabs/sound-effects/v3',
        note: 'ElevenLabs Sound Effects v2 was deprecated by ElevenLabs (fal removes it Feb 1, 2027); now using SFX v3',
        source: 'https://fal.ai/models/fal-ai/elevenlabs/sound-effects/v2',
    },
    {
        // Google deprecations: gemini-3.5-flash → gemini-3.6-flash; "the endpoint is not shutting down and automatically
        // routes API requests to gemini-3.6-flash" — it already runs (and bills) as 3.6 Flash.
        from: ['google-llm|gemini-3.5-flash'],
        names: ['Gemini 3.5 Flash'],
        to: 'google-llm|gemini-3.6-flash',
        note: 'Gemini 3.5 Flash was deprecated by Google (it already runs as Gemini 3.6 Flash); now using Gemini 3.6 Flash',
        source: 'https://aistudio.google.com/docs/deprecations',
    },
    {
        from: ['fal-llm|google/gemini-3.5-flash'],
        names: ['Gemini 3.5 Flash (via fal.ai)'],
        to: 'fal-llm|google/gemini-3.6-flash',
        note: 'Gemini 3.5 Flash was deprecated by Google (it already runs as Gemini 3.6 Flash); now using Gemini 3.6 Flash',
        source: 'https://aistudio.google.com/docs/deprecations',
    },
    {
        // fal's FlashVSR page: "This endpoint is deprecated — This model is no longer supported." (checked 2026-11-08 and
        // 2026-12-08). Its successor on fal is FlashVSR+ by the same lab (OpenImagingLab), openimaginglab/flashvsr-plus.
        from: ['fal-flashvsr|flashvsr'],
        names: ['FlashVSR', 'FlashVSR Video Upscale', 'FlashVSR · fal.ai'],
        to: 'fal-flashvsr-plus|flashvsr-plus',
        note: 'FlashVSR was deprecated by fal.ai ("no longer supported"); now using FlashVSR+',
        source: 'https://fal.ai/models/fal-ai/flashvsr/upscale/video',
    },
];

const BY_FROM = new Map(RETIRED_MODELS.flatMap((r) => r.from.map((f) => [f, r] as const)));
const BY_NAME = new Map(RETIRED_MODELS.flatMap((r) => r.names.map((n) => [n.toLowerCase(), r] as const)));

/** The row for a saved "manifestId|modelId" pick or its old words ("GPT-Image-2"), or undefined when it is current. */
export function retiredPick(idOrWords: string | undefined): RetiredModel | undefined {
    const w = String(idOrWords ?? '').trim();
    return BY_FROM.get(w) ?? BY_NAME.get(w.toLowerCase());
}

/** The model id this manifest sends for a (maybe retired) model id — same manifest only. */
export function currentModelId(manifestId: string, modelId: string): string {
    const r = BY_FROM.get(`${manifestId}|${modelId}`);
    return r && r.to.startsWith(`${manifestId}|`) ? r.to.slice(manifestId.length + 1) : modelId;
}

/** A saved tool-card engine `{manifestId, modelId}` → the engine that runs now (+ the note to say), or itself. */
export function currentEngine<T extends { manifestId: string; modelId: string }>(e: T): T & { retiredNote?: string } {
    const r = BY_FROM.get(`${e.manifestId}|${e.modelId}`);
    if (!r) return e;
    const sep = r.to.indexOf('|');
    return { ...e, manifestId: r.to.slice(0, sep), modelId: r.to.slice(sep + 1), retiredNote: r.note };
}

/** A saved brain "provider:model" (google:gemini-3.5-flash, fal:google/gemini-3.5-flash) → the current brain + the note. */
export function currentBrain(brain: string | undefined): { brain: string | undefined; note?: string } {
    if (!brain) return { brain };
    const sep = brain.indexOf(':');
    if (sep < 0) return { brain };
    const provider = brain.slice(0, sep);
    const model = brain.slice(sep + 1);
    const r = BY_FROM.get(`${provider}-llm|${model}`) ?? BY_FROM.get(`${provider}|${model}`);
    if (!r) return { brain };
    return { brain: `${provider}:${r.to.slice(r.to.indexOf('|') + 1)}`, note: r.note };
}
