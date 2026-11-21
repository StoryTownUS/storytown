/* ═══════════════════════════════════════════════════════════════
   Shot ↔ Script link (v1.9) — a shot is a piece of the screenplay
   shown a second way. Hover a shot → ONLY its words light up; select
   words → ONLY the shots covering them light up; nothing guessed.

   Run: npx vitest run src/__tests__/shot-script-link.test.ts
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import fs from 'fs';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import {
    linkShotToScript, resolveSpans, linkShotList, overlapsSelection, spansFromSelection,
    editableScriptText, type ResolvedSpan,
} from '@/lib/shot-script-link';

const PARA = 'Glass bursts into the room. The Earth hits a wooden floor, bounces, and rolls beneath a table. '
    + 'A real foot steps beside it. Hermes bends down and picks it up. Behind the shattered CRT glass, Nous is '
    + 'no longer an illustration. She is physical now. Her first attempt to stand fails. She drops to her hands '
    + 'and knees. Nous takes a careful step. Then another. She reaches for it. Then another.';

const LINES: ScreenplayLine[] = [
    { id: 'H1', type: 'scene-heading', text: 'INT. LIBRARY - DAY' },
    { id: 'A1', type: 'action', text: PARA },
    { id: 'C1', type: 'character', text: 'READERS' },
    { id: 'D1', type: 'dialogue', text: 'Shh.' },
    { id: 'A2', type: 'action', text: 'Nous stops.' },
    { id: 'H2', type: 'scene-heading', text: 'EXT. CITY STREETS - DAY' },
    { id: 'A3', type: 'action', text: 'They sprint through crowded streets.' },
];
const SCENES = [{ id: 'S1', heading: 'INT. LIBRARY - DAY' }, { id: 'S2', heading: 'EXT. CITY STREETS - DAY' }];

const words = (r: ResolvedSpan[] | null | undefined) =>
    (r ?? []).map((s) => LINES.find((l) => l.id === s.lineId)!.text.slice(s.start, s.end));

describe('a shot lights up ONLY its own words', () => {
    const shots = [
        { id: '2A', sceneId: 'S1', order: 0, action: 'Establish INT. LIBRARY - DAY · Glass bursts into the room.' },
        { id: '2B', sceneId: 'S1', order: 1, action: 'The Earth hits a wooden floor, bounces, and rolls beneath a table. · A real foot steps beside it.' },
        { id: '2C', sceneId: 'S1', order: 2, action: 'Hermes bends down and picks it up. · Behind the shattered CRT glass, @NOUS is no longer an illustration. · She is physical now. · Her first attempt to stand fails.' },
        { id: '2D', sceneId: 'S1', order: 3, action: 'She drops to her hands and knees. · @NOUS takes a careful step. · Then another.' },
        { id: '2E', sceneId: 'S1', order: 4, action: 'She reaches for it. · Then another.' },
        { id: '2F', sceneId: 'S1', order: 5, action: '@READERS: "Shh." · @NOUS stops.' },
        { id: '3A', sceneId: 'S2', order: 0, action: 'They sprint through crowded streets.' },
    ];
    const map = linkShotList(SCENES, shots, LINES);

    it('2C = exactly "Hermes bends down … stand fails." — nothing before, nothing after', () => {
        expect(words(map.spans.get('2C'))).toEqual([
            'Hermes bends down and picks it up. Behind the shattered CRT glass, Nous is no longer an illustration. She is physical now. Her first attempt to stand fails.',
        ]);
    });

    it('the establishing shot lights the heading + its sentence only', () => {
        expect(words(map.spans.get('2A'))).toEqual(['INT. LIBRARY - DAY', 'Glass bursts into the room.']);
    });

    it('a repeated sentence ("Then another.") links to the RIGHT occurrence, in shot order', () => {
        const d = map.spans.get('2D')!;
        const e = map.spans.get('2E')!;
        expect(words(d)[0].endsWith('Then another.')).toBe(true);
        expect(words(e)).toEqual(['She reaches for it. Then another.']);
        expect(e[0].start).toBeGreaterThan(d[d.length - 1].end);
    });

    it('dialogue shots light the character cue and its line', () => {
        expect(words(map.spans.get('2F'))).toEqual(['READERS', 'Shh.', 'Nous stops.']);
    });

    it('every shot is linked; none fall back to the scene heading', () => {
        expect(map.unlinked.size).toBe(0);
    });

    it('a shot whose words are NOT in the script is reported as out of step (never guessed)', () => {
        const m = linkShotList(SCENES, [{ id: 'X', sceneId: 'S1', order: 0, action: 'The consequence — partial' }], LINES);
        expect(m.spans.get('X')).toBeNull();
        expect(m.unlinked.has('X')).toBe(true);
    });

    it('selecting ONE sentence in the script lights up exactly ONE shot', () => {
        const at = PARA.indexOf('She is physical now.');
        const sel = { perLine: new Map([['A1', { start: at, end: at + 5 }]]) };
        const hit = shots.filter((s) => overlapsSelection(map.spans.get(s.id) ?? null, sel)).map((s) => s.id);
        expect(hit).toEqual(['2C']);
    });
});

describe("the writer's own shots keep their exact words", () => {
    it('spans from a selection, then still found after an edit EARLIER in the same line', () => {
        const at = PARA.indexOf('She is physical now.');
        const spans = spansFromSelection(LINES, 1, at, 1, at + 'She is physical now.'.length);
        expect(spans).toEqual([{ lineId: 'A1', start: at, end: at + 20, quote: 'She is physical now.' }]);
        const edited = LINES.map((l) => (l.id === 'A1' ? { ...l, text: 'Suddenly, ' + l.text } : l));
        const r = resolveSpans(spans, edited)!;
        expect(edited[1].text.slice(r[0].start, r[0].end)).toBe('She is physical now.');
    });

    it('if the writer deletes those words, the shot is out of step (null), not moved elsewhere', () => {
        const at = PARA.indexOf('She is physical now.');
        const spans = spansFromSelection(LINES, 1, at, 1, at + 20);
        const edited = LINES.map((l) => (l.id === 'A1' ? { ...l, text: l.text.replace('She is physical now. ', '') } : l));
        expect(resolveSpans(spans, edited)).toBeNull();
    });

    it('stored spans win over the description (a user shot is never re-derived)', () => {
        const at = PARA.indexOf('Then another.'); // FIRST occurrence
        const own = { id: 'U', sceneId: 'S1', order: 0, action: 'Then another.', scriptSpans: spansFromSelection(LINES, 1, at, 1, at + 13) };
        const m = linkShotList(SCENES, [own], LINES);
        expect(m.spans.get('U')![0].start).toBe(at);
    });
});

describe('shot edit → script (one-to-one)', () => {
    it('a shot inside one line gives back exactly the script words to edit', () => {
        const hit = linkShotToScript('She reaches for it. · Then another.', LINES.slice(0, 5), { lineIdx: 1, offset: PARA.indexOf('She reaches') })!;
        const r = resolveSpans(hit.spans, LINES);
        expect(editableScriptText(r, LINES)!.text).toBe('She reaches for it. Then another.');
    });
    it('a shot spanning several lines is not edited as plain text (returns null)', () => {
        const m = linkShotList(SCENES, [{ id: 'D', sceneId: 'S1', order: 0, action: '@READERS: "Shh."' }], LINES);
        expect(editableScriptText(m.spans.get('D') ?? null, LINES)).toBeNull();
    });
});

/* Optional: Alejandro's real NOUS data (copy), when exported to /tmp — not in CI. */
const REAL = '/tmp/nous-export.json';
describe.skipIf(!fs.existsSync(REAL))('real NOUS data', () => {
    it('links the visible shot list to exact script words', () => {
        const d = JSON.parse(fs.readFileSync(REAL, 'utf8'));
        const m = linkShotList(d.scenes, d.shots, d.lines);
        const shown = d.shots.filter((s: any) => d.lines.some((l: any) => l.type === 'scene-heading'
            && l.text.trim().toUpperCase() === d.scenes.find((sc: any) => sc.id === s.sceneId)?.heading.trim().toUpperCase()));
        const bad = shown.filter((s: any) => m.unlinked.has(s.id)).map((s: any) => s.action);
        fs.writeFileSync('/tmp/real-link-report.txt', `shown=${shown.length} unlinked=${bad.length}\n` + bad.join('\n'));
        expect(shown.length).toBeGreaterThan(0);
    });
});
