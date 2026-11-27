/* Job 18: cast folders in the Story Bible (Principal / Supporting / Background).
   The old "Background" box IS the Cast panel now: three folders (open = shown on the canvas),
   pick several names, move them in one go. One action, two doors (panel + AD setCastTier). */
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, beforeEach } from 'vitest';
import { speakingNames } from '@/lib/background-cast';
import { castFolders, moveCast, moveReport } from '@/components/bible/cast-folders';
import { BackgroundCastView } from '@/components/bible/BackgroundCastPanel';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { useProjectStore } from '@/stores/project-store';
import type { BibleEntity } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';

const DINER: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: "INT. ROSIE'S DINER - DAY" },
    { id: 'a1', type: 'action', text: 'MAYA watches the door. SAL at the grill. DEKE, WALT and JUNE eat.' },
    { id: 'c1', type: 'character', text: 'SAL' },
    { id: 'd1', type: 'dialogue', text: 'You waiting on someone, hon?' },
    { id: 'c2', type: 'character', text: 'MAYA' },
    { id: 'd2', type: 'dialogue', text: 'Not anymore.' },
    { id: 'a2', type: 'action', text: 'She sits in the window booth.' },
];

const person = (id: string, name: string, extra: Partial<BibleEntity> = {}): BibleEntity => ({
    id, type: 'character', name, description: '', shotIds: [], source: 'user', createdAt: 1, updatedAt: 1, ...extra,
} as BibleEntity);

const ENTITIES: BibleEntity[] = [
    person('e-walt', 'Walt'), person('e-maya', 'Maya'), person('e-sal', 'Sal'),
    person('e-deke', 'Deke'), person('e-june', 'June', { castTier: 'supporting' }),
    person('e-crowd', 'Diner crowd', { castKind: 'background-group', headcount: 12 }),
    { ...person('e-booth', 'Window booth'), type: 'location' } as BibleEntity,
];

describe('castFolders: who sits in which folder', () => {
    const f = castFolders(ENTITIES, speakingNames(DINER));
    it('speakers → Principal, silent → Background, a set tier wins; sorted by name; ids from the entity', () => {
        expect(f.principal.map((p) => p.name)).toEqual(['Maya', 'Sal']);
        expect(f.supporting.map((p) => p.id)).toEqual(['e-june']);
        expect(f.background.map((p) => p.name)).toEqual(['Deke', 'Walt']);
    });
    it('a background group (a crowd) and non-people are in no folder', () => {
        const all = [...f.principal, ...f.supporting, ...f.background].map((p) => p.id);
        expect(all).not.toContain('e-crowd');
        expect(all).not.toContain('e-booth');
        expect(all).toHaveLength(5);
    });
});

describe('moveCast: several at once, loud about the ones that fail', () => {
    it('moves a and b, reports the missing one with a reason, still applies the others', () => {
        const done: string[] = [];
        const set = (id: string, tier: string) => {
            if (id === 'missing') throw new Error('That person is not in the Story Bible.');
            done.push(`${id}:${tier}`);
        };
        const r = moveCast(['a', 'b', 'missing'], 'supporting', set);
        expect(r.moved).toEqual(['a', 'b']);
        expect(r.failed).toEqual([{ id: 'missing', reason: 'That person is not in the Story Bible.' }]);
        expect(done).toEqual(['a:supporting', 'b:supporting']);
        expect(moveReport(r)).toBe('2 of 3 moved — That person is not in the Story Bible.');
    });
});

describe('the Cast panel renders (the old Background box, same component)', () => {
    const noop = () => {};
    const folders = castFolders(ENTITIES, speakingNames(DINER));
    const group = {
        id: 'e-crowd', name: 'Diner crowd', headcount: 12, look: 'Truckers, 1970s', featuredCount: 0, seats: [], sections: [],
    } as never;
    it('header counts, three folders with counts, hidden tier = closed folder, groups inside Background', () => {
        const html = renderToStaticMarkup(
            <BackgroundCastView groups={[group]} folders={folders} hiddenTiers={['supporting']} defaultOpen
                onCreateGroup={noop} onAddSeats={noop} onFeature={noop} onUnfeature={noop} onToggleTier={noop} onMoveCast={noop} />,
        );
        expect(html).toContain('Cast · 2 principal · 1 supporting · 3 background'); // H-RUN-19: the group counts too
        expect(html).toContain('▾ Principal · 2');
        expect(html).toContain('▸ Supporting · 1');
        expect(html).toContain('▾ Background · 2');
        // order: Principal, Supporting, Background
        expect(html.indexOf('Principal · 2')).toBeLessThan(html.indexOf('Supporting · 1'));
        expect(html.indexOf('Supporting · 1')).toBeLessThan(html.indexOf('Background · 2'));
        // open folders list their people by id; the closed one does not
        expect(html).toContain('data-cast-person="e-maya"');
        expect(html).not.toContain('data-cast-person="e-june"');
        // the groups block sits inside the Background folder, after its people
        const bg = html.indexOf('data-cast-folder="background"');
        expect(html.indexOf('data-cast-person="e-walt"')).toBeGreaterThan(bg);
        expect(html.indexOf('data-background-group="e-crowd"')).toBeGreaterThan(html.indexOf('data-cast-person="e-walt"'));
        expect(html).toContain('Add group');
        expect(html).not.toContain('type="checkbox"');
    });
    it('an empty folder says "No one yet."; a closed Background folder hides the groups', () => {
        const html = renderToStaticMarkup(
            <BackgroundCastView groups={[group]} folders={{ principal: [], supporting: [], background: [] }} hiddenTiers={['background']} defaultOpen
                onCreateGroup={noop} onAddSeats={noop} onFeature={noop} onUnfeature={noop} />,
        );
        expect(html).toContain('No one yet.');
        expect(html).toContain('▸ Background · 0');
        expect(html).not.toContain('data-background-group="e-crowd"');
    });
    it('folded by default: one line with the counts', () => {
        const html = renderToStaticMarkup(
            <BackgroundCastView groups={[]} folders={folders} onCreateGroup={noop} onAddSeats={noop} onFeature={noop} onUnfeature={noop} />,
        );
        expect(html).toContain('Cast · 2 principal · 1 supporting · 2 background'); // no groups here
        expect(html).not.toContain('Principal · 2');
    });
});

describe('AD door: setCastTier takes a list of names (same moveCast)', () => {
    beforeEach(() => useProjectStore.getState().newProject('Untitled'));
    const add = (name: string, extra: object = {}) => useProjectStore.getState().addBibleEntity('character', name, undefined, extra).id;
    const tierOf = (id: string) => useProjectStore.getState().project!.bibleEntities.find((e) => e.id === id)!.castTier;
    it('names: [..] moves every one of them', async () => {
        const deke = add('Deke'), walt = add('Walt'), june = add('June');
        const r = await getADTool('setCastTier')!.run({ names: ['deke', 'Walt', 'JUNE'], tier: 'supporting' });
        expect(r.ok).toBe(true);
        expect([tierOf(deke), tierOf(walt), tierOf(june)]).toEqual(['supporting', 'supporting', 'supporting']);
    });
    it('a crowd or an unknown name in the list fails loudly, the rest still move', async () => {
        const deke = add('Deke');
        add('Diner crowd', { castKind: 'background-group', headcount: 12 });
        const r = await getADTool('setCastTier')!.run({ names: 'Deke, Diner crowd, Nobody', tier: 'background' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/1 of 3 moved/);
        expect(r.message).toMatch(/crowd/);
        expect(r.message).toMatch(/Nobody/);
        expect(tierOf(deke)).toBe('background');
    });
    it('the old single name still works', async () => {
        const sal = add('Sal');
        expect((await getADTool('setCastTier')!.run({ name: 'sal', tier: 'principal' })).ok).toBe(true);
        expect(tierOf(sal)).toBe('principal');
    });
});
