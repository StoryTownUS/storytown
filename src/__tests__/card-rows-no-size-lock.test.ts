// @vitest-environment jsdom
/* CARD ROWS SAY NO SIZE (owner 2026-12-08, job menu-rows-kling): a clip-menu row that only ADDS a Canvas card
   (`runs: 'card'` — Relight, Day to Night, Clean Plate, Water, …) says what the tool does, nothing else: the engine and
   the size are picked ON the card (which, with the AD's pay card, shows the real size). Before: Relight "≈1472×640",
   Day to Night "≈1056×448", Clean Plate "≈1344×576", Water "≈2560×1088" from old GPU recipes. A row that RUNS
   something itself (Restore, Colorize…) still says its size before the click. */
import { describe, it, expect } from 'vitest';
import { CLIP_MENU_TOOLS } from '@/lib/clip-tools';
import { gpuRowWords } from '@/components/vpb/ltx/StoryTownMenuItems';

const SIZE = /\d+\s*×\s*\d+|≈/;
const source = { width: 2592, height: 1088, seconds: 2 };

describe('a row that only adds a card shows no size', () => {
    const cardRows = CLIP_MENU_TOOLS.filter((t) => t.runs === 'card');
    it('covers the four rows that used to print one', () => {
        expect(cardRows.map((t) => t.id)).toEqual(expect.arrayContaining(['relight', 'day-to-night', 'clean-plate', 'water']));
    });
    for (const t of cardRows) it(t.name, () => {
        for (const k4 of [false, true]) {
            const w = gpuRowWords(t, source, k4);
            expect(w.label).toBe(t.name);
            expect(`${w.label} ${w.hint ?? ''}`).not.toMatch(SIZE);
        }
        expect(t.what).not.toMatch(SIZE);
    });
    it('a row that runs on its own still says its size before the click', () => {
        const restore = CLIP_MENU_TOOLS.find((t) => t.id === 'restore')!;
        expect(gpuRowWords(restore, source).label).toMatch(SIZE);
    });
});
