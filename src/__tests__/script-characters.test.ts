/* ═══════════════════════════════════════════════════════════════
   Characters from the script (v1.9)
   A character is anyone who (1) speaks, (2) is introduced in CAPITALS in
   the action (screenplay convention — HERMES), or (3) the writer marks.
   Shouted / cut-off lines ("G...-", "GIVE IT!") are NOT characters.
   Sounds and acronyms in caps (CRT, BANG) are NOT characters.
   And the shot templates never invent words ("The consequence — partial").

   Run: npx vitest run src/__tests__/script-characters.test.ts
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import fs from 'fs';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { extractEntities, isNameLikeCue } from '@/lib/entity-extractor';
import { buildShotListFromScreenplay, DIRECTOR_PRESETS } from '@/lib/beat-extractor';

const L = (id: string, type: ScreenplayLine['type'], text: string): ScreenplayLine => ({ id, type, text });

const SCRIPT: ScreenplayLine[] = [
    L('h1', 'scene-heading', 'INT. CRT IMAGE - DAY'),
    L('a1', 'action', 'The familiar NOUS image. A blur crosses the frame. HERMES runs through the image and kicks the Earth out of the old CRT monitor. BANG.'),
    L('h2', 'scene-heading', 'INT. LIBRARY - DAY'),
    L('a2', 'action', 'Hermes bends down and picks it up. Nous pushes through the broken monitor.'),
    L('c1', 'character', 'NOUS'),
    L('d1', 'dialogue', 'G...-'),
    L('a3', 'action', 'Hermes keeps smiling.'),
    L('c2', 'character', 'NOUS'),
    L('d2', 'dialogue', 'GIVE IT!'),
    L('c3', 'character', 'GIVE IT!'),   // a shouted line wrongly typed as a character cue
    L('c4', 'character', 'G...-'),      // a cut-off line wrongly typed as a character cue
    L('a4', 'action', 'A stranger watches from the stacks.'),
];

const names = (lines: ScreenplayLine[], marks: string[] = []) =>
    extractEntities(lines, marks).characters.map((c) => c.name).sort();

describe('who is a character', () => {
    it('HERMES (introduced in caps, never speaks) IS a character', () => {
        expect(names(SCRIPT)).toContain('HERMES');
    });
    it('NOUS (speaks) is a character', () => {
        expect(names(SCRIPT)).toContain('NOUS');
    });
    it('"G...-" and "GIVE IT!" are NOT characters, even when typed as character cues', () => {
        const n = names(SCRIPT);
        expect(n).not.toContain('G...-');
        expect(n).not.toContain('GIVE IT!');
    });
    it('caps words that are not people (CRT, BANG) are NOT characters', () => {
        const n = names(SCRIPT);
        expect(n).not.toContain('CRT');
        expect(n).not.toContain('BANG');
    });
    it('a name the writer marks IS a character (e.g. "Stranger", who never speaks)', () => {
        expect(names(SCRIPT, ['Stranger'])).toContain('STRANGER');
        expect(names(SCRIPT)).not.toContain('STRANGER');
    });
    it('cue name check', () => {
        expect(isNameLikeCue('NOUS')).toBe(true);
        expect(isNameLikeCue("O'BRIEN (V.O.)")).toBe(true);
        expect(isNameLikeCue('MARY-JANE')).toBe(true);
        expect(isNameLikeCue('DR. JONES')).toBe(true);
        expect(isNameLikeCue('JOSÉ')).toBe(true);
        expect(isNameLikeCue('GIVE IT!')).toBe(false);
        expect(isNameLikeCue('G...-')).toBe(false);
        expect(isNameLikeCue('G')).toBe(false);
    });
});

describe('the shot templates never invent words', () => {
    it('no shot says "The consequence — …" (every style)', () => {
        const styles = Object.keys(DIRECTOR_PRESETS);
        expect(styles.length).toBeGreaterThan(3);
        for (const style of styles) {
            const r = buildShotListFromScreenplay({ screenplayText: '', directorStyle: style, lines: SCRIPT });
            const bad = (r?.shots ?? []).flatMap((s: any) => s.cluster?.shots ?? [s]).filter((s: any) => /consequence —/i.test(s.action ?? ''));
            expect(bad.map((s: any) => s.action), style).toEqual([]);
        }
    });
});

/* the owner's real NOUS script (copy), when exported to /tmp — not in CI. */
const REAL = '/tmp/nous-export.json';
describe.skipIf(!fs.existsSync(REAL))("the writer's shot wins over EVERY directing style (real NOUS)", () => {
    it('a sentence the writer made a shot is never repeated by any template', async () => {
        const { extractShotClusters, DIRECTOR_PRESETS: P, resolveStyleVector } = await import('@/lib/beat-extractor');
        const { spansFromSelection, claimedSentenceKeys, resolveSpans } = await import('@/lib/shot-script-link');
        const d = JSON.parse(fs.readFileSync(REAL, 'utf8'));
        const lines: ScreenplayLine[] = d.lines;
        // Scene 2 (INT. LIBRARY - DAY) lines, without its heading
        const h = lines.findIndex((l) => l.type === 'scene-heading' && /LIBRARY/.test(l.text));
        let end = lines.findIndex((l, i) => i > h && l.type === 'scene-heading');
        if (end < 0) end = lines.length;
        const scene = lines.slice(h + 1, end);
        const para = lines.findIndex((l) => l.text.includes('She is physical now.'));
        const at = lines[para].text.indexOf('She is physical now.');
        const mine = spansFromSelection(lines, para, at, para, at + 20);
        const claimed = claimedSentenceKeys([resolveSpans(mine, lines)], lines);
        const chars = new Set(extractEntities(lines).characters.map((c) => c.name));
        const out: string[] = [];
        for (const style of Object.keys(P)) {
            const shots = extractShotClusters(scene, chars, lines[h].text, P[style], resolveStyleVector(style), claimed, style).flatMap((c) => c.shots);
            const repeats = shots.filter((s: any) => (s.action ?? '').includes('She is physical now.'));
            out.push(`${style}: ${shots.length} template shots in scene 2, repeats of the writer's words: ${repeats.length}`);
            expect(repeats, style).toEqual([]);
        }
        fs.writeFileSync('/tmp/real-user-shot.txt', out.join('\n'));
    });
});

describe.skipIf(!fs.existsSync(REAL))('real NOUS script', () => {
    it('characters = NOUS, HERMES, READERS — no CRT, no G…, no GIVE IT!', () => {
        const d = JSON.parse(fs.readFileSync(REAL, 'utf8'));
        const n = names(d.lines);
        fs.writeFileSync('/tmp/real-chars.txt', n.join(', '));
        expect(n).toContain('HERMES');
        expect(n).toContain('NOUS');
        expect(n).not.toContain('CRT');
        expect(n.some((x) => /^G\W/.test(x) || x === 'GIVE IT!')).toBe(false);
    });
    it('no "consequence" placeholder shots on the real script, in any style', () => {
        const d = JSON.parse(fs.readFileSync(REAL, 'utf8'));
        const out: string[] = [];
        for (const style of Object.keys(DIRECTOR_PRESETS)) {
            const r = buildShotListFromScreenplay({ screenplayText: '', directorStyle: style, lines: d.lines });
            const all = (r?.shots ?? []).flatMap((s: any) => s.cluster?.shots ?? [s]);
            out.push(`${style}: ${all.length} shots, placeholders ${all.filter((s: any) => /consequence —/i.test(s.action ?? '')).length}`);
            expect(all.filter((s: any) => /consequence —/i.test(s.action ?? ''))).toEqual([]);
        }
        fs.writeFileSync('/tmp/real-styles.txt', out.join('\n'));
    });
});
