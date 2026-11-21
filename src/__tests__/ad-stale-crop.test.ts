/* AD-P1 (t_923def36) — the AD never hangs on an out-of-date background cut.
   Live hole (Maya Test, shots 1A + 1B): the card said "the background cut is out of date — cut it again first",
   the AD said "checking Shot 1B's background cut…" and spun 4–5 min; Stop did not stop it.
   Here: stale → re-cut with the BUTTON's function (makeShotBackgroundCrop) then the picture; can't re-cut → the
   real reason, no picture asked for; the app's ok:false → the same words; Stop during any wait → back within 1 s.
   No paid calls: the "storyboard" is a fake window that only counts picture requests. */

import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const STALE = 'background view out of date — press Make background view';
const state = { stale: true, line: { sceneId: 'scene-1', lineId: 'line-1B' } as { sceneId: string; lineId: string } | null };
const cropSpy = vi.fn(async (_sceneId: string, _lineId: string, _frame?: unknown): Promise<unknown> => {
    state.stale = false;
    return { words: '3D set view (35mm)', reused: false, made: { mediaKey: 'bg:1' }, crop: { frame: 'start', missing: [] } };
});

vi.mock('@/stores/screenplay-store', () => ({ useScreenplayStore: { getState: () => ({ document: { lines: [] } }) } }));
vi.mock('@/lib/shot-description/write', () => ({ pictureGateStop: async () => ({ ok: true, text: 'a paragraph' }), shotDescriptionState: async () => ({ state: 'fresh' }), composeForPicture: async () => ({ ok: true, text: 'a paragraph', wrote: false }) }));
vi.mock('@/lib/assistant-director/ad-continuity', () => ({ checkShotContinuity: async () => ({ message: '', issues: [] }), autoLine: (r: { message: string }) => r.message }));
vi.mock('@/lib/coverage/shot-references', () => ({
    STALE_CROP_WORDS: STALE,
    shotSentRefs: () => ({ refs: [], promptLead: '', words: '', crop: null, staleWords: state.stale ? STALE : '' }),
    shotCoverageLine: () => state.line,
}));
vi.mock('@/components/coverage/background-crop-actions', () => ({
    makeShotBackgroundCrop: (sceneId: string, lineId: string, frame?: unknown) => cropSpy(sceneId, lineId, frame),
}));

import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { runADLoop, type ADLoopTurn } from '@/lib/assistant-director/ad-loop';
import { beginADRun, endADRun, requestADStop, adStopRequested } from '@/lib/assistant-director/ad-stop';
import { waitStoppable } from '@/lib/assistant-director/ad-wait';
import { useProjectStore } from '@/stores/project-store';
import { useADSettingsStore } from '@/stores/ad-settings-store';
import { putMedia } from '@/lib/media-store';

type Answer = (shotId: string, target: EventTarget) => void;
let pictureAsks = 0;
let listeners = 0;
let answer: Answer = () => {};
const w = globalThis as unknown as { window?: unknown };

function fakeStoryboard() {
    const target = new EventTarget();
    const add = target.addEventListener.bind(target);
    const remove = target.removeEventListener.bind(target);
    Object.assign(target, {
        location: { pathname: '/storyboard', search: '' },
        addEventListener: (t: string, l: EventListener) => { if (t === 'storytown:shot-picture-result') listeners++; add(t, l); },
        removeEventListener: (t: string, l: EventListener) => { if (t === 'storytown:shot-picture-result') listeners--; remove(t, l); },
    });
    add('storytown:make-shot-picture', (e: Event) => {
        pictureAsks++;
        answer((e as CustomEvent<{ shotId: string }>).detail.shotId, target);
    });
    w.window = target;
}
const result = (target: EventTarget, detail: Record<string, unknown>) =>
    target.dispatchEvent(Object.assign(new Event('storytown:shot-picture-result'), { detail }));

function shotId(): string {
    const st = useProjectStore.getState();
    st.newProject('Maya Test');
    const scene = st.addScene('INT. DINER - NIGHT');
    st.addShotRow(scene.id, 'Maya waits');
    return useProjectStore.getState().addShotRow(scene.id, 'Maya looks up').id;
}

describe('AD-P1: an out-of-date background cut never hangs the AD', () => {
    beforeEach(() => {
        endADRun();
        pictureAsks = 0; listeners = 0; cropSpy.mockClear();
        state.stale = true; state.line = { sceneId: 'scene-1', lineId: 'line-1B' };
        answer = (id, target) => {
            const key = `shot-img:${id}:${Date.now()}`;
            void putMedia(key, new Blob([new Uint8Array(4096).fill(137)], { type: 'image/png' })).then(() => {
                useProjectStore.getState().updateShotRow(id, { media: { imageRef: key } } as never);
                result(target, { shotId: id, ok: true });
            });
        };
        fakeStoryboard();
    });
    afterEach(() => { endADRun(); delete w.window; });

    it('stale cut → re-cut with the button\'s own function, says so in one line, THEN makes the picture', async () => {
        const id = shotId();
        const order: string[] = [];
        cropSpy.mockImplementationOnce(async () => { order.push('cut'); state.stale = false; return { words: '3D set view', reused: false, made: { mediaKey: 'bg:1' }, crop: { frame: 'start', missing: [] } }; });
        const inner = answer;
        answer = (sid, t) => { order.push('picture'); inner(sid, t); };
        const out = await executeADTool({ tool: 'makeShotPicture', args: { shotId: id } }, { approved: true });
        expect(cropSpy).toHaveBeenCalledWith('scene-1', 'line-1B', 'start');
        expect(order).toEqual(['cut', 'picture']);
        expect(out.status).toBe('done');
        expect(out.result.ok).toBe(true);
        expect(out.result.message).toMatch(/^Shot 1B's background cut was out of date — I cut it again\./);
        expect(listeners).toBe(0);
    });

    it('a cut that is current is left alone (no re-cut)', async () => {
        state.stale = false;
        const out = await executeADTool({ tool: 'makeShotPicture', args: { shotId: shotId() } }, { approved: true });
        expect(cropSpy).not.toHaveBeenCalled();
        expect(out.result.ok).toBe(true);
        expect(out.result.message).not.toMatch(/out of date/);
    });

    it('re-cut impossible → the exact reason, loud, and no picture is asked for (no paid call)', async () => {
        cropSpy.mockImplementationOnce(async () => { throw new Error('No 3D set yet for Rosie\'s Diner — pick its Main picture, then build the 3D set.'); });
        const out = await executeADTool({ tool: 'makeShotPicture', args: { shotId: shotId() } }, { approved: true });
        expect(out.result.ok).toBe(false);
        expect(out.result.message).toMatch(/Shot 1B's background cut is out of date and I couldn't cut it again: No 3D set yet for Rosie's Diner/);
        expect(out.result.message).toMatch(/Nothing was made/);
        expect(pictureAsks).toBe(0);
    });

    it('re-cut ran but the cut is STILL out of date → said, no picture', async () => {
        cropSpy.mockImplementationOnce(async () => ({ words: 'x', reused: true, made: null, crop: { frame: 'start', missing: [] } })); // stays stale
        const out = await executeADTool({ tool: 'makeShotPicture', args: { shotId: shotId() } }, { approved: true });
        expect(out.result.ok).toBe(false);
        expect(out.result.message).toMatch(/still out of date/);
        expect(pictureAsks).toBe(0);
    });

    it('no coverage line to cut from → said plainly, no picture', async () => {
        state.line = null;
        const out = await executeADTool({ tool: 'makeShotPicture', args: { shotId: shotId() } }, { approved: true });
        expect(out.result.ok).toBe(false);
        expect(out.result.message).toMatch(/out of date/);
        expect(cropSpy).not.toHaveBeenCalled();
        expect(pictureAsks).toBe(0);
    });

    it('the app\'s ok:false reaches the AD word for word, at once', async () => {
        state.stale = false;
        const said = 'Shot 2: the background cut is out of date — cut it again first.';
        answer = (id, target) => result(target, { shotId: id, ok: false, message: said });
        const t0 = Date.now();
        const out = await executeADTool({ tool: 'makeShotPicture', args: { shotId: shotId() } }, { approved: true });
        expect(Date.now() - t0).toBeLessThan(1000);
        expect(out.result.ok).toBe(false);
        expect(out.result.message).toBe(said);
        expect(listeners).toBe(0);
    });

    it('Stop during the picture wait → back within 1 s, listener removed, a Stopped result', async () => {
        state.stale = false;
        answer = () => { /* the storyboard never answers */ };
        beginADRun();
        setTimeout(() => requestADStop(), 50);
        const t0 = Date.now();
        const out = await executeADTool({ tool: 'makeShotPicture', args: { shotId: shotId() } }, { approved: true });
        expect(Date.now() - t0).toBeLessThan(1000);
        expect(out.result.ok).toBe(false);
        expect(out.result.errorKind).toBe('stopped');
        expect(out.result.message).toMatch(/^Stopped/);
        expect(listeners).toBe(0);
    });

    it('Stop during a re-cut that hangs (the live hole) → back within 1 s, no picture asked for', async () => {
        cropSpy.mockImplementationOnce(() => new Promise(() => { /* the 3D set view never comes back */ }));
        beginADRun();
        setTimeout(() => requestADStop(), 50);
        const t0 = Date.now();
        const out = await executeADTool({ tool: 'makeShotPicture', args: { shotId: shotId() } }, { approved: true });
        expect(Date.now() - t0).toBeLessThan(1000);
        expect(out.result.errorKind).toBe('stopped');
        expect(pictureAsks).toBe(0);
    });

    it('the work loop: Stop while a step hangs ends the turn with "Stopped" within 1 s', async () => {
        const id = shotId();
        useADSettingsStore.getState().setApprovalMode(String(useProjectStore.getState().project!.id), 'off');
        state.stale = false;
        answer = () => { /* never answers */ };
        beginADRun();
        const turns: ADLoopTurn[] = [];
        let asked = 0;
        setTimeout(() => requestADStop(), 80);
        const t0 = Date.now();
        const stop = await runADLoop({
            askModel: async () => { asked++; return 'Making it.\n```ad-action\n' + JSON.stringify({ tool: 'makeShotPicture', args: { shotId: id } }) + '\n```'; },
            addTurn: (t) => turns.push(t), onApproval: () => {}, shouldStop: adStopRequested,
        });
        expect(Date.now() - t0).toBeLessThan(1000);
        expect(stop).toBe('stopped');
        expect(asked).toBe(1);
        const said = turns.filter((t) => t.role === 'assistant' && !t.step && !t.hidden).map((t) => t.content);
        expect(said[said.length - 1]).toMatch(/^Stopped/);
        expect(listeners).toBe(0);
    });
});

describe('waitStoppable — one wait helper: done, error, Stop, time limit (timer + listener always cleared)', () => {
    it('done / error pass through', async () => {
        expect(await waitStoppable(Promise.resolve(3), {})).toEqual({ kind: 'done', value: 3 });
        const e = await waitStoppable(Promise.reject(new Error('boom')), {});
        expect(e.kind).toBe('error');
    });
    it('a time limit is a loud timeout, never a spinner', async () => {
        const t0 = Date.now();
        expect((await waitStoppable(new Promise(() => {}), { limitMs: 30 })).kind).toBe('timeout');
        expect(Date.now() - t0).toBeLessThan(500);
    });
    it('an already-pressed Stop returns at once', async () => {
        const c = new AbortController(); c.abort();
        expect((await waitStoppable(new Promise(() => {}), { signal: c.signal })).kind).toBe('stopped');
    });
});
