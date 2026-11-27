// @vitest-environment jsdom
/* LOCK — FIX P1 (Klotho check 11, 2026-11-18; ~/StoryTown/handoffs/klotho-check-11-2026-11-18.md, KC11-1…KC11-8).
   No paid call — pure functions, the stores, a stubbed price door.
     KC11-7  THE engines usable for a shot (`shotEngines`) — an Ingredients shot takes MiniMax H3 Max Reference + Higgsfield
             through makeSegment's engine check (by id, plain name, and a wrong id said by its name); a First frame only
             engine is refused with the plain reason; a First frame shot takes MiniMax H3 / Kling 4.0
     KC11-1  the canvas card's job word follows Start from (CardPicker `display`)
     KC11-2/3 the Resolution rows say "made at …" on the row; with a take, the take's real pixels (`takeMadeSize`), never
             "exact size shown after the first take" on every row; the pay card's size = the same function, never a shape
     KC11-4  the started line's wait = the engine list's (`pastRunsWait`); "usually a few minutes" with real runs is held
     KC11-6  "Shot X is making on …" beside the pay card / a refused make is held
     KC11-8  EVERY can't-use-engine claim is checked against the shot's usable list
     KC11-5  bibleStatus' step row = the fact only (never "Ask the director … End your reply with …") */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';

vi.mock('@/lib/studio-bridge/browser-truth', () => {
    const ctx = () => ({ keyBag: new Set(['falKey', 'higgsfieldKey', 'runwayKey']), gpuReachable: false, today: '2026-11-18' });
    return { browserTruthContext: ctx, browserTruthContextNow: async () => ctx() };
});
vi.mock('@/lib/assistant-director/ad-job-quote', async (orig) => ({ ...(await orig<object>()), quoteVideoJob: async () => ({ usd: 1, sizeText: null }) }));

import { MENU_MODELS, CAPABILITY_MAP } from '@/lib/menu-models';
import type { KeyName } from '@/lib/capability-map';
import { shotEngines, rankShotModels } from '@/lib/shot-video-plan';
import { videoCell, takeMadeSize, cellSizeWords, noToolWords } from '@/components/vpb/ltx/video-cell';
import { switchShotPickTo, unknownEngineWords } from '@/lib/assistant-director/ad-muybridge-tools';
import { resolutionChoices, resolutionBoxWords } from '@/components/vpb/SegmentSettings';
import { CardPicker } from '@/components/vpb/MuybridgePicker';
import { useSegments } from '@/stores/segment-store';
import { useProjectStore } from '@/stores/project-store';
import { startedResult, pastRunsWait } from '@/lib/assistant-director/ad-background-job';
import { waitCatch, engineFitCatch, checkGrounded } from '@/lib/assistant-director/ad-honesty-grounded';
import { askLeadIn, claimsRunning } from '@/lib/assistant-director/ad-honesty';
import { bibleStatus } from '@/lib/assistant-director/ad-bible-tools';
import { stepLine } from '@/lib/assistant-director/ad-loop';
import type { LedgerRun } from '@/lib/job-status/job-status';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const src = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const KEYS = new Set<KeyName>(['fal', 'higgsfield']);
const id = (m: { manifestId: string; modelId: string }) => `${m.manifestId}|${m.modelId}`;
const REF = 'fal-minimax-h3-max-ref|minimax-h3-max';
const HIGGS = 'higgsfield|higgsfield/cinema-studio/4.0';
const SEG = { id: 'seg-p1', job: 'text-to-video' as const, duration: 5, aspect: '21:9', prompt: 'The conductor raises the wand', status: 'idle' };
const putShot = (startFrom: 'first-frame' | 'ingredients') => useSegments.setState({ segments: [{ ...SEG, startFrom } as never] });

describe('FIX P1 · KC11-7 — ONE list of engines usable for a shot', () => {
    it('shotEngines: Ingredients = the tool engines only (MiniMax H3 Max Reference, Higgsfield — never FLUX 3 Max), each at its OWN mode', () => {
        const rows = shotEngines(MENU_MODELS, { job: 'text-to-video', startFrom: 'ingredients' }, KEYS, 5);
        const ids = rows.map((r) => id(r.model));
        expect(ids).toContain(REF);
        expect(ids).toContain(HIGGS);
        expect(ids).not.toContain('fal-flux-3-max|flux-3-max');
        expect(rows.find((r) => id(r.model) === REF)!.spec.job).toBe('image-to-video'); // its references mode = the job sent
        // the panel's list (rankShotModels) starts with exactly these engines
        expect(rankShotModels(MENU_MODELS, { job: 'text-to-video', startFrom: 'ingredients' }, KEYS, 5).slice(0, ids.length).map((r) => id(r.model))).toEqual(ids);
    });
    it('the pay card / run decider (videoCell) on an Ingredients shot takes MiniMax H3 Max Reference by id, plain name and a wrong id', async () => {
        for (const want of [REF, 'MiniMax H3 Max Reference', 'fal-minimax-h3-max-reference', HIGGS]) {
            const c = await videoCell({ job: 'text-to-video', want, seconds: 5, aspect: '21:9', startFrom: 'ingredients' });
            if ('error' in c) throw new Error(`${want}: ${c.error}`);
            expect([REF, HIGGS]).toContain(c.pick);
        }
    });
    it('makeSegment\'s engine check (switchShotPickTo) on an Ingredients shot: accepts them; refuses FLUX 3 Max with the plain reason', async () => {
        putShot('ingredients');
        for (const engine of [REF, 'MiniMax H3 Max Reference', 'fal-minimax-h3-max-reference', HIGGS, 'Higgsfield Cinema Studio 4.0']) {
            expect(await switchShotPickTo({ segmentId: SEG.id, engine }, { dryRun: true }), engine).toBeNull();
        }
        const no = await switchShotPickTo({ segmentId: SEG.id, engine: 'FLUX 3 Max' }, { dryRun: true });
        expect(no).toMatch(/^FLUX 3 Max has no Ingredients mode — it can't make this shot/);
        expect(no).not.toMatch(/text to video/i);
        expect(no).not.toMatch(/FLUX 3 Max \(/); // the "Ready for" list never offers it
        expect(noToolWords('FLUX 3 Max', 'ingredients')).toMatch(/no Ingredients mode/);
        expect(await unknownEngineWords('FLUX 3 Max', { job: 'text-to-video', tool: 'ingredients', rows: [] })).toMatch(/FLUX 3 Max has no Ingredients mode/);
    });
    it('a First frame shot accepts MiniMax H3 and Kling 4.0 (image to video)', async () => {
        putShot('first-frame');
        for (const engine of ['fal-minimax-h3|minimax-h3', 'MiniMax H3 · fal.ai', 'fal-kling-v4|kling-v4']) {
            expect(await switchShotPickTo({ segmentId: SEG.id, engine }, { dryRun: true }), engine).toBeNull();
        }
        expect(await switchShotPickTo({ segmentId: SEG.id, engine: 'Higgsfield Cinema Studio 4.0' }, { dryRun: true })).toMatch(/has no First frame mode/);
    });
    it('every door reads the one list: setVideoEngine / listVideoEngines (engineContext) and the ranking', () => {
        const t = src('src/lib/assistant-director/ad-muybridge-tools.ts');
        expect(t).toMatch(/const ranked = tool \? shotEngines\(CAPABILITY_MAP, full!, ctx, seconds, shotShape\(/); // GUARD Q2: + the shot's shape
        expect(t).toMatch(/startFrom: tool \}/); // switchShotPickTo passes the Start from to videoCell
        expect(src('src/components/vpb/ltx/video-cell.ts')).toMatch(/tool \? shotEngines\(CAPABILITY_MAP/);
    });
});

describe('FIX P1 · KC11-1 — the card\'s job word follows Start from', () => {
    it('CardPicker shows `display` even when the value has a row; SegmentCard passes the Start from\'s label there', async () => {
        const host = document.createElement('div'); document.body.appendChild(host);
        const root = createRoot(host);
        await act(async () => {
            root.render(<CardPicker value="text-to-video" rows={[{ value: 'text-to-video', label: 'Text to Video' }]} label="Text to Video" display="Reference to Video" onPick={() => {}} />);
        });
        expect(host.textContent).toContain('Reference to Video');
        expect(host.textContent).not.toContain('Text to Video');
        await act(async () => root.unmount());
        expect(src('src/components/vpb/SegmentCard.tsx')).toMatch(/display=\{startFromJob\(seg\)\?\.label/);
    });
});

describe('FIX P1 · KC11-2/3 — Resolution: visible "made at", the take\'s real size, one size function', () => {
    const m = MENU_MODELS.find((x) => id(x) === 'fal-minimax-h3|minimax-h3')!;
    it('an off size says what it is made at ON the row; no take → as before', () => {
        const rows = resolutionChoices(m.jobs[0], m.manifestId, '1080p', false, m.modelId, '21:9');
        const film = rows.find((r) => r.value === '')!;
        expect(film.off).toBe(true);
        expect(film.label).toMatch(/^1080p · made at 768p$/);
        expect(film.why).toMatch(/^1080p isn't made by this engine — it will be made at 768p/);
    });
    it('with a take on this engine: the made size says its real pixels, and no row repeats "exact size shown after the first take"', () => {
        const rows = resolutionChoices(m.jobs[0], m.manifestId, '1080p', false, m.modelId, '21:9', undefined, { px: '1568×672', value: '' });
        expect(rows.find((r) => r.value === '')!.label).toBe('1080p · made at 1568×672');
        expect(rows.some((r) => r.label === '1568×672')).toBe(true); // the 768p row itself
        for (const r of rows) expect(r.label).not.toMatch(/exact size shown after the first take/);
        expect(resolutionBoxWords(rows, '', '1080p', { model: m }, '1568×672').under).toBe('1568×672 made');
    });
    it('takeMadeSize: only a take THIS engine made, only real pixels', () => {
        expect(takeMadeSize({ Model: 'MiniMax H3 · fal.ai', Resolution: '1568×672' }, 'MiniMax H3')).toBe('1568×672');
        expect(takeMadeSize({ Model: 'MiniMax H3 Max · fal.ai', Resolution: '1568×672' }, 'MiniMax H3')).toBeNull();
        expect(takeMadeSize({ Model: 'MiniMax H3', Resolution: '1080p (asked)' }, 'MiniMax H3')).toBeNull();
    });
    it('the pay card: the take\'s pixels where a size goes ("made at 1568×672"); never a shape ("made at 21:9")', async () => {
        const take = { Model: 'MiniMax H3 · fal.ai', Resolution: '1568×672' };
        const c = await videoCell({ job: 'text-to-video', want: 'fal-minimax-h3|minimax-h3', seconds: 5, resolution: '1080p', aspect: '21:9', take });
        if ('error' in c) throw new Error(c.error);
        expect(cellSizeWords(c)).toBe('1568×672');
        expect(c.notes.join(' ')).toMatch(/doesn't make 1080p — it will be made at 1568×672/);
        const bare = await videoCell({ job: 'text-to-video', want: 'fal-minimax-h3|minimax-h3', seconds: 5, resolution: '1080p', aspect: '21:9' });
        if ('error' in bare) throw new Error(bare.error);
        expect(bare.notes.join(' ')).not.toMatch(/made at 21:9/);
        expect(bare.notes.join(' ')).toMatch(/made at 768p/);
        expect(cellSizeWords(bare)).toMatch(/^768p at 21:9 · /);
        expect(src('src/lib/assistant-director/ad-budget.ts')).toMatch(/shotTakeRecords\(saved\)/); // GUARD Q2 (KC12-2): every take
    });
    it('the greyed row is visibly grey: an offered row wears the full menu text colour (ONE MENU LOOK block)', () => {
        expect(src('src/styles/st-design.css')).toMatch(/\.st-ctx button\[role='option'\]:not\(:disabled\):not\(\[aria-selected='true'\]\) \{ color: var\(--st-menu-tx\); \}/);
    });
});

describe('FIX P1 · KC11-4 — one wait: the started line says the engine list\'s wait', () => {
    const run = (s: number): LedgerRun => ({ channel: 'video', task: 'video', provider: 'fal', success: true, model: 'minimax-h3', latencyMs: s * 1000, waitMs: s * 1000, waitKind: 'finished', timestamp: Date.now() });
    it('one past run: the started line = pastRunsWait\'s words, never "a few minutes"', () => {
        const words = pastRunsWait([run(70)], ['minimax-h3']).words;
        const r = startedResult({ what: 'Shot 1C', engine: 'MiniMax H3 · fal.ai', jobId: 'j', pastWait: words }, new Promise(() => {}));
        expect(r.say).toContain(`(${words})`);
        expect(r.say).not.toMatch(/a few minutes/);
        expect(src('src/lib/assistant-director/ad-muybridge-tools.ts')).toMatch(/const pastWait = job\?\.estimateS \? undefined : await pastWaitFor\(segmentId\)/);
    });
    it('"usually a few minutes" for an engine with real runs is held; with no runs it stays', () => {
        const reply = 'Shot 1C will be ready soon on MiniMax H3 — usually a few minutes.';
        const app = (wait: string) => ({ engineRuns: { 'MiniMax H3': { wait, runs: 1, here: 1, gpu: false } } });
        expect(waitCatch(reply, [], app('your one past run took about a minute — too few runs for a usual wait'))?.fact).toMatch(/about a minute/);
        expect(waitCatch(reply, [], app('no past runs — usually a few minutes'))).toBeUndefined();
    });
});

describe('FIX P1 · KC11-6 — "is making" before the OK is held', () => {
    const line = 'Shot 1C is making on MiniMax H3 · fal.ai — a 5-second clip (usually a few minutes).';
    it('askLeadIn holds the "is making" line beside the pay card (it is waiting for the OK)', () => {
        const lead = askLeadIn(`${line} I'll tell you when it lands.`, 'Make Shot 1C with MiniMax H3? Go ahead?');
        expect(lead.heldBack).toContain(line);
        expect(lead.kept).not.toMatch(/is making/);
        expect(lead.kind).toBe('promised-before-ok');
    });
    it('claimsRunning: a running claim yes; a negation / question no', () => {
        expect(claimsRunning(line)).toBe(true);
        expect(claimsRunning('Shot 1A is being made now.')).toBe(true);
        expect(claimsRunning("Shot 1C isn't making yet.")).toBe(false);
        expect(claimsRunning('Is Shot 1C making?')).toBe(false);
        expect(src('src/lib/assistant-director/ad-loop.ts')).toMatch(/\(isClaim\(x\) && !isCurrentEngineClaim\(x, engines\)\) \|\| claimsRunning\(x\)/); // a refused make too
    });
});

describe('FIX P1 · KC11-8 — every engine claim is checked, not just the first true one', () => {
    const app = { engines: MENU_MODELS.map((m) => m.name), shotEngines: { '1A': 'Kling 4.0 Flash' },
        shotUsable: { '1A': ['Kling 4.0 Flash', 'MiniMax H3 Max Reference', 'Higgsfield Cinema Studio 4.0'] } };
    it('"It can\'t take … MiniMax H3 Max Reference" on an Ingredients shot → held, even after a true sentence', () => {
        const reply = "Shot 1A is set to Kling 4.0 Flash, which is a Reference to Video engine. It can't take a text-to-video engine like MiniMax H3 Max Reference.";
        const c = engineFitCatch(reply, app)!;
        expect(c.sentence).toMatch(/can't take/);
        expect(c.fact).toMatch(/MiniMax H3 Max Reference can make Shot 1A/);
        expect(checkGrounded(reply, [], app)?.sentence).toBe(c.sentence);
    });
    it('a TRUE can\'t (FLUX 3 Max isn\'t on 1A\'s list) passes', () => {
        expect(engineFitCatch("Shot 1A can't use FLUX 3 Max.", app)).toBeUndefined();
    });
});

describe('FIX P1 · KC11-5 — the step row is the director\'s fact, never the AD-only hint', () => {
    beforeEach(() => {
        useProjectStore.setState({ project: { id: 'p-p1', scenes: [], shotRows: [],
            bibleEntities: [{ id: 'e1', name: "CONDUCTOR'S WAND", type: 'object', description: 'A slim ebony baton' }] } as never });
    });
    it('bibleStatus: the AD still gets "Which should I make …"; the step row does not', async () => {
        const r = await bibleStatus.run({}, undefined as never);
        expect(r.message).toMatch(/End your reply with/);
        const row = stepLine('bibleStatus', r);
        expect(row).toMatch(/still need a picture/);
        expect(row).not.toMatch(/Ask the director|End your reply with/);
    });
});

// ponytail: CAPABILITY_MAP is imported so a renamed export fails here first (the doors read it)
void CAPABILITY_MAP;
