/* LOCK — AD-FIX H3 (Klotho rerun 4, 2026-11-17): the Prompt Composer's fact check.
     KR4-3  "He steps in to position and looks at his orchestra." with cast [CONDUCTOR, ORCHESTRA] is CONDUCTOR's action —
            never the group's ("his orchestra" is the object).
     KR-11  the Composer's check runs BEFORE the pay card (pictureGateStop): a failing Composer refuses plainly, nothing
            saved; its result is cached for the same shot words; the run saves the SAME checked draft (no second call).
     KR-10  the AD writing a shot's words / paragraph asks first under Manual AND Smart (old vs new); Not now changes nothing.
   No paid calls: the Composer's writer is a stubbed fetch. */

import { describe, it, expect, beforeEach, vi } from 'vitest';

let SHOT = '';
vi.mock('@/stores/screenplay-store', () => ({ useScreenplayStore: { getState: () => ({ document: { lines: [] } }) } }));
vi.mock('@/components/coverage/coverage-actions', () => ({
    shotPictureWords: () => null, currentShotNames: () => new Map([[SHOT, '1B']]), currentSceneScripts: () => [], scriptSpotsOf: () => [],
}));
vi.mock('@/lib/llm/llm-keys-client', () => ({ getLLMKeyBag: () => ({}), getSelectedBrain: () => undefined }));
vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({ 'Content-Type': 'application/json' }) }));

import { actionsByName, buildShotFacts } from '@/lib/shot-description/facts';
import { checkShotDescription } from '@/lib/shot-description/check';
import { pictureGateStop, writeShotDescription } from '@/lib/shot-description/write';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { useProjectStore } from '@/stores/project-store';
import { useADSettingsStore } from '@/stores/ad-settings-store';
import type { PlacementParts, PlacedPerson } from '@/lib/coverage/placement-words';

const KR4_3 = 'He steps in to position and looks at his orchestra.';
const CAST = [{ name: 'CONDUCTOR' }, { name: 'ORCHESTRA', isGroup: true }];

describe('KR4-3 — a "He…" sentence belongs to its subject, never to a group', () => {
    it('the tech line\'s present person (the group is not a "he")', () => {
        const m = actionsByName([{ text: KR4_3, present: ['CONDUCTOR', 'ORCHESTRA'] }], CAST);
        expect(m.get('conductor')).toEqual([KR4_3]);
        expect(m.get('orchestra')).toEqual([]);
    });
    it('the previous line\'s subject, then the only person in the cast', () => {
        expect(actionsByName([KR4_3], [{ name: 'CONDUCTOR' }, { name: 'ORCHESTRA' }], ['At the podium, the conductor taps his baton.']).get('conductor')).toEqual([KR4_3]);
        expect(actionsByName([KR4_3], CAST).get('conductor')).toEqual([KR4_3]);
        // nobody to give it to → nobody (no false "Missing")
        expect(actionsByName([KR4_3], [{ name: 'CONDUCTOR' }, { name: 'ORCHESTRA' }]).get('orchestra')).toEqual([]);
    });
    it('with blocking: the check passes a paragraph where the conductor steps in', () => {
        const pp = (id: string, name: string, third: PlacedPerson['third']): PlacedPerson =>
            ({ id, name, layer: 'middle', subject: true, frameX: 0.5, third, facing: 'toward', looks: null, distanceM: 5, text: '' });
        const parts: PlacementParts = {
            setupId: 's', label: '1B', size: 'Wide shot', lensMm: 0, distanceM: 5, camera: '', foreground: [],
            middle: [pp('c', 'CONDUCTOR', 'centre'), pp('o', 'ORCHESTRA', 'left')],
            background: { people: [], sideIds: [], text: '', groups: [] }, outOfFrame: [], missing: [], unplaced: [], missingText: [],
        };
        const f = buildShotFacts({ shotName: '1B', parts, stagingText: '', sceneActionLines: ['At the podium, the conductor taps his baton.', KR4_3], moment: KR4_3, allCharacterNames: ['CONDUCTOR'], groupNames: ['ORCHESTRA'] });
        expect(f.people.find((p) => p.name === 'ORCHESTRA')!.actions).toEqual([]);
        expect(f.people.find((p) => p.name === 'CONDUCTOR')!.actions).toContain(KR4_3);
        const text = 'In the centre the CONDUCTOR steps into position, facing us, and looks at the ORCHESTRA seated on the left, facing the camera.';
        expect(checkShotDescription(text, f)).toEqual({ ok: true, missing: [] });
    });
});

/** Klotho rerun 4's shot 1B in miniature: no blocking, its tech line "He steps in…", CONDUCTOR + ORCHESTRA present. */
function klotho1B(): string {
    const st = useProjectStore.getState();
    st.newProject('Klotho Rerun 4');
    const scene = st.addScene('INT. HALL - NIGHT');
    const row = useProjectStore.getState().addShotRow(scene.id, '');
    const p = useProjectStore.getState().project!;
    const pic = { media: { imageRef: 'bible:x' } };
    const presence = { conductor: 'present', orchestra: 'present' };
    useProjectStore.setState({
        project: {
            ...p,
            bibleEntities: [
                { id: 'conductor', name: 'CONDUCTOR', type: 'character', description: '', ...pic },
                { id: 'orchestra', name: 'ORCHESTRA', type: 'character', description: '', castKind: 'background-group', ...pic },
                { id: 'hall', name: 'Hall', type: 'location', description: '', ...pic },
            ],
            scenes: p.scenes.map((s) => s.id !== scene.id ? s : { ...s, techLines: [
                { id: 't1', kind: 'action', text: "At the conductor's podium, the conductor taps his baton.", sourceLineIds: [], presence },
                { id: 't2', kind: 'action', text: KR4_3, sourceLineIds: [], presence },
            ] }),
            shotRows: p.shotRows.map((r) => r.id !== row.id ? r : { ...r, action: '', techLineIds: ['t2'], characterIds: ['conductor', 'orchestra'], locationId: 'hall' }),
        } as never,
    });
    useADSettingsStore.getState().setApprovalMode(String(useProjectStore.getState().project!.id), 'manual');
    SHOT = row.id;
    return row.id;
}

let writes: string[] = [];
let calls = 0;
beforeEach(() => {
    calls = 0;
    vi.stubGlobal('fetch', async () => {
        const description = writes[Math.min(calls, writes.length - 1)];
        calls += 1;
        return { ok: true, status: 200, json: async () => ({ description }), text: async () => JSON.stringify({ description }) };
    });
});

describe('KR-11 — the Composer\'s fact check runs before the pay card', () => {
    it('a failing Composer refuses plainly, saves nothing, and is not paid twice for the same words', async () => {
        const id = klotho1B();
        writes = ['The ORCHESTRA waits. The CONDUCTOR stands still.'];
        const g = await pictureGateStop(id);
        expect(g.ok).toBe(false);
        expect(!g.ok && g.message).toContain('doesn\'t say what CONDUCTOR does ("He steps in to position and looks at his orchestra.")');
        expect(!g.ok && g.message).toMatch(/Nothing was made\. Fix the shot's words \(updateShotAction\), or say go ahead anyway/);
        expect(!g.ok && g.message).not.toMatch(/ORCHESTRA's action/);
        expect(calls).toBe(2); // write + one retry
        expect(useProjectStore.getState().project!.shotRows.find((r) => r.id === id)!.shotDescription).toBeUndefined();
        expect((await pictureGateStop(id)).ok).toBe(false);
        expect(calls).toBe(2); // cached for the same shot words
        expect(await pictureGateStop(id, { anyway: true })).toEqual({ ok: true, text: null }); // go ahead anyway → the run tries again
    });
    it('a passing Composer: the card gets its paragraph; the run saves that same draft with no second call', async () => {
        const id = klotho1B();
        const good = 'In the great hall the CONDUCTOR steps in to position and looks at his ORCHESTRA.';
        writes = [good];
        expect(await pictureGateStop(id)).toEqual({ ok: true, text: good });
        expect(useProjectStore.getState().project!.shotRows.find((r) => r.id === id)!.shotDescription).toBeUndefined();
        const w = await writeShotDescription(id);
        expect(w.ok).toBe(true);
        expect(calls).toBe(1);
        expect(useProjectStore.getState().project!.shotRows.find((r) => r.id === id)!.shotDescription!.text).toBe(good);
    });
});

describe('KR-10 — the AD writing a shot\'s paragraph / words asks first (Manual and Smart)', () => {
    const own = 'The orchestra steps in to position and looks at the conductor.';
    for (const mode of ['manual', 'smart'] as const) {
        it(`${mode}: writeShotDescription with its own text needs a Yes; the card shows old vs new; Not now changes nothing`, async () => {
            const id = klotho1B();
            useADSettingsStore.getState().setApprovalMode(String(useProjectStore.getState().project!.id), mode);
            const out = await executeADTool({ tool: 'writeShotDescription', args: { shotId: id, text: own } }, {});
            expect(out.status).toBe('needs-approval');
            expect(out.status === 'needs-approval' && out.prompt).toBe(`Change shot 1A's Prompt Composer paragraph? Now: nothing written yet. New: “${own}”`);
            // Not now = the run never happens → the shot is unchanged
            expect(useProjectStore.getState().project!.shotRows.find((r) => r.id === id)!.shotDescription).toBeUndefined();
        });
    }
    it('updateShotAction on existing words asks with old vs new; an approved run writes', async () => {
        const id = klotho1B();
        useProjectStore.getState().updateShotRow(id, { action: KR4_3 });
        const out = await executeADTool({ tool: 'updateShotAction', args: { shotId: id, action: 'The conductor steps in.' } }, {});
        expect(out.status === 'needs-approval' && out.prompt).toBe(`Change shot 1A's action words? Now: “${KR4_3}” New: “The conductor steps in.”`);
        expect(useProjectStore.getState().project!.shotRows.find((r) => r.id === id)!.action).toBe(KR4_3);
        expect((await executeADTool({ tool: 'updateShotAction', args: { shotId: id, action: 'The conductor steps in.' } }, { approved: true })).status).toBe('done');
    });
    it('Off: runs as today (no ask)', async () => {
        const id = klotho1B();
        useADSettingsStore.getState().setApprovalMode(String(useProjectStore.getState().project!.id), 'off');
        const out = await executeADTool({ tool: 'writeShotDescription', args: { shotId: id, text: own } }, {});
        expect(out.status).not.toBe('needs-approval');
    });
});
