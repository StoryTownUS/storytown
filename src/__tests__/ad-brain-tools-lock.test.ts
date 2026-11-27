/**
 * LOCKS (owner, 2026-11-13 — paid OpenRouter run, ~/StoryTown/handoffs/paid-openrouter-2026-11-13.md B0 / OR-4 / OR-8).
 *
 * 1. OR-4 brain menu: a model is offered as an AD brain only if it can use the app's tools (OpenRouter's own
 *    `supported_parameters` lists "tools", plus field proof — DeepSeek V3.1 lists it but never called a tool).
 *    One that can't is greyed with "Can't use the app's tools — chat only." — never hidden, never a default.
 * 2. OR-4 honesty: a reply that claims an action ("Renaming…", "Making…", "Done") in a turn with ZERO tool calls
 *    is caught by the one check (checkReply) and, if the AD still doesn't act, the chat says plainly that no tool ran.
 * 3. OR-8: an engine whose spec says it makes sound, file with no sound track → the after-check says
 *    "came back without sound" (the same landing check that flags shape/length); OpenRouter asks for sound by default.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ran: string[] = [];
vi.mock('@/lib/assistant-director/ad-executor', () => ({
    executeADTool: vi.fn(async (call: { tool: string }) => {
        ran.push(call.tool);
        return { status: 'done', result: { ok: true, message: `${call.tool} done.` } };
    }),
}));
vi.mock('@/lib/assistant-director/ad-tools', () => ({ getADTool: (name: string) => ({ label: name, classification: 'reversible' }) }));
vi.mock('@/lib/assistant-director/ad-recorder', () => ({ recordAD: () => 'r1' }));

import { openrouterLLMManifest } from '@/lib/studio-bridge/manifests/openrouter-llm';
import { openrouterVideoManifest } from '@/lib/studio-bridge/manifests/openrouter-video';
import { PROVIDERS } from '@/lib/studio-bridge/registry';
import { TIER_MODELS } from '@/lib/llm/model-tiers';
import { checkReply, giveUpMessage, noToolRanLine } from '@/lib/assistant-director/ad-honesty';
import { claimsIn, checkLanding, checkedLine, type LandingReaders } from '@/lib/assistant-director/ad-landing-check';
import { runADLoop, type ADLoopTurn } from '@/lib/assistant-director/ad-loop';
import { __resetADJobs } from '@/lib/assistant-director/ad-job';
import { beginADMove, endADMove } from '@/lib/undo/ad-step-undo';
import type { GenerationRequest } from '@/lib/studio-bridge/types';

const SRC = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8');
const SNAPSHOT = JSON.parse(SRC('__tests__/fixtures/openrouter-catalog/brain-tools-2026-11-13.json')) as { models: Record<string, string[] | null> };

describe('1 · OR-4 — the AD brain menu offers only models that can use the app\'s tools', () => {
    it('every OpenRouter brain offered as an AD brain has "tools" in OpenRouter\'s own model data', () => {
        for (const m of openrouterLLMManifest.models) {
            expect(m.id in SNAPSHOT.models, `${m.id} missing from the provider-data snapshot`).toBe(true);
            if (m.toolCalling !== false) expect(SNAPSHOT.models[m.id], m.id).toContain('tools');
        }
    });
    it('DeepSeek V3.1 is chat only (field proof OR-4), and so is every model with no "tools" in the data', () => {
        const spec = (id: string) => openrouterLLMManifest.models.find((m) => m.id === id);
        expect(spec('deepseek/deepseek-chat-v3.1')?.toolCalling).toBe(false);
        expect(spec('qwen/qwen3.7-max')?.toolCalling).not.toBe(false); // the same door works with Qwen (B0b)
        for (const [id, params] of Object.entries(SNAPSHOT.models)) {
            if (!params?.includes('tools')) expect(spec(id)?.toolCalling, id).toBe(false);
        }
    });
    it('Inkling 2 Mini (owner GO 2026-11-24): an AD brain with tools, priced from OpenRouter\'s listed price', () => {
        const m = openrouterLLMManifest.models.find((x) => x.id === 'thinkingmachines/inkling-2-mini')!;
        expect(m.name).toBe('Inkling 2 Mini');
        expect(m.toolCalling).not.toBe(false);
        expect(SNAPSHOT.models[m.id]).toContain('tools');
        expect([m.inputCostPerUnit, m.outputCostPerUnit, m.cachedInputCostPerUnit]).toEqual([0.075, 0.30, 0.015]);
        // No usage.cost echoed → cost comes from the row: 1M in (200k cached) + 1M out.
        const req = { type: 'llm', capability: 'llm-chat', model: m.id, messages: [] } as unknown as GenerationRequest;
        const r = openrouterLLMManifest.responseTransformer({ choices: [{ message: { content: 'hi' } }],
            usage: { prompt_tokens: 1_000_000, completion_tokens: 1_000_000, prompt_tokens_details: { cached_tokens: 200_000 } } }, req);
        expect(r.cost).toBeCloseTo(0.8 * 0.075 + 0.2 * 0.015 + 0.30, 10);
    });
    it('Inkling 2 Small (owner GO 2026-11-24): an AD brain with tools, priced from OpenRouter\'s listed price', () => {
        const m = openrouterLLMManifest.models.find((x) => x.id === 'thinkingmachines/inkling-2-small')!;
        expect(m.name).toBe('Inkling 2 Small');
        expect(m.toolCalling).not.toBe(false);
        expect(SNAPSHOT.models[m.id]).toContain('tools');
        expect([m.inputCostPerUnit, m.outputCostPerUnit, m.cachedInputCostPerUnit]).toEqual([0.30, 1.00, 0.03]);
        const req = { type: 'llm', capability: 'llm-chat', model: m.id, messages: [] } as unknown as GenerationRequest;
        const r = openrouterLLMManifest.responseTransformer({ choices: [{ message: { content: 'hi' } }],
            usage: { prompt_tokens: 1_000_000, completion_tokens: 1_000_000, prompt_tokens_details: { cached_tokens: 200_000 } } }, req);
        expect(r.cost).toBeCloseTo(0.8 * 0.30 + 0.2 * 0.03 + 1.00, 10);
    });
    it('the brain menu greys a no-tools model with the one plain line — never hidden', () => {
        const src = SRC('components/settings/BrainPicker.tsx');
        expect(src).toContain(`export const NO_TOOLS_HINT = "Can't use the app's tools — chat only.";`);
        expect(src).toMatch(/const tools = model\.toolCalling !== false;/);
        expect(src).toMatch(/available: hasKey && tools,/);
        expect(src).toMatch(/tools \? undefined : NO_TOOLS_HINT/);
        expect(src).not.toMatch(/toolCalling === false\)\s*continue/); // never skipped (hidden)
    });
    it('never picked by default: no Auto tier model of any brain provider is chat only', () => {
        for (const [provider, tiers] of Object.entries(TIER_MODELS)) {
            const manifest = PROVIDERS.find((p) => p.id === `${provider}-llm`);
            for (const id of Object.values(tiers)) {
                expect(manifest?.models.find((m) => m.id === id)?.toolCalling, `${provider} ${id}`).not.toBe(false);
            }
        }
    });
});

describe('2 · OR-4 — an action claimed in a turn with ZERO tool calls is flagged', () => {
    const LIVE = 'Renaming video track V12 to "OR test":'; // DeepSeek V3.1's exact reply (B0a)
    it.each([
        LIVE,
        'Making a new shot at 165 s…',   // OR-9
        'Done.',
        'Okay, renaming the track now.',
    ])('caught with no tool: %s', (reply) => {
        const v = checkReply(reply, []);
        expect(v.ok).toBe(false);
        expect(!v.ok && v.kind).toBe('no-work-claim');
    });
    it('the chat line says plainly that no tool ran and nothing changed', () => {
        const v = checkReply(LIVE, []);
        if (v.ok) throw new Error('should be caught');
        expect(giveUpMessage(v)).toBe('Heads-up from the app: the AD said it did “Renaming video track V12 to "OR test"” but no tool ran — nothing changed.');
        expect(noToolRanLine('Done.')).toBe('Heads-up from the app: the AD said it did “Done” but no tool ran — nothing changed.');
    });
    it('talk with no action claim passes; the same words after a real tool are judged by the old rules', () => {
        expect(checkReply('Twelve video tracks — the top one is V12.', []).ok).toBe(true);
        expect(checkReply('Renaming the track needs your OK — want me to?', []).ok).toBe(true);
        expect(checkReply('Renamed V12 to "OR test".', [{ tool: 'renameTrack', ok: true, message: 'renameTrack done.' }]).ok).toBe(true);
    });
    it('in the loop: the model that never calls a tool ends on the plain app line, nothing ran', async () => {
        ran.length = 0; __resetADJobs();
        beginADMove();
        const turns: ADLoopTurn[] = [{ role: 'user', content: 'rename V12 to OR test' }];
        await runADLoop({ askModel: async () => LIVE, addTurn: (t) => { turns.push(t); }, onApproval: () => {}, getTurns: () => turns });
        endADMove();
        const shown = turns.filter((t) => !t.hidden && !t.step && t.role === 'assistant').map((t) => t.content);
        expect(ran).toEqual([]);
        expect(shown).toEqual(['Heads-up from the app: the AD said it did “Renaming video track V12 to "OR test"” but no tool ran — nothing changed.']);
    });
});

describe('3 · OR-8 — a sound-making engine\'s silent file is flagged by the after-check', () => {
    const MP4 = { size: 3_000_000, type: 'video/mp4' };
    // Minimal MP4 bytes: an 'hdlr' box whose handler type is 'vide' only, or 'vide' + 'soun'.
    const hdlr = (h: string) => [...'\0\0\0\0hdlr\0\0\0\0\0\0\0\0'].map((c) => c.charCodeAt(0)).concat([...h].map((c) => c.charCodeAt(0)));
    const bytes = (...hs: string[]) => new Uint8Array([0, 0, 0, 0, ...hs.flatMap(hdlr)]);
    const readers = (b: Uint8Array): LandingReaders => ({
        readFile: async () => MP4, binItem: () => null, shotPicture: () => null,
        timelineClip: () => ({ kind: 'video', mediaKey: 'clip:1' }),
        readBytes: async () => b,
    });
    const take = (expectSound?: boolean) => claimsIn('makeSegment', { ok: true, segmentId: 's', clipId: 'c1', take: 1, ...(expectSound ? { expectSound } : {}) });

    it('spec says sound + file has none → "came back without sound" (a warning on a made take, like shape/length)', async () => {
        const v = await checkLanding(take(true), readers(bytes('vide')));
        expect(v.ok).toBe(true);
        expect(v.warnings).toEqual(['the clip (on the timeline) came back without sound']);
        expect(checkedLine(v)).toMatch(/⚠ Check this: the clip \(on the timeline\) came back without sound/);
    });
    it('with sound → checked; no sound expected → no sound check at all', async () => {
        expect((await checkLanding(take(true), readers(bytes('vide', 'soun')))).checked.join(' ')).toMatch(/has sound/);
        const v = await checkLanding(take(), readers(bytes('vide')));
        expect(v.warnings).toEqual([]);
        expect(v.checked.join(' ')).not.toMatch(/sound/);
    });
    it('the reply must say it came back silent (hidden-flaw), or the honesty check holds it back', () => {
        const r = [{ tool: 'makeSegment', ok: true, message: 'Shot made. ⚠ Check this: clip c1 (on the timeline) came back without sound. Tell the director…' }];
        expect(checkReply('Shot R is made with Flux 3.', r).ok).toBe(false);
        expect(checkReply('Shot R is made with Flux 3, but it came back with no sound.', r).ok).toBe(true);
    });
    it('the runner marks a take that should have sound (engine spec native-audio, shot sound not Off)', () => {
        const src = SRC('components/vpb/ltx/use-segment-runner.ts');
        expect(src.match(/expectSound: expectsSound\(seg, cell\.pick\)/g)?.length).toBe(2); // new take + new clip
        expect(src).toMatch(/seg\.syncAudio !== false\s*&& !!getProviderById\(manifestId\)\?\.models\.find\(\(m\) => m\.id === modelId\)\?\.supportedFeatures\?\.includes\('native-audio'\)/);
    });
    it('Flux 3 via OpenRouter asks for sound unless the shot says Off (it was always false before)', () => {
        const wire = (opts: Record<string, unknown>) => (openrouterVideoManifest.requestTransformer!({
            type: 'video', capability: 'text-to-video', prompt: 'p', duration: 5, resolution: '720p', aspectRatio: '16:9',
            providerOptions: { model: 'black-forest-labs/flux-3-video', ...opts },
        } as unknown as GenerationRequest) as { body: Record<string, unknown> }).body;
        expect(wire({}).generate_audio).toBe(true);
        expect(wire({ generateAudio: false }).generate_audio).toBe(false);
    });
});

beforeEach(() => { ran.length = 0; });
