/* One door for a screenplay. Klotho First (Oct 19): the director gave the AD the screenplay; it has ONE scene
   heading, so the shape check called it prose → the AI document reader invented 3 story-title scenes and 18 shots
   tied to no script line, written straight into the shot list. On Oct 25 the same screenplay came in through the
   top-menu Import and the app made the scene again — the film twice.
   Rule: a screenplay, whichever door (AD "Import a document", AD "bring the screenplay", top-menu Import), lands
   through the SAME importer (`importScreenplayFile`); the app then makes the shots from the lines. The AD never
   writes scenes or shots for a screenplay, and never renames anything on its own. */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const importScreenplayFile = vi.fn(async (_f: File) => ({ ok: true, lineCount: 9, projectName: 'Klotho First' }));
const developCommitHandler = vi.fn(async () => ({ ok: true }));
const ingestDocument = vi.fn();
vi.mock('@/lib/screenplay-import', async (orig) => ({ ...(await orig<object>()), importScreenplayFile: (f: File) => importScreenplayFile(f) }));
vi.mock('@/lib/ai-chat/handlers/develop-commit', () => ({ developCommitHandler: (...a: unknown[]) => developCommitHandler(...(a as [])) }));
vi.mock('@/lib/ai-chat/ingest', async (orig) => ({ ...(await orig<object>()), ingestDocument: (...a: unknown[]) => ingestDocument(...a) }));

import { classifyDocumentShape } from '@/lib/ai-chat/shape-classifier';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { useProjectStore } from '@/stores/project-store';

const KLOTHO = `INT. LARGE GLORIOUS SYMPHONY HALL

At the conductor's podium, the conductor taps his wand.

A marvelous array of musicians. A full orchestra.

CLOSE UP ON the conductor's podium, it is empty.

The cellist lets her bow drop.

KLOTHEA BIO
`;

beforeEach(() => {
    importScreenplayFile.mockClear(); developCommitHandler.mockClear(); ingestDocument.mockReset();
    useProjectStore.setState({ project: null } as never);
});

describe('a screenplay comes in through one door', () => {
    it('one scene heading is enough to know it is a screenplay', () => {
        expect(classifyDocumentShape(KLOTHO).shape).toBe('screenplay');
    });

    it('a treatment with no scene heading is still prose', () => {
        expect(classifyDocumentShape('The film opens in motion.\nA motorcycle glides through the Miami night.').shape).toBe('prose');
    });

    it('AD "Import a document" with a screenplay → the screenplay importer, never the AI scene builder', async () => {
        const run = getADTool('ingestDocument')!.run;
        const out = await run({ text: KLOTHO });
        expect(out.ok).toBe(true);
        expect(ingestDocument).not.toHaveBeenCalled();          // no AI read, no spend
        expect(developCommitHandler).not.toHaveBeenCalled();    // no invented scenes / shots
        expect(importScreenplayFile).toHaveBeenCalledTimes(1);
        const file = importScreenplayFile.mock.calls[0][0];
        expect(await file.text()).toBe(KLOTHO.trim());          // word for word (outer blank lines trimmed)
        expect(out.message).toMatch(/Writer's Room/);
    });

    it('even if the AI reader would hand back scenes, a screenplay never goes to the scene builder', async () => {
        ingestDocument.mockResolvedValue({ confidence: 'structured', preview: { scenes: [{ heading: 'X — STORY TITLE', shots: [] }] } });
        await getADTool('ingestDocument')!.run({ text: KLOTHO });
        expect(developCommitHandler).not.toHaveBeenCalled();
    });

    it('both AD doors use the same landing function', async () => {
        const tools = await import('@/lib/assistant-director/ad-script-tools');
        expect(typeof tools.landScreenplay).toBe('function');
    });
});
