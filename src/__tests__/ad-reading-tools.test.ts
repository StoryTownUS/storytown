/* AD reading tools + folding (research zone; the owner 2026-10-17: "the 96 pages every time"). */
import { describe, it, expect, beforeEach } from 'vitest';
import {
    buildScriptMap, scriptMapText, sceneText, findInScript, linesFromPlainText, SCENE_PART_CHARS,
} from '@/lib/assistant-director/ad-script-reader';
import { documentNote, foldForModel, studioNote, INLINE_DOC_CHARS, FOLD_OVER_CHARS, STUDIO_NOTE_MAX } from '@/lib/assistant-director/ad-loop';
import { holdDroppedText, clearDroppedText, scriptMap, readScene, findInScriptTool } from '@/lib/assistant-director/ad-reading-tools';
import { getADTool } from '@/lib/assistant-director/ad-tools';

/** A feature-length test script: `n` scenes, each ~`words` words, a gun that travels. */
function bigScript(n = 110, words = 160): string {
    const out: string[] = ['THE LONG NIGHT', '', 'Written by Test', ''];
    for (let i = 1; i <= n; i++) {
        out.push(`${i % 2 ? 'INT.' : 'EXT.'} PLACE ${i} - ${i % 3 ? 'DAY' : 'NIGHT'}`, '');
        out.push(Array.from({ length: Math.floor(words * 0.6) }, (_, k) => `word${k}`).join(' ') + (i === 7 || i === 93 ? ' She hides the gun.' : '') + '.');
        out.push('', i % 2 ? 'MARIA' : 'TOMAS', Array.from({ length: Math.floor(words * 0.4) }, (_, k) => `line${k}`).join(' ') + '.', '');
    }
    return out.join('\n');
}

describe('script map / scene / find', () => {
    const lines = linesFromPlainText(bigScript());

    it('maps a feature into a small scene list, not the whole text', () => {
        const map = buildScriptMap(lines);
        expect(map.scenes.filter((s) => s.n > 0)).toHaveLength(110);
        expect(map.scenes[0].heading).toBe('(before the first scene)'); // title page
        expect(map.cast.map((c) => c.name).sort()).toEqual(['MARIA', 'TOMAS']);
        const text = scriptMapText(map);
        expect(text.length).toBeLessThan(bigScript().length / 5);
        expect(text).toMatch(/^110 scenes · about \d+(\.\d)? pages/);
    });

    it('opens exactly one scene by number, with its heading', () => {
        const s = sceneText(lines, 7)!;
        expect(s.heading).toBe('INT. PLACE 7 - DAY');
        expect(s.text.startsWith('INT. PLACE 7 - DAY')).toBe(true);
        expect(s.text).toContain('She hides the gun.');
        expect(s.text).not.toContain('PLACE 8');
        expect(sceneText(lines, 999)).toBeNull();
    });

    it('a long scene comes in parts cut at line ends, never mid-line, nothing lost', () => {
        const long = linesFromPlainText(['INT. HALL - DAY', ...Array.from({ length: 400 }, (_, i) => `Line ${i} of the long scene, with some words.`)].join('\n'));
        const first = sceneText(long, 1)!;
        expect(first.parts).toBeGreaterThan(1);
        const all: string[] = [];
        for (let p = 1; p <= first.parts; p++) {
            const part = sceneText(long, 1, p)!;
            expect(part.text.length).toBeLessThanOrEqual(SCENE_PART_CHARS);
            all.push(part.text);
        }
        const joined = all.join('\n');
        for (let i = 0; i < 400; i++) expect(joined).toContain(`Line ${i} of the long scene, with some words.`);
    });

    it('finds a prop across the script with its scene numbers', () => {
        const { hits, total } = findInScript(lines, 'GUN');
        expect(total).toBe(2);
        expect(hits.map((h) => h.scene)).toEqual([7, 93]);
    });

    it('a document with no scene headings is numbered in parts', () => {
        const notes = linesFromPlainText(Array.from({ length: 300 }, (_, i) => `Note ${i}: ${'idea '.repeat(10)}`).join('\n'));
        const map = buildScriptMap(notes);
        expect(map.scenes.length).toBeGreaterThan(1);
        expect(map.scenes[0].heading).toBe('Part 1');
        expect(scriptMapText(map)).toMatch(/^No scene headings/);
        expect(sceneText(notes, 1)!.text.startsWith('Note 0:')).toBe(true);
    });
});

describe('a dropped feature script reaches the AD as a map', () => {
    it('short pieces go whole; long ones go as a map with how to open scenes', () => {
        const short = 'INT. KITCHEN - DAY\n\nShe pours coffee.';
        expect(documentNote('short.txt', short)).toContain('--- DOCUMENT ---\nINT. KITCHEN - DAY');
        const big = bigScript();
        expect(big.length).toBeGreaterThan(INLINE_DOC_CHARS);
        const note = documentNote('feature.pdf', big);
        expect(note).toContain('--- MAP OF THE DOCUMENT (not the words) ---');
        expect(note).toContain('readScene (from="dropped", fileName="feature.pdf")');
        expect(note).not.toContain('line39'); // dialogue words are not in the map
        expect(note.length).toBeLessThan(big.length / 3);
    });
});

describe('reading tools (registered AD tools, read-only)', () => {
    beforeEach(() => clearDroppedText());

    it('are in the AD registry as free, reversible tools', () => {
        for (const k of ['scriptMap', 'readScene', 'findInScript']) {
            expect(getADTool(k)?.classification).toBe('reversible');
        }
    });

    it('read a dropped script scene by scene', async () => {
        holdDroppedText('feature.pdf', bigScript());
        const map = await scriptMap.run({});
        expect(map.ok).toBe(true);
        expect((map.data as { source: string }).source).toBe('the dropped file "feature.pdf"');
        const scene = await readScene.run({ scene: 93 });
        expect(scene.ok).toBe(true);
        expect((scene.data as { heading: string }).heading).toBe('INT. PLACE 93 - NIGHT');
        const miss = await readScene.run({ scene: 500 });
        expect(miss.ok).toBe(false);
        expect(miss.message).toMatch(/no scene 500.*110/);
        const find = await findInScriptTool.run({ query: 'gun' });
        expect(find.message).toMatch(/2 time\(s\).*scene\(s\) 7, 93/);
    });

    it('say so loudly when there is nothing to read', async () => {
        const r = await readScene.run({ scene: 1, from: 'dropped' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/No document has been dropped/);
    });
});

describe('folding: old big notes go as one line after the director moves on', () => {
    const big = `[studio] readScene done: Read scene 7\n${'x'.repeat(FOLD_OVER_CHARS + 500)}`;
    it('folds earlier big hidden notes, keeps the latest turn whole, never touches the director', () => {
        const turns = [
            { role: 'user' as const, content: 'read scene 7' },
            { role: 'user' as const, hidden: true, content: big },
            { role: 'assistant' as const, content: 'Scene 7 is…' },
            { role: 'user' as const, content: 'now the ending' },
            { role: 'user' as const, hidden: true, content: big },
            { role: 'assistant' as const, content: '', step: 'Read a scene · …' },
        ];
        const out = foldForModel(turns);
        expect(out).toHaveLength(5); // step line never sent
        expect(out[1].content).toMatch(/^\[studio\] readScene done: Read scene 7\n\(folded away/);
        expect(out[1].content.length).toBeLessThan(500);
        expect(out[3].content).toBe('now the ending');
        expect(out[4].content).toBe(big); // after the latest director message: whole
    });

    it('a step result too big for one note says it was cut (never silent)', () => {
        const note = studioNote('readProject', { ok: true, message: 'Looked', data: { blob: 'y'.repeat(STUDIO_NOTE_MAX + 100) } });
        expect(note).toMatch(/\(cut: \d+ more characters not shown/);
    });

    it("a scene's words go as plain text, not escaped JSON", () => {
        const note = studioNote('readScene', { ok: true, message: 'Read scene 1', data: { scene: 1, text: 'INT. HALL - DAY\n\n"Hello," she says.' } });
        expect(note).toContain('\nINT. HALL - DAY\n\n"Hello," she says.');
    });
});
