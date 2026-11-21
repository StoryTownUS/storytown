/* Coverage C12 (t_4226ce76): "Break apart" casting step — pure ops in lib/background-cast.ts.
   A group = a folder of people; a SECTION (Violins row 1) breaks apart into person cards on demand. */

import { describe, it, expect } from 'vitest';
import type { BibleEntity } from '@/lib/schema';
import {
    addSeats, breakApartSection, createBackgroundGroup, demoteToGroup, groupSections, makeSeats,
    promoteFromGroup, seatCardLook, setSeatLook, setSeatPicture,
} from '@/lib/background-cast';

function orchestra(): BibleEntity[] {
    const g = createBackgroundGroup({ id: 'grp-orch', name: 'Orchestra', headcount: 60, look: 'Black concert dress, ages 25-65', now: 1 });
    let es: BibleEntity[] = [g];
    es = addSeats(es, 'grp-orch', makeSeats({ section: 'Violins', rows: 2, perRow: 4 }), 2);
    es = addSeats(es, 'grp-orch', makeSeats({ section: 'Cellos', rows: 1, perRow: 3 }), 3);
    return es;
}
const group = (es: BibleEntity[]) => es.find((e) => e.id === 'grp-orch')!;
const seat = (es: BibleEntity[], id: string) => group(es).seats!.find((s) => s.id === id)!;

describe('sections (a group opens like a folder)', () => {
    it('groups seats by section + row, ids from the seat ids', () => {
        const secs = groupSections(group(orchestra()));
        expect(secs.map((s) => s.id)).toEqual(['violins-r1', 'violins-r2', 'cellos-r1']);
        expect(secs[0].label).toBe('Violins, row 1');
        expect(secs[0].seatIds).toEqual(['violins-r1-s1', 'violins-r1-s2', 'violins-r1-s3', 'violins-r1-s4']);
    });
    it('a seat with an id outside the row pattern is its own section (never lost)', () => {
        const es = addSeats(orchestra(), 'grp-orch', [{ id: 'conductor-podium', label: 'Podium' }], 4);
        const secs = groupSections(group(es));
        expect(secs.find((s) => s.id === 'conductor-podium')?.seatIds).toEqual(['conductor-podium']);
    });
});

describe('breakApartSection', () => {
    it('makes person cards for THAT section only; every other seat is untouched', () => {
        const before = orchestra();
        const after = breakApartSection(before, 'grp-orch', 'violins-r1', 10);
        for (const s of group(after).seats!) {
            if (s.id.startsWith('violins-r1-')) expect(s.card?.look).toBeTruthy();
            else expect(s).toEqual(seat(before, s.id));
        }
        expect(group(after).seats!.filter((s) => s.card).length).toBe(4);
    });
    it('keeps seat ids stable and in place', () => {
        const before = orchestra();
        const after = breakApartSection(before, 'grp-orch', 'violins-r2', 10);
        expect(group(after).seats!.map((s) => s.id)).toEqual(group(before).seats!.map((s) => s.id));
    });
    it('look = the group look + the seat, and is editable after', () => {
        let es = breakApartSection(orchestra(), 'grp-orch', 'violins-r1', 10);
        expect(seat(es, 'violins-r1-s3').card!.look).toBe(seatCardLook(group(es), seat(es, 'violins-r1-s3')));
        expect(seat(es, 'violins-r1-s3').card!.look).toContain('Violins, row 1, seat 3');
        expect(seat(es, 'violins-r1-s3').card!.look).toContain('Black concert dress');
        es = setSeatLook(es, 'grp-orch', 'violins-r1-s3', 'Red hair, round glasses', 11);
        expect(seat(es, 'violins-r1-s3').card!.look).toBe('Red hair, round glasses');
        // Breaking the same section again keeps the edited card.
        es = breakApartSection(es, 'grp-orch', 'violins-r1', 12);
        expect(seat(es, 'violins-r1-s3').card!.look).toBe('Red hair, round glasses');
    });
    it('is loud on a bad group / section', () => {
        expect(() => breakApartSection(orchestra(), 'nope', 'violins-r1', 1)).toThrow(/no background group/);
        expect(() => breakApartSection(orchestra(), 'grp-orch', 'tubas-r9', 1)).toThrow(/no section/);
    });
});

describe('setSeatLook / setSeatPicture', () => {
    it('a seat that was not broken apart says so', () => {
        expect(() => setSeatLook(orchestra(), 'grp-orch', 'cellos-r1-s1', 'x', 1)).toThrow(/Break apart/);
        expect(() => setSeatLook(orchestra(), 'grp-orch', 'nope', 'x', 1)).toThrow(/no seat/);
    });
    it('a picture is a saved media key, never a blob:/data:/web address', () => {
        const es = breakApartSection(orchestra(), 'grp-orch', 'violins-r1', 1);
        expect(() => setSeatPicture(es, 'grp-orch', 'violins-r1-s1', 'blob:http://x/1', 2)).toThrow(/saved/);
        expect(() => setSeatPicture(es, 'grp-orch', 'violins-r1-s1', 'data:image/png;base64,AA', 2)).toThrow(/saved/);
        expect(() => setSeatPicture(es, 'grp-orch', 'violins-r1-s1', 'https://x/y.png', 2)).toThrow(/saved/);
        const ok = setSeatPicture(es, 'grp-orch', 'violins-r1-s1', 'bible-seat:p:grp-orch:violins-r1-s1', 2);
        expect(seat(ok, 'violins-r1-s1').card).toEqual({ look: seat(es, 'violins-r1-s1').card!.look, pictureKey: 'bible-seat:p:grp-orch:violins-r1-s1' });
    });
});

describe('feature from a person card', () => {
    it('carries the card look + picture key into the new principal; demote keeps them', () => {
        let es = breakApartSection(orchestra(), 'grp-orch', 'violins-r1', 1);
        es = setSeatLook(es, 'grp-orch', 'violins-r1-s2', 'Grey beard, bow tie', 2);
        es = setSeatPicture(es, 'grp-orch', 'violins-r1-s2', 'bible-seat:p:grp-orch:violins-r1-s2', 3);
        es = promoteFromGroup(es, { groupId: 'grp-orch', seatId: 'violins-r1-s2', name: 'Otto', characterId: 'ent-otto', prop: 'violin', now: 4 });
        const otto = es.find((e) => e.id === 'ent-otto')!;
        expect(otto.physicalDescription).toBe('Grey beard, bow tie');
        expect(otto.description).toBe(''); // H-RUN-66: never the seat/group stand-in; the card look is his own look
        expect(otto.media?.imageRef).toBe('bible-seat:p:grp-orch:violins-r1-s2');
        expect(seat(es, 'violins-r1-s2').card?.pictureKey).toBe('bible-seat:p:grp-orch:violins-r1-s2');
        es = demoteToGroup(es, 'ent-otto', 5);
        const back = es.find((e) => e.id === 'ent-otto')!;
        expect(back.physicalDescription).toBe('Grey beard, bow tie');
        expect(back.media?.imageRef).toBe('bible-seat:p:grp-orch:violins-r1-s2');
        expect(back.groupLink).toBeUndefined();
    });
    it('a seat with no card features as a clean entry — never the group\'s text (One Story Bible, H-RUN-66)', () => {
        const es = promoteFromGroup(orchestra(), { groupId: 'grp-orch', seatId: 'cellos-r1-s1', name: 'Ada', characterId: 'ent-ada', now: 4 });
        const ada = es.find((e) => e.id === 'ent-ada')!;
        expect(ada.media).toBeUndefined();
        expect(ada.physicalDescription).toBeUndefined();
        expect(ada.description).toBe('');
        expect(ada.groupLink).toEqual({ groupId: 'grp-orch', seatId: 'cellos-r1-s1' });
    });
});

describe('old projects load', () => {
    it('a C10 group (seats with no card) reads as sections with no person cards', () => {
        const old = [{
            id: 'g', type: 'character', name: 'Audience', description: '', shotIds: [], source: 'user',
            castKind: 'background-group', headcount: 2, look: '', seats: [{ id: 'stalls-r1-s1', label: 'Stalls, row 1, seat 1' }, { id: 'stalls-r1-s2', label: 'Stalls, row 1, seat 2' }],
        }] as unknown as BibleEntity[];
        const secs = groupSections(old[0]);
        expect(secs).toEqual([{ id: 'stalls-r1', label: 'Stalls, row 1', seatIds: ['stalls-r1-s1', 'stalls-r1-s2'], cards: 0 }]);
        const after = breakApartSection(old, 'g', 'stalls-r1', 1);
        expect(after[0].seats![0].card?.look).toBe('Stalls, row 1, seat 1 of Audience.');
    });
    it('a group with no seats at all has no sections', () => {
        expect(groupSections({ seats: undefined } as unknown as BibleEntity)).toEqual([]);
    });
});
