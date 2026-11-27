/* ═══════════════════════════════════════════════════════════════
   Image-engine store — v1.16 the ONE remembered model choice per job.

   the owner (2026-10-11): "the model, the resolution and the aspect ratio
   … needs to be the same thing everywhere … it is connected to the Studio
   Bridge, sending the user's key to the correct models. It needs to be
   just one place, even if there are different places to see it."

   So: one durable choice per capability ('text-to-image', 'inpaint', …),
   holding a Studio-Bridge provider id. Every surface that shows a model
   picker (image editor top bar, storyboard top bar, shot card read-out)
   reads and writes THIS store. Which models are offered is NOT stored
   here — it always comes live from the Studio Bridge + the user's key bag
   (getEditorProviderOptions), so a key added in Settings shows up at once
   and a removed key can't leave a stale choice behind (callers fall back
   to the capability default when the stored id isn't offered).

   Sibling: useOutputAspect (the project's shape). No film resolution (2026-11-25).
   ═══════════════════════════════════════════════════════════════ */

'use client';

import { create } from 'zustand';
import type { PictureValues } from '@/lib/picture-settings';

const STORAGE_KEY = 'storytown-image-engine';

function loadInitial(): Record<string, string> {
    if (typeof window === 'undefined') return {};
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        const v = raw ? JSON.parse(raw) : {};
        return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
    } catch (e) {
        console.warn('[image-engine-store] could not read the saved model choice — using defaults', e);
        return {};
    }
}

interface ImageEngineState {
    /** capability → Studio-Bridge provider id */
    byCapability: Record<string, string>;
    setEngine: (capability: string, providerId: string) => void;
    /** provider id → the person's per-model picture settings (any key in that model's spec — see lib/picture-settings). Unset key = maker's default. */
    promptByModel: Record<string, PictureValues>;
    setPromptSetting: (providerId: string, patch: PictureValues) => void;
}

const PROMPT_KEY = 'storytown-image-prompt-settings';
function loadPrompt(): Record<string, PictureValues> {
    if (typeof window === 'undefined') return {};
    try {
        const v = JSON.parse(localStorage.getItem(PROMPT_KEY) || '{}');
        return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
    } catch (e) {
        console.warn('[image-engine-store] could not read the saved prompt settings — using the makers\' defaults', e);
        return {};
    }
}

export const useImageEngine = create<ImageEngineState>((set, get) => ({
    byCapability: loadInitial(),
    setEngine: (capability, providerId) => {
        const next = { ...get().byCapability, [capability]: providerId };
        set({ byCapability: next });
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); }
        catch (e) { console.warn('[image-engine-store] could not save the model choice (storage full / private mode)', e); }
    },
    promptByModel: loadPrompt(),
    setPromptSetting: (providerId, patch) => {
        const cur = { ...(get().promptByModel[providerId] ?? {}), ...patch };
        for (const k of Object.keys(cur)) if (cur[k] === undefined) delete cur[k];
        const next = { ...get().promptByModel, [providerId]: cur };
        set({ promptByModel: next });
        try { localStorage.setItem(PROMPT_KEY, JSON.stringify(next)); }
        catch (e) { console.warn('[image-engine-store] could not save the prompt settings (storage full / private mode)', e); }
    },
}));
