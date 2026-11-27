import { describe, it, expect } from 'vitest';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import {
    isSequenceHeading, findSequenceHeadings, montageTitle, cleanProposal, proposalProblems,
    montageLines, applyMontage, montageMomentIds, remapSceneKeys, remapBoard, isMontageMarker,
    isVaguePlace, headingPlace, momentsNeedingSuggestions,
} from '@/lib/montage';
import { emptyBoard, addLook, wear, splitScene, slotKey, lookAt } from '@/lib/department-board';

const L = (id: string, type: ScreenplayLine['type'], text: string): ScreenplayLine => ({ id, type, text });
// the NOUS shape: a real scene, the montage heading, its paragraph, then a real scene
const script = [
    L('h1', 'scene-heading', 'INT. DIGITAL WORLD - DAY'), L('a1', 'action', 'Hermes winks and leaps.'),
    L('hm', 'scene-heading', 'MONTAGE - THE EARTH CHANGES HANDS'),
    L('am', 'action', 'Hermes snatches it in a Renaissance street. Nous steals it as they fall through the clouds. The city becomes a desert.'),
    L('h2', 'scene-heading', 'EXT. OPEN SPACE - DAWN'), L('a2', 'action', 'Stillness.'),
];
let n = 0; const id = () => `new${++n}`;
const proposal = cleanProposal({
    title: 'The Earth changes hands',
    moments: [
        { heading: '-- ext. renaissance street - day', action: 'Hermes snatches it in a Renaissance street.' },
        { heading: 'EXT. SKY - DAY', action: 'Nous steals it as they fall through the clouds.' },
        { heading: 'EXT. DESERT - DAY', action: 'The city becomes a desert.', question: 'Same shot changing look, or a new place?' },
    ],
}, 'x')!;

describe('montage — a montage is not a place', () => {
    it('spots a sequence written as a scene heading (and not a real one)', () => {
        expect(isSequenceHeading('MONTAGE - THE EARTH CHANGES HANDS')).toBe(true);
        expect(isSequenceHeading('SERIES OF SHOTS - THE CHASE')).toBe(true);
        expect(isSequenceHeading('INT. MONTAGE ROOM - DAY')).toBe(false);
        expect(montageTitle('MONTAGE - THE EARTH CHANGES HANDS')).toBe('THE EARTH CHANGES HANDS');
        const f = findSequenceHeadings(script);
        expect(f).toHaveLength(1);
        expect(f[0].lineId).toBe('hm');
        expect(f[0].body.map((l) => l.id)).toEqual(['am']);
    });

    it('cleans the proposal and lists what still needs fixing', () => {
        expect(proposal.moments[0].heading).toBe('EXT. RENAISSANCE STREET - DAY');
        expect(proposal.moments[2].question).toMatch(/new place/);
        expect(proposalProblems(proposal)).toEqual([]);
        expect(proposalProblems({ title: 't', moments: [{ heading: 'RENAISSANCE STREET', action: 'x' }, { heading: 'INT. MONTAGE', action: '' }] }))
            .toEqual(['Moment 1: the heading needs INT. or EXT. and a place.', 'Moment 2: "INT. MONTAGE" is still not a place.', 'Moment 2: what happens there is empty.']);
    });

    it('a vague place ("a different century") is never accepted, even when the AI misses it', () => {
        expect(headingPlace('EXT. DIFFERENT CENTURY - DAY')).toBe('DIFFERENT CENTURY');
        for (const h of ['EXT. DIFFERENT CENTURY - DAY', 'EXT. ANOTHER ERA - NIGHT', 'INT. THE PAST - DAY', 'EXT. SOMEWHERE - DAY',
            'EXT. VARIOUS LOCATIONS - DAY', 'EXT. A DIFFERENT TIME - DAY', 'EXT. THROUGH TIME - DAY'])
            expect(isVaguePlace(h), h).toBe(true);
        for (const h of ['EXT. RENAISSANCE STREET - DAY', 'EXT. CLOUDS - DAY', 'EXT. FUTURE CITY - NIGHT', 'EXT. NEW YORK - DAY',
            'INT. TIME MACHINE - DAY', 'EXT. 18TH CENTURY PARIS - DAY', 'EXT. ANCIENT GREEK AGORA - DAY'])
            expect(isVaguePlace(h), h).toBe(false);
        // the AI asked nothing this run → we ask anyway, and Accept stays blocked until it's a real place
        const p = cleanProposal({ title: 't', moments: [
            { heading: 'EXT. DIFFERENT CENTURY - DAY', action: 'Nous catches it in a completely different century.' },
            { heading: 'EXT. CLOUDS - DAY', action: 'They fall.' },
        ] }, 't')!;
        expect(p.moments[0].question).toMatch(/isn.t a place a crew can find/);
        expect(p.moments[1].question).toBeUndefined();
        expect(momentsNeedingSuggestions(p)).toEqual([0]);
        expect(proposalProblems(p)).toEqual(['Moment 1: "DIFFERENT CENTURY" isn\u2019t a place a crew can find yet — pick one or type it.']);
    });

    it('keeps only real, shootable suggestions (no repeats, no vague ones)', () => {
        const p = cleanProposal({ title: 't', moments: [{
            heading: 'EXT. DIFFERENT CENTURY - DAY', action: 'x', question: 'Which century?',
            suggestions: ['ext. ancient greek agora - day', 'EXT. ANCIENT GREEK AGORA - DAY', 'EXT. ANOTHER ERA - DAY', 'VIKING SHIP', 'EXT. DIFFERENT CENTURY - DAY', 'INT. ENGRAVING VOID - TIMELESS', 'EXT. VIKING LONGSHIP AT SEA - DAY'],
        }] }, 't')!;
        expect(p.moments[0].suggestions).toEqual(['EXT. ANCIENT GREEK AGORA - DAY', 'EXT. VIKING LONGSHIP AT SEA - DAY']);
        expect(p.moments[0].question).toBe('Which century?');
        expect(momentsNeedingSuggestions(p)).toEqual([]);
    });

    it('writes it the standard screenplay way and replaces only the montage', () => {
        const lines = montageLines(proposal, id);
        expect(lines.map((l) => `${l.type}:${l.text}`)).toEqual([
            'action:BEGIN MONTAGE \u2013 THE EARTH CHANGES HANDS',
            'scene-heading:EXT. RENAISSANCE STREET - DAY', 'action:Hermes snatches it in a Renaissance street.',
            'scene-heading:EXT. SKY - DAY', 'action:Nous steals it as they fall through the clouds.',
            'scene-heading:EXT. DESERT - DAY', 'action:The city becomes a desert.',
            'action:END MONTAGE',
        ]);
        const after = applyMontage(script, 'hm', lines);
        expect(after.slice(0, 2).map((l) => l.id)).toEqual(['h1', 'a1']);        // before: untouched
        expect(after.slice(-2).map((l) => l.id)).toEqual(['h2', 'a2']);         // after: untouched
        expect(after.some((l) => l.id === 'hm' || l.id === 'am')).toBe(false);  // the montage heading is gone
        expect([...montageMomentIds(after)]).toHaveLength(3);                   // three "--" moments
        expect(after.filter(isMontageMarker).map((l) => l.text)).toEqual(['BEGIN MONTAGE \u2013 THE EARTH CHANGES HANDS', 'END MONTAGE']);
        expect(() => applyMontage(script, 'gone', lines)).toThrow(/no longer in the script/);
    });

    it('keeps every Bible look on the same scene, and hands a montage split (a, b, c) to the moments', () => {
        // before: sc1 = DIGITAL WORLD, sc2 = OPEN SPACE (the montage paragraph is folded into sc2 — it had no place)
        let b = addLook(addLook(addLook(emptyBoard(), 'Pixel'), 'Flesh'), 'Gold');
        const [, pixel, flesh, gold] = b.columns.filter((c) => c.kind === 'look');
        b = wear(b, pixel.id, ['sc1']);
        b = splitScene(b, 'sc2', 2);                                // the montage split into a, b
        b = wear(b, flesh.id, [slotKey('sc2', 0)]);
        b = wear(b, gold.id, [slotKey('sc2', 1)]);
        const lines = montageLines(proposal, id);
        const after = applyMontage(script, 'hm', lines);
        const moments = lines.filter((l) => l.type === 'scene-heading').map((l) => l.id);
        const r = remapSceneKeys(script, after, moments, ['am']);
        expect(r.map.get('sc1')).toBe('sc1');
        expect(r.map.get('sc2')).toBe('sc5');                       // OPEN SPACE is now scene 5
        expect(r.momentKeys).toEqual(['sc2', 'sc3', 'sc4']);
        expect(r.hostKey).toBe('sc2');
        const nb = remapBoard(b, r);
        expect(lookAt(nb, 'sc1')?.name).toBe('Pixel');              // unchanged scene, same look
        expect(lookAt(nb, 'sc2')?.name).toBe('Flesh');              // moment 1 ← slot a
        expect(lookAt(nb, 'sc3')?.name).toBe('Gold');               // moment 2 ← slot b
        expect(lookAt(nb, 'sc4')?.name).toBe('Gold');               // extra moment wears the last slot
        expect(nb.splits?.['sc5'] ?? 0).toBe(0);                    // OPEN SPACE is one scene again
        expect(nb.splits?.['sc2'] ?? 0).toBe(0);
    });
});
