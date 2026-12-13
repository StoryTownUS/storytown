// @vitest-environment jsdom
/* LOCK — AD-FIX K2 (owner 2026-11-17): clean-up after the live First frame | Ingredients test (MiniMax, record
   ~/StoryTown/handoffs/minimax-two-tools-2026-11-17.md, MT-1…MT-11). The owner law stays: Start from = TWO LOCKED TOOLS,
   the director picks, the app enforces. No paid call — pure functions, built asks and one render.
     1. MT-3  "First frame." answering the AD's question = the go-ahead for the make asked one message before
     2. MT-1/4/5/6  never pick a tool unasked; a question is never "job not started"; an "ask the director" stop is a
        choice waiting (not a failed step) and its chat words carry no tool names
     3. MT-7/8  Ingredients shows Ingredients facts only (pay card shape line; Properties Frames / References rows)
     4. MT-2/9  each take says the engine it was MADE on; "made on X" and wait words are checked
     5. MT-10/11  the engine menu row is two lines; one plain Bell line per finished video */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@/lib/studio-bridge/key-access', async (orig) => ({ ...(await orig<object>()), runGate: () => ({ allowed: true, truth: null, reason: '' }) }));
vi.mock('@/lib/capability-keys', async (orig) => ({ ...(await orig<object>()), userKeySet: () => new Set(['fal']) }));
vi.mock('@/lib/studio-bridge/browser-truth', () => {
    const ctx = () => ({ keyBag: new Set(['falKey']), gpuReachable: false, today: '2026-11-17' });
    return { browserTruthContext: ctx, browserTruthContextNow: async () => ctx() };
});
vi.mock('@/lib/assistant-director/ad-recorder', async (orig) => ({ ...(await orig<object>()), recordAD: () => 'r1' }));

import { askedWords, unaskedSpend, answersStartQuestion, asksDirector, stepLine, type ADLoopTurn } from '@/lib/assistant-director/ad-loop';
import { askDirectorStart, startFromPrecheck, noteHeldMake, heldMakeHint, setStartFrom, makeSegment } from '@/lib/assistant-director/ad-muybridge-tools';
import { isAskDirector, askDirectorSay } from '@/lib/assistant-director/ad-errors';
import { tickJob, unfinishedLine, jobOf } from '@/lib/assistant-director/ad-job';
import { planInputLines, type ShotVideoPlan } from '@/lib/shot-video-plan';
import { endpointEngineName } from '@/components/vpb/ltx/shot-video-plan-now';
import { videoCell } from '@/components/vpb/ltx/video-cell';
import { shotLines, takeFactsWords, buildTimelineSnapshot, type EditorStateLike } from '@/components/vpb/ltx/muybridge-handle';
import { takeEngineCatch, waitCatch } from '@/lib/assistant-director/ad-honesty-grounded';
import { waitWords, startedResult, videoMadeLine, landLater } from '@/lib/assistant-director/ad-background-job';
import { CardPicker, menuRowClass, TAGGED_MENU_WIDTH } from '@/components/vpb/MuybridgePicker';
import type { Segment } from '@/lib/segments';
import type { ADReceipt } from '@/lib/assistant-director/ad-honesty';

const dir = (content: string): ADLoopTurn => ({ role: 'user', content });
const ad = (content: string): ADLoopTurn => ({ role: 'assistant', content });

/* The record's own turns (record.txt 02:15:49 → 02:16:39). */
const RECORD: ADLoopTurn[] = [
    dir("Make shot 1B's video on MiniMax H3 Max, 5 seconds."),
    ad("You're in Klotho Rerun 5. Shot 1B is already made on MiniMax H3 Max (take 1). Do you want a new take on that engine, or switch to a different one?"),
    dir('Yes, make a new take of shot 1B on MiniMax H3 Max, 5 seconds.'),
    ad("You're in Klotho Rerun 5's chat now. Shot 1B is already made on MiniMax H3 Max (take 2 is showing).\n\nTo make a new take, I need: **First frame or Ingredients?**"),
    dir('First frame.'),
];

describe('AD-FIX K2 · 1. MT-3 one answer, one go', () => {
    it('the record: "First frame." after the AD asked → the make asked one message before is NOT held by the spend guard', () => {
        const asked = askedWords(RECORD);
        expect(asked).toContain('make a new take of shot 1B');
        expect(unaskedSpend('makeSegment', asked)).toBeNull();
    });
    it('the answer only counts when the AD asked the Start from question and the earlier message asked a make', () => {
        expect(answersStartQuestion('Ingredients.', 'Which one: **First frame or Ingredients?**')).toBe(true);
        expect(answersStartQuestion('First frame.', 'Want a new take?')).toBe(false);
        // the AD asked, but the director's earlier message never asked for a video → still held
        const noMake = [dir('Pick take 2.'), ad('First frame or Ingredients?'), dir('First frame.')];
        expect(unaskedSpend('makeSegment', askedWords(noMake))).toBe('a video');
    });
    it('the held make is handed back: setStartFrom after a refused makeSegment tells the brain to put the card up now (brain-only)', () => {
        noteHeldMake({ segmentId: 'seg-1b' }, askDirectorStart('MiniMax H3 Max'));
        const hint = heldMakeHint('seg-1b');
        expect(hint).toMatch(/IS the go-ahead: call makeSegment/);
        expect(heldMakeHint('seg-1b')).toBe(''); // once
        noteHeldMake({ segmentId: 'seg-1c' }, 'Say what happens in the shot (prompt). Nothing was spent.');
        expect(heldMakeHint('seg-1c')).toBe('');
    });
});

describe('AD-FIX K2 · 2. MT-1 / MT-4 / MT-5 / MT-6', () => {
    it('MT-1: both doors tell the brain never to pick a tool itself; the app still refuses a guess', () => {
        expect(setStartFrom.description).toMatch(/NEVER call it to pick a tool yourself/);
        const p = makeSegment.params?.find((x) => x.id === 'startFrom');
        expect(p?.description).toMatch(/NEVER pick it yourself/);
        const args: Record<string, unknown> = { segmentId: 'seg-1b', startFrom: 'first-frame' };
        expect(startFromPrecheck(args, 'Yes, make a new take of shot 1B on MiniMax H3 Max, 5 seconds.')).toMatch(/^Ask the director/);
        expect(startFromPrecheck({ segmentId: 'seg-1b', startFrom: 'first-frame' }, 'First frame.')).toBeNull();
    });
    it('MT-4: a reply that asks the director anything is a question, never "job not started" (the record\'s reply)', () => {
        expect(asksDirector('First frame or Ingredients for Shot 1B?\n\n- **First frame** = only the storyboard picture\n- **Ingredients** = only the Story Bible pictures')).toBe(true);
        expect(asksDirector('To make a new take, I need: **First frame or Ingredients?**')).toBe(true);
        expect(asksDirector('Shot 1B is making on MiniMax H3 Max.')).toBe(false);
        expect(asksDirector('Running it:\n```ad-action\n{"tool":"x","args":{"q":"why?"}}\n```')).toBe(false);
    });
    it('MT-5: the app\'s own "ask the director" stop is "waiting for your choice" on the Job line, and a later success finishes it', () => {
        const move = 9_001;
        tickJob(move, 'makeSegment', 'failed', 'a1', true, 'makeSegment seg-1b', 'Make a shot', true, true);
        tickJob(move, 'setStartFrom', 'failed', 'a2', false, 'setStartFrom seg-1b', 'Choose how a shot starts', true, true);
        const line = unfinishedLine(jobOf(move))!;
        expect(line).toMatch(/Make a shot \(waiting for your choice\)/);
        expect(line).not.toMatch(/failed/);
        tickJob(move, 'setStartFrom', 'done', 'a3', false, 'setStartFrom seg-1b', 'Choose how a shot starts');
        expect(jobOf(move)!.steps.find((s) => s.tool === 'setStartFrom')!.state).toBe('done');
    });
    it('MT-6: the director\'s line for that stop has no tool names; the brain\'s message keeps the hint', () => {
        const msg = `${askDirectorStart('MiniMax H3 Max')} (The director's words don't say First frame.)`;
        expect(isAskDirector(msg)).toBe(true);
        const say = askDirectorSay(msg);
        expect(say).not.toMatch(/setStartFrom|makeSegment|listVideoEngines/);
        expect(say).toMatch(/^First frame or Ingredients\?/);
        const line = stepLine('setStartFrom', { ok: false, message: msg, say, errorKind: 'ask-director' });
        expect(line).toMatch(/waiting for your choice: First frame or Ingredients\?/);
        expect(line).not.toMatch(/didn't work|setStartFrom|makeSegment/);
        expect(msg).toMatch(/setStartFrom/); // the brain's own note still names its tool
    });
});

const plan = (p: Partial<ShotVideoPlan>): ShotVideoPlan => ({ shotId: 'r1', startFrom: undefined, tools: [], endpoint: '', modelName: 'MiniMax H3 Max', job: 'text-to-video',
    uses: [], skips: [], signature: '', words: '', seconds: 5, ...p });
const ING_USES: ShotVideoPlan['uses'] = [
    { kind: 'person', label: "CONDUCTOR's picture", id: 'c', name: 'CONDUCTOR', key: 'k1' },
    { kind: 'person', label: "ORCHESTRA's picture", id: 'o', name: 'ORCHESTRA', key: 'k2' },
    { kind: 'location', label: 'the place (Large Glorious Symphony Hall)', id: 'h', name: 'Large Glorious Symphony Hall', key: 'k3' },
    { kind: 'words', label: 'the action words' } as ShotVideoPlan['uses'][number],
];

describe('AD-FIX K2 · 3. MT-7 / MT-8 Ingredients shows Ingredients facts only', () => {
    it('MT-7: the pay card for Ingredients says the shot\'s own shape SENT, never "follows the first frame"', async () => {
        const ing = await videoCell({ job: 'text-to-video', want: 'fal-minimax-h3-max|minimax-h3-max', seconds: 5, aspect: '21:9',
            names: ["CONDUCTOR's picture"], startPicture: false, startFrom: 'ingredients' });
        if ('error' in ing) throw new Error(ing.error);
        expect(ing.notes.join(' ')).not.toMatch(/follows the first frame/i);
        expect(ing.notes.join(' ')).toMatch(new RegExp(`Shape: ${ing.send.aspect}.* sent`));
        expect('followsFrame' in ing.send).toBe(false);
        // even on an engine whose Ingredients mode is image-to-video, the tool decides — not the job word
        const ingI2v = await videoCell({ job: 'image-to-video', want: 'fal-minimax-h3-max|minimax-h3-max', seconds: 5, aspect: '21:9',
            names: [], startPicture: false, startPictureSize: { w: 1584, h: 672 }, startFrom: 'ingredients' });
        if ('error' in ingI2v) throw new Error(ingI2v.error);
        expect(ingI2v.notes.join(' ')).not.toMatch(/follows the first frame/i);
        // First frame keeps its own truth
        const ff = await videoCell({ job: 'image-to-video', want: 'fal-minimax-h3-max|minimax-h3-max', seconds: 5, aspect: '21:9',
            names: [], startPicture: true, startPictureSize: { w: 1584, h: 672 }, startFrom: 'first-frame' });
        if ('error' in ff) throw new Error(ff.error);
        expect(ff.notes.join(' ')).toMatch(/Shape follows the first frame: 21:9 \(the shot's picture is 1584×672\)/);
    });
    it('MT-8: Properties rows from the plan — Ingredients: first frame not used, the Bible pictures go to the Reference engine', () => {
        const engine = endpointEngineName('minimax/h3-max/reference-to-video');
        expect(engine).toBe('MiniMax H3 Max Reference');
        const lines = planInputLines(plan({ startFrom: 'ingredients', uses: ING_USES, endpoint: 'minimax/h3-max/reference-to-video' }), engine);
        expect(lines.frames).toBe('Not used — Start from is Ingredients');
        expect(lines.refs).toBe("CONDUCTOR's picture, ORCHESTRA's picture and the place (Large Glorious Symphony Hall) go to MiniMax H3 Max Reference");
        expect(lines.refs).not.toMatch(/can't take reference pictures/);
    });
    it('MT-8 mirror: First frame → References "not used"; no tool picked → the rows stay as they are', () => {
        expect(planInputLines(plan({ startFrom: 'first-frame' }))).toEqual({ refs: 'Not used — Start from is First frame' });
        expect(planInputLines(plan({ startFrom: undefined }))).toEqual({});
        expect(endpointEngineName('minimax/h3-max/image-to-video')).toBe('MiniMax H3 Max');
    });
    it('the pay card, the Make box and the runner read the SAME plan send (source lock)', () => {
        const src = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');
        expect(src('lib/assistant-director/ad-budget.ts')).toMatch(/planVideoAsk\(/);
        expect(src('lib/make-box/make-fill.ts')).toMatch(/planVideoAsk\(/);
        expect(src('components/vpb/ltx/use-segment-runner.ts')).toMatch(/startFrom: plan\.startFrom/);
        // VIDEO-J3 (owner 2026-11-17): a plan shot's Properties no longer draw the Frames / References rows at all — the
        // Start from tab shows its own pictures from the SAME plan (ShotVideoPlanRows); other shots keep the rows.
        expect(src('components/vpb/SegmentSettings.tsx')).toMatch(/!videoPlan && <ShotInputRows/);
        expect(src('components/vpb/ShotVideoPlanRows.tsx')).toMatch(/plan\.uses\.filter/);
    });
});

const seg = (p: Partial<Segment>): Segment => ({
    id: 's', timelineId: 'tl-1', trackId: 'v1', start: 0, duration: 5, job: 'image-to-video',
    source: {} as Segment['source'], prompt: 'He steps in', status: 'done', createdAt: 0, updatedAt: 0, ...p,
});
const RECEIPT = (message: string, tool = 'makeSegment'): ADReceipt => ({ tool, ok: true, message } as ADReceipt);

describe('AD-FIX K2 · 4. MT-2 take facts · MT-9 wait words', () => {
    it('MT-2: readTimeline says each take\'s OWN engine, apart from the shot\'s current one', () => {
        expect(takeFactsWords({ models: ['Kling 4.0 · fal.ai', 'Kling 4.0 · fal.ai'], active: 1 })).toBe('takes: 1 made on Kling 4.0 · fal.ai, 2 made on Kling 4.0 · fal.ai (showing)');
        const state: EditorStateLike = {
            editorModel: {
                timelines: [{ id: 'tl-1', name: 'Cut', tracks: [{ id: 'v1', name: 'V1', kind: 'video', muted: false, locked: false }],
                    clips: [{ id: 'c1', assetId: 'as1', type: 'video', trackIndex: 0, startTime: 0, duration: 5, trimStart: 0, trimEnd: 0, takeIndex: 1, asset: null }] }],
                assets: [{ id: 'as1', takes: [{ path: 'a', settings: { Model: 'Kling 4.0' } }, { path: 'b', settings: { Model: 'Kling 4.0' } }] }],
            },
            session: { transport: { currentTime: 0, timelineInOutMap: {} } },
        };
        const snap = buildTimelineSnapshot(state, [seg({ id: 'seg-1b', clipId: 'c1', modelPick: 'fal-minimax-h3-max|minimax-h3-max' })], { activeTimelineId: 'tl-1' });
        expect(snap.takeFacts?.['seg-1b']).toEqual({ models: ['Kling 4.0', 'Kling 4.0'], active: 1, labels: ['Take 1 · size unknown · made by Kling 4.0', 'Take 2 · size unknown · made by Kling 4.0'] });
        expect(snap.shots[0]).toMatch(/· shot now set to MiniMax H3 Max · .* · takes: Take 1 · size unknown · made by Kling 4\.0, Take 2 · size unknown · made by Kling 4\.0 \(showing\)$/);
        // a shot with no takes keeps the old line
        expect(shotLines([seg({ id: 'x', status: 'empty' })])[0]).not.toMatch(/shot now set to|takes:/);
    });
    it('MT-2: "made on MiniMax H3 Max (take 1 / take 2 is showing)" is held when the takes were Kling 4.0; a true one passes', () => {
        const app = { shotTakes: { '1B': ['Kling 4.0', 'Kling 4.0', 'MiniMax H3 Max'] }, engines: ['Kling 4.0', 'MiniMax H3 Max', 'MiniMax H3 Max Reference'] };
        const c1 = takeEngineCatch("You're in Klotho Rerun 5. Shot 1B is already made on MiniMax H3 Max (take 1). Do you want a new take?", app);
        expect(c1?.fact).toMatch(/take 1 made on Kling 4\.0/);
        expect(takeEngineCatch('Shot 1B is already made on MiniMax H3 Max (take 2 is showing).', app)).toBeTruthy();
        expect(takeEngineCatch('Shot 1B landed — 2210×938, 5.2 s, take 3 on MiniMax H3 Max.', app)).toBeUndefined();
        expect(takeEngineCatch('Shot 1B was made on Kling 4.0.', app)).toBeUndefined();
        expect(takeEngineCatch('Making a new take of Shot 1B on MiniMax H3 Max, 5 seconds.', app)).toBeUndefined();
    });
    it('MT-9: ONE place says the wait; a different wait in the AD\'s words is held', () => {
        // AD-FIX L1 (KC7-8): no runs yet → "a few minutes", never a confident "under a minute" with no data.
        expect(waitWords(undefined)).toBe('the wait is usually a few minutes');
        expect(waitWords(40)).toBe('the wait is usually under a minute');
        expect(waitWords(120)).toBe('the wait is usually about 2 min');
        expect(waitWords(undefined, undefined, true)).toBe('');
        const started = startedResult({ what: 'Shot 1B', engine: 'MiniMax H3 Max Reference · fal.ai', jobId: 'shot:x', clipS: 5 }, new Promise(() => {}));
        expect(started.say).toMatch(/\(the wait is usually a few minutes\)/);
        const r = [RECEIPT(started.message)];
        expect(waitCatch('Shot 1B is making on MiniMax H3 Max Reference · fal.ai — usually about 10 seconds.', r)?.fact).toMatch(/a few minutes/);
        expect(waitCatch('Shot 1B is making — the wait is usually a few minutes.', r)).toBeUndefined();
        const r2 = [RECEIPT('Started — Shot 1B is making on MiniMax H3 Max · fal.ai — a 5-second clip (the wait is usually about 1 min).')];
        expect(waitCatch('Shot 1B is making on MiniMax H3 Max · fal.ai — usually about 1 minute.', r2)).toBeUndefined();
        expect(waitCatch('Shot 1B is making — usually about 3 minutes.', r2)).toBeTruthy();
    });
});

describe('AD-FIX K2 · 5. MT-10 engine menu · MT-11 the Bell', () => {
    it('MT-10: a tagged engine row is two lines — the name, then the tags — in a list wide enough for the name', () => {
        expect(menuRowClass({ value: 'a', tags: ['First frame'] }, 'a')).toBe('segment-card__take-row segment-card__take-row--tagged is-on');
        expect(menuRowClass({ value: 'a' }, 'b')).toBe('segment-card__take-row');
        const proto = window.HTMLElement.prototype as unknown as { getBoundingClientRect: () => DOMRect };
        const was = proto.getBoundingClientRect;
        proto.getBoundingClientRect = () => ({ x: 10, y: 100, left: 10, top: 100, right: 160, bottom: 126, width: 150, height: 26, toJSON: () => ({}) } as DOMRect);
        const box = document.createElement('div'); document.body.appendChild(box);
        const groups = [{ title: 'Your keys', rows: [
            { value: 'fal-minimax-h3-max|minimax-h3-max', label: 'MiniMax H3 Max', tags: ['First frame', 'Ingredients'] },
            { value: 'fal-minimax-h3-max-ref|minimax-h3-max', label: 'MiniMax H3 Max Reference', tags: ['Ingredients'] },
        ] }];
        act(() => createRoot(box).render(<CardPicker value="fal-minimax-h3-max|minimax-h3-max" groups={groups} label="Model" onPick={() => {}} />));
        act(() => { (box.querySelector('button') as HTMLButtonElement).click(); });
        const list = document.body.querySelector('.segment-card__model-list') as HTMLElement;
        expect(parseInt(list.style.width, 10)).toBeGreaterThanOrEqual(TAGGED_MENU_WIDTH);
        const rows = [...list.querySelectorAll('[role="option"]')];
        expect(rows).toHaveLength(2);
        for (const row of rows) {
            expect(row.className).toMatch(/segment-card__take-row--tagged/);
            expect(row.children[0].className).toBe('segment-card__model-name');
            expect(row.children[1].className).toBe('segment-card__model-tags');
        }
        expect(rows[1].children[0].textContent).toBe('MiniMax H3 Max Reference');
        expect(rows[0].children[1].textContent).toBe('First frame · Ingredients');
        proto.getBoundingClientRect = was;
        const css = readFileSync(join(__dirname, '..', 'components/vpb/segment-card.css'), 'utf8');
        expect(css).toMatch(/\.segment-card__take-row--tagged \{[^}]*flex-direction: column[^}]*flex-shrink: 0/);
        expect(css).toMatch(/\.segment-card__take-row--tagged \.segment-card__model-name \{ white-space: nowrap; \}/);
    });
    it('MT-11: one plain Bell line per finished video — "Shot 1B video made", never "segment"', async () => {
        expect(videoMadeLine('Shot 1B', 'MiniMax H3 Max · fal.ai')).toBe('Shot 1B video made (MiniMax H3 Max · fal.ai).');
        const runner = readFileSync(join(__dirname, '..', 'components/vpb/ltx/use-segment-runner.ts'), 'utf8');
        expect(runner).not.toMatch(/of the segment|Segment made with/);
        expect(runner.match(/videoMadeLine\(/g)?.length).toBe(2);
        // the AD's landing says it in the chat; the runner's line is the ONE Bell line
        const sink = () => { const s = { bells: [] as string[], chats: [] as string[] }; return { s, sinks: { chat: (l: string) => { s.chats.push(l); }, bell: (l: string) => { s.bells.push(l); }, receipt: () => {} } }; };
        const started = startedResult({ what: 'Shot 1B', engine: 'MiniMax H3 Max · fal.ai', jobId: 'shot:x' }, Promise.resolve({ ok: true, message: 'x' }));
        const a = sink();
        await landLater('makeSegment', started, Promise.resolve({ ok: true, message: 'New take 3' }), async (r) => ({ result: r, facts: '2210×938, 5.2 s', warnings: [] }), a.sinks);
        expect(a.s.chats).toHaveLength(1);
        expect(a.s.bells).toHaveLength(0);
        const b = sink();
        await landLater('runGpuTool', started, Promise.resolve({ ok: true, message: 'done' }), async (r) => ({ result: r, facts: '', warnings: [] }), b.sinks);
        expect(b.s.bells).toHaveLength(1);
        const c = sink();
        await landLater('makeSegment', started, Promise.resolve({ ok: false, message: 'fal said no' }), async (r) => ({ result: r, facts: '', warnings: [] }), c.sinks);
        expect(c.s.bells).toHaveLength(1); // a failure still rings
    });
});
