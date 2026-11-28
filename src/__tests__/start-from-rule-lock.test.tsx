// @vitest-environment jsdom
/* LOCK — start-from-rule (owner 2026-11-27): "First frame = you have a picture — made on the storyboard, or the user
   brought it from a different place. Ingredients = you have the pieces separately — location, characters — mostly from
   the Story Bible. When you have both, the user selects."
     1. the pure rule (shot-video-plan pickStartFrom): its 5 rows
     2. makeSegment's gate (the AD and the connector, which has no chat words): picture only → First frame, no ask;
        pieces only → Ingredients; both → "Ask the director" (= the connector's choice card); neither → a plain stop;
        a director-set Start from is never switched; an engine that can't do the answer is said, never swapped
     3. the skill text says the rule (TS + the connector doc) */
import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('@/lib/studio-bridge/key-access', async (orig) => ({ ...(await orig<object>()), runGate: () => ({ allowed: true, truth: null, reason: '' }) }));
vi.mock('@/lib/capability-keys', async (orig) => ({ ...(await orig<object>()), userKeySet: () => new Set(['fal']) }));
vi.mock('@/lib/studio-bridge/browser-truth', () => {
    const ctx = () => ({ keyBag: new Set(['falKey']), gpuReachable: false, today: '2026-11-27' });
    return { browserTruthContext: ctx, browserTruthContextNow: async () => ctx() };
});
vi.mock('@/lib/assistant-director/ad-recorder', async (orig) => ({ ...(await orig<object>()), recordAD: () => 'r1' }));

import { createProject, createScene, createShotRow, type BibleEntity, type TechLine } from '@/lib/schema';
import { pickStartFrom, startFromRuleLine } from '@/lib/shot-video-plan';
import { makeSegment, ASK_START } from '@/lib/assistant-director/ad-muybridge-tools';
import { useSegments } from '@/stores/segment-store';
import { useProjectStore } from '@/stores/project-store';
import { useADConversationStore } from '@/stores/ad-conversation-store';
import { executeADTool } from '@/lib/assistant-director/ad-executor';

const ent = (id: string, name: string, type: BibleEntity['type'], pic: boolean) =>
    ({ id, type, name, description: '', shotIds: [], source: 'user', createdAt: 0, updatedAt: 0, ...(pic ? { media: { imageRef: `bible-img:${id}` } } : {}) } as BibleEntity);

/** VIDEO-J2's Klotho 1B (its board code is 1A here — the only row): CONDUCTOR present, the ORCHESTRA, the Hall. `picture` = 1B's storyboard picture; `pieces` = the
 *  Bible entries have pictures. */
function project(o: { picture: boolean; pieces: boolean }) {
    const p = createProject('Klotho'); p.id = 'proj-sfr';
    const sc = createScene('INT. CONCERT HALL - NIGHT', 0); sc.id = 'sc1';
    sc.techLines = [{ id: 'tl-1', kind: 'action', text: 'The CONDUCTOR raises the wand before the ORCHESTRA.', sourceLineIds: [], presence: { cond: 'present' } } as TechLine];
    p.scenes = [sc];
    p.bibleEntities = [ent('cond', 'CONDUCTOR', 'character', o.pieces), ent('orch', 'ORCHESTRA', 'object', o.pieces), ent('hall', 'Hall', 'location', o.pieces)];
    p.shotRows = [createShotRow('sc1', 0, 'x', { id: 'sr-1b', techLineIds: ['tl-1'], techLineId: 'tl-1', locationId: 'hall',
        ...(o.picture ? { media: { imageRef: 'shot-img:1b' } } : {}) } as never)];
    return p;
}
const SEG = { id: 'seg-1b', timelineId: 'tl-1', trackId: 'V1', start: 0, duration: 5, job: 'image-to-video', source: { kind: 'words' }, prompt: 'The conductor raises the wand.',
    modelPick: 'fal-kling-v4|kling-v4', shotRowId: 'sr-1b', status: 'draft', createdAt: 0, updatedAt: 0 };
function seed(o: { picture: boolean; pieces: boolean }, seg: Record<string, unknown> = {}) {
    useProjectStore.setState({ project: project(o) } as never);
    useSegments.setState({ projectId: 'proj-sfr', segments: [{ ...SEG, ...seg } as never] });
}
// the connector has no chat words: no director turn says First frame or Ingredients
beforeEach(() => useADConversationStore.setState({ turns: [{ role: 'user', content: "Make shot 1B's video." }] as never, jobProjectId: null } as never));

describe('start-from-rule · 1. the pure rule', () => {
    const has = (picture: boolean, n: number) => ({ picture, pieces: ['CONDUCTOR', 'the Hall'].slice(0, n) });
    it('picture only → First frame · pieces only → Ingredients · both → ask · neither → stop', () => {
        expect(pickStartFrom(undefined, has(true, 0))).toEqual({ tool: 'first-frame', by: 'what-it-has' });
        expect(pickStartFrom(undefined, has(false, 2))).toEqual({ tool: 'ingredients', by: 'what-it-has' });
        expect(pickStartFrom(undefined, has(true, 2))).toEqual({ ask: true });
        expect(pickStartFrom(undefined, has(false, 0))).toEqual({ none: true });
    });
    it('the director already set it → kept, whatever the shot has (only a director changes it)', () => {
        for (const h of [has(true, 0), has(false, 2), has(true, 2), has(false, 0)]) {
            expect(pickStartFrom('ingredients', h)).toEqual({ tool: 'ingredients', by: 'director' });
            expect(pickStartFrom('first-frame', h)).toEqual({ tool: 'first-frame', by: 'director' });
        }
    });
    it('the one line after an automatic pick', () => {
        expect(startFromRuleLine('Shot 1J', 'first-frame', has(true, 0))).toBe('Shot 1J starts from its storyboard picture (First frame).');
        expect(startFromRuleLine('Shot 1J', 'ingredients', { picture: false, pieces: ['Leo', 'the bedroom'] })).toBe('Shot 1J starts from Leo and the bedroom in the Story Bible (Ingredients).');
    });
});

describe('start-from-rule · 2. makeSegment\'s gate (AD + connector)', () => {
    it('picture only → no ask (no card on the connector), First frame, the one line rides to the result', async () => {
        seed({ picture: true, pieces: false });
        const args: Record<string, unknown> = { segmentId: 'seg-1b' };
        expect(await makeSegment.precheck!(args)).toBeNull();
        expect(args.startFrom).toBe('first-frame');
        expect(args.startFromSaid).toBe('Shot 1A starts from its storyboard picture (First frame).');
        expect(useSegments.getState().segments[0].startFrom).toBeUndefined(); // the precheck writes nothing
    });
    it('Story Bible pieces only → Ingredients, named', async () => {
        seed({ picture: false, pieces: true });
        const args: Record<string, unknown> = { segmentId: 'seg-1b' };
        expect(await makeSegment.precheck!(args)).toBeNull();
        expect(args.startFrom).toBe('ingredients');
        expect(args.startFromSaid).toBe('Shot 1A starts from CONDUCTOR, the Hall and the ORCHESTRA in the Story Bible (Ingredients).');
    });
    it('both → "Ask the director" — the prefix the connector hook turns into the [First frame] [Ingredients] card', async () => {
        seed({ picture: true, pieces: true });
        const args: Record<string, unknown> = { segmentId: 'seg-1b' };
        expect(await makeSegment.precheck!(args)).toMatch(new RegExp(`^${ASK_START.replace(/\?/g, '\\?')} Kling 4\\.0 can do both`));
        expect(args.startFrom).toBeUndefined();
        const hook = readFileSync(join(__dirname, '../lib/assistant-director/ad-mcp-live-bridge-hook.ts'), 'utf8');
        expect(hook).toMatch(/message\.startsWith\(ASK_START\)/);
    });
    it('neither → the plain stop with the offer (not an ask)', async () => {
        seed({ picture: false, pieces: false });
        expect(await makeSegment.precheck!({ segmentId: 'seg-1b' })).toBe('Shot 1A has no picture and no Story Bible pieces yet — make its picture first? (Storyboard → its picture.) Nothing was made or spent.');
    });
    it('a Start from the director set is never switched, even when the shot has only the other kind', async () => {
        seed({ picture: true, pieces: false }, { startFrom: 'ingredients' });
        const args: Record<string, unknown> = { segmentId: 'seg-1b' };
        await makeSegment.precheck!(args); // its own stop (no Bible picture) is fine — the tool is not changed
        expect(args.startFrom).toBeUndefined();
        expect(args.startFromSaid).toBeUndefined();
        expect(useSegments.getState().segments[0].startFrom).toBe('ingredients');
    });
    it('an engine that can\'t do the answer → said, with engines that can; never a silent tool or engine swap', async () => {
        seed({ picture: false, pieces: true }, { modelPick: 'runway|gen4_turbo' }); // Gen-4 Turbo: First frame only
        const args: Record<string, unknown> = { segmentId: 'seg-1b' };
        const r = await makeSegment.precheck!(args);
        expect(r).toMatch(/^Shot 1A starts from .* \(Ingredients\)\. Gen-4 Turbo can't use Ingredients\. (Engines that can|No ready engine can)/);
        expect(r).toMatch(/Nothing was made or spent\.$/);
        expect(r).not.toMatch(/pick First frame/);
        expect(useSegments.getState().segments[0].modelPick).toBe('runway|gen4_turbo');
    });
});

describe('start-from-rule · 2b. rehearsal2 G1: the one line survives the Go-ahead re-run', () => {
    it('a run that already carries the pay card\'s cell still gets the pick + the line', async () => {
        seed({ picture: true, pieces: false });
        const args: Record<string, unknown> = { segmentId: 'seg-1b', cell: 'fal-kling-v4|kling-v4' };
        expect(await makeSegment.precheck!(args)).toBeNull();
        expect(args.startFrom).toBe('first-frame');
        expect(args.startFromSaid).toBe('Shot 1A starts from its storyboard picture (First frame).');
    });
    it('card → Go ahead → the make runs with the line (the executor\'s real round trip)', async () => {
        seed({ picture: true, pieces: false });
        const first = await executeADTool({ tool: 'makeSegment', args: { segmentId: 'seg-1b' } }, { source: 'axon-mcp-live' });
        expect(first.status).toBe('needs-approval');
        const f = first as Extract<typeof first, { status: 'needs-approval' }>;
        const orig = makeSegment.run; let seen: Record<string, unknown> | null = null;
        makeSegment.run = async (a) => { seen = { ...a }; return { ok: true, message: 'Started' }; };
        try { await executeADTool({ tool: f.tool, args: f.args }, { approved: true, card: f.prompt, source: 'axon-mcp-live' }); } finally { makeSegment.run = orig; }
        expect(seen!.startFromSaid).toBe('Shot 1A starts from its storyboard picture (First frame).');
        // run() puts it first in the reply
        expect(readFileSync(join(__dirname, '../lib/assistant-director/ad-muybridge-tools.ts'), 'utf8')).toMatch(/message: `\$\{args\.startFromSaid\} \$\{made\.message\}`/);
    });
});

describe('start-from-rule · 3. the skills say the rule', () => {
    it('the AD skill and the makeSegment tool', () => {
        const skills = readFileSync(join(__dirname, '../lib/assistant-director/ad-skills.ts'), 'utf8');
        expect(skills).toMatch(/a picture only \(made on the storyboard, or brought in\) → First frame; Story Bible pieces only \(people, place, props\) → Ingredients; BOTH → the director picks/);
        expect(makeSegment.params?.find((p) => p.id === 'startFrom')?.description).toMatch(/THE APP decides from what the shot HAS/);
    });
    // The connector doc stays private (left out of the public copy): checked wherever it exists.
    const doc = join(__dirname, '../../docs/design/ad-mcp-dev-tools.md');
    it.skipIf(!existsSync(doc))('the connector doc', () => {
        expect(readFileSync(doc, 'utf8')).toMatch(/When you have both, the user selects\./);
    });
});
