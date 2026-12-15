/* MENU HINTS SAY WHAT THE TOOL DOES (owner 2026-12-15, hovering Change it → Reimagine — LOCKS.md row): a card row's hover
   on the clip right-click menus is the tool's own `what` — never the "adds a tool card … nothing runs until Make it"
   mechanics. The Upscale… engine / size rows say "<engine> — up to <top>." / "<engine> at <size>." only. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CLIP_MENU_TOOLS } from '@/lib/clip-tools';
import { clipRowHint } from '@/components/vpb/ltx/StoryTownMenuItems';

const MECHANICS = /Make it|tool card|card is added|Add an Upscale card/i;

describe('menu hints: no card mechanics', () => {
    it('every wired card row hint = the tool’s own words', () => {
        const cards = CLIP_MENU_TOOLS.filter(t => t.runs === 'card' && t.wired);
        expect(cards.length).toBeGreaterThan(0);
        for (const t of cards) { expect(clipRowHint(t), t.id).toBe(t.what); expect(clipRowHint(t), t.id).not.toMatch(MECHANICS); }
    });
    it('Upscale… rows carry no mechanics', () => {
        const s = readFileSync(join(process.cwd(), 'src/components/vpb/ltx/FinishUpscaleRows.tsx'), 'utf8');
        const hints = [...s.matchAll(/hint: [^\n]*/g)].map(m => m[0]).join('\n');
        expect(hints).not.toMatch(MECHANICS);
    });
});
