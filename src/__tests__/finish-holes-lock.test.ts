/* Paid live run "Topaz trio + Finish the film" (Axon 2026-11-23) — F-1..F-8, F-10 with the live strings as fixtures.
   F-1 a cached result is reused ONLY when engine + every setting + source are the same; F-2/F-3 the made file's real
   size is recorded and said (never the asked one); F-4 no prices in step words / unasked "Billed $x" held;
   F-5/F-6 the engine's display name / near ids match the card's real engine list; F-7 the short wire word of an
   Output pick is accepted; F-8 a tool card is not a Story Bible card; F-10 the monitor shows a clip's new file. */
import { describe, it, expect, vi } from 'vitest';
import { planFinishFilm, existingCardFor, planSizeNotes, summaryWords, FINISH_CHAIN, type FinishStepPick } from '@/components/vpb/ltx/finish-film';
import { runFinishingCard, type FinishingCardRunDeps } from '@/components/vpb/ltx/finishing-card-run';
import { sizeMismatch } from '@/components/vpb/ltx/made-size';
import { FINISH_HANDLES } from '@/components/vpb/muybridge-connect';
import { FINISHING_CARDS } from '@/components/vpb/finishing-cards';
import { cardSizeNote } from '@/lib/studio-bridge/output-options';
import { claimsIn, checkLanding } from '@/lib/assistant-director/ad-landing-check';
import { findEngineRow, engineNames, engineList, resolveOutputPickId } from '@/lib/assistant-director/ad-tool-card-picks';
import { outputPlan } from '@/components/vpb/tool-output';
import { checkReply, saysUnaskedPrice, billedLine, CLICKED_MARK } from '@/lib/assistant-director/ad-honesty';
import { checkGrounded } from '@/lib/assistant-director/ad-honesty-grounded';
import { releaseHeldFrame } from '../vendor/ltx-editor/frontend/views/editor/monitor-held-frame';

const h = vi.hoisted(() => ({ run: vi.fn() }));
vi.mock('@/lib/studio-bridge/finishing-tool', async (orig) => ({ ...(await orig<Record<string, unknown>>()), runFinishingTool: h.run }));

const PRECISION = { manifestId: 'fal-topaz-video-precision', modelId: 'topaz-upscale-video-precision' };
const CREATIVE = { manifestId: 'fal-topaz-video-creative', modelId: 'topaz-upscale-video-creative' };
const SDR = { manifestId: 'fal-topaz-sdr-to-hdr', modelId: 'topaz-sdr-to-hdr-video' };

describe('F-1 a result is reused only for the SAME engine + settings + source', () => {
    const steps = (size: { w: number; h: number }): FinishStepPick[] => FINISH_CHAIN.map((kind) => ({ kind, on: kind === 'upscale', engine: PRECISION, ...(kind === 'upscale' ? { size } : {}) }));
    const nodes = [
        { id: 'segment-s1', type: 'segmentNode', data: {} },
        { id: 'up-1', type: 'upscaleNode', data: { resultMediaKey: 'mk-small', engine: PRECISION, ranWith: { engine: `${PRECISION.manifestId}|${PRECISION.modelId}`, settings: { width: 1698, height: 720 }, sourceKey: 'clip-s1' } } },
    ];
    const edges = [{ source: 'segment-s1', target: 'up-1', targetHandle: FINISH_HANDLES.clipIn }];
    const base = {
        timeline: { id: 'tl', name: 'Leo test' }, shots: [{ clipId: 'c1', segmentId: 's1', name: 'Shot 1', seconds: 5, width: 1472, height: 624 }],
        nodes, edges, price: () => 0.3, clipKeyOfNode: (id: string) => (id === 'segment-s1' ? 'clip-s1' : undefined),
    };

    it('"redo the finish bigger" → NOT the old small result: a new paid run (the pay card comes)', () => {
        // SOURCE-SIZE TRUTH: the film-wide "720" = Precision's real row for this 1472 × 624 clip (1698 × 720, its shape)
        const same = planFinishFilm({ ...base, steps: steps({ w: 1280, h: 720 }) });
        expect(same.shots[0].steps[0].reuse).toEqual({ cardId: 'up-1', why: 'already finished' });
        expect(same.runs).toBe(0);
        const bigger = planFinishFilm({ ...base, steps: steps({ w: 3840, h: 2160 }) });
        expect(bigger.shots[0].steps[0].reuse).toBeUndefined();
        expect(bigger.runs).toBe(1);
        expect(bigger.totalUsd).toBe(0.3);
    });

    it('another engine, another source clip, or no record of what it was made with → never reused', () => {
        const want = { engine: CREATIVE, settings: { width: 1280, height: 720 }, clipKeyOfNode: base.clipKeyOfNode };
        expect(existingCardFor('upscale', 's1', nodes, edges, want)).toBeUndefined();
        expect(existingCardFor('upscale', 's1', nodes, edges, { ...want, engine: PRECISION, clipKeyOfNode: () => 'clip-s1-NEW-TAKE' })).toBeUndefined();
        const old = [nodes[0], { id: 'up-0', type: 'upscaleNode', data: { resultMediaKey: 'mk' } }];
        expect(existingCardFor('upscale', 's1', old, [{ ...edges[0], target: 'up-0' }], { ...want, engine: PRECISION })).toBeUndefined();
    });

    it('after a NEW step nothing downstream is reused (its source is a new file)', () => {
        const chain = [...nodes, { id: 'gr-1', type: 'gradeNode', data: { resultMediaKey: 'mk-g', ranWith: { engine: `${SDR.manifestId}|${SDR.modelId}`, settings: {}, sourceKey: 'mk-small' } } }];
        const wires = [...edges, { source: 'up-1', target: 'gr-1', targetHandle: FINISH_HANDLES.clipIn }];
        const two = (size: { w: number; h: number }): FinishStepPick[] => FINISH_CHAIN.map((kind) => ({ kind, on: kind === 'upscale' || kind === 'grade', engine: kind === 'grade' ? SDR : PRECISION, ...(kind === 'upscale' ? { size } : {}) }));
        const same = planFinishFilm({ ...base, nodes: chain, edges: wires, steps: two({ w: 1280, h: 720 }) });
        expect(same.shots[0].steps.map((s) => s.reuse?.cardId)).toEqual(['up-1', 'gr-1']);
        const bigger = planFinishFilm({ ...base, nodes: chain, edges: wires, steps: two({ w: 3840, h: 2160 }) });
        expect(bigger.shots[0].steps.map((s) => s.reuse?.cardId)).toEqual([undefined, undefined]);
        expect(bigger.runs).toBe(2);
    });

    it('the card run records what it was made with + the MADE file\'s real size (read from the file)', async () => {
        h.run.mockResolvedValueOnce({ mediaKey: 'mk-made' });
        const data: Record<string, unknown> = { engine: PRECISION, settings: { width: 1698, height: 720 } };
        const deps: FinishingCardRunDeps = {
            getNodes: () => [{ id: 'segment-s1', type: 'segmentNode', data: {} }, { id: 'up', type: 'upscaleNode', data }],
            getEdges: () => [{ source: 'segment-s1', target: 'up', targetHandle: FINISH_HANDLES.clipIn }],
            updateCardData: (_id, patch) => Object.assign(data, patch),
            clipKeyOfNode: () => 'clip-s1',
            clipFactsOfKey: (k) => (k === 'mk-made' ? { width: 1472, height: 624 } : { width: 1472, height: 624, duration: 5 }),
        };
        const r = await runFinishingCard(FINISHING_CARDS.upscale, 'up', deps);
        expect(r).toMatchObject({ ok: true, mediaKey: 'mk-made', made: { w: 1472, h: 624 }, promise: { w: 1698, h: 720 } });
        expect((r as { off?: string }).off).toMatch(/made 1472 × 624, not the 1698 × 720 asked/); // the result check stays loud
        expect(data.ranWith).toEqual({ engine: 'fal-topaz-video-precision|topaz-upscale-video-precision', settings: { width: 1698, height: 720 }, sourceKey: 'clip-s1' });
        expect(data.resultSize).toEqual({ w: 1472, h: 624 });
        expect((data.versions as Array<{ made: Record<string, string> }>)[0].made['Made size']).toBe('1472 × 624');
    });
});

describe('F-2 / F-3 the size said = the MADE file, and a size the engine can\'t make is said before Go', () => {
    it('the live strings: asked 1280×720 → 1472×624; Creative "2944×1248" → 3840×1628', () => {
        expect(sizeMismatch({ width: 1280, height: 720 }, { w: 1472, h: 624 }, 'Topaz Precision')).toBe('Topaz Precision made 1472 × 624, not the 1280 × 720 asked');
        expect(sizeMismatch({ width: 2944, height: 1248 }, { w: 3840, h: 1628 }, 'Topaz Creative (Astra 2)')).toBe('Topaz Creative (Astra 2) made 3840 × 1628, not the 2944 × 1248 asked');
        expect(sizeMismatch({ width: 2944, height: 1248 }, { w: 2944, h: 1248 })).toBeNull();
        expect(sizeMismatch({ width: 2944, height: 1248 }, undefined)).toMatch(/could not be read/);
    });

    it('SOURCE-SIZE TRUTH: a film-wide size becomes the engine\'s REAL row in the clip\'s own shape — no "makes X, not Y" note', () => {
        const plan = planFinishFilm({
            timeline: { id: 'tl', name: 'Leo test' }, shots: [{ clipId: 'c1', segmentId: 's1', name: 'Shot 1', seconds: 5, width: 1472, height: 624 }],
            steps: FINISH_CHAIN.map((kind) => ({ kind, on: kind === 'upscale', engine: PRECISION, ...(kind === 'upscale' ? { size: { w: 1280, h: 720 } } : {}) })),
            nodes: [], edges: [], price: () => 0.3,
            sizeNote: (e, opts) => cardSizeNote(e.manifestId, e.modelId, opts),
        });
        // was: "Topaz Precision makes 1472 × 624, not 1280 × 720" — the 16:9 film size was asked of a 1472 × 624 clip
        expect(plan.shots[0].steps[0].settings).toEqual({ width: 1698, height: 720 });
        expect(plan.shots[0].steps[0].note).toBeUndefined();
        expect(planSizeNotes(plan)).toBe('');
    });

    it('the Finish summary says each shot that did not come out at the asked size', () => {
        expect(summaryWords({ done: [{ clipId: 'c1', name: 'Shot 1', finishedClipId: 'f1', cardId: 'u', notAsAsked: ['Upscale made 3840 × 1628, not the 2944 × 1248 asked'] }], failed: [], skipped: [] }))
            .toBe('Done 1, failed 0, skipped 0. Not the asked size: Shot 1 — Upscale made 3840 × 1628, not the 2944 × 1248 asked.');
    });

    it('the honesty (landing) check compares the asked size with the SAVED file and refuses "done"', async () => {
        const claims = claimsIn('makeToolCard', { cardId: 'up', video: { mediaKey: 'mk-c', makes: { width: 2944, height: 1248, exact: true } } });
        expect(claims[0].expectSize).toEqual({ width: 2944, height: 1248, exact: true });
        const v = await checkLanding(claims, {
            readFile: async () => ({ size: 9_000_000, type: 'video/mp4' }), binItem: () => null, timelineClip: () => null, shotPicture: () => null,
            probe: async () => ({ opens: true, width: 3840, height: 1628, seconds: 5 }),
        } as never);
        expect(v.ok).toBe(false);
        expect(v.problems.join(' ')).toMatch(/3840×1628, not the 2944×1248 promised/);
    });
});

describe('F-4 no prices in step words; an unasked "Billed $x" is held', () => {
    const rows = [{ id: `${CREATIVE.manifestId}|${CREATIVE.modelId}`, name: 'Topaz Creative (Astra 2)', door: 'fal.ai', usable: true, reason: '', price: '$0.50/s', manifestId: CREATIVE.manifestId, modelId: CREATIVE.modelId, outputs: 'H.264' }];
    it('engine labels: "Topaz Creative (fal.ai, $0.50/s)" is gone', () => {
        expect(engineList(rows)).not.toMatch(/\$|\/s\b/);
        expect(engineNames(rows)).toBe('Topaz Creative (Astra 2) (fal.ai) id fal-topaz-video-creative|topaz-upscale-video-creative');
    });
    it('"Billed $2.6 for this run" when the director did not ask the cost → held', () => {
        const facts = { gpuRented: false, unreadReds: [], jobs: [], app: { director: 'upscale it with Topaz Creative', tools: '' } as never };
        const ran = { tool: 'makeToolCard', ok: true, message: `Made the Upscale. ${CLICKED_MARK} ${billedLine([2.6])}` };
        const v = checkReply('Done — the Upscale is on the card. Billed $2.6 for this run.', [ran], undefined, facts);
        expect(!v.ok && v.kind).toBe('unasked-price');
        expect(saysUnaskedPrice('Billed $2.6 for this run.')).toBe(true);
        expect(saysUnaskedPrice('Settings → Usage shows $0.47 for that run.')).toBe(false);
    });
});

describe('F-5 / F-6 engine names: the display name and near ids match the card\'s REAL engines', () => {
    const row = (e: { manifestId: string; modelId: string }, name: string) => ({ id: `${e.manifestId}|${e.modelId}`, name, door: 'fal.ai', usable: true, reason: '', ...e });
    const upscale = [row(PRECISION, 'Topaz Precision'), row(CREATIVE, 'Topaz Creative (Astra 2)'), row({ manifestId: 'fal-seedvr', modelId: 'seedvr2-upscale' }, 'SeedVR2')];
    const grade = [row({ manifestId: 'fal-ltx', modelId: 'ltx-2-3-hdr' }, 'LTX 2.3 HDR'), row(SDR, 'Topaz SDR to HDR (Hyperion 2.5)')];
    it('the live guesses', () => {
        expect(findEngineRow(upscale, 'Topaz Creative')?.modelId).toBe('topaz-upscale-video-creative');
        expect(findEngineRow(upscale, 'topaz-precision')?.modelId).toBe('topaz-upscale-video-precision');
        expect(findEngineRow(upscale, 'Topaz Precision')?.modelId).toBe('topaz-upscale-video-precision');
        expect(findEngineRow(grade, 'topaz-sdr-to-hdr')?.modelId).toBe('topaz-sdr-to-hdr-video');
        expect(findEngineRow(grade, 'topaz-sdr-to-hdr-video')?.modelId).toBe('topaz-sdr-to-hdr-video');
        expect(findEngineRow(grade, 'Topaz SDR to HDR')?.modelId).toBe('topaz-sdr-to-hdr-video');
    });
    it('never a guess between two engines; a miss lists the card\'s engines by display name', () => {
        expect(findEngineRow(upscale, 'topaz')).toBeUndefined();
        expect(findEngineRow(upscale, 'nonsense')).toBeUndefined();
        expect(engineNames(grade)).toContain('Topaz SDR to HDR (Hyperion 2.5) (fal.ai) id fal-topaz-sdr-to-hdr|topaz-sdr-to-hdr-video');
    });
});

describe('F-7 an Output pick by its short wire word', () => {
    it('"prores" = "prores (10-bit ProRes 422 HQ .mov)" on Topaz SDR to HDR; "H.264" on Topaz Precision', () => {
        const sdr = outputPlan({ ...SDR, name: 'Topaz SDR to HDR (Hyperion 2.5)' });
        expect(resolveOutputPickId(sdr, 'format', 'prores')).toBe('prores (10-bit ProRes 422 HQ .mov)');
        expect(resolveOutputPickId(sdr, 'format', 'prores (10-bit ProRes 422 HQ .mov)')).toBe('prores (10-bit ProRes 422 HQ .mov)');
        expect(resolveOutputPickId(sdr, 'format', 'mp4')).toMatch(/^mp4/);
        const pre = outputPlan({ ...PRECISION, name: 'Topaz Precision' });
        expect(resolveOutputPickId(pre, 'format', 'H.264')).toBe('H.264 (H264_output:true)');
        expect(resolveOutputPickId(pre, 'format', 'webm')).toBeUndefined();
    });
});

describe('F-8 a canvas tool card is never judged as a Story Bible card', () => {
    const app = { cards: ['Leo', 'Mara', 'The Diner'], director: 'set the grade card to Topaz SDR to HDR' };
    it('"The Topaz SDR to HDR Grade card is set" → no "The Story Bible cards are: …" heads-up', () => {
        expect(checkGrounded('The Topaz SDR to HDR Grade card is set to ProRes.', [], app)).toBeUndefined();
        expect(checkGrounded('The Topaz Creative Upscale card is ready.', [], app)).toBeUndefined();
    });
    it('a Story Bible card the app does not have is still caught', () => {
        expect(checkGrounded('I updated the Zelda Story Bible card.', [], app)?.fact).toMatch(/^The Story Bible cards are: Leo, Mara, The Diner\./);
    });
});

describe('F-10 the monitor shows the clip\'s NEW file once it has a frame (no reload)', () => {
    it('same clip id, new file: the held old frame is released when the new video is ready', () => {
        const el = (readyState: number, seeking = false) => ({ readyState, seeking, style: { opacity: '0' } }) as unknown as HTMLVideoElement;
        const oldV = el(4); oldV.style.opacity = '1';
        const newV = el(4);
        const pool = new Map([['blob:old', oldV], ['blob:new', newV]]);
        expect(releaseHeldFrame(pool, newV, 'blob:new', 'blob:old')).toBe('');
        expect(oldV.style.opacity).toBe('0');
        expect(newV.style.opacity).toBe('1');
        const notYet = el(1);
        expect(releaseHeldFrame(new Map([['blob:old', oldV], ['blob:n2', notYet]]), notYet, 'blob:n2', 'blob:old')).toBe('blob:old');
    });
});
