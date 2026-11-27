import { describe, it, expect, beforeEach } from 'vitest';
import { AD_TOOLS } from '@/lib/assistant-director/ad-tools';
import { LOOK_ONLY_TOOLS } from '@/lib/assistant-director/ad-honesty';
import { CONFIRMS, MEDIA_CHECKED, SELF_CHECKED, NOT_CHECKED_YET, confirmChange } from '@/lib/assistant-director/ad-change-check';
import { useProjectStore } from '@/stores/project-store';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { useADBudgetStore } from '@/stores/ad-budget-store';

describe('free ask-first actions: plain yes/no, never money talk, never budget-approved', () => {
    it('rename asks even with a budget set, and the question has no price words', async () => {
        useProjectStore.getState().newProject('Gate test');
        const id = useProjectStore.getState().project!.id;
        useADBudgetStore.getState().setCap(id, 5);
        const out = await executeADTool({ tool: 'renameProject', args: { name: 'X' } });
        expect(out.status).toBe('needs-approval');
        if (out.status === 'needs-approval') expect(out.prompt).not.toMatch(/price|budget|\\$/i);
        expect(useProjectStore.getState().project!.name).toBe('Gate test');
    });
});

describe('every AD tool is covered by exactly one check (no action can skip it)', () => {
    const buckets: Array<[string, (k: string) => boolean]> = [
        ['look-only', (k) => LOOK_ONLY_TOOLS.has(k)],
        ['media check', (k) => MEDIA_CHECKED.has(k)],
        ['self-checked', (k) => k in SELF_CHECKED],
        ['change check', (k) => k in CONFIRMS],
        ['named gap', (k) => k in NOT_CHECKED_YET],
    ];
    for (const t of AD_TOOLS) {
        it(t.key, () => {
            const inn = buckets.filter(([, f]) => f(t.key)).map(([n]) => n);
            expect(inn, `${t.key} must be in exactly one of: look-only, media, self-checked, change check, named gap`).toHaveLength(1);
        });
    }
    it('no stale names in the lists', () => {
        const keys = new Set(AD_TOOLS.map((t) => t.key));
        const listed = [...MEDIA_CHECKED, ...Object.keys(SELF_CHECKED), ...Object.keys(CONFIRMS), ...Object.keys(NOT_CHECKED_YET)];
        expect(listed.filter((k) => !keys.has(k))).toEqual([]);
    });
});

describe('confirmChange reads the app back', () => {
    beforeEach(() => {
        useProjectStore.getState().newProject('Check test');
    });
    it('a rename that did not stick becomes a loud failure', async () => {
        const p = useProjectStore.getState().project;
        expect(p).toBeTruthy(); if (!p) return;
        const out = await confirmChange('renameProject', { name: 'Klotho' }, { ok: true, message: 'Renamed.', data: { projectName: 'Klotho' } });
        expect(out.ok).toBe(false);
        expect(out.message).toContain('Do NOT tell the director it was done');
    });
    it('a rename that stuck gains a Checked line', async () => {
        const p = useProjectStore.getState().project;
        expect(p).toBeTruthy(); if (!p) return;
        useProjectStore.setState({ project: { ...p, name: 'Klotho' } });
        const out = await confirmChange('renameProject', { name: 'Klotho' }, { ok: true, message: 'Renamed.', data: { projectName: 'Klotho' } });
        expect(out.ok).toBe(true);
        expect(out.message).toContain('Checked: the project is named "Klotho"');
    });
    it('a shot edit on a missing shot fails', async () => {
        const out = await confirmChange('updateShotAction', { shotId: 'nope', action: 'x' }, { ok: true, message: 'Updated.' });
        expect(out.ok).toBe(false);
    });
    it('a failed tool and unknown tools pass through untouched', async () => {
        const f = { ok: false, message: 'no' };
        expect(await confirmChange('renameProject', {}, f)).toBe(f);
        const g = { ok: true, message: 'Opened.' };
        expect(await confirmChange('openSection', {}, g)).toBe(g);
    });
});

describe('the story + Muybridge confirms catch a claim the app does not hold', () => {
    beforeEach(() => { useProjectStore.getState().newProject('Check test 2'); });
    it('Bible card claimed but missing → fail; present → pass', async () => {
        const claim = { ok: true, message: 'Added Klotho.', data: { cards: [{ id: 'ghost', name: 'Klotho' }] } };
        expect((await confirmChange('addBibleCards', { cards: { characters: [{ name: 'Klotho' }] } }, claim)).ok).toBe(false);
        const p = useProjectStore.getState().project!;
        useProjectStore.setState({ project: { ...p, bibleEntities: [...(p.bibleEntities ?? []), { id: 'k1', name: 'Klotho', type: 'character' } as never] } });
        const real = { ok: true, message: 'Added Klotho.', data: { cards: [{ id: 'k1', name: 'Klotho' }] } };
        const out = await confirmChange('addBibleCards', { cards: { characters: [{ name: 'Klotho' }] } }, real);
        expect(out.ok).toBe(true);
        expect(out.message).toContain('Checked: 1 card is in the Story Bible');
    });
    it('concepts claimed but not on the project → fail', async () => {
        const out = await confirmChange('generateConcepts', {}, { ok: true, message: 'Generated 2.', data: { concepts: [{ id: 901 }, { id: 902 }] } });
        expect(out.ok).toBe(false);
    });
    it('a new Muybridge shot that is not on the timeline → fail', async () => {
        const out = await confirmChange('addShot', {}, { ok: true, message: 'Added.', data: { segmentId: 'seg-nope' } });
        expect(out.ok).toBe(false);
    });
    it('a document that filed nothing passes with a plain note', async () => {
        const out = await confirmChange('ingestDocument', {}, { ok: true, message: 'I read it.', data: { confidence: 0.2 } });
        expect(out.ok).toBe(true);
        expect(out.message).toContain('nothing was filed');
    });
    it('a document that claims 3 scenes on an empty project → fail', async () => {
        const out = await confirmChange('ingestDocument', {}, { ok: true, message: 'Built 3 scenes.', data: { sceneCount: 3 } });
        expect(out.ok).toBe(false);
    });
});
