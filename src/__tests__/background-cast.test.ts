/* Coverage C10 (t_ed0f5b45): background performers in the Story Bible — pure data ops.
   Groups (headcount, look, seats with STABLE ids), promote a seat to a featured principal,
   demote back (nothing lost). Klotho First: orchestra + audience = background. */

import { describe, it, expect } from 'vitest';
import type { BibleEntity } from '@/lib/schema';
import { migrateProject } from '@/lib/schema-migrations';
import { createProject } from '@/lib/schema';
import {
    addSeats, castKindOf, createBackgroundGroup, demoteToGroup, featuredMemberOf, isBackgroundGroup,
    makeSeats, promoteFromGroup, seatId, seatLabel, backgroundGroups,
} from '@/lib/background-cast';

const T0 = 1_000, T1 = 2_000, T2 = 3_000;

function maestro(): BibleEntity {
    return {
        id: 'ent-maestro', type: 'character', name: 'Maestro', description: 'The conductor, 60s, tails.',
        shotIds: ['shot-1'], source: 'user', createdAt: T0, updatedAt: T0,
    };
}

function orchestra(): BibleEntity[] {
    let es: BibleEntity[] = [maestro(), createBackgroundGroup({ id: 'grp-orch', name: 'Orchestra', headcount: 40, look: 'Ages 25-60, black concert dress, 1990s', now: T0 })];
    es = addSeats(es, 'grp-orch', makeSeats({ section: 'Violins', rows: 2, perRow: 4 }), T0);
    return es;
}

describe('old projects load unchanged', () => {
    it('an entity without the new fields is a principal; no groups; migrate keeps it as is', () => {
        const old = maestro();
        expect(castKindOf(old)).toBe('principal');
        expect(isBackgroundGroup(old)).toBe(false);
        const p = createProject('Old');
        p.bibleEntities = [old];
        const m = migrateProject(JSON.parse(JSON.stringify(p)));
        expect(m.bibleEntities[0]).toEqual(old);
        expect(backgroundGroups(m.bibleEntities)).toEqual([]);
    });
    it('the old deep-extraction crowd flag (isGroup) still counts as background', () => {
        expect(isBackgroundGroup({ ...maestro(), isGroup: true })).toBe(true);
        expect(isBackgroundGroup({ ...maestro(), isGroup: true, castKind: 'principal' })).toBe(false);
    });
});

describe('stable seat ids', () => {
    it('section + row + seat → the same id and label every time', () => {
        expect(seatId('Violins', 2, 3)).toBe('violins-r2-s3');
        expect(seatLabel('Violins', 2, 3)).toBe('Violins, row 2, seat 3');
        expect(seatId('First Violins!', 1, 12)).toBe('first-violins-r1-s12');
        expect(makeSeats({ section: 'Violins', rows: 2, perRow: 4 })).toEqual(makeSeats({ section: 'Violins', rows: 2, perRow: 4 }));
    });
    it('adding the same seats again keeps every seat (and its featured mark) as it was', () => {
        let es = orchestra();
        es = promoteFromGroup(es, { groupId: 'grp-orch', seatId: 'violins-r2-s3', name: 'Anna', characterId: 'ent-anna', now: T1 });
        const before = es.find((e) => e.id === 'grp-orch')!.seats;
        es = addSeats(es, 'grp-orch', makeSeats({ section: 'Violins', rows: 3, perRow: 4 }), T2);
        const after = es.find((e) => e.id === 'grp-orch')!.seats!;
        expect(after.slice(0, 8)).toEqual(before);
        expect(after.map((s) => s.id).slice(8)).toEqual(['violins-r3-s1', 'violins-r3-s2', 'violins-r3-s3', 'violins-r3-s4']);
    });
    it('headcount grows to fit the seats, never shrinks', () => {
        let es = [createBackgroundGroup({ id: 'g', name: 'Audience', headcount: 3, look: '', now: T0 })];
        es = addSeats(es, 'g', makeSeats({ section: 'Stalls', rows: 1, perRow: 5 }), T1);
        expect(es[0].headcount).toBe(5);
    });
    it('creating a group checks its words (loud)', () => {
        expect(() => createBackgroundGroup({ id: 'g', name: ' ', headcount: 3, look: '', now: T0 })).toThrow(/name/);
        expect(() => createBackgroundGroup({ id: 'g', name: 'A', headcount: 0, look: '', now: T0 })).toThrow(/how many/i);
        expect(() => makeSeats({ section: '', rows: 1, perRow: 1 })).toThrow(/section/i);
        expect(() => addSeats(orchestra(), 'ent-maestro', makeSeats({ section: 'X', rows: 1, perRow: 1 }), T1)).toThrow(/not a background group/);
    });
});

describe('promote → demote round trip', () => {
    it('promote: a new principal linked to the seat; the seat stays, marked featured; everyone else unchanged', () => {
        const es0 = orchestra();
        const es1 = promoteFromGroup(es0, { groupId: 'grp-orch', seatId: 'violins-r2-s3', name: 'Anna', prop: 'violin', characterId: 'ent-anna', now: T1 });
        const anna = es1.find((e) => e.id === 'ent-anna')!;
        expect(anna).toMatchObject({ type: 'character', name: 'Anna', castKind: 'principal', groupLink: { groupId: 'grp-orch', seatId: 'violins-r2-s3' }, prop: 'violin' });
        const g0 = es0.find((e) => e.id === 'grp-orch')!, g1 = es1.find((e) => e.id === 'grp-orch')!;
        expect(g1.seats!.length).toBe(g0.seats!.length);
        expect(g1.headcount).toBe(g0.headcount);
        expect(g1.seats!.find((s) => s.id === 'violins-r2-s3')!.featuredId).toBe('ent-anna');
        // the neighbours are the same seats, untouched
        expect(g1.seats!.filter((s) => s.id !== 'violins-r2-s3')).toEqual(g0.seats!.filter((s) => s.id !== 'violins-r2-s3'));
        expect(es1.find((e) => e.id === 'ent-maestro')).toBe(es0.find((e) => e.id === 'ent-maestro'));
        expect(featuredMemberOf(es1, 'grp-orch', 'violins-r2-s3')?.id).toBe('ent-anna');
    });
    it('demote: the seat is back exactly as it was; the character keeps everything but the link', () => {
        const es0 = orchestra();
        const es1 = promoteFromGroup(es0, { groupId: 'grp-orch', seatId: 'violins-r2-s3', name: 'Anna', prop: 'violin', characterId: 'ent-anna', now: T1 });
        const withNotes = es1.map((e) => (e.id === 'ent-anna' ? { ...e, wardrobe: 'red scarf' } : e));
        const es2 = demoteToGroup(withNotes, 'ent-anna', T2);
        expect(es2.find((e) => e.id === 'grp-orch')!.seats).toEqual(es0.find((e) => e.id === 'grp-orch')!.seats);
        const anna = es2.find((e) => e.id === 'ent-anna')!;
        expect(anna.groupLink).toBeUndefined();
        expect('groupLink' in anna).toBe(false);
        expect(anna).toMatchObject({ name: 'Anna', prop: 'violin', wardrobe: 'red scarf' });
        expect(es2.find((e) => e.id === 'ent-maestro')).toEqual(es0.find((e) => e.id === 'ent-maestro'));
        expect(featuredMemberOf(es2, 'grp-orch', 'violins-r2-s3')).toBeNull();
    });
    it('feature again with the same character id re-links it (keeps its data)', () => {
        let es = promoteFromGroup(orchestra(), { groupId: 'grp-orch', seatId: 'violins-r2-s3', name: 'Anna', characterId: 'ent-anna', now: T1 });
        es = es.map((e) => (e.id === 'ent-anna' ? { ...e, wardrobe: 'red scarf' } : e));
        es = demoteToGroup(es, 'ent-anna', T2);
        es = promoteFromGroup(es, { groupId: 'grp-orch', seatId: 'violins-r1-s1', name: '', characterId: 'ent-anna', now: T2 });
        expect(es.filter((e) => e.id === 'ent-anna')).toHaveLength(1);
        expect(es.find((e) => e.id === 'ent-anna')).toMatchObject({ name: 'Anna', wardrobe: 'red scarf', groupLink: { groupId: 'grp-orch', seatId: 'violins-r1-s1' } });
    });
    it('a seat whose featured character was deleted from the Bible can be featured again', () => {
        let es = promoteFromGroup(orchestra(), { groupId: 'grp-orch', seatId: 'violins-r2-s3', name: 'Anna', characterId: 'ent-anna', now: T1 });
        es = es.filter((e) => e.id !== 'ent-anna');
        expect(featuredMemberOf(es, 'grp-orch', 'violins-r2-s3')).toBeNull();
        es = promoteFromGroup(es, { groupId: 'grp-orch', seatId: 'violins-r2-s3', name: 'Bea', characterId: 'ent-bea', now: T2 });
        expect(featuredMemberOf(es, 'grp-orch', 'violins-r2-s3')?.name).toBe('Bea');
    });
    it('loud errors: unknown group / seat, seat already featured, not linked, empty name', () => {
        const es = promoteFromGroup(orchestra(), { groupId: 'grp-orch', seatId: 'violins-r2-s3', name: 'Anna', characterId: 'ent-anna', now: T1 });
        expect(() => promoteFromGroup(es, { groupId: 'nope', seatId: 'violins-r2-s3', name: 'B', characterId: 'b', now: T1 })).toThrow(/group/);
        expect(() => promoteFromGroup(es, { groupId: 'grp-orch', seatId: 'nope', name: 'B', characterId: 'b', now: T1 })).toThrow(/seat/);
        expect(() => promoteFromGroup(es, { groupId: 'grp-orch', seatId: 'violins-r2-s3', name: 'B', characterId: 'b', now: T1 })).toThrow(/already featured.*Anna/);
        expect(() => promoteFromGroup(es, { groupId: 'grp-orch', seatId: 'violins-r1-s1', name: ' ', characterId: 'b', now: T1 })).toThrow(/name/);
        expect(() => promoteFromGroup(es, { groupId: 'grp-orch', seatId: 'violins-r1-s1', name: 'X', characterId: 'ent-anna', now: T1 })).toThrow(/already featured/);
        expect(() => demoteToGroup(es, 'ent-maestro', T2)).toThrow(/not featured from a group/);
        expect(() => demoteToGroup(es, 'nobody', T2)).toThrow(/not in the Story Bible/);
    });
});
