/* Quick piece ORDER (the owner, 2026-10-15): Idea → Look → Story Bible cards → their
   pictures → Storyboard → Shots. The constraint is the default; the director can overrule. */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { executeADTool, askFor } from '@/lib/assistant-director/ad-executor';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { AD_VOICE } from '@/lib/assistant-director/ad-persona';
import { everyHouseRule } from '@/lib/assistant-director/ad-persona-operations';
// AD-S2: the old single persona text = the voice + every house rule (every department open).
const AD_PERSONA_BASE = AD_VOICE + '\n\n' + everyHouseRule();
import { useProjectStore } from '@/stores/project-store';

vi.mock('@/stores/screenplay-store', () => ({ useScreenplayStore: { getState: () => ({ document: { lines: [] } }) } }));
const pictureSpy = vi.fn(async (cardId: string, _mode?: string, _note?: string) => {
    useProjectStore.getState().updateBibleEntity(cardId, { imageUrl: 'https://x/pic.png' });
    return { ok: true, message: 'Made the picture.' };
});
// Step 4: the picture gate (package → Prompt Composer) is locked in script-coherence/shot-package.test.ts; here only the
// AD's catch of the app's warnings is under test, so the Composer's answer is a fixed paragraph (no fetch, no AI).
vi.mock('@/lib/shot-description/write', async (orig) => ({ ...(await orig<typeof import('@/lib/shot-description/write')>()), composeForPicture: async () => ({ ok: true, text: 'a paragraph', wrote: false }),
    // AD-FIX H3: the precheck runs the Composer's check too (before the card) — the same fixed paragraph
    pictureGateStop: async () => ({ ok: true, text: 'a paragraph' }) }));
vi.mock('@/lib/bible-picture', () => ({ makeBibleCardPicture: (id: string, mode: string, note?: string) => pictureSpy(id, mode, note) }));

const CARDS = {
    characters: [{ name: 'Agent Coo', looks: 'chubby grey city pigeon, iridescent green neck, very serious eyes', wardrobe: 'tiny black bow tie' }],
    locations: [{ name: 'Paris Café', description: 'small sunny Paris café terrace, morning' }],
    props: [{ name: 'Croissant', description: 'golden flaky butter croissant' }],
};
const shot = (action: string) => ({ action, prompt: `Agent Coo, ${action}, in a small sunny Paris café, 35mm`, characters: ['Agent Coo'], location: 'Paris Café', props: ['Croissant'], seconds: 3 });
const PLAN = { title: 'Operation Croissant', shots: [shot('peeks over the café table'), shot('snatches the croissant')] };

describe('quick piece: the Story Bible comes first', () => {
    beforeEach(() => { pictureSpy.mockClear(); useProjectStore.getState().newProject('Untitled'); });

    it('the film look is set for the whole project, free', async () => {
        const out = await executeADTool({ tool: 'setLookPreset', args: { presetId: 'golden-portrait' } });
        expect(out.status).toBe('done');
        expect(useProjectStore.getState().project!.visualStyle?.filmStock).toBe('kodak-portra-400');
    });

    it('adds a card per character / location / prop, wardrobe on the character, no pictures yet', async () => {
        const out = await executeADTool({ tool: 'addBibleCards', args: { cards: CARDS } });
        expect(out.status).toBe('done');
        const ents = useProjectStore.getState().project!.bibleEntities;
        const coo = ents.find((e) => e.name === 'Agent Coo')!;
        expect(coo.type).toBe('character');
        expect(coo.profile?.text).toMatch(/pigeon/); // One Story Bible: the look is the entry's look paragraph (what the picture maker sends)
        expect(coo.wardrobe).toBe('tiny black bow tie');
        expect(ents.find((e) => e.name === 'Croissant')!.type).toBe('object');
        if (out.status === 'done') expect((out.result.data as { needPictures: unknown[] }).needPictures).toHaveLength(3);
    });

    it('never overwrites what the director wrote on an existing card', async () => {
        useProjectStore.getState().addBibleEntity('character', 'Agent Coo', '', { physicalDescription: 'MY OWN WORDS' });
        await executeADTool({ tool: 'addBibleCards', args: { cards: CARDS } });
        const coos = useProjectStore.getState().project!.bibleEntities.filter((e) => e.name === 'Agent Coo');
        expect(coos).toHaveLength(1);
        expect(coos[0].physicalDescription).toBe('MY OWN WORDS');
        expect(coos[0].wardrobe).toBe('tiny black bow tie'); // empty field filled
    });

    it('refuses the storyboard while Bible cards have no picture — and says why', async () => {
        await executeADTool({ tool: 'addBibleCards', args: { cards: CARDS } });
        const out = await executeADTool({ tool: 'storyboardQuickPiece', args: { plan: PLAN } }, { approved: true });
        expect(out.status).toBe('error');
        if (out.status === 'error') expect(out.result.message).toMatch(/no Bible picture yet/);
        expect(useProjectStore.getState().project!.shotRows).toHaveLength(0);
    });

    it('refuses the storyboard on an empty Bible', async () => {
        const out = await executeADTool({ tool: 'storyboardQuickPiece', args: { plan: PLAN } }, { approved: true });
        expect(out.status).toBe('error');
    });

    it('the director can overrule: laid out anyway, and the result records it', async () => {
        await executeADTool({ tool: 'addBibleCards', args: { cards: CARDS } });
        const q = askFor(getADTool('storyboardQuickPiece')!, { plan: { ...PLAN, withoutBiblePictures: true } });
        expect(q).toMatch(/may not match/);
        const out = await executeADTool({ tool: 'storyboardQuickPiece', args: { plan: { ...PLAN, withoutBiblePictures: true } } }, { approved: true });
        expect(out.status).toBe('done');
        if (out.status === 'done') expect(out.result.message).toMatch(/as the director chose/);
    });

    it('with every Bible picture made, the storyboard ties each shot to its cards by id (props too)', async () => {
        await executeADTool({ tool: 'addBibleCards', args: { cards: CARDS } });
        for (const e of useProjectStore.getState().project!.bibleEntities) {
            const ask = askFor(getADTool('makeBiblePicture')!, { cardId: e.id });
            expect(ask).toMatch(new RegExp(e.name));
            await executeADTool({ tool: 'makeBiblePicture', args: { cardId: e.id } }, { approved: true });
        }
        expect(pictureSpy).toHaveBeenCalledTimes(3);
        const out = await executeADTool({ tool: 'storyboardQuickPiece', args: { plan: PLAN } }, { approved: true });
        expect(out.status).toBe('done');
        const p = useProjectStore.getState().project!;
        const id = (n: string) => p.bibleEntities.find((e) => e.name === n)!.id;
        for (const r of p.shotRows) {
            expect(r.characterIds).toEqual([id('Agent Coo')]);
            expect(r.locationId).toBe(id('Paris Café'));
            expect(r.propIds).toEqual([id('Croissant')]);
        }
    });

    it('a shot picture waits for its Bible pictures unless the director says go ahead', async () => {
        await executeADTool({ tool: 'addBibleCards', args: { cards: CARDS } });
        await executeADTool({ tool: 'storyboardQuickPiece', args: { plan: { ...PLAN, withoutBiblePictures: true } } }, { approved: true });
        const shotId = useProjectStore.getState().project!.shotRows[0].id;
        const out = await executeADTool({ tool: 'makeShotPicture', args: { shotId } }, { approved: true });
        expect(out.status).toBe('error');
        if (out.status === 'error') expect(out.result.message).toMatch(/no Bible picture yet/);
        expect(askFor(getADTool('makeShotPicture')!, { shotId, anyway: true })).toMatch(/may not match/);
    });

    it('the persona carries the order and the director\'s final say', () => {
        expect(AD_PERSONA_BASE).toMatch(/The frame and the look/);
        expect(AD_PERSONA_BASE).toMatch(/Every shot copies these, so they come first/);
        expect(AD_PERSONA_BASE).toMatch(/Never make a loose picture in the chat for a quick piece/);
        expect(AD_PERSONA_BASE).toMatch(/they have the final say/);
    });
});

describe('the blank "Untitled Scene" placeholder is not a story card', () => {
    it('is skipped (even with the one-word "interior" description the app gives it)', async () => {
        const { isStoryCard } = await import('@/lib/assistant-director/ad-bible-tools');
        const st = useProjectStore.getState();
        st.newProject('Untitled');
        const blank = st.addBibleEntity('location', 'Untitled Scene', 'interior');
        const real = useProjectStore.getState().addBibleEntity('location', 'Paris Café', 'small sunny café terrace');
        expect(isStoryCard(blank)).toBe(false);
        expect(isStoryCard(real)).toBe(true);
    });
});

describe('the frame shape is SET, not just said', () => {
    it('setFrameShape writes the storyboard format setting and the project look', async () => {
        useProjectStore.getState().newProject('Untitled');
        const out = await executeADTool({ tool: 'setFrameShape', args: { shape: '16:9' } });
        expect(out.status).toBe('done');
        const { useOutputAspect } = await import('@/stores/output-aspect-store');
        expect(useOutputAspect.getState().aspect).toBe('16:9');
        expect(useProjectStore.getState().project!.visualStyle?.aspectRatio).toBe('16:9');
        expect((await executeADTool({ tool: 'setFrameShape', args: { shape: '7:3' } })).status).toBe('error');
    });
});

describe('the AD catches the app\'s own warnings while a shot renders', () => {
    it('"rendered without the face" is reported — never "made it with its Bible pictures"', async () => {
        const { useErrorLogStore } = await import('@/stores/error-log-store');
        const st = useProjectStore.getState();
        st.newProject('Untitled');
        await executeADTool({ tool: 'addBibleCards', args: { cards: CARDS } });
        for (const e of useProjectStore.getState().project!.bibleEntities) useProjectStore.getState().updateBibleEntity(e.id, { imageUrl: 'https://x/p.png' });
        await executeADTool({ tool: 'storyboardQuickPiece', args: { plan: PLAN } }, { approved: true });
        const row = useProjectStore.getState().project!.shotRows[0];
        // a fake storyboard: on request, warn like the real one did, then land a picture
        const w = globalThis as unknown as { window?: unknown; location?: unknown };
        const target = new EventTarget();
        const fakeWin = Object.assign(target, { location: { pathname: '/storyboard' } });
        w.window = fakeWin;
        target.addEventListener('storytown:make-shot-picture', () => {
            useErrorLogStore.getState().log("Shot 7: couldn't load 1 Bible picture (Agent Coo · Face (card)) — rendering without it.", undefined, 'vpb-generation');
            useProjectStore.getState().updateShotRow(row.id, { media: { imageRef: 'shot-img:new' } } as never);
            target.dispatchEvent(Object.assign(new Event('storytown:shot-picture-result'), { detail: { shotId: row.id, ok: true } }));
        });
        try {
            const out = await executeADTool({ tool: 'makeShotPicture', args: { shotId: row.id } }, { approved: true });
            expect(out.status).toBe('error');
            if (out.status === 'error') {
                expect(out.result.message).toMatch(/couldn't load 1 Bible picture/);
                expect(out.result.message).not.toMatch(/with its Bible pictures/);
            }
        } finally { delete w.window; }
    });
});

describe('location first, then the props that live in it', () => {
    it('addBibleCards ties a prop to its location by id', async () => {
        useProjectStore.getState().newProject('Untitled');
        await executeADTool({ tool: 'addBibleCards', args: { cards: { locations: [{ name: 'Paris Café', description: 'white marble tables' }], props: [{ name: 'Croissant', description: 'golden', location: 'Paris Café' }, { name: 'Spy Badge', description: 'brought by Coo' }] } } });
        const ents = useProjectStore.getState().project!.bibleEntities;
        const cafe = ents.find((e) => e.name === 'Paris Café')!;
        expect(ents.find((e) => e.name === 'Croissant')!.homeLocationId).toBe(cafe.id);
        expect(ents.find((e) => e.name === 'Spy Badge')!.homeLocationId).toBeUndefined(); // brought in → neutral
    });

    it('the persona orders the pictures: location, then props, then characters, and owns continuity', () => {
        expect(AD_PERSONA_BASE).toMatch(/LOCATION first, then the props that live in it/);
        expect(AD_PERSONA_BASE).toMatch(/Continuity is yours, like a script supervisor/);
    });
});
