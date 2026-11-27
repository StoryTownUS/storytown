// @vitest-environment jsdom
/* LOCK (owner 2026-11-11): "One script import door; replace means replace; readers get the whole script".
   History: the import was patched door by door (AD-T5, AD-F6, AD-F7, AD-F12 on 2026-11-06), yet the full AD run
   (2026-11-10) found "replace the old script" made a NEW project called "Pasted text" while the AD said "I'm
   replacing" (H-RUN-53), 5 shots then 6, an export named "Pasted_text.fountain" (H-RUN-9), a script map promised and
   never shown (H-RUN-11), a one-line beat sheet called "Prose" (H-RUN-12) and readers cutting an action block at 80
   characters ("the action ends on a comma, the script appears truncated", H-RUN-20/22). docs/ad/script-import.md. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const repo = vi.hoisted(() => ({ listProjects: vi.fn(async () => []), saveProject: vi.fn(async () => {}) }));
vi.mock('@/lib/repository', async (orig) => ({ ...(await orig<object>()), getRepository: () => repo }));

import { importScreenplayFile, scriptTitle, titleFromText, scriptCounts } from '@/lib/screenplay-import';
import { documentTurns } from '@/lib/assistant-director/ad-paste-door';
import { clearDroppedFiles } from '@/lib/assistant-director/ad-script-tools';
import { clearDroppedText } from '@/lib/assistant-director/ad-reading-tools';
import { executeADTool, askFor } from '@/lib/assistant-director/ad-executor';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { __resetADJobs } from '@/lib/assistant-director/ad-job';
import { beginADMove, endADMove, undoLastADStep, __resetADSteps } from '@/lib/undo/ad-step-undo';
import { materializeScenesFromScreenplay } from '@/lib/materialize-scenes';
import { classifyDocumentShape } from '@/lib/ai-chat/shape-classifier';
import { mapBeatsheet } from '@/lib/ai-chat/beatsheet-mapper';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { useADConversationStore } from '@/stores/ad-conversation-store';
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';

const SRC = join(__dirname, '..');
const read = (p: string) => readFileSync(join(SRC, p), 'utf8');

const LONG_ACTION = 'Rain streaks the windows of the empty diner, neon buzzing over the counter, SAL (60s) wipes the counter, ' +
    'slow circles, the radio low, a clock ticking past midnight, and MAYA (20s) enters, soaked to the bone, a duffel on her shoulder.';
const OLD = `INT. CAR - NIGHT\n\nJoe waits, engine running.\n\nEXT. PIER - DAWN\n\nGulls.`;
const NEW = `INT. ROSIE'S DINER - NIGHT\n\n${LONG_ACTION}\n\nSAL\nWe're closed.\n\nMAYA\nNot for me you're not.\n\nEXT. STREET - DAWN\n\nMaya walks out into the light.`;

const ws = (ls: { text: string }[]) => ls.map((l) => l.text.trim()).filter(Boolean).join('\n');
const scriptWords = () => ws(useScreenplayStore.getState().document?.lines ?? []);
const project = () => useProjectStore.getState().project!;

async function approve(tool: string, args: Record<string, unknown>) {
    const move = beginADMove();
    const out = await executeADTool({ tool, args }, { approved: true });
    endADMove(move);
    if (out.status !== 'done') throw new Error(`${tool} did not run: ${JSON.stringify(out)}`);
    return out.result;
}

beforeEach(async () => {
    __resetADJobs(); __resetADSteps(); clearDroppedText(); clearDroppedFiles();
    globalThis.fetch = vi.fn(async () => ({ ok: false, json: async () => ({}) })) as unknown as typeof fetch;
    useProjectStore.getState().newProject('AD Full Run');
    useScreenplayStore.getState().reset?.();
    useADConversationStore.setState({ byProject: {}, turns: [], activeProjectId: null, pending: null });
    useADConversationStore.getState().syncProject(project().id);
    const r = await importScreenplayFile(new File([OLD], 'old.fountain'), { mode: 'replace' });
    expect(r.ok, r.error).toBe(true);
});

describe('every door → the ONE importer', () => {
    it('the Write tab, the top menu and the AD all call importScreenplayFile; no door parses a script itself', () => {
        expect(read('components/ScreenplayEditor.tsx')).toMatch(/importScreenplayFile\(file, \{ mode: 'replace' \}\)/);
        expect(read('components/AppHeader.tsx')).toMatch(/importScreenplayFile\(file\)/);
        const ad = read('lib/assistant-director/ad-script-tools.ts');
        expect(ad).toMatch(/importScreenplayFile\(file, \{ mode \}\)/);
        expect(read('lib/assistant-director/ad-tools.ts')).toMatch(/return landScreenplay\(/);
        // The new-project wizard (StoryDevelopment's Import Screenplay + Upload, ReviewPage's pending-text auto-import)
        // runs through useImportActions → importScreenplayFile — no server AI step, no own review parse.
        const wizard = read('hooks/use-import-actions.ts');
        expect(wizard).toMatch(/importScreenplayFile\(new File\(\[text\], 'Pasted text'\), \{ mode: 'replace' \}\)/);
        expect(wizard).not.toMatch(/\/api\/import-screenplay|formatOutsideText|parseScreenplayTextToLines|makeRecord/);
        for (const f of ['components/StoryDevelopment.tsx', 'components/pipeline/ReviewPage.tsx']) {
            expect(read(f)).toMatch(/useImportActions\(\)/);
            expect(read(f)).not.toMatch(/\/api\/import-screenplay|confirmImport/);
        }
        // The Write tab no longer has its own parser road (it used to: no scenes, no title, no shots).
        expect(read('components/ScreenplayEditor.tsx')).not.toMatch(/parseFdxToLines|parseScreenplayTextToLines|\/api\/extract-pdf-text/);
        // Only the importer lands a PDF screenplay; ingest.ts only READS a PDF to text for the AD.
        const pdfUsers: string[] = [];
        const walk = (dir: string) => {
            for (const f of readdirSync(dir)) {
                const p = join(dir, f);
                if (statSync(p).isDirectory()) { if (f !== '__tests__' && f !== 'api') walk(p); continue; }
                if (/\.tsx?$/.test(f) && readFileSync(p, 'utf8').includes('/api/extract-pdf-text')) pdfUsers.push(p.slice(SRC.length + 1));
            }
        };
        walk(SRC);
        expect(pdfUsers.sort()).toEqual(['lib/ai-chat/ingest.ts', 'lib/screenplay-import.ts']);
    });

    it('a paste and a file give the same scenes, characters, dialogue and shot count', async () => {
        for (const t of documentTurns('Pasted text', NEW)) useADConversationStore.getState().addTurn(t);
        const viaPaste = await approve('importScreenplay', { fileName: 'Pasted text', mode: 'replace' });
        const pasteLines = (useScreenplayStore.getState().document?.lines ?? []).map((l) => `${l.type}:${l.text}`);
        const pasteShots = (viaPaste.data as { shotCount: number }).shotCount;
        const viaFile = await importScreenplayFile(new File([NEW], 'diner.fountain'), { mode: 'replace' });
        expect(viaFile.ok).toBe(true);
        expect((useScreenplayStore.getState().document?.lines ?? []).map((l) => `${l.type}:${l.text}`)).toEqual(pasteLines);
        expect(viaFile.shotCount).toBe(pasteShots);
        expect(pasteLines).toContain("character:SAL");
        expect(pasteLines).toContain("dialogue:Not for me you're not.");
    });
});

describe('the new-project wizard is a door', () => {
    it('Import Screenplay in the wizard lands the same lines, scenes and shot count as a file, and the review shows that count', async () => {
        const React = await import('react');
        const { createRoot } = await import('react-dom/client');
        const { useImportActions } = await import('@/hooks/use-import-actions');
        (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
        const result = { current: null as unknown as ReturnType<typeof useImportActions> };
        const Probe = () => { result.current = useImportActions(); return null; };
        const act = React.act;
        await act(async () => { createRoot(document.createElement('div')).render(React.createElement(Probe)); });
        const viaFile = await importScreenplayFile(new File([NEW], 'diner.fountain'), { mode: 'replace' });
        const fileLines = (useScreenplayStore.getState().document?.lines ?? []).map((l) => `${l.type}:${l.text}`);
        const id = project().id;
        await act(async () => { await result.current.importScreenplay(NEW); });
        expect(result.current.phase, result.current.error ?? '').toBe('complete');
        expect((useScreenplayStore.getState().document?.lines ?? []).map((l) => `${l.type}:${l.text}`)).toEqual(fileLines);
        expect(project().id, 'the wizard replaces in the open project').toBe(id);
        expect(result.current.stats).toMatchObject({ sceneCount: viaFile.sceneCount, shotCount: viaFile.shotCount });
        expect(result.current.stats!.shotCount).toBe(scriptCounts(project()).shotCount);
        expect(result.current.stats!.charactersDetected).toEqual(['SAL', 'MAYA']);
        expect(fetch).not.toHaveBeenCalledWith('/api/import-screenplay', expect.anything());
    });
});

describe('replace means replace; new means new; the card says which', () => {
    it('"replace" keeps the project id, really replaces the script, and ONE Ctrl+Z brings the old one back', async () => {
        const id = project().id;
        for (const t of documentTurns('Pasted text', NEW)) useADConversationStore.getState().addTurn(t);
        const card = askFor(getADTool('importScreenplay')!, { fileName: 'Pasted text', mode: 'replace' });
        expect(card).toMatch(/^Replace the script in "AD Full Run"/);
        expect(card).not.toMatch(/new project/i);
        const res = await approve('importScreenplay', { fileName: 'Pasted text', mode: 'replace' });
        expect(project().id).toBe(id);
        expect(project().name).toBe('AD Full Run');
        expect(res.message).toMatch(/^Script replaced in project "AD Full Run"/);
        expect(scriptWords()).toBe(ws(NEW.split('\n').map((text) => ({ text }))));
        const undo = undoLastADStep();
        expect(undo.ok, undo.message).toBe(true);
        expect(ws((project().concepts.find((c) => c.id === project().selectedConceptId)?.screenplayDoc?.lines ?? []))).toBe(ws(OLD.split('\n').map((text) => ({ text }))));
    });

    it('no mode = replace (the default when the director says replace / re-import / "as the script")', () => {
        expect(askFor(getADTool('importScreenplay')!, { fileName: 'Pasted text' })).toMatch(/^Replace the script in/);
    });

    it('"new" makes a new project named after the script — never "Pasted text"', async () => {
        const id = project().id;
        for (const t of documentTurns('Pasted text', NEW)) useADConversationStore.getState().addTurn(t);
        expect(askFor(getADTool('importScreenplay')!, { fileName: 'Pasted text', mode: 'new' })).toMatch(/as a NEW project/);
        const res = await approve('importScreenplay', { fileName: 'Pasted text', mode: 'new' });
        expect(project().id).not.toBe(id);
        expect(project().name).toBe("Rosie's Diner");
        expect(res.message).toMatch(/^Script imported as a new project "Rosie's Diner"/);
        // The export file is named after the screenplay title (concept title / project name), not the paste.
        expect(useScreenplayStore.getState().document?.title).toBe("Rosie's Diner");
    });
});

describe('the name is the script\'s title', () => {
    it('title page first, else the first scene heading\'s place, never a paste name', () => {
        expect(titleFromText('Title: The Long Night\nCredit: Written by\nAuthor: Ana\n\nINT. HALL - DAY')).toBe('The Long Night');
        expect(titleFromText('THE LONG NIGHT\n\nWritten by\nAna\n\nINT. HALL - DAY')).toBe('THE LONG NIGHT');
        const lines = [{ id: 'a', type: 'scene-heading' as const, text: "INT. ROSIE'S DINER - NIGHT" }];
        expect(scriptTitle(lines, 'The Long Night', 'Pasted text')).toBe('The Long Night');
        expect(scriptTitle(lines, '', 'Pasted text')).toBe("Rosie's Diner");
        expect(scriptTitle(lines, 'SCRIPT TITLE', 'Pasted text 2')).toBe("Rosie's Diner");
        expect(scriptTitle([], '', 'Pasted text')).toBe('Untitled script');
    });

    it('AD-FIX F4 (KR-16): a placeholder title page ("SCRIPT TITLE") is no title — no "the title page says <a heading place>" offer', async () => {
        const placeholder = await importScreenplayFile(new File([`Title: SCRIPT TITLE\nAuthor: Name of First Writer\n\n${NEW}`], 'x.fountain'), { mode: 'replace' });
        expect(placeholder.ok, placeholder.error).toBe(true);
        expect(placeholder.renameOffer).toBeUndefined(); // was "Rosie's Diner": the app's words, never the title page's
        expect(project().name).toBe('AD Full Run');
        const real = await importScreenplayFile(new File([`Title: The Long Night\n\n${NEW}`], 'y.fountain'), { mode: 'replace' });
        expect(real.renameOffer).toBe('The Long Night'); // a real title page still gets its ask
    });
});

describe('a Fountain title page is the title page, never action lines (live 2026-11-11: "Title: The Last Booth" as action)', () => {
    it('Title / Credit / Author / Draft date are read off; the script starts at the first scene; the title page shows them', async () => {
        const id = project().id;
        const paste = `Title: The Last Booth\nCredit: Written by\nAuthor: Ana Ruiz\nDraft date: 11/11/2026\n\n${NEW}`;
        for (const t of documentTurns('Pasted text', paste)) useADConversationStore.getState().addTurn(t);
        const res = await approve('importScreenplay', { fileName: 'Pasted text', mode: 'replace' });
        expect(res.ok, res.message).toBe(true);
        const lines = useScreenplayStore.getState().document?.lines ?? [];
        expect(lines.some((l) => /Title:|Credit:|Author:|Draft date:|The Last Booth|Ana Ruiz/.test(l.text)), 'no title-page key in the script').toBe(false);
        expect(lines[0]).toMatchObject({ type: 'scene-heading' });
        expect(scriptWords()).toBe(ws(NEW.split('\n').map((text) => ({ text }))));
        expect(project().id, 'replace keeps the project').toBe(id);
        // Owner 2026-11-11: a project the director NAMED keeps its name; the AD is told to ask.
        expect(project().name, 'a named project is never renamed on its own').not.toBe('The Last Booth');
        expect(res.message).toMatch(/title page says "The Last Booth".*ASK the director/);
        expect(project().writtenBy).toBe('Ana Ruiz');
        expect(useScreenplayStore.getState().document?.title).toBe('The Last Booth');
    });
    it('a file through the same importer reads the same title page', async () => {
        const r = await importScreenplayFile(new File([`Title:\n    _THE LAST BOOTH_\nAuthor: Ana\n\n${NEW}`], 'booth.fountain'), { mode: 'new' });
        expect(r.ok, r.error).toBe(true);
        expect(r.title).toBe('THE LAST BOOTH');
        expect((useScreenplayStore.getState().document?.lines ?? [])[0]).toMatchObject({ type: 'scene-heading' });
    });
});

describe('one shot count', () => {
    it('the import line, the AD result and the project say the same number — and the shot list does not change it', async () => {
        usePipelineUIStore.setState({ preferredDirectingStyle: 'dynamic' } as never);
        const res = await importScreenplayFile(new File([NEW], 'diner.fountain'), { mode: 'replace' });
        expect(res.ok).toBe(true);
        expect(res.shotCount).toBe(scriptCounts(project()).shotCount);
        const line = useADConversationStore.getState().turns.map((t) => t.content).filter((c) => c.startsWith('Script replaced')).pop();
        expect(line).toContain(`${res.shotCount} first-pass shot`);
        // The shot list re-runs the same action with its style: same number (H-RUN-53 said 5, then 6).
        materializeScenesFromScreenplay(useScreenplayStore.getState().document!.lines, {
            directingStyleId: 'dynamic', styleVector: usePipelineUIStore.getState().styleVector,
        });
        expect(scriptCounts(project()).shotCount).toBe(res.shotCount);
        usePipelineUIStore.setState({ preferredDirectingStyle: 'classical' } as never);
    });
});

describe('readers get the whole script', () => {
    beforeEach(async () => { await importScreenplayFile(new File([NEW], 'diner.fountain'), { mode: 'replace' }); });

    it('readScene and findInScript return a long action block whole (no cut at 80 / 240 characters)', async () => {
        const scene = await executeADTool({ tool: 'readScene', args: { scene: 1, from: 'project' } });
        expect(scene.status === 'done' && (scene.result.data as { text: string }).text).toContain(LONG_ACTION);
        const hit = await executeADTool({ tool: 'findInScript', args: { query: 'duffel', from: 'project' } });
        expect(hit.status === 'done' && (hit.result.data as { hits: { line: string }[] }).hits[0].line).toBe(LONG_ACTION);
    });

    it('readCoverage gives every script line whole', async () => {
        const out = await executeADTool({ tool: 'readCoverage', args: { scene: 1 } });
        expect(out.status, JSON.stringify(out)).toBe('done');
        const lines = (out.status === 'done' ? (out.result.data as { script: { text: string }[] }).script : []).map((l) => l.text);
        expect(lines).toContain(LONG_ACTION);
        expect(lines).toContain("Not for me you're not.");
    });

    it('scriptMap SHOWS the scene list (heading, length, who speaks) on the result line', async () => {
        const out = await executeADTool({ tool: 'scriptMap', args: { from: 'project' } });
        expect(out.status).toBe('done');
        if (out.status !== 'done') return;
        for (const said of [out.result.message, out.result.say!]) {
            expect(said).toMatch(/1\. INT\. ROSIE'S DINER - NIGHT — ~[\d.]+ p — SAL, MAYA/);
            expect(said).toMatch(/2\. EXT\. STREET - DAWN/);
        }
    });

    it('a feature-length map is paged loudly, never cut', async () => {
        const feature = Array.from({ length: 150 }, (_, i) => `INT. ROOM NUMBER ${i + 1} OF THE OLD HOTEL - NIGHT\n\nSAL\nHi.`).join('\n\n');
        for (const t of documentTurns('Pasted text', feature)) useADConversationStore.getState().addTurn(t);
        const one = await executeADTool({ tool: 'scriptMap', args: { from: 'dropped', fileName: 'Pasted text' } });
        const m = one.status === 'done' ? one.result.message.match(/of 150 shown — scriptMap startScene=(\d+)/) : null;
        expect(m, 'page 1 must say where page 2 starts').toBeTruthy();
        expect(one.status === 'done' && one.result.message.length).toBeLessThan(6000);
        const two = await executeADTool({ tool: 'scriptMap', args: { from: 'dropped', fileName: 'Pasted text', startScene: Number(m![1]) } });
        expect(two.status === 'done' && two.result.message).toMatch(new RegExp(`\\n${m![1]}\\. INT\\. ROOM NUMBER ${m![1]} `));
    });

    it('a reader that pages says so (a scene longer than one part is "part 1 of N")', async () => {
        const big = `INT. HALL - DAY\n\n${Array.from({ length: 60 }, (_, i) => `Line ${i} ${LONG_ACTION}`).join('\n\n')}`;
        for (const t of documentTurns('Pasted text', big)) useADConversationStore.getState().addTurn(t);
        const out = await executeADTool({ tool: 'readScene', args: { scene: 1, from: 'dropped', fileName: 'Pasted text' } });
        expect(out.status === 'done' && out.result.message).toMatch(/part 1 of \d+/);
    });
});

describe('classifyDocument knows the kind of document', () => {
    it('a one-line beat sheet is a beat sheet, and its beats land (H-RUN-12)', () => {
        const one = 'BEAT 1 — Maya arrives at the diner. BEAT 2 — Sal refuses her. BEAT 3 — She stays anyway.';
        const shape = classifyDocumentShape(one);
        expect(shape).toMatchObject({ shape: 'beatsheet', beatCount: 3 });
        expect(mapBeatsheet(one).beats.map((b) => b.title)).toEqual(['Maya arrives at the diner.', 'Sal refuses her.', 'She stays anyway.']);
    });
    it('"Beat N:" lines and numbered beats under a beat-sheet title are beat sheets', () => {
        expect(classifyDocumentShape('Beat 1: Arrival\nBeat 2: Refusal').shape).toBe('beatsheet');
        expect(classifyDocumentShape('Beat sheet\n1. Arrival\n2. Refusal\n3. She stays').shape).toBe('beatsheet');
    });
    it('treatments, outlines and screenplays', () => {
        const para = 'Maya arrives at a diner in the rain, soaked and tired, carrying everything she owns in one bag and a secret she has kept for years from everyone who ever cared about her.';
        expect(classifyDocumentShape(`${para}\n\n${para}`)).toEqual({ shape: 'prose', kind: 'treatment' });
        expect(classifyDocumentShape('TREATMENT\nA short film about a diner.')).toEqual({ shape: 'prose', kind: 'treatment' });
        expect(classifyDocumentShape('1. Maya arrives\n2. Sal refuses\n3. She stays')).toEqual({ shape: 'prose', kind: 'outline' });
        expect(classifyDocumentShape(NEW).shape).toBe('screenplay');
    });
});
