/* Bug 2026-10-15 ("Agent Coo and the Croissant Caper"): the AD's quick piece made
   Bible cards + shots but no story (concept), so the Story Bible page said
   "Create your story first" while the characters existed. The AD uses the app:
   whatever it makes must show up in the app's own places. */

import { describe, it, expect, beforeEach } from 'vitest';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { ensureStoryConcept, hasWorkWithoutStory } from '@/lib/ensure-story-concept';
import { useProjectStore } from '@/stores/project-store';

const concept = () => useProjectStore.getState().selectedConcept();

describe('AD-made work is visible in the Story Bible', () => {
    beforeEach(() => { useProjectStore.getState().newProject('Untitled'); });

    it('addBibleCards gives the project a story, so the Bible page opens on the cards', async () => {
        expect(concept()).toBeNull();
        const out = await executeADTool(
            { tool: 'addBibleCards', args: { cards: { characters: [{ name: 'Agent Coo', description: 'a pigeon spy' }] } } },
            { approved: true },
        );
        expect(out.status).toBe('done');
        expect(concept()).not.toBeNull();
        expect(useProjectStore.getState().project!.bibleEntities.some((e) => e.name === 'Agent Coo')).toBe(true);
    });

    it('storyboardQuickPiece gives the project a story too', async () => {
        const plan = {
            withoutBiblePictures: true, title: 'Agent Coo and the Croissant Caper',
            characters: [{ name: 'Agent Coo', description: 'a pigeon spy' }],
            locations: [{ name: 'Little Paris Café', description: 'a small café' }],
            shots: [{ action: 'Coo eyes the croissant', prompt: 'a pigeon spy eyes a croissant in a small café', characters: ['Agent Coo'], location: 'Little Paris Café' }],
        };
        const out = await executeADTool({ tool: 'storyboardQuickPiece', args: { plan } }, { approved: true });
        expect(out.status).toBe('done');
        expect(concept()?.title).toBeTruthy();
    });

    it('repairs an old project that has cards but no story', () => {
        const s = useProjectStore.getState();
        s.addBibleEntity('character', 'Agent Coo', 'a pigeon spy');
        expect(hasWorkWithoutStory()).toBe(true);
        expect(ensureStoryConcept()).not.toBeNull();
        expect(hasWorkWithoutStory()).toBe(false);
        expect(useProjectStore.getState().project!.concepts).toHaveLength(1);
    });

    it('drops the blank "Untitled Scene" card once real cards exist (only if unused)', async () => {
        const s = useProjectStore.getState();
        s.addBibleEntity('location', 'Untitled Scene', 'interior');
        await executeADTool(
            { tool: 'addBibleCards', args: { cards: { characters: [{ name: 'Agent Coo' }] } } },
            { approved: true },
        );
        const names = useProjectStore.getState().project!.bibleEntities.map((e) => e.name);
        expect(names).toContain('Agent Coo');
        expect(names).not.toContain('Untitled Scene');
    });

    it('never guesses between several stories', () => {
        const s = useProjectStore.getState();
        const blank = { structureUsed: '', script: '', shots: [], captions: '', cta: '', disclaimer: '' };
        s.addConcept({ id: 1, title: 'A', ...blank } as never);
        s.addConcept({ id: 2, title: 'B', ...blank } as never);
        s.setSelectedConceptId(null as never);
        expect(ensureStoryConcept()).toBeNull();
        expect(useProjectStore.getState().project!.concepts).toHaveLength(2);
    });
});
