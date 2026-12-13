/**
 * AD-CHANGE-IT lock (owner 2026-12-09: "the AD might not know how to use these tools as we have not updated the skills").
 * LOCKS.md row "The AD knows the Change it cards". Fails when:
 *   1. any Change it card, any model on a card, or any card-setting key is missing from the change-it pages (they are
 *      generated from the manifests, so this catches a generator that drops something); the SKILL.md sources = the code;
 *   2. a paid make of a Change it card does NOT raise the standard Go-ahead card (failure a, 2026-12-08: the AD asked
 *      "go ahead?" in prose) — and no card-adding reply tells the AD to "ask the director" in words;
 *   3. "run it" right after the AD made a card does NOT resolve to that card id (failure b, 2026-12-08: "Which card? The
 *      director didn't say which card and none is open on screen").
 */
import { describe, it, expect, vi } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { TOOLS, TOOL_BY_KEY } from '@/components/vpb/tool-manifest';
import { changeEngineRows, engineSettings } from '@/components/vpb/change-card-facts';
import { openSkillText, getADSkill } from '@/lib/assistant-director/ad-skills';
import { skillsToAttach } from '@/lib/assistant-director/ad-skill-attach';
import type { TruthContext } from '@/lib/studio-bridge/cell-truth';

const ALL: TruthContext = { keyBag: new Set(['falKey', 'runwayKey', 'lumaKey', 'klingAccessKey', 'klingSecretKey', 'akoolKey', 'higgsfieldKey', 'openrouterKey', 'replicateKey', 'googleKey']), gpuReachable: true, today: '2026-12-10' }; // LTX-LATEST: on 2026-12-10 fal's LTX-2 19B is closed (off every card)
const CHANGE = TOOLS.filter(t => t.inputMedia === 'video' && t.gridJob === 'video-to-video' && t.runState === 'byok');
const text = (n: string) => { const r = openSkillText(n); if (!r.ok) throw new Error(r.message); return r.text; };
const src = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

describe('1 · the change-it pages name every card, every model, every setting key', () => {
    const page = text('change-it'), models = text('change-it-models');
    it('the seven Change it cards are on the page', () => {
        expect(CHANGE.length).toBe(7);
        for (const t of CHANGE) expect(page, t.key).toContain(`**${t.label}**`);
    });
    it('the owner\'s intent table: each wish → its card', () => {
        for (const [wish, card] of [['new world or a new person', 'Reimagine'], ['Swap the actor', 'Replace Character'], ['new look or style', 'Restyle'],
            ['different light', 'Relight'], ['Day to Night', 'Relight'], ['A new background', 'Replace Background'], ['Take something out', 'Edit Video'], ['water', 'VFX']]) {
            expect(page.split('\n').some(l => l.includes(wish) && l.includes(card)), `${wish} → ${card}`).toBe(true);
        }
    });
    it('every model each card lists (with every key) is on the cards page and the models page', () => {
        for (const t of CHANGE) for (const r of changeEngineRows(TOOL_BY_KEY[t.key]!, ALL, '')) {
            expect(page, `${t.key}: ${r.label}`).toContain(r.label.replace(/ — .*$/, '').replace(/ \(your GPU\)$/, ''));
            if (!r.id.startsWith('comfyui|')) expect(models, `${t.key}: ${r.id}`).toContain(`(${r.id})`);
        }
    });
    it('every setting key of every model is on the models page (by the maker\'s key)', () => {
        const ids = [...new Set(CHANGE.flatMap(t => changeEngineRows(TOOL_BY_KEY[t.key]!, ALL, '').map(r => r.id)))];
        const missing = ids.flatMap(id => engineSettings(id).map(f => f.key).filter(k => !models.includes(k)).map(k => `${id}: ${k}`));
        expect(missing).toEqual([]);
    });
    it('guide frames, the flow and the traps are said', () => {
        for (const w of ['Ray3.2: pinned frames, up to 64', 'LTX 2.5 Shot Edit: pins anywhere, up to 10', 'LTX-2 19B was retired by fal', 'Paint over it', 'Pick from the Bin', 'blocks Make it',
            'First frame look', 'No "auto" engine', 'No prices in words', 'Never switch which take', 'without the new take id', 'NEW TAKE', '`setToolCard`', '`makeToolCard`', 'Go-ahead card']) expect(page, w).toContain(w);
    });
    it('the pages ride on the director\'s change words', () => {
        for (const w of ['restyle this clip', 'relight it day for night', 'replace the background', 'add guide frames']) {
            expect(skillsToAttach('muybridge', w, []), w).toEqual(expect.arrayContaining(['change-it', 'change-it-models']));
        }
    });
    it('gpu-change points to the Change it cards (the recipes are models inside them)', () => {
        expect(getADSkill('gpu-change')!.body).toMatch(/models inside the Change it cards/);
    });
    for (const name of ['change-it', 'change-it-models', 'gpu-change']) {
        const md = join(homedir(), `StoryTown/internal/ad-skills/${name}/SKILL.md`);
        it.skipIf(!existsSync(md))(`${name}: the TS body === the SKILL.md body (verbatim), description === frontmatter`, () => {
            const [, fm, ...rest] = readFileSync(md, 'utf8').split('---\n');
            const s = getADSkill(name)!;
            expect(s.body).toBe(rest.join('---\n').replace(/^\n+/, '').replace(/\n+$/, ''));
            expect(fm).toContain(`description: ${s.description}`);
        });
    }
});

describe('2 · a paid make raises the Go-ahead card (never a prose "go ahead?")', () => {
    it('makeToolCard on a Change it card from the AD = needs-approval; the card\'s Make it is NOT pressed', async () => {
        vi.resetModules();
        vi.doMock('@/lib/assistant-director/ad-target-check', async (o) => ({ ...(await o<object>()),
            lookUpTargets: (_k: string, args: Record<string, unknown>) => ({ args, from: {}, records: [], names: [], named: [] }) }));
        const handle = await import('@/components/vpb/ltx/muybridge-handle');
        const node = { id: 'mod-1', type: 'modifierNode', data: { toolKey: 'restyle', clipDuration: 5, toolParams: { preferredProvider: 'fal-kling-o3-edit|kling-o3-edit-pro', prompt: 'watercolor' } } };
        handle.registerToolCardRunDeps({ getNodes: () => [node], getEdges: () => [], updateCardData: () => {}, clipKeyOfNode: () => undefined } as never);
        const run = vi.fn(async () => ({ ok: true }));
        handle.registerPictureToolDoor({ addToolCard: () => ({ ok: false, error: 'x' }), run, setParams: () => {}, read: () => node });
        const { executeADTool } = await import('@/lib/assistant-director/ad-executor');
        const out = await executeADTool({ tool: 'makeToolCard', args: { cardId: 'mod-1' } }, { fromModel: true });
        expect(out.status, JSON.stringify(out).slice(0, 400)).toBe('needs-approval');
        if (out.status === 'needs-approval') expect(out.prompt).toMatch(/Restyle card/);
        expect(run).not.toHaveBeenCalled();
        // a blocked card never gets a Go-ahead card (nothing to approve)
        node.data.toolParams = { preferredProvider: 'fal-minimax-h3-max-relight|minimax-h3-max', prompt: 'night' } as never;
        node.data.toolKey = 'relight';
        const blocked = await executeADTool({ tool: 'makeToolCard', args: { cardId: 'mod-1' } }, { fromModel: true });
        expect(blocked.status).toBe('error');
        handle.registerToolCardRunDeps(null); handle.registerPictureToolDoor(null);
        vi.doUnmock('@/lib/assistant-director/ad-target-check');
    }, 60_000); // a fresh executor import after resetModules — slow under the full suite
    it('no card-adding reply tells the AD to ask in words; each names makeToolCard + the Go-ahead card', () => {
        const tools = src('src/lib/assistant-director/ad-muybridge-tools.ts');
        expect(tools).not.toMatch(/Ask the director before running it/);
        expect(tools).toMatch(/export const runItLine = [^\n]*makeToolCard[^\n]*Go-ahead card[^\n]*Never ask "go ahead\?" in words/);
        expect(src('src/lib/assistant-director/ad-change-card.ts')).toMatch(/call makeToolCard \(cardId \$\{cardId\}\): the app shows the Go-ahead card/);
    });
});

describe('3 · "run it" after the AD made a card targets that card id', () => {
    it('the step keeps the made card id (from the RESULT), and the target check grounds it as the AD\'s own', async () => {
        const { madeCardOf } = await import('@/lib/assistant-director/ad-loop');
        expect(madeCardOf('addToolCard', { ok: true, message: '', data: { cardId: 'mod-7' } })).toBe('mod-7');
        expect(madeCardOf('setToolCard', { ok: true, message: '', data: { cardId: 'mod-7' } })).toBeUndefined();
        expect(madeCardOf('addToolCard', { ok: false, message: 'no', data: { cardId: 'mod-7' } })).toBeUndefined();

        const { groundTarget } = await import('@/lib/assistant-director/ad-lookup');
        const canvas = ['Shot 1A\'s Upscale (Topaz, v1)', 'Shot 1A\'s Upscale (Topaz, v2)', 'Shot 1A\'s Restyle'].map((name, i) => ({ id: `mod-${i}`, name, kind: 'tool:upscale' }));
        const w = { project: null, segments: [], timeline: null, canvas } as never;
        const talk = { latest: 'run it', recent: 'add a card to shot 1A', recentAD: 'Added a card on the Canvas.', onScreen: [] };
        const target = { id: 'mod-2', plainName: 'Shot 1A\'s Restyle' };
        expect(groundTarget('canvas-card', target, w, { ...talk, madeHere: ['mod-2'] })).toEqual({ grounded: 'made-here' });
        // without the memory: the live failure (the app stops the AD with "Which card?")
        const before = groundTarget('canvas-card', { id: 'mod-0', plainName: 'Shot 1A\'s Upscale (Topaz, v1)' }, w, { ...talk, latest: 'run the card' });
        expect(before?.stop).toMatch(/Which card\?/);
        expect(groundTarget('canvas-card', { id: 'mod-0', plainName: 'x' }, w, { ...talk, latest: 'run the card', madeHere: ['mod-0'] })).toEqual({ grounded: 'made-here' });
        // ad-card-target-3 (owner 2026-12-10): the AD's own card is grounded whatever else the words name — live, the ask named
        // "Edit Video" (a card already there) and the AD's own Reimagine card was asked about forever.
        expect(groundTarget('canvas-card', { id: 'mod-0', plainName: 'x' }, w, { ...talk, latest: 'run the Restyle card', madeHere: ['mod-0'] })?.grounded).toBe('made-here');
    });
    it('directorTalk reads the made ids from the chat steps', () => {
        expect(src('src/lib/assistant-director/ad-target-check.ts')).toMatch(/madeHere: jobTurns\(\)\.flatMap\(\(t\) => \[\.\.\.\(t\.madeCards \?\? \[\]\), \.\.\.\(t\.picked \?\? \[\]\)\]\)/);
        expect(src('src/lib/assistant-director/ad-loop.ts')).toMatch(/madeCards: \[madeCardOf\(call\.tool, res\)!\]/);
    });
});
