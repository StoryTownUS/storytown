// @vitest-environment jsdom
/* ═══════════════════════════════════════════════════════════════
   LOCK · retired-models-swap (owner GO 2026-11-24): a model its maker retired / deprecated is replaced by the maker's
   documented replacement — never silently. The ONE list is src/lib/studio-bridge/retired-models.ts:
     - the old model is gone from the manifests and every menu;
     - a SAVED pick of its id (or its old words) opens on the replacement, and the card / Brain menu says the note first;
     - the wire sends the replacement even when an old id reaches a manifest (saved projects never break — identity by id).
   Same pattern as the TTS-1 → GPT-4o mini TTS swap (model-names-docs-lock.test.ts).
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const KEYS: Record<string, string> = { openaiKey: 'k-key', falKey: 'f-key', elevenlabsKey: 'e-key', googleKey: 'g'.repeat(39) };
vi.mock('@/stores/ad-budget-store', async (orig) => ({ ...(await orig<object>()), currentProjectId: () => 'p1' }));
vi.mock('@/lib/providerStore', async (orig) => ({ ...(await orig<object>()), getProviderConfig: () => ({ ...KEYS }), getUserApiKey: () => undefined }));

import { RETIRED_MODELS, retiredPick, currentBrain } from '@/lib/studio-bridge/retired-models';
import { PROVIDERS, getProviderById } from '@/lib/studio-bridge/registry';
import { GRID } from '@/lib/studio-bridge/grid';
import { MENU_MODELS } from '@/lib/menu-models';
import { soundCell, type SoundCell } from '@/lib/studio-bridge/sound-cell';
import { soundShotCostUsd } from '@/lib/studio-bridge/audio-pricing';
import { browserTruthContext } from '@/lib/studio-bridge/browser-truth';
import { pictureCell } from '@/lib/image-tools/picture-cell';
import { resolveEnginePick, getEditorProviderOptions } from '@/components/image-editor-providers';
import { useImageEngine } from '@/stores/image-engine-store';
import { pickWriter } from '@/lib/llm/llmClient';
import { TIER_MODELS } from '@/lib/llm/model-tiers';
import { GEMINI_36_FLASH_PRICE } from '@/lib/llm/gemini-36-flash-price';

const registered = new Set(PROVIDERS.flatMap((p) => (p.models ?? []).map((m) => `${p.id}|${m.id}`)));
const menu = new Set([...GRID.flatMap((g) => g.cells.map((c) => c.menuId)), ...MENU_MODELS.map((m) => `${m.manifestId}|${m.modelId}`)]);
const body = (manifestId: string, req: Record<string, unknown>) =>
    getProviderById(manifestId)!.requestTransformer(req as never) as { url: string; body: Record<string, unknown> };

describe('the ONE retired list', () => {
    it.each(RETIRED_MODELS.map((r) => [r.from[0], r] as const))('%s: gone from manifests + menus; its replacement is live; the maker is cited', (_, r) => {
        for (const f of r.from) {
            expect(registered.has(f), `${f} is still a manifest model`).toBe(false);
            expect(menu.has(f), `${f} is still in a menu`).toBe(false);
            expect(retiredPick(f)).toBe(r);
        }
        expect(registered.has(r.to) || menu.has(r.to), `${r.to} is not a live model`).toBe(true);
        expect(r.source).toMatch(/^https:\/\/\S+$/);
        expect(r.note).toMatch(/ was (deprecated|retired) by (OpenAI|Google|ElevenLabs|fal\.ai)\b.*; now using .+$/);
        expect(r.note.endsWith(`now using ${r.note.split('now using ')[1]}`)).toBe(true);
    });
    it('every old menu id resolves through a menu alias (a saved pick finds its row)', () => {
        const aliases = new Set(MENU_MODELS.flatMap((m) => m.aliases ?? []));
        for (const r of RETIRED_MODELS) for (const f of r.from) {
            if (f === 'fal-elevenlabs-sfx|sound-effects-v2' || f.includes('-llm|') || f === 'elevenlabs|eleven_turbo_v2_5' || f === 'fal-flashvsr|flashvsr') continue; // manifest ids / brains / no menu row / tool-card engine (currentEngine)
            expect(aliases.has(f), f).toBe(true);
        }
    });
});

describe('GPT-Image-2 (OpenAI: deprecated Nov 10, 2026, shutdown Feb 10, 2027) → GPT-Image-2.6 Sunburst', () => {
    beforeEach(() => useImageEngine.setState({ byCapability: {} } as never));
    const NOTE = 'GPT-Image-2 was deprecated by OpenAI on Nov 10, 2026 (shuts down Feb 10, 2027); now using GPT-Image-2.6 Sunburst';
    it('the wire: an old model id sends gpt-image-2.6-sunburst; the default is Sunburst', () => {
        expect(body('openai', { type: 'image', capability: 'text-to-image', prompt: 'p', providerOptions: { model: 'gpt-image-2' } }).body.model).toBe('gpt-image-2.6-sunburst');
        expect(body('openai', { type: 'image', capability: 'text-to-image', prompt: 'p' }).body.model).toBe('gpt-image-2.6-sunburst');
    });
    it('a SAVED editor pick opens on Sunburst (never the Nano Banana default) and the card says the note', () => {
        const opts = getEditorProviderOptions('text-to-image');
        expect(resolveEnginePick(opts, 'openai|gpt-image-2')).toMatchObject({ providerId: 'openai', modelId: 'gpt-image-2.6-sunburst' });
        useImageEngine.setState({ byCapability: { 'text-to-image': 'openai|gpt-image-2' } } as never);
        const c = pictureCell('text-to-image', undefined);
        expect('error' in c, JSON.stringify(c).slice(0, 300)).toBe(false);
        if ('error' in c) return;
        expect(c.cellId).toBe('openai|gpt-image-2.6-sunburst');
        expect(c.notes).toEqual([NOTE]);
    });
    it.each(['openai|gpt-image-2', 'GPT-Image-2'])('a named / spoken %s runs Sunburst with the note', (want) => {
        const c = pictureCell('text-to-image', want);
        expect('error' in c).toBe(false);
        if ('error' in c) return;
        expect(c.cellId).toBe('openai|gpt-image-2.6-sunburst');
        expect(c.notes).toEqual([NOTE]);
        expect(c.usd).toBe(0.211); // OpenAI's same per-1024² high estimate (same token rates as gpt-image-2)
    });
    it('a current pick carries no note', () => {
        const c = pictureCell('text-to-image', 'openai|gpt-image-2.6-flare');
        expect('error' in c ? c.error : c.notes).toBeUndefined();
    });
});

describe('Gemini 3.5 Flash (Google: deprecated, routed to 3.6 Flash) → Gemini 3.6 Flash', () => {
    it('a saved brain runs 3.6 Flash on Google and on fal, and the Brain menu gets the note', () => {
        expect(pickWriter({ googleKey: 'g' }, { brain: 'google:gemini-3.5-flash' })).toEqual({ providerId: 'google-llm', model: 'gemini-3.6-flash' });
        expect(pickWriter({ falKey: 'f' }, { brain: 'fal:google/gemini-3.5-flash' })).toEqual({ providerId: 'fal-llm', model: 'google/gemini-3.6-flash' });
        expect(currentBrain('google:gemini-3.5-flash')).toEqual({
            brain: 'google:gemini-3.6-flash',
            note: 'Gemini 3.5 Flash was deprecated by Google (it already runs as Gemini 3.6 Flash); now using Gemini 3.6 Flash',
        });
        expect(currentBrain('google:gemini-3.6-flash')).toEqual({ brain: 'google:gemini-3.6-flash' });
    });
    it('the wire sends 3.6 Flash for an old id; the standard tier is 3.6 Flash; the price is Google\'s', () => {
        expect(body('google-llm', { type: 'llm', capability: 'llm-chat', model: 'gemini-3.5-flash', messages: [{ role: 'user', content: 'hi' }] }).url).toContain('/models/gemini-3.6-flash:generateContent');
        expect(body('fal-llm', { type: 'llm', capability: 'llm-chat', model: 'google/gemini-3.5-flash', messages: [{ role: 'user', content: 'hi' }] }).body.model).toBe('google/gemini-3.6-flash');
        expect(TIER_MODELS.google.standard).toBe('gemini-3.6-flash');
        const m = getProviderById('google-llm')!.models.find((x) => x.id === 'gemini-3.6-flash')!;
        expect([m.inputCostPerUnit, m.outputCostPerUnit]).toEqual(Date.now() >= Date.UTC(2027, 0, 1) ? [1.5, 7.5] : [0.75, 3.75]);
        expect(GEMINI_36_FLASH_PRICE).toEqual({ input: m.inputCostPerUnit, output: m.outputCostPerUnit });
    });
});

describe('ElevenLabs sound (deprecated by ElevenLabs) → Flash v2.5 / SFX v3', () => {
    const ctx = () => ({ ...browserTruthContext(), keyBag: new Set(['elevenlabsKey', 'falKey']) });
    it.each([
        ['voice', 'elevenlabs|eleven_turbo_v2_5', 'elevenlabs|eleven_flash_v2_5', /^Eleven Turbo v2\.5 was deprecated by ElevenLabs \(no removal date\); now using Eleven Flash v2\.5$/],
        ['voice', 'Eleven Turbo v2.5', 'elevenlabs|eleven_flash_v2_5', /now using Eleven Flash v2\.5$/],
        ['sfx', 'elevenlabs|eleven_text_to_sound_v2', 'elevenlabs|eleven_text_to_sound_v3', /^ElevenLabs Sound Effects v2 was deprecated by ElevenLabs \(removed Mar 1, 2027\); now using SFX v3$/],
        ['sfx', 'fal-elevenlabs-sfx|fal-ai/elevenlabs/sound-effects/v2', 'fal-elevenlabs-sfx|fal-ai/elevenlabs/sound-effects/v3', /\(fal removes it Feb 1, 2027\); now using SFX v3$/],
        ['sfx', 'ElevenLabs Sound Effects v2', 'fal-elevenlabs-sfx|fal-ai/elevenlabs/sound-effects/v3', /now using SFX v3$/],
    ] as const)('%s: a saved %s runs %s and the card says so first', (job, pick, cell, note) => {
        const c = soundCell(job, pick, job === 'voice' ? { characters: 200 } : { seconds: 5 }, ctx()) as SoundCell;
        expect('error' in c, JSON.stringify(c).slice(0, 300)).toBe(false);
        expect(c.cellId).toBe(cell);
        expect(c.notes[0]).toMatch(note);
        expect(c.quote).toContain(c.notes[0]);
        expect(c.usd).toBe(job === 'voice' ? 0.008 : 0.01); // Flash $0.04/1k chars · SFX v3 $0.002/s
    });
    it('the wire: Turbo id sends Flash; sound effects always send model_id eleven_text_to_sound_v3; fal calls /v3', () => {
        expect(body('elevenlabs', { type: 'audio', capability: 'text-to-speech', prompt: 'hi', text: 'hi', providerOptions: { model: 'eleven_turbo_v2_5' } }).body.model_id).toBe('eleven_flash_v2_5');
        expect(body('elevenlabs', { type: 'audio', capability: 'sound-effects', prompt: 'rain', duration: 4 }).body).toMatchObject({ model_id: 'eleven_text_to_sound_v3' });
        expect(getProviderById('fal-elevenlabs-sfx')!.models.map((m) => m.technicalName)).toEqual(['fal-ai/elevenlabs/sound-effects/v3']);
    });
    it('a saved v2 / Turbo shot is priced as the model that runs (never null, never the old rate)', () => {
        expect(soundShotCostUsd({ modelPick: 'fal-elevenlabs-sfx|fal-ai/elevenlabs/sound-effects/v2', seconds: 5 })).toBeCloseTo(0.01, 6);
        expect(soundShotCostUsd({ modelPick: 'elevenlabs|eleven_turbo_v2_5', characters: 1000 })).toBeCloseTo(0.04, 6);
    });
});

describe('Veo 3.1 on fal — NOT swapped (fal still sells it, 2026-11-24)', () => {
    it('carries no passed closing date, so it is not "closed" in the app', () => {
        const m = getProviderById('fal-veo31')!;
        expect(m.retiringAt).toBeUndefined();
        expect(m.retiringNote).toBeUndefined();
    });
});
