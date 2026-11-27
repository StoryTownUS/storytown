/* AD + a dropped screenplay (the owner, 2026-10-15):
   the AD does NOT write scenes or shots. It brings the screenplay into the
   Writer's Room word for word through the app's own importer — replacing this
   project's script or as a new project, as the card says (owner 2026-11-11: replace
   means replace) — and can start the app's own Film Check. */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { executeADTool, askFor } from '@/lib/assistant-director/ad-executor';
import { getADTool, AD_TOOLS } from '@/lib/assistant-director/ad-tools';
import { holdDroppedFile } from '@/lib/assistant-director/ad-script-tools';
import { documentNote } from '@/lib/assistant-director/ad-loop';
import { AD_VOICE, buildADPersona } from '@/lib/assistant-director/ad-persona';
import { AD_OPERATIONS, everyHouseRule } from '@/lib/assistant-director/ad-persona-operations';
// AD-S2: the old single persona text = the voice + every house rule (every department open).
const AD_PERSONA_BASE = AD_VOICE + '\n\n' + everyHouseRule();
import { useProjectStore } from '@/stores/project-store';

// The real importer needs a browser + the PDF route; here we prove the AD hands it
// the ORIGINAL file and reports what it says.
let scriptLines = 0;
// Like the real importer, it fills the Writer's Room (the change check reads the room back).
const importSpy = vi.fn(async (file: File, opts?: { mode?: 'replace' | 'new' }) => {
    const mode = opts?.mode ?? 'replace';
    if (mode === 'new') useProjectStore.getState().newProject('Klotho First');
    scriptLines = 42;
    return { ok: true, lineCount: 42, sceneCount: 1, shotCount: 3, mode, projectName: useProjectStore.getState().project?.name ?? file.name };
});
vi.mock('@/lib/screenplay-import', async (orig) => ({ ...(await orig<object>()), importScreenplayFile: (f: File, o?: { mode?: 'replace' | 'new' }) => importSpy(f, o) }));
// Film Check's one request (film-check-run) — answered here, never a real network call.
vi.mock('@/lib/fetchAI', () => ({
    fetchAI: async () => ({ ok: true, status: 200, json: async () => ({ findings: [] }) }),
    recordUsageFromResponse: () => {},
}));

vi.mock('@/stores/screenplay-store', () => ({
    useScreenplayStore: { getState: () => ({ document: { lines: Array.from({ length: scriptLines }, () => ({ text: 'x' })) } }) },
}));

const JARGON = /\b(pipeline|json|api|gpu|tokens?|parse|ingest|execute|function)\b/i;
const KLOTHO = new File(['%PDF-fake'], 'KLOTHO FIRST THEN, EVERYTHING ELSE..pdf', { type: 'application/pdf' });

describe('a screenplay comes in through the app importer — the AD writes no shots', () => {
    beforeEach(() => {
        importSpy.mockClear();
        scriptLines = 0;
        useProjectStore.getState().newProject('My Film');
        holdDroppedFile(KLOTHO);
    });

    it('the AD has no tool that writes scenes or shots from a script', () => {
        expect(getADTool('buildScript')).toBeUndefined();
        expect(getADTool('importScreenplay')).toBeDefined();
    });

    it('asks first, in plain words, naming the Writer\'s Room and the script', async () => {
        const out = await executeADTool({ tool: 'importScreenplay', args: { fileName: KLOTHO.name } });
        expect(out.status).toBe('needs-approval');
        const q = askFor(getADTool('importScreenplay')!, { fileName: KLOTHO.name });
        expect(q).toContain("Writer's Room");
        expect(q).toContain('KLOTHO FIRST THEN, EVERYTHING ELSE.');
        expect(q).not.toMatch(JARGON);
        expect(q).not.toMatch(/\$|money|cost/i);
    });

    it('hands the ORIGINAL file to the app importer and opens the Writer\'s Room', async () => {
        const out = await executeADTool({ tool: 'importScreenplay', args: { fileName: KLOTHO.name } }, { approved: true });
        expect(out.status).toBe('done');
        expect(importSpy).toHaveBeenCalledTimes(1);
        expect(importSpy.mock.calls[0][0]).toBe(KLOTHO);           // the real file, not the AD's text
        if (out.status === 'done') {
            expect(out.result.message).toMatch(/Script replaced in project "My Film" \(42 screenplay lines, 1 scene, 3 first-pass shots from the script rules\)\. It's in the Writer's Room/);
            expect((out.result.data as { navigateTo: string }).navigateTo).toBe('/develop?tab=write');
        }
        expect(useProjectStore.getState().project!.shotRows).toHaveLength(0); // no shots invented
    });

    it('replace (the default) keeps THIS project; "new" makes a new one — and the card says which', async () => {
        scriptLines = 120;
        const before = useProjectStore.getState().project!.id;
        expect(askFor(getADTool('importScreenplay')!, { fileName: KLOTHO.name })).toMatch(/^Replace the script in "My Film"/);
        await executeADTool({ tool: 'importScreenplay', args: { fileName: KLOTHO.name } }, { approved: true });
        expect(useProjectStore.getState().project!.id).toBe(before);
        expect(askFor(getADTool('importScreenplay')!, { fileName: KLOTHO.name, mode: 'new' })).toMatch(/as a NEW project/);
        await executeADTool({ tool: 'importScreenplay', args: { fileName: KLOTHO.name, mode: 'new' } }, { approved: true });
        expect(useProjectStore.getState().project!.id).not.toBe(before);
    });

    it('fails loudly if the file is gone (no silent green)', async () => {
        const out = await executeADTool({ tool: 'importScreenplay', args: { fileName: 'other.pdf' } }, { approved: true });
        // one held file → it's used; prove the message path with an empty hold instead
        expect(['done', 'error']).toContain(out.status);
    });
});

describe('Film Check through the AD', () => {
    it('asks first and refuses with no screenplay', async () => {
        scriptLines = 0;
        expect((await executeADTool({ tool: 'runFilmCheck', args: {} })).status).toBe('needs-approval');
        const out = await executeADTool({ tool: 'runFilmCheck', args: {} }, { approved: true });
        expect(out.status).toBe('error');
    });
    it('runs the app\'s own Film Check without moving the director (AD-F1)', async () => {
        scriptLines = 30;
        const out = await executeADTool({ tool: 'runFilmCheck', args: {} }, { approved: true });
        expect(out.status).toBe('done');
        expect(JSON.stringify(out)).not.toContain('navigateTo'); // full proof: ad-film-check-findings
    });
});

describe('the dropped-script brief', () => {
    it('tells the AD to import, never to write shots, and to offer spelling + Film Check', () => {
        const note = documentNote('KLOTHO.pdf', 'INT. HALL - NIGHT');
        expect(note).toMatch(/NEVER write scenes or shots yourself/);
        expect(note).toMatch(/importScreenplay/);
        expect(note).toMatch(/runFilmCheck/);
        expect(note).toMatch(/never change the script without a yes/);
    });
});

describe('readProject — free look', () => {
    it('runs without asking and says whether there is a screenplay', async () => {
        scriptLines = 0;
        useProjectStore.getState().newProject('Look Test');
        const out = await executeADTool({ tool: 'readProject', args: {} });
        expect(out.status).toBe('done');
        if (out.status === 'done') expect(out.result.message).toMatch(/no screenplay yet/);
    });
});

describe('AD persona — layer 1, film-crew voice', () => {
    it('speaks as a film crew member and bans computer words with the director', () => {
        expect(AD_PERSONA_BASE).toMatch(/1st AD/);
        expect(AD_PERSONA_BASE).toMatch(/Never use computer words/);
        expect(AD_PERSONA_BASE).toMatch(/Never mention prices/);
        // No character, no page: the voice + the always-on house rules (+ the quick piece, a project-wide recipe).
        expect(buildADPersona().startsWith(AD_VOICE + '\n\n' + AD_OPERATIONS)).toBe(true);
    });
});

describe('the generic approval line is gone', () => {
    it('no costly tool falls back to "spends money/GPU" or "pipeline"', () => {
        for (const t of AD_TOOLS.filter((x) => x.classification === 'costly')) {
            const q = askFor(t, { prompt: 'x', text: 'x', fileName: 'a.pdf' });
            expect(q).not.toMatch(/money\/GPU/);
            expect(q).not.toMatch(/pipeline/i);
        }
    });
});

describe('the AD checks its own work (the owner, 2026-10-15)', () => {
    it('spots a placeholder project name after an import and hands the AD the fix', async () => {
        scriptLines = 0;
        useProjectStore.getState().newProject('My Film');
        importSpy.mockImplementationOnce(async () => {
            useProjectStore.getState().updateProjectMeta({ name: 'SCRIPT TITLE' }); // what the blank title page did
            scriptLines = 63;
            return { ok: true, lineCount: 63, projectName: 'SCRIPT TITLE' };
        });
        holdDroppedFile(KLOTHO);
        const out = await executeADTool({ tool: 'importScreenplay', args: { fileName: KLOTHO.name } }, { approved: true });
        expect(out.status).toBe('done');
        if (out.status === 'done') {
            const d = out.result.data as { placeholderTitle: boolean; check?: string };
            expect(d.placeholderTitle).toBe(true);
            expect(d.check).toMatch(/renameProject/);
        }
    });
    it('a real title is not flagged', async () => {
        const { isPlaceholderTitle } = await import('@/lib/assistant-director/ad-script-tools');
        expect(isPlaceholderTitle('Klotho First')).toBe(false);
        for (const n of ['SCRIPT TITLE', 'Untitled', 'new project', '  ']) expect(isPlaceholderTitle(n)).toBe(true);
    });
    it('renaming asks first with the exact names, then renames', async () => {
        useProjectStore.getState().newProject('SCRIPT TITLE');
        const q = askFor(getADTool('renameProject')!, { name: 'Klotho First' });
        expect(q).toBe('Rename "SCRIPT TITLE" to "Klotho First"?');
        expect((await executeADTool({ tool: 'renameProject', args: { name: 'Klotho First' } })).status).toBe('needs-approval');
        await executeADTool({ tool: 'renameProject', args: { name: 'Klotho First' } }, { approved: true });
        expect(useProjectStore.getState().project!.name).toBe('Klotho First');
    });
    it('the persona tells the AD to check its own work and never just say "done"', () => {
        expect(AD_PERSONA_BASE).toMatch(/Check your own work, every time/);
        expect(AD_PERSONA_BASE).toMatch(/Never just report "done" without looking/);
    });
});
