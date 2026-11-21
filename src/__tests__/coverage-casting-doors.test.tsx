/* Coverage C12 (t_4226ce76): the "Break apart" casting step — two doors (Story Bible buttons AND the
   AD tools call the SAME functions; each change is read back), the folder view renders, the placement
   words put the group picture behind a featured member. No paid calls: the picture route is mocked. */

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
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/bible' }));
// The Bible picture route + Bin save are mocked: this test makes NO paid calls and writes no real media.
const putMediaToBin = vi.fn(async (_blob: Blob, _meta: { mediaKey: string }) => 'bin-1');
vi.mock('@/lib/bin-media', () => ({ putMediaToBin: (b: Blob, m: { mediaKey: string }) => putMediaToBin(b, m) }));
let provider: { providerId: string; modelId: string } | null = { providerId: 'nano-banana', modelId: 'm' };
vi.mock('@/lib/bible-picture', () => ({ bibleImageProvider: () => provider }));
vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({ 'Content-Type': 'application/json' }) }));

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { BackgroundCastView } from '@/components/bible/BackgroundCastPanel';
import { blockScene, describeShotPlacement, readSceneCoverage } from '@/components/coverage/coverage-actions';
import * as B from '@/components/coverage/background-actions';
import * as T from '@/lib/assistant-director/ad-coverage-tools';
import { LOOK_ONLY_TOOLS } from '@/lib/assistant-director/ad-honesty';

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

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. CONCERT HALL - NIGHT' },
    { id: 'a1', type: 'action', text: 'The ORCHESTRA plays. MAESTRO conducts.' },
];

const entities = () => useProjectStore.getState().project!.bibleEntities;
const seatOf = (gid: string, sid: string) => entities().find((e) => e.id === gid)!.seats!.find((s) => s.id === sid)!;

function orchestra() {
    const g = B.createGroup({ name: 'Orchestra', headcount: 60, look: 'Black concert dress' });
    B.addSeatsToGroup({ groupId: g.id, section: 'Violins', rows: 2, perRow: 4 });
    B.addSeatsToGroup({ groupId: g.id, section: 'Cellos', rows: 1, perRow: 3 });
    return g.id;
}

beforeEach(() => {
    useProjectStore.setState({ project: fixture() });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Klotho', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
    putMediaToBin.mockClear();
    provider = { providerId: 'nano-banana', modelId: 'm' };
});

describe('Story Bible door: break apart → look → feature from the card', () => {
    it('break apart ONE section: only its seats get person cards, ids stable, read back', () => {
        const gid = orchestra();
        const ids0 = entities().find((e) => e.id === gid)!.seats!.map((s) => s.id);
        const r = B.breakApartSection({ groupId: gid, sectionId: 'violins-r1' });
        expect(r.made).toEqual(['violins-r1-s1', 'violins-r1-s2', 'violins-r1-s3', 'violins-r1-s4']);
        expect(r.section).toMatchObject({ id: 'violins-r1', label: 'Violins, row 1', cards: 4 });
        const seats = entities().find((e) => e.id === gid)!.seats!;
        expect(seats.map((s) => s.id)).toEqual(ids0);
        expect(seats.filter((s) => s.card).map((s) => s.id)).toEqual(r.made);
        expect(B.readBackgroundCast()[0].sections.map((s) => [s.id, s.cards])).toEqual([['violins-r1', 4], ['violins-r2', 0], ['cellos-r1', 0]]);
        // again = nothing new (and nothing lost)
        expect(B.breakApartSection({ groupId: gid, sectionId: 'violins-r1' }).made).toEqual([]);
    });
    it('setSeatLook edits one card; feature from that card carries look + picture key; demote keeps them', () => {
        const gid = orchestra();
        B.breakApartSection({ groupId: gid, sectionId: 'violins-r2' });
        const s = B.setSeatLook({ groupId: gid, seatId: 'violins-r2-s3', look: 'Grey beard, bow tie' });
        expect(s.card).toEqual({ look: 'Grey beard, bow tie' });
        useProjectStore.getState().setBackgroundSeatPicture(gid, 'violins-r2-s3', 'bible-seat:proj-klotho:x:violins-r2-s3');
        const otto = B.featureFromCard({ groupId: gid, seatId: 'violins-r2-s3', name: 'Otto', prop: 'violin' });
        expect(otto).toMatchObject({ name: 'Otto', prop: 'violin', physicalDescription: 'Grey beard, bow tie', media: { imageRef: 'bible-seat:proj-klotho:x:violins-r2-s3' } });
        expect(B.readBackgroundCast()[0].seats.find((x) => x.id === 'violins-r2-s3')!.featured?.name).toBe('Otto');
        B.unfeature(otto.id);
        expect(entities().find((e) => e.id === otto.id)).toMatchObject({ physicalDescription: 'Grey beard, bow tie', media: { imageRef: 'bible-seat:proj-klotho:x:violins-r2-s3' } });
    });
    it('loud errors, nothing half-saved', () => {
        const gid = orchestra();
        const before = JSON.stringify(entities());
        expect(() => B.breakApartSection({ groupId: gid, sectionId: 'tubas-r1' })).toThrow(/no section/);
        expect(() => B.setSeatLook({ groupId: gid, seatId: 'cellos-r1-s1', look: 'x' })).toThrow(/Break apart/);
        expect(() => B.featureFromCard({ groupId: gid, seatId: 'cellos-r1-s1', name: 'Ada' })).toThrow(/Break apart/);
        expect(() => useProjectStore.getState().setBackgroundSeatPicture(gid, 'cellos-r1-s1', 'blob:http://x')).toThrow(/saved/);
        expect(JSON.stringify(entities())).toBe(before);
    });
});

describe('picture slot: the existing Bible picture route, saved through putMediaToBin (mocked, no paid call)', () => {
    it('makes one card picture: posts the seat look to /api/bible-auto-roll, saves a MediaKey (never blob:)', async () => {
        const gid = orchestra();
        B.breakApartSection({ groupId: gid, sectionId: 'violins-r1' });
        const calls: { url: string; body: unknown }[] = [];
        vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { body?: string }) => {
            if (url === '/api/bible-auto-roll') {
                calls.push({ url, body: JSON.parse(init!.body!) });
                const id = (JSON.parse(init!.body!) as { characters: { id: string }[] }).characters[0].id;
                return new Response(JSON.stringify({ characters: [{ id, imageUrl: 'https://cdn.example/face.png' }] }), { status: 200 });
            }
            return new Response(new Blob(['png']), { status: 200 });
        }));
        const s = await B.makeSeatPicture({ groupId: gid, seatId: 'violins-r1-s2' });
        expect(calls).toHaveLength(1);
        const body = calls[0].body as { characters: { name: string }[]; providerId: string };
        expect(body.characters).toHaveLength(1);
        expect(body.characters[0].name).toBe('Violins, row 1, seat 2');
        expect(body.providerId).toBe('nano-banana');
        expect(putMediaToBin).toHaveBeenCalledTimes(1);
        expect(putMediaToBin.mock.calls[0][1].mediaKey).toBe(`bible-seat:proj-klotho:${gid}:violins-r1-s2`);
        expect(s.card?.pictureKey).toBe(`bible-seat:proj-klotho:${gid}:violins-r1-s2`);
        expect(seatOf(gid, 'violins-r1-s2').card?.pictureKey).not.toMatch(/^blob:|^https?:/);
    });
    it('no picture key = a plain error, nothing posted', async () => {
        const gid = orchestra();
        B.breakApartSection({ groupId: gid, sectionId: 'violins-r1' });
        provider = null;
        const f = vi.fn();
        vi.stubGlobal('fetch', f);
        await expect(B.makeSeatPicture({ groupId: gid, seatId: 'violins-r1-s1' })).rejects.toThrow(/key/);
        expect(f).not.toHaveBeenCalled();
    });
    it('a seat with no card cannot get a picture (break apart first)', async () => {
        const gid = orchestra();
        await expect(B.makeSeatPicture({ groupId: gid, seatId: 'cellos-r1-s1' })).rejects.toThrow(/Break apart/);
    });
});

describe('the folder view renders', () => {
    it('sections list their seats as small person cards with Break apart / Feature / Picture', () => {
        const gid = orchestra();
        B.breakApartSection({ groupId: gid, sectionId: 'violins-r1' });
        const noop = () => {};
        const html = renderToStaticMarkup(
            <BackgroundCastView groups={B.readBackgroundCast()} defaultOpen openSeatsOf={[gid]}
                onCreateGroup={noop} onAddSeats={noop} onFeature={noop} onUnfeature={noop}
                onBreakApart={noop} onSetSeatLook={noop} onFeatureFromCard={noop} onMakeSeatPicture={noop} />,
        );
        expect(html).toContain('data-section-id="violins-r1"');
        expect(html).toContain('Violins, row 1');
        expect(html).toContain('data-break-apart="violins-r2"');
        expect(html).not.toContain('data-break-apart="violins-r1"');
        expect(html).toContain('data-person-card="violins-r1-s3"');
        expect(html).toContain('Violins, row 1, seat 3 of Orchestra. Black concert dress');
        expect(html).toContain('data-seat-picture="violins-r1-s3"');
        expect(html).not.toContain('blob:');
    });
    it('an old group (C10 seats, no cards) renders its sections with Break apart only', () => {
        const gid = orchestra();
        const noop = () => {};
        const html = renderToStaticMarkup(
            <BackgroundCastView groups={B.readBackgroundCast()} defaultOpen openSeatsOf={[gid]}
                onCreateGroup={noop} onAddSeats={noop} onFeature={noop} onUnfeature={noop} onBreakApart={noop} />,
        );
        expect(html).toContain('data-break-apart="violins-r1"');
        expect(html).not.toContain('data-person-card');
        expect(html).toContain('data-feature-seat="violins-r1-s1"');
    });
});

describe('placement words: featured member = subject, group picture = background layer', () => {
    it('a shot on a featured violinist names "the Orchestra group (group picture)" behind them', () => {
        const gid = orchestra();
        B.breakApartSection({ groupId: gid, sectionId: 'violins-r1' });
        const otto = B.featureFromCard({ groupId: gid, seatId: 'violins-r1-s1', name: 'Otto' });
        useProjectStore.getState().updateScene('scene-1', { characterIds: ['ent-maestro', otto.id] });
        blockScene('scene-1');
        const cov = readSceneCoverage('scene-1')!;
        const s = cov.setups[0];
        useProjectStore.setState((st) => ({
            project: { ...st.project!, coverage: { ...st.project!.coverage, 'scene-1': { ...cov, setups: cov.setups.map((x) => (x.id === s.id ? { ...x, subjectIds: [otto.id] } : x)) } } },
        }));
        const p = describeShotPlacement('scene-1', s.id);
        expect(p.parts.background.groups.map((g) => g.text)).toEqual(['the Orchestra group (group picture)']);
        expect(p.text).toContain('Behind Otto: the Orchestra group (group picture).');
    });
});

describe('AD door (thin tools, same functions, read back)', () => {
    it('the C12 tools are registered; none is look-only; the picture one asks first (costly)', () => {
        for (const t of [T.breakApartGroupSection, T.setBackgroundSeatLook, T.featureFromPersonCard, T.makeBackgroundSeatPicture]) {
            expect(T.AD_COVERAGE_TOOLS).toContain(t);
            expect(LOOK_ONLY_TOOLS.has(t.key)).toBe(false);
        }
        expect(T.makeBackgroundSeatPicture.classification).toBe('costly');
    });
    it('break apart (by section words) → look → feature from the card, all through the tools', async () => {
        const gid = orchestra();
        let r = await T.breakApartGroupSection.run({ group: 'orchestra', section: 'Violins, row 2' });
        expect(r.ok).toBe(true);
        expect(r.message).toBe('Violins, row 2 of Orchestra is broken apart: 4 new person card(s).');
        r = await T.setBackgroundSeatLook.run({ group: 'Orchestra', seat: 'Violins, row 2, seat 1', look: 'Freckles, red braid' });
        expect(r).toMatchObject({ ok: true });
        expect(seatOf(gid, 'violins-r2-s1').card?.look).toBe('Freckles, red braid');
        r = await T.featureFromPersonCard.run({ group: 'Orchestra', seat: 'violins-r2-s1', name: 'Ines' });
        expect(r.ok).toBe(true);
        expect(entities().find((e) => e.name === 'Ines')).toMatchObject({ physicalDescription: 'Freckles, red braid' });
        r = await T.breakApartGroupSection.run({ group: 'Orchestra', section: 'Tubas' });
        expect(r.ok).toBe(false);
    });
});
