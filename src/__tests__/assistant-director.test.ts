/* Assistant Director — executor + registry behavior tests.
   Proves: registry integrity, arg validation, the reversible run path,
   and the ask-first gate. Store-touching tools are exercised via the
   real Zustand stores (no DOM needed). */

import { describe, it, expect } from 'vitest';
import { AD_TOOLS, getADTool, describeADTools, getADMenuGroups } from '@/lib/assistant-director/ad-tools';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { parseADAction, buildADDirective } from '@/lib/assistant-director/ad-protocol';
import type { ADTool } from '@/lib/assistant-director/ad-types';

describe('AD tool registry', () => {
    it('has unique, stable keys', () => {
        const keys = AD_TOOLS.map((t) => t.key);
        expect(new Set(keys).size).toBe(keys.length);
    });

    it('every tool has a model-facing description and a classification', () => {
        for (const t of AD_TOOLS) {
            expect(t.description.length).toBeGreaterThan(20);
            expect(['reversible', 'costly']).toContain(t.classification);
        }
    });

    it('generateImage is registered as the first costly capability lever', () => {
        const gi = getADTool('generateImage');
        expect(gi).toBeDefined();
        expect(gi!.classification).toBe('costly');
        // It must take a prompt.
        expect(gi!.params.some((p) => p.id === 'prompt' && p.required)).toBe(true);
    });

    it('describeADTools produces a catalog line per tool', () => {
        const lines = describeADTools().split('\n');
        // AD-T2: the "more tools" door is not in the full list (it only opens departments inside the AD loop).
        expect(lines.length).toBe(AD_TOOLS.filter((t) => t.key !== 'listMoreTools').length);
    });

    it('the "+" menu AUTO-BUILDS from the registry (never drifts)', () => {
        const groups = getADMenuGroups();
        // Every menu entry maps back to a real registered tool with a `menu` block.
        const menuTools = groups.flatMap((g) => g.items.map((i) => i.toolKey));
        const toolsWithMenu = AD_TOOLS.filter((t) => t.menu).map((t) => t.key);
        expect(new Set(menuTools)).toEqual(new Set(toolsWithMenu));
        // Groups are non-empty and every item has a label.
        expect(groups.length).toBeGreaterThan(0);
        for (const g of groups) {
            expect(g.items.length).toBeGreaterThan(0);
            for (const it of g.items) expect(it.label.length).toBeGreaterThan(0);
        }
        // The key capabilities are discoverable.
        expect(menuTools).toContain('generateImage');
        expect(menuTools).toContain('generateVideo');
        expect(menuTools).toContain('ingestDocument');
    });
});

describe('AD executor — validation + leash', () => {
    it('rejects an unknown tool loudly', async () => {
        const out = await executeADTool({ tool: 'nope', args: {} });
        expect(out.status).toBe('error');
        if (out.status === 'error') expect(out.result.ok).toBe(false);
    });

    it('rejects a missing required parameter', async () => {
        const out = await executeADTool({ tool: 'openSection', args: {} });
        expect(out.status).toBe('error');
    });

    it('rejects an out-of-enum value', async () => {
        const out = await executeADTool({ tool: 'openSection', args: { section: 'space' } });
        expect(out.status).toBe('error');
    });

    it('runs a reversible navigation tool and returns a navigate intent', async () => {
        const out = await executeADTool({ tool: 'openSection', args: { section: 'bible' } });
        expect(out.status).toBe('done');
        if (out.status === 'done') {
            expect(out.result.ok).toBe(true);
            expect((out.result.data as { navigateTo: string }).navigateTo).toBe('/bible');
        }
    });

    it('gates a real costly tool (generateImage) behind ask-first — no spend before approval', async () => {
        const out = await executeADTool({ tool: 'generateImage', args: { prompt: 'a sailboat at sunset' } });
        // S3-25 (owner 2026-11-13): with no key the picture/sound decider refuses BEFORE any card (no Go ahead, nothing spent); with keys, the card asks.
        if (out.status === 'error') expect(out.result.message).toMatch(/Nothing was spent|needs an? .*key/);
        else expect(out.status).toBe('needs-approval');
        if (out.status === 'needs-approval') {
            expect(out.tool).toBe('generateImage');
            expect(out.args.prompt).toBe('a sailboat at sunset');
        }
    });

    it('gates generateVideo behind ask-first too (costly capability)', async () => {
        const out = await executeADTool({ tool: 'generateVideo', args: { prompt: 'a guy jumping off a sailboat' } });
        // VIDEO-GRID: with no key the video decider refuses BEFORE any card (nothing spent); with keys, the card asks.
        if (out.status === 'error') expect(out.result.message).toMatch(/Nothing was spent|needs an? .*key/);
        else { expect(out.status).toBe('needs-approval'); if (out.status === 'needs-approval') expect(out.tool).toBe('generateVideo'); }
    });

    it('gates generateVoice and generateSfx behind ask-first (costly audio)', async () => {
        // S3-25 (owner 2026-11-13): with no key the picture/sound decider refuses BEFORE any card (no Go ahead, nothing spent); with keys, the card asks.
        for (const o of [await executeADTool({ tool: 'generateVoice', args: { text: 'Good morning America' } }),
            await executeADTool({ tool: 'generateSfx', args: { prompt: 'footsteps on gravel' } })]) {
            if (o.status === 'error') expect(o.result.message).toMatch(/Nothing was spent|needs an? .*key/);
            else expect(o.status).toBe('needs-approval');
        }
    });

    it('gates the remaining capabilities: music, lipsync, perfTransfer (all costly)', async () => {
        for (const [tool, args] of [
            ['generateMusic', { prompt: 'suspenseful orchestral score' }],
            ['lipsync', { audioRef: 'ad-gen-voice:p:1', imageRef: 'ad-gen:p:2' }],
            ['perfTransfer', { drivingVideoRef: 'ad-gen-video:p:3' }],
        ] as const) {
            const out = await executeADTool({ tool, args });
            // VIDEO-GRID: perfTransfer with no key → the decider's loud refusal before any card (nothing spent).
            // S3-25: the sound decider (music, lip-sync) refuses the same way with no key — no card, nothing spent.
            if (out.status === 'error') expect(out.result.message).toMatch(/Nothing was spent|needs an? .*key/);
            else expect(out.status).toBe('needs-approval');
            expect(getADTool(tool)?.classification).toBe('costly');
        }
    });

    it('folds StoryChat document ingest — classifyDocument + ingestBeatsheet are registered', () => {
        expect(getADTool('classifyDocument')).toBeDefined();
        expect(getADTool('ingestBeatsheet')).toBeDefined();
        // Concept levers too (StoryDevelopment fold).
        expect(getADTool('listConcepts')).toBeDefined();
        expect(getADTool('selectConcept')).toBeDefined();
        // generateConcepts spends the LLM budget → must be costly + gated.
        const gc = getADTool('generateConcepts');
        expect(gc?.classification).toBe('costly');
    });

    it('ingestDocument (full import → pipeline) is registered as a costly, gated lever', async () => {
        const tool = getADTool('ingestDocument');
        expect(tool).toBeDefined();
        expect(tool?.classification).toBe('costly');
        // Costly → the executor must gate it before running (no import without approval).
        const out = await executeADTool({ tool: 'ingestDocument', args: { text: 'A long treatment about a lemonade stand on a beach at sunrise...' } });
        expect(out.status).toBe('needs-approval');
    });

    it('ingestVisualBible is ask-first (writes the Story Bible) but free — a plain question, no pay card (H-RUN-65)', async () => {
        const tool = getADTool('ingestVisualBible');
        expect(tool).toBeDefined();
        expect(tool?.classification).toBe('costly');
        const { NO_SPEND_ASK_FIRST } = await import('@/lib/assistant-director/ad-budget');
        expect(NO_SPEND_ASK_FIRST.has('ingestVisualBible')).toBe(true);
        const out = await executeADTool({ tool: 'ingestVisualBible', args: { text: 'MIAMI: warm neon palette, humid haze. THE WOMAN: cream linen suit.' } });
        expect(out.status).toBe('needs-approval');
    });

    it('classifyDocument reads a beat sheet as a beatsheet (deterministic, no spend)', async () => {
        const beatSheet = 'BEAT 1 — Opening\nA man runs on a beach.\n\nBEAT 2 — Turn\nHe stops cold.';
        const out = await executeADTool({ tool: 'classifyDocument', args: { text: beatSheet } });
        expect(out.status).toBe('done');
        if (out.status === 'done') {
            expect((out.result.data as { shape: { shape: string } }).shape.shape).toBe('beatsheet');
        }
    });

    it('setFilmLook clears the film look without a preset id', async () => {
        const out = await executeADTool({ tool: 'setFilmLook', args: {} });
        expect(out.status).toBe('done');
    });

    it('addScene requires a heading', async () => {
        const out = await executeADTool({ tool: 'addScene', args: { heading: '' } });
        expect(out.status).toBe('error');
    });

    it('getADTool resolves a known key and rejects unknown', () => {
        expect(getADTool('openSection')?.key).toBe('openSection');
        expect(getADTool('does-not-exist')).toBeUndefined();
    });
});

describe('AD action protocol (provider-agnostic tool-call parsing)', () => {
    it('parses a valid ad-action block and strips it from display text', () => {
        const text = 'Taking you to the bible.\n```ad-action\n{ "tool": "openSection", "args": { "section": "bible" } }\n```';
        const parsed = parseADAction(text);
        expect(parsed).not.toBeNull();
        expect(parsed?.call.tool).toBe('openSection');
        expect(parsed?.call.args.section).toBe('bible');
        expect(parsed?.cleanText).toBe('Taking you to the bible.');
    });

    it('returns null for plain conversation (no block)', () => {
        expect(parseADAction('Just a thought about the second act.')).toBeNull();
    });

    it('returns null for a malformed JSON block (does not act on garbage)', () => {
        expect(parseADAction('```ad-action\n{ tool: openSection }\n```')).toBeNull();
    });

    it('end-to-end: parsed block executes through the executor', async () => {
        const text = '```ad-action\n{ "tool": "openSection", "args": { "section": "storyboard" } }\n```';
        const parsed = parseADAction(text);
        expect(parsed).not.toBeNull();
        const out = await executeADTool(parsed!.call);
        expect(out.status).toBe('done');
        if (out.status === 'done') {
            expect((out.result.data as { navigateTo: string }).navigateTo).toBe('/storyboard');
        }
    });

    it('directive lists every tool key so the model knows the catalog', () => {
        const directive = buildADDirective();
        for (const t of AD_TOOLS) expect(directive).toContain(t.key);
    });
});
