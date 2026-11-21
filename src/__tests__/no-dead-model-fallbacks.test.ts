/* ═══════════════════════════════════════════════════════════════
   Guard test — no FALLBACK / DEFAULT names a shut-down model.

   Task t_8662ae18 (2026-10-22). A fallback/default that names a model the
   maker has already retired (or retires on/before 2026-10-23) means the user
   gets an error instead of a picture/answer. This test reads the ids that a
   fallback or a default can actually dispatch, and fails if any of them is in
   DEAD_MODELS below.

   DEAD_MODELS is pinned from the makers' own pages, read 2026-10-22:
     Google — https://ai.google.dev/gemini-api/docs/deprecations
       (footer "Last updated 2026-10-09 UTC")
     OpenAI — https://developers.openai.com/api/docs/deprecations
   Each entry carries the shutdown date quoted from that page. The replacement
   in the comment is the maker's own named successor.

   NOT dead (so deliberately NOT listed, and asserted alive below):
     - gemini-2.5-flash            — Google: "No shutdown date announced"
     - gemini-2.5-flash-image      — Google: shutdown 2027-03-15 (after 2026-10-23)
     - gemini-3.1-flash-image      — Google: "No shutdown date announced" (GA NB2)
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import { googleLLMManifest } from '@/lib/studio-bridge/manifests/google-llm';
import { nanoBananaManifest } from '@/lib/studio-bridge/manifests/nano-banana';
import { PROVIDERS, PROVIDER_ALIASES } from '@/lib/studio-bridge/registry';
import { resolveModel, getDeprecationMap, getValidModels } from '@/lib/ai/model-registry';
import { PROVIDER_FALLBACKS } from '@/app/api/chat/fallbacks';
import { CAPABILITY_MAP } from '@/lib/capability-map.data';

/** Model ids the makers have shut down, or will shut down on/before 2026-10-23.
 *  Format: id → "<shutdown date> — <source line>". */
const DEAD_MODELS: Record<string, string> = {
    // ── Google (ai.google.dev/gemini-api/docs/deprecations, footer 2026-10-09 UTC) ──
    'gemini-2.0-flash': 'shutdown 2026-06-01 — replacement gemini-3.6-flash',
    'gemini-2.0-flash-001': 'shutdown 2026-06-01 — replacement gemini-3.6-flash',
    'gemini-2.5-flash-image-preview': 'shutdown 2026-01-15 — replacement gemini-nano-banana-2.1',
    'gemini-2.0-flash-preview-image-generation': 'shutdown 2025-11-14 — replacement gemini-nano-banana-2.1',
    'gemini-3.1-flash-image-preview': 'shutdown 2026-06-25 — replacement gemini-3.1-flash-image',
    'gemini-3-pro-image-preview': 'shutdown 2026-06-25 — replacement gemini-3-pro-image',
    'imagen-3.0-generate-002': 'shutdown 2025-11-10 — replacement gemini-nano-banana-2.1',
    'imagen-4.0-generate-001': 'shutdown 2026-08-17 — replacement gemini-nano-banana-2.1',
    // Veo preview family — all shut down 2026-10-22 (Veo table) → gemini-omni-1.1-flash.
    // The three the app used to dispatch are exactly the ids below; no dispatch id anywhere
    // in the bridge, the registry, or the manifest catalog may name them.
    'veo-3.1-generate-preview': 'shutdown 2026-10-22 — replacement gemini-omni-1.1-flash',
    'veo-3.1-fast-generate-preview': 'shutdown 2026-10-22 — replacement gemini-omni-1.1-flash',
    'veo-3.1-lite-generate-preview': 'shutdown 2026-10-22 — replacement gemini-omni-1.1-flash',
    'veo-3-generate-preview': 'shutdown 2025-11-12 — replacement gemini-omni-1.1-flash',
    'veo-3.0-generate-preview': 'shutdown 2025-11-12 — replacement gemini-omni-1.1-flash',
    'gemini-omni-flash-preview': 'shutdown 2026-10-22 — replacement gemini-omni-1.1-flash',
    // ── OpenAI (developers.openai.com/api/docs/deprecations) ──
    'dall-e-2': 'shutdown 2026-05-12 — replacement gpt-image-2.5-flare',
    'dall-e-3': 'shutdown 2026-05-12 — replacement gpt-image-2.5-flare',
    'gpt-image-1': 'shutdown 2026-10-23 — replacement gpt-image-2.5-sunburst or gpt-image-2.5-flare',
};

/** Every id a fallback or default can actually dispatch, with a label for failure output. */
function fallbackAndDefaultIds(): Array<{ label: string; id: string }> {
    const out: Array<{ label: string; id: string }> = [];

    // 1. Bridge manifest free-tier fallbacks
    if (googleLLMManifest.freeTierFallback) {
        out.push({ label: 'google-llm manifest freeTierFallback', id: googleLLMManifest.freeTierFallback });
    }
    if (nanoBananaManifest.freeTierFallback) {
        out.push({ label: 'nano-banana manifest freeTierFallback', id: nanoBananaManifest.freeTierFallback });
    }

    // 2. Per-provider LLM fallback map (chat route)
    for (const [provider, id] of Object.entries(PROVIDER_FALLBACKS)) {
        out.push({ label: `chat route PROVIDER_FALLBACKS.${provider}`, id });
    }

    // 3. Bridge manifest default dispatch model (models[0]) + every declared model id
    for (const m of googleLLMManifest.models) {
        out.push({ label: `google-llm manifest models[]`, id: m.id });
    }
    for (const m of nanoBananaManifest.models) {
        out.push({ label: `nano-banana manifest models[]`, id: m.id });
    }

    // 4. model-registry defaults — resolveModel() is the canonical default per capability
    for (const cap of ['composite', 'preview', 'segment', 'inpaint', 'angles', 'edit'] as const) {
        out.push({ label: `resolveModel('image', '${cap}')`, id: resolveModel('image', cap) });
    }

    // 5. Every id the registry considers valid (pickers) — a dead one here is selectable
    for (const id of getValidModels('image')) {
        out.push({ label: 'getValidModels(\'image\')', id });
    }

    // 6. Alias-map TARGETS must be live (keys are old ids, intentionally kept)
    for (const [from, to] of Object.entries(getDeprecationMap())) {
        out.push({ label: `deprecation map target (${from} → …)`, id: to });
    }

    // 7. CAPABILITY_MAP model ids — this is the source the shot model picker reads
    //    (SegmentSettings + rankModels). A dead id here is a *selectable* model that
    //    would fail at call time. This is exactly how the Veo preview ids stayed
    //    reachable after the manifests were deleted (t_22926c81), so it is guarded.
    for (const entry of CAPABILITY_MAP) {
        out.push({ label: `CAPABILITY_MAP[${entry.manifestId}] modelId`, id: entry.modelId });
    }

    // 8. Every dispatch model id a live bridge manifest declares (registry.ts PROVIDERS).
    for (const m of PROVIDERS) {
        for (const model of m.models) {
            out.push({ label: `PROVIDERS[${m.id}].models[]`, id: model.id });
        }
    }

    // 9. Bridge provider-alias TARGETS must be live (keys are retired ids, kept on purpose
    //    so old saved projects resolve). A dead target = the alias resolves to nothing.
    for (const [from, to] of Object.entries(PROVIDER_ALIASES)) {
        out.push({ label: `bridge PROVIDER_ALIASES target (${from} → …)`, id: to });
    }

    return out;
}

describe('no fallback/default names a shut-down model', () => {
    it('DEAD_MODELS is non-empty (the guard actually guards)', () => {
        expect(Object.keys(DEAD_MODELS).length).toBeGreaterThan(0);
    });

    it('no fallback or default dispatches a dead model id', () => {
        const offenders = fallbackAndDefaultIds().filter(({ id }) => id in DEAD_MODELS);
        if (offenders.length > 0) {
            const detail = offenders
                .map(({ label, id }) => `  ${label} → "${id}" (${DEAD_MODELS[id]})`)
                .join('\n');
            throw new Error(`Fallback/default names a shut-down model:\n${detail}`);
        }
        expect(offenders).toEqual([]);
    });

    it('the Google free-tier fallbacks are NOT dead (regression guard, not a fix)', () => {
        // These were named as "dead" in the task premise; the makers' pages say otherwise
        // today, and the card rule is "whatever the page says today wins" → keep them.
        expect(googleLLMManifest.freeTierFallback).toBe('gemini-2.5-flash');
        // Original Nano Banana removed by the owner 2026-11-06: no picture fallback at all —
        // the model picked is the model that runs, a billing error is shown instead.
        expect(nanoBananaManifest.freeTierFallback).toBeNull();
        expect(DEAD_MODELS).not.toHaveProperty('gemini-2.5-flash');
    });

    it('models the registry dispatches by default are live', () => {
        expect(resolveModel('image', 'composite')).toBe('gemini-3.1-flash-image');
        expect(resolveModel('image', 'edit')).toBe('gemini-3.1-flash-image');
        expect(getValidModels('image')).toContain('gemini-3.1-flash-image');
        expect(getValidModels('image')).toContain('gemini-3-pro-image');
    });

    it('the retired Veo provider ids are alias-only, not menu entries (t_22926c81)', () => {
        // No retired Veo id may be a live bridge manifest (i.e. a selectable menu entry)…
        const liveIds = new Set(PROVIDERS.map((m) => m.id));
        expect(liveIds).not.toContain('google-veo');
        expect(liveIds).not.toContain('google-veo-fast');
        expect(liveIds).not.toContain('google-veo-lite');
        // …but each must still resolve, via alias, to the one live Google video manifest,
        // so an old saved project naming them stays loadable.
        // BRIDGE-S5: exact model. 'google-veo' (Veo 3.1) resolves to the SAME model on fal;
        // Veo 3.1 Fast / Lite route to the same tier on OpenRouter (VIDEO_SAME_MODEL_DOORS).
        // None may alias to Gemini Omni Flash (a different model = hidden swap).
        expect(PROVIDER_ALIASES['google-veo']).toBe('fal-veo31');
        for (const retired of ['google-veo', 'google-veo-fast', 'google-veo-lite']) {
            expect(PROVIDER_ALIASES[retired]).not.toBe('google-omni');
        }
        expect(PROVIDER_ALIASES['google-veo-fast']).toBeUndefined();
        expect(PROVIDER_ALIASES['google-veo-lite']).toBeUndefined();
        expect(liveIds).toContain('google-omni');
    });
});
