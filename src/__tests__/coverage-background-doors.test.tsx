/* Coverage C10 (t_ed0f5b45): background performers — two doors (Story Bible / floor plan buttons AND
   the AD tools call the SAME functions; each change is read back) + the panels render. */

import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';

{
    const m = new Map<string, string>();
    vi.stubGlobal('localStorage', {
        getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)),
        removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: (i: number) => [...m.keys()][i] ?? null,
        get length() { return m.size; },
    });
}
vi.mock('@/lib/repository', () => ({
    getRepository: () => ({
        saveProject: async () => {}, loadProject: async () => null, deleteProject: async () => {},
        listProjectIds: async () => [], listProjects: async () => [],
    }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/coverage' }));

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import FloorPlanPanel from '@/components/coverage/FloorPlanPanel';
import { BackgroundCastView } from '@/components/bible/BackgroundCastPanel';
import { blockScene, checkCoverage, readSceneCoverage } from '@/components/coverage/coverage-actions';
import * as B from '@/components/coverage/background-actions';
import * as T from '@/lib/assistant-director/ad-coverage-tools';
import { LOOK_ONLY_TOOLS } from '@/lib/assistant-director/ad-honesty';

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. CONCERT HALL - NIGHT' },
    { id: 'a1', type: 'action', text: 'The ORCHESTRA plays. MAESTRO conducts.' },
];

function fixture(): Project {
    const p = createProject('Klotho First');
    p.id = 'proj-klotho';
    const s1 = createScene('INT. CONCERT HALL - NIGHT', 0); s1.id = 'scene-1';
    s1.characterIds = ['ent-maestro'];
    p.scenes = [s1];
    p.bibleEntities = [{ id: 'ent-maestro', name: 'Maestro', type: 'character' }] as never;
    p.shotRows = [createShotRow('scene-1', 0, 'Wide of the hall', { id: 'shot-a', shotFraming: 'WS', sourceLineIds: ['h1', 'a1'] })];
    return p;
}

beforeEach(() => {
    useProjectStore.setState({ project: fixture() });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Klotho', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
});

const entities = () => useProjectStore.getState().project!.bibleEntities;

function orchestra() {
    const g = B.createGroup({ name: 'Orchestra', headcount: 40, look: 'Ages 25-60, black concert dress' });
    B.addSeatsToGroup({ groupId: g.id, section: 'Violins', rows: 2, perRow: 4 });
    return g.id;
}

describe('Story Bible door (the Background section buttons call these)', () => {
    it('create group → add seats (stable ids) → feature → back to group: seats + neighbours identical', () => {
        const gid = orchestra();
        const seats0 = entities().find((e) => e.id === gid)!.seats;
        expect(seats0!.map((s) => s.id)).toContain('violins-r2-s3');
        const maestro0 = entities().find((e) => e.id === 'ent-maestro');

        const anna = B.featureSeat({ groupId: gid, seatId: 'violins-r2-s3', name: 'Anna', prop: 'violin' });
        expect(anna).toMatchObject({ name: 'Anna', prop: 'violin', castKind: 'principal', groupLink: { groupId: gid, seatId: 'violins-r2-s3' } });
        const g1 = B.readBackgroundCast()[0];
        expect(g1.seats.length).toBe(8);
        expect(g1.seats.find((s) => s.id === 'violins-r2-s3')!.featured).toEqual({ id: anna.id, name: 'Anna', prop: 'violin' });

        B.unfeature(anna.id);
        expect(entities().find((e) => e.id === gid)!.seats).toEqual(seats0);
        expect(entities().find((e) => e.id === 'ent-maestro')).toEqual(maestro0);
        expect(entities().find((e) => e.id === anna.id)).toMatchObject({ name: 'Anna', prop: 'violin' });
        expect(entities().find((e) => e.id === anna.id)!.groupLink).toBeUndefined();
    });
    it('errors are loud (nothing half-saved)', () => {
        const gid = orchestra();
        const before = JSON.stringify(entities());
        expect(() => B.featureSeat({ groupId: gid, seatId: 'nope', name: 'X' })).toThrow(/no seat/);
        expect(() => B.createGroup({ name: '', headcount: 3 })).toThrow(/name/);
        expect(() => B.unfeature('ent-maestro')).toThrow(/not featured/);
        expect(JSON.stringify(entities())).toBe(before);
    });
    it('the section renders groups, look, seats and the Feature / Back to group buttons', () => {
        const gid = orchestra();
        B.featureSeat({ groupId: gid, seatId: 'violins-r1-s1', name: 'Anna', prop: 'violin' });
        const noop = () => {};
        const html = renderToStaticMarkup(
            <BackgroundCastView groups={B.readBackgroundCast()} defaultOpen openSeatsOf={[gid]}
                onCreateGroup={noop} onAddSeats={noop} onFeature={noop} onUnfeature={noop} />,
        );
        expect(html).toContain('Background');
        expect(html).toContain('Orchestra');
        expect(html).toContain('40 people · 1 featured');
        expect(html).toContain('Ages 25-60, black concert dress');
        expect(html).toContain('Violins, row 2, seat 3');
        expect(html).toContain('data-feature-seat="violins-r2-s3"');
        expect(html).toContain('Violins, row 1, seat 1 — Anna (violin)');
        expect(html).toContain('Back to group');
        expect(html).not.toContain('blob:');
    });
    it('the section is folded by default (one small line)', () => {
        const noop = () => {};
        const html = renderToStaticMarkup(<BackgroundCastView groups={[]} onCreateGroup={noop} onAddSeats={noop} onFeature={noop} onUnfeature={noop} />);
        // Job 18: the header is the Cast line now (the groups live inside the Background folder).
        expect(html).toContain('Cast · 0 principal · 0 supporting · 0 background');
        expect(html).not.toContain('Add group');
    });
});

describe('floor plan door (Place area / Add walk) + the rule', () => {
    it('place area + add walk save by group / path id; the panel draws them; the group gets no actor dot', () => {
        const gid = orchestra();
        useProjectStore.getState().updateScene('scene-1', { characterIds: ['ent-maestro', gid] });
        blockScene('scene-1');
        const area = B.placeGroupArea('scene-1', gid);
        expect(area.points).toHaveLength(4);
        const walk = B.addGroupWalkPath('scene-1', { groupId: gid, lineId: 'a1' });
        const cov = readSceneCoverage('scene-1')!;
        expect(cov.groupAreas![gid]).toEqual(area);
        expect(cov.paths!.map((p) => p.id)).toEqual([walk.id]);
        expect(cov.actorPositions[gid]).toBeUndefined();

        const html = renderToStaticMarkup(
            <FloorPlanPanel coverage={cov} selectedSetupId={null} onSelectSetup={() => {}}
                onMoveCamera={() => {}} onAimCamera={() => {}} onMoveActor={() => {}} onTurnActor={() => {}}
                onSetSetting={() => {}} onRotateCompass={() => {}} onDescribeSide={() => {}}
                groups={[{ id: gid, name: 'Orchestra' }]} onPlaceGroupArea={() => {}} onClearGroupArea={() => {}} onAddWalkPath={() => {}} onRemoveWalkPath={() => {}} />,
        );
        expect(html).toContain(`data-group-area="${gid}"`);
        expect(html).toContain(`data-walk-path="${walk.id}"`);
        expect(html).toContain('Reset area');
        expect(html).toContain('Add walk');
        expect(html).not.toContain(`data-actor-id="${gid}"`);

        B.removeGroupWalkPath('scene-1', walk.id);
        B.clearGroupArea('scene-1', gid);
        const after = readSceneCoverage('scene-1')!;
        expect(after.paths).toEqual([]);
        expect(after.groupAreas).toEqual({});
    });
    it('an old floor plan (no groups) renders exactly as before: no Background row', () => {
        blockScene('scene-1');
        const html = renderToStaticMarkup(
            <FloorPlanPanel coverage={readSceneCoverage('scene-1')!} selectedSetupId={null} onSelectSetup={() => {}}
                onMoveCamera={() => {}} onAimCamera={() => {}} onMoveActor={() => {}} onTurnActor={() => {}}
                onSetSetting={() => {}} onRotateCompass={() => {}} onDescribeSide={() => {}} />,
        );
        expect(html).not.toContain('data-plan-background');
        expect(html).not.toContain('data-group-area');
    });
    it('a Close on the orchestra warns "Close-up on an extra — feature them first" in the rule check', () => {
        const gid = orchestra();
        blockScene('scene-1');
        const cov = readSceneCoverage('scene-1')!;
        const s = cov.setups[0];
        // STEP 1: the size is the SHOT ROW's (the shot list's) — make that shot a Close
        const shotId = cov.lines.find((l) => l.setupId === s.id)!.shotId!;
        useProjectStore.setState((st) => ({
            project: {
                ...st.project!,
                shotRows: st.project!.shotRows.map((r) => (r.id === shotId ? { ...r, shotFraming: 'CU' as const } : r)),
                coverage: {
                    ...st.project!.coverage,
                    'scene-1': { ...st.project!.coverage!['scene-1'], setups: st.project!.coverage!['scene-1'].setups.map((x) => (x.id === s.id ? { ...x, subjectIds: [gid] } : x)) },
                },
            },
        }));
        const f = checkCoverage('scene-1').findings.filter((x) => x.ruleId === 'close-up-on-extra');
        expect(f).toHaveLength(1);
        expect(f[0].message).toBe('Close-up on an extra — feature them first');
    });
});

describe('AD door (thin tools, same functions, read back)', () => {
    it('every C10 tool is registered; only the read is look-only', () => {
        const tools = [T.readBackgroundCast, T.createBackgroundGroup, T.addBackgroundSeats, T.featureFromGroup, T.unfeatureToGroup, T.placeGroupOnFloorPlan, T.addGroupWalkPath];
        for (const t of tools) expect(T.AD_COVERAGE_TOOLS).toContain(t);
        expect(LOOK_ONLY_TOOLS.has('readBackgroundCast')).toBe(true);
        expect(LOOK_ONLY_TOOLS.has('featureFromGroup')).toBe(false);
    });
    it('create → seats → feature (by seat label) → back to group → place → walk, all through the tools', async () => {
        let r = await T.createBackgroundGroup.run({ name: 'Concert audience', headcount: 200, look: 'Ages 20-70, evening dress' });
        expect(r.ok).toBe(true);
        r = await T.addBackgroundSeats.run({ group: 'Concert audience', section: 'Stalls', rows: 2, perRow: 3 });
        expect(r).toMatchObject({ ok: true });
        expect(r.message).toMatch(/6 new seat/);
        r = await T.featureFromGroup.run({ group: 'concert audience', seat: 'Stalls, row 2, seat 3', name: 'Ines', prop: 'programme' });
        expect(r.ok).toBe(true);
        expect(r.message).toBe('Ines is featured from Stalls, row 2, seat 3 with a programme.');
        const gid = B.readBackgroundCast()[0].id;
        expect(B.readBackgroundCast()[0].seats.find((s) => s.id === 'stalls-r2-s3')!.featured?.name).toBe('Ines');
        r = await T.readBackgroundCast.run({});
        expect(r.message).toBe('Concert audience: 200 people (Ages 20-70, evening dress), 6 seat(s), 1 featured');
        r = await T.unfeatureToGroup.run({ character: 'Ines' });
        expect(r.ok).toBe(true);
        expect(B.readBackgroundCast()[0].featuredCount).toBe(0);

        blockScene('scene-1');
        r = await T.placeGroupOnFloorPlan.run({ scene: '1', group: gid, corners: '1,1; 7,1; 7,2.5; 1,2.5' });
        expect(r.ok).toBe(true);
        expect(readSceneCoverage('scene-1')!.groupAreas![gid].points).toEqual([{ x: 1, y: 1 }, { x: 7, y: 1 }, { x: 7, y: 2.5 }, { x: 1, y: 2.5 }]);
        r = await T.addGroupWalkPath.run({ scene: '1', group: gid, start: '0.5, 5', end: '7.5, 5', lineId: 'a1' });
        expect(r.ok).toBe(true);
        expect(readSceneCoverage('scene-1')!.paths![0]).toMatchObject({ groupId: gid, start: { x: 0.5, y: 5 }, end: { x: 7.5, y: 5 }, lineId: 'a1' });
    });
    it('tools fail in plain words', async () => {
        expect(await T.featureFromGroup.run({ group: 'Nobody', seat: 'x', name: 'A' })).toMatchObject({ ok: false });
        orchestra();
        expect((await T.featureFromGroup.run({ group: 'Orchestra', seat: 'tubas-r9-s9', name: 'A' })).message).toMatch(/no seat/);
        blockScene('scene-1');
        expect((await T.addGroupWalkPath.run({ scene: '1', group: 'Orchestra', start: '1,1' })).message).toMatch(/both the start and the end/);
        expect((await T.addGroupWalkPath.run({ scene: '1', group: 'Orchestra', lineId: 'zz' })).message).toMatch(/no script line/);
        expect((await T.placeGroupOnFloorPlan.run({ scene: '1', group: 'Orchestra', corners: '1,1; 2,2' })).message).toMatch(/3 corners/);
    });
});
