/* AD-CRASH-1 — the five code crashes the owner's "Where the AD struggles" list showed, each pinned:
   1. listVideoEngines → "j.replace is not a function" (a non-string job reached the words helper)
   2. setPictureSettings → "getProvider is not a function" (a name the registry never exported)
   3. bibleStatus → "Failed to fetch" (the continuity eye's fetch rejected; the request was over-big)
   4. makeShotBackgroundCrop → "THREE.WebGLRenderer: Error creating WebGL context" ×3
   5. any raw JS error text → ONE plain line + ONE bug report, in ad-executor. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import path from 'path';

const sendBugReport = vi.fn(async (_: { text: string; via: string }) => ({ ok: true as const, messageId: 'm1' }));
vi.mock('@/lib/reports/client', () => ({ sendBugReport: (x: { text: string; via: string }) => sendBugReport(x) }));

import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { isCodeCrash, crashLine, crashReportText, __resetCrashReportsForTests } from '@/lib/assistant-director/ad-crash-words';
import { NEXT_MOVE } from '@/lib/assistant-director/ad-errors';
import { listVideoEngines } from '@/lib/assistant-director/ad-muybridge-tools';
import { setPictureSettings } from '@/lib/assistant-director/ad-picture-models';
import { askContinuityEye, unreachableLine } from '@/lib/assistant-director/ad-continuity';
import { capPictures, MAX_CONTINUITY_PICTURES, picturesChars, REQUEST_BUDGET_CHARS } from '@/lib/continuity-check-limits';
import { startRenderer, NO_WEBGL_WORDS, __resetWebglLatchForTests, webglKnownOff } from '@/lib/set3d/render-set-view';
import { useEditorPrefsStore } from '@/stores/editor-prefs-store';

/* ── 1 ── */
describe('1 · listVideoEngines never hands a non-string job to the words helper', () => {
    for (const job of [false, 0, 42, ['text-to-video'], { job: 'x' }, null, '']) {
        it(`job = ${JSON.stringify(job)} → defaults to text-to-video, no throw`, async () => {
            const r = await listVideoEngines.run({ job } as Record<string, unknown>);
            expect(r.message).not.toMatch(/is not a function/);
            expect((r.data as { job: string }).job).toBe('text-to-video');
        });
    }
    it('no file in the AD keeps the `(typeof x === "string" && x) ?? default` trap (false is not nullish)', () => {
        const dir = 'src/lib/assistant-director';
        const trap = /\(typeof [\w.]+(?:\[[^\]]+\])? === 'string' && [\w.]+(?:\[[^\]]+\])?\) \?\?/;
        const hits = readdirSync(dir).filter((f) => f.endsWith('.ts')).filter((f) => trap.test(readFileSync(path.join(dir, f), 'utf8')));
        expect(hits).toEqual([]);
    });
});

/* ── 2 ── */
describe('2 · setPictureSettings runs (its registry name exists)', () => {
    it('lists a model\'s settings without a code crash', async () => {
        const { PICTURE_SPECS } = await import('@/lib/picture-settings');
        const id = Object.keys(PICTURE_SPECS)[0];
        expect(id).toBeTruthy();
        const r = await setPictureSettings.run({ modelName: id });
        expect(r.message).not.toMatch(/is not a function/);
        expect(r.ok).toBe(true);
        expect((r.data as { modelId: string }).modelId).toBe(id);
    });
    it('an unknown name is a plain refusal listing real names (still no crash)', async () => {
        // model-names-1: a MODEL name now finds its door's settings ("Recraft V4 Pro" → fal-recraft-v4), so the unknown is truly unknown.
        const r = await setPictureSettings.run({ modelName: 'Imaginary Engine 9' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/No picture model called "Imaginary Engine 9"/);
    });
});

/* ── 3 ── */
describe('3 · the continuity eye (bibleStatus lookAtAll) never throws "Failed to fetch"', () => {
    const realFetch = globalThis.fetch;
    afterEach(() => { globalThis.fetch = realFetch; });
    it('a fetch that rejects → ok:false, plain words, nothing claimed', async () => {
        globalThis.fetch = vi.fn(async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch;
        const r = await askContinuityEye('bible', [{ label: 'a', dataUrl: 'data:image/jpeg;base64,AA' }, { label: 'b', dataUrl: 'data:image/jpeg;base64,AA' }], '');
        expect(r.ok).toBe(false);
        expect(r.message).toBe(unreachableLine());
        expect(r.message).not.toMatch(/Failed to fetch|TypeError/);
    });
    it('a 413 from the host → "too big to send", never a code', async () => {
        globalThis.fetch = vi.fn(async () => new Response('Request Entity Too Large', { status: 413 })) as unknown as typeof fetch;
        const r = await askContinuityEye('bible', [{ label: 'a', dataUrl: 'data:image/jpeg;base64,AA' }], '');
        expect(r).toMatchObject({ ok: false, message: "The continuity check didn't run: the pictures were too big to send in one go." });
    });
    it('the client sends at most what the route reads; shot/card keep the checked LAST picture', () => {
        const twelve = Array.from({ length: 12 }, (_, i) => i);
        expect(capPictures('bible', twelve)).toEqual({ pics: twelve.slice(0, MAX_CONTINUITY_PICTURES), left: 4 });
        const shot = capPictures('shot', twelve);
        expect(shot.pics).toHaveLength(MAX_CONTINUITY_PICTURES);
        expect(shot.pics[shot.pics.length - 1]).toBe(11);
        expect(capPictures('bible', [1, 2])).toEqual({ pics: [1, 2], left: 0 });
    });
    it('the route reads the same cap (one number, two doors)', () => {
        const src = readFileSync('src/app/api/continuity-check/route.ts', 'utf8');
        expect(src).toMatch(/slice\(0, MAX_CONTINUITY_PICTURES\)/);
    });
    it('8 pictures at 1024 px (~300 KB each) fit the request budget', () => {
        const pics = Array.from({ length: 8 }, (_, i) => ({ label: `p${i}`, dataUrl: 'x'.repeat(300_000) }));
        expect(picturesChars(pics)).toBeLessThan(REQUEST_BUDGET_CHARS);
    });
});

/* ── 4 ── */
describe('4 · no WebGL → the plain line once, no retry loop, never three.js text', () => {
    beforeEach(() => __resetWebglLatchForTests());
    it('the first failure says the plain line; later calls do not make another context', () => {
        const make = vi.fn(() => { throw new Error('THREE.WebGLRenderer: Error creating WebGL context.'); });
        expect(() => startRenderer(make)).toThrow(NO_WEBGL_WORDS);
        expect(() => startRenderer(make)).toThrow(NO_WEBGL_WORDS);
        expect(() => startRenderer(make)).toThrow(NO_WEBGL_WORDS);
        expect(make).toHaveBeenCalledTimes(1);
        expect(webglKnownOff()).toBe(true);
    });
    it('the words are the card\'s plain words and carry no code text', () => {
        expect(NO_WEBGL_WORDS).toMatch(/^This browser can't draw the 3D set — the background crop needs it\./);
        expect(NO_WEBGL_WORDS).not.toMatch(/THREE|WebGLRenderer|context/);
    });
    it('a working maker passes through', () => {
        expect(startRenderer(() => 7)).toBe(7);
    });
});

/* ── 5 ── */
describe('5 · raw code errors → one plain line + one bug report (ad-executor, one place)', () => {
    const g = globalThis as { window?: unknown };
    const hadWindow = 'window' in g;
    beforeEach(() => {
        __resetCrashReportsForTests();
        sendBugReport.mockClear();
        if (!hadWindow) g.window = globalThis;
        useEditorPrefsStore.setState({ sendErrorReports: true });
    });
    afterEach(() => { vi.restoreAllMocks(); if (!hadWindow) delete g.window; });

    it('crash words are caught; honest failures are not (false-positive probe)', () => {
        for (const m of ['j.replace is not a function', "Cannot read properties of undefined (reading 'id')", 'undefined is not an object (evaluating \'a.b\')',
            'getProvider is not a function', 'TypeError: x is null', 'ReferenceError: foo is not defined', "can't access property \"x\", y is undefined"]) {
            expect(isCodeCrash(m), m).toBe(true);
        }
        for (const m of ['There is no shot "seg-1". Use readTimeline for the shot ids.', 'No picture model called "Recraft V4 Pro" has settings on record.',
            "That engine can't make a text to video shot.", 'The Writer\'s Room is empty for this project.', 'Missing required parameter "text".',
            'Add a key in Settings → Keys.', 'The 3D set view came out blank — 3D graphics may be off in this browser.', NO_WEBGL_WORDS,
            unreachableLine(), 'Seedance is not available on this plan.', 'The function of this shot is not defined in the script yet.']) {
            expect(isCodeCrash(m), m).toBe(false);
        }
    });

    it('a thrown TypeError: the director reads the plain line, the team gets ONE report', async () => {
        const tool = getADTool('listVideoEngines')!;
        vi.spyOn(tool, 'run').mockRejectedValue(new TypeError('j.replace is not a function'));
        const out = await executeADTool({ tool: 'listVideoEngines', args: { job: 'text-to-video', note: 'sk-ant-abcdefghijklmnop1234567890' } });
        expect(out.status).toBe('error');
        const r = (out as { result: { message: string; errorKind?: string } }).result;
        expect(r.errorKind).toBe('app-crash');
        expect(r.message).toBe(crashLine(tool.label, 'sent'));
        expect(r.message).not.toMatch(/replace|is not a function|TypeError|Tool "/);
        expect(sendBugReport).toHaveBeenCalledTimes(1);
        const sent = sendBugReport.mock.calls[0][0];
        expect(sent.via).toBe('ad');
        expect(sent.text).toMatch(/listVideoEngines/);
        expect(sent.text).toMatch(/j\.replace is not a function/);
        expect(sent.text).toMatch(/names only\): job, note/);
        expect(sent.text).not.toMatch(/sk-ant|text-to-video/); // arg VALUES never go out

        // The same crash again → no second report; the line says it's already reported.
        const again = await executeADTool({ tool: 'listVideoEngines', args: {} });
        expect((again as { result: { message: string } }).result.message).toBe(crashLine(tool.label, 'already-sent'));
        expect(sendBugReport).toHaveBeenCalledTimes(1);
    });

    it('a crash a tool\'s own guard returned as ok:false is mapped too (the WebGL/guard path)', async () => {
        const tool = getADTool('listVideoEngines')!;
        vi.spyOn(tool, 'run').mockResolvedValue({ ok: false, message: "Cannot read properties of undefined (reading 'rows')" });
        const out = await executeADTool({ tool: 'listVideoEngines', args: {} });
        const r = (out as { result: { message: string; errorKind?: string } }).result;
        expect(r.errorKind).toBe('app-crash');
        expect(r.message).not.toMatch(/Cannot read/);
    });

    it('an honest refusal is left alone (no report)', async () => {
        const tool = getADTool('listVideoEngines')!;
        vi.spyOn(tool, 'run').mockResolvedValue({ ok: false, message: 'There is no shot "seg-9". Use readTimeline for the shot ids.' });
        const out = await executeADTool({ tool: 'listVideoEngines', args: {} });
        expect((out as { result: { message: string } }).result.message).toMatch(/There is no shot/);
        expect(sendBugReport).not.toHaveBeenCalled();
    });

    it('reports switched off in Settings → nothing sent, and the line says so', async () => {
        useEditorPrefsStore.setState({ sendErrorReports: false });
        const tool = getADTool('listVideoEngines')!;
        vi.spyOn(tool, 'run').mockRejectedValue(new TypeError('x.map is not a function'));
        const out = await executeADTool({ tool: 'listVideoEngines', args: {} });
        expect((out as { result: { message: string } }).result.message).toBe(crashLine(tool.label, 'reports-off'));
        expect(sendBugReport).not.toHaveBeenCalled();
    });

    it('a failed send is said plainly — never "reported"', async () => {
        sendBugReport.mockRejectedValueOnce(new Error("Couldn't send the report — no connection to StoryTown."));
        const tool = getADTool('listVideoEngines')!;
        vi.spyOn(tool, 'run').mockRejectedValue(new TypeError('y.map is not a function'));
        const out = await executeADTool({ tool: 'listVideoEngines', args: {} });
        const msg = (out as { result: { message: string } }).result.message;
        expect(msg).toMatch(/I couldn't send the bug report: Couldn't send the report — no connection to StoryTown\./);
        expect(msg).not.toMatch(/I sent a bug report/);
    });

    it('the report text scrubs key-shaped strings out of the error words', () => {
        const t = crashReportText('x', 'X', 'boom sk-proj-ABCDEFGHIJKLMNOPQRSTUV is not a function', ['a', 'b c']);
        expect(t).not.toMatch(/sk-proj-ABCDEF/);
        expect(t).toMatch(/names only\): a$/m);
    });

    it('the model is told what to do with an app crash', () => {
        expect(NEXT_MOVE['app-crash']).toMatch(/Do not call the same tool again/);
    });
});
