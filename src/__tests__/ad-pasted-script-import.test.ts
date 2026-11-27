// @vitest-environment jsdom
/* AD-F12 (★3, Axon 2026-11-06) — a PASTED script couldn't be brought into the Writer's Room. The paste door held
   only the reader text; importScreenplay looks in the dropped-File map, so "Bring it in" said "drop the file on me
   again". Now a pasted document is held as a File too (holdDocument), through BOTH paste doors (documentTurns and
   the new-project carry), and a real dropped file (.fdx/.pdf) stays the original file. ONE importer: landScreenplay. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const importer = vi.hoisted(() => ({
    importScreenplayFile: vi.fn(async (_file: File) => ({ ok: true, lineCount: 14, projectName: 'Star3 Paste' })),
}));
vi.mock('@/lib/screenplay-import', async (orig) => ({ ...(await orig<object>()), ...importer }));

import { documentTurns } from '@/lib/assistant-director/ad-paste-door';
import { carryForNewProject } from '@/lib/assistant-director/ad-project-tools';
import { importScreenplay, clearDroppedFiles } from '@/lib/assistant-director/ad-script-tools';
import { clearDroppedText } from '@/lib/assistant-director/ad-reading-tools';
import { useProjectStore } from '@/stores/project-store';

const SCRIPT = `INT. ROOFTOP - NIGHT

MAYA (30s) stands at the edge, city lights below. Biscuit the dog sits beside her.

MAYA
You think they saw us?

Biscuit whines.

EXT. STREET - DAWN

Maya walks Biscuit past a closed bakery. A pigeon named Coo lands on the bench.

MAYA
Morning, Coo.

INT. BAKERY - DAY

The baker unlocks the door. Maya hesitates outside, then steps in.`;

const handed = (): File => importer.importScreenplayFile.mock.calls.at(-1)![0];

beforeEach(() => {
    importer.importScreenplayFile.mockClear();
    clearDroppedText();
    clearDroppedFiles();
    useProjectStore.setState({ project: null } as never);
});

describe('AD-F12 · a pasted script can be brought into the Writer\'s Room', () => {
    it('the paste door holds a File: importScreenplay lands it word for word, line breaks kept', async () => {
        documentTurns('Pasted text', SCRIPT);
        const res = await importScreenplay.run({ fileName: 'Pasted text' });
        expect(res.message).not.toMatch(/drop the file on me again/);
        expect(res.ok).toBe(true);
        expect(importer.importScreenplayFile).toHaveBeenCalledTimes(1);
        const file = handed();
        expect(file.name).toBe('Pasted text');
        expect(await file.text()).toBe(SCRIPT);
    });

    it('the new-project carry holds a File too: importScreenplay lands the pasted script', async () => {
        const carried = carryForNewProject([{ role: 'user', content: SCRIPT }]);
        expect(carried.length).toBe(1);
        const res = await importScreenplay.run({ fileName: 'Pasted text' });
        expect(res.message).not.toMatch(/drop the file on me again/);
        expect(res.ok).toBe(true);
        expect(await handed().text()).toBe(SCRIPT);
    });

    it('a real dropped file stays the original file (never replaced by a text copy)', async () => {
        const fdx = new File(['<FinalDraft>…</FinalDraft>'], 'x.fdx', { type: 'application/xml' });
        documentTurns('x.fdx', 'INT. ROOFTOP - NIGHT\n\nreader text only', undefined, fdx);
        const res = await importScreenplay.run({ fileName: 'x.fdx' });
        expect(res.ok).toBe(true);
        expect(handed()).toBe(fdx);
    });
});
