// @vitest-environment jsdom
/* LOCK — ad-diner-slips (owner, 2026-12-02): the AD slips seen in the paid runs of 2026-12-02 (Maya Test, Gemini 3.6 Flash).
   H-1 a shot's card is never read as a Bible card · P-2 after a failed save the next step is the free fetch, never a new paid make ·
   D-3 / D-4 no unasked pay card, no unasked step in the job count · D-2 an asked lens is set by a step · D-1 the sides' places.
   Everything stubbed: no network, no paid call. */
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const { compose } = vi.hoisted(() => ({ compose: vi.fn(async () => ({ ok: true, text: 'Composed.', wrote: true })) }));
vi.mock('@/lib/providerStore', async (orig) => ({ ...(await orig<object>()), getProviderConfig: () => ({ falKey: 'f-key' }), getUserApiKey: () => undefined }));
vi.mock('@/lib/shot-description/write', () => ({
    pictureGateStop: async () => ({ ok: true, text: 'Composed.' }), composeForPicture: compose, shotDescriptionState: async () => ({ state: 'fresh' }),
}));
vi.mock('@/lib/assistant-director/ad-continuity', () => ({ checkShotContinuity: async () => ({ message: '', issues: [] }), autoLine: (r: { message: string }) => r.message }));
vi.mock('@/lib/coverage/shot-references', () => ({ STALE_CROP_WORDS: 'stale', shotSentRefs: () => null, shotCoverageLine: () => null }));

import { checkGrounded } from '@/lib/assistant-director/ad-honesty-grounded';
import { executeADTool, asksForNewOne } from '@/lib/assistant-director/ad-executor';
import { runADLoop, unaskedSpend, askedPlanSteps, namedActionNotRun, type ADLoopTurn, type ADLoopIO } from '@/lib/assistant-director/ad-loop';
import { jobLine, jobOf, __resetADJobs } from '@/lib/assistant-director/ad-job';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { beginADRun, endADRun, adStopRequested } from '@/lib/assistant-director/ad-stop';
import { beginADMove, currentADMove } from '@/lib/undo/ad-step-undo';
import { keepPending, useMadePending } from '@/components/vpb/made-pending';
import { useProjectStore } from '@/stores/project-store';
import { useADConversationStore } from '@/stores/ad-conversation-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { useADSettingsStore } from '@/stores/ad-settings-store';
import { useImageEngine } from '@/stores/image-engine-store';
import { useOutputAspect } from '@/stores/output-aspect-store';
import { putMedia } from '@/lib/media-store';

const DINER = "Shot 1A's camera is pressed against the west window — half the frame is the street. Put camera 1A at the south end of the diner, in the middle of the room (about 2.5 m across, 1 m from the south wall), aim it at the middle of Maya, Sal, DEKE, WALT and JUNE, lens 18 mm. Use the tools, then describe what the shot sees.";
const PAID = ['makeShotPicture', 'generateImage', 'makeSegment', 'editPicture', 'composeShotPicture', 'generateVoice', 'generateMusic', 'makeLineRead'];
const block = (tool: string, args: Record<string, unknown> = {}) => '```ad-action\n' + JSON.stringify({ tool, args }) + '\n```';
/** Runs the real loop on scripted replies. */
async function loop(words: string, replies: string[]) {
    const turns: ADLoopTurn[] = [{ role: 'user', content: words }];
    const cards: string[] = [];
    let n = 0;
    useADConversationStore.setState({ turns: turns as never, jobProjectId: null, shotFocus: null } as never);
    const io: ADLoopIO = {
        askModel: async () => replies[n++] ?? 'Which one?', addTurn: (t) => turns.push(t), getTurns: () => turns,
        onApproval: (o) => { cards.push(o.tool); }, shouldStop: adStopRequested, wait: async () => {},
    };
    return { end: await runADLoop(io), turns, cards };
}

describe('H-1 — a shot / storyboard / coverage card is a canvas card, never a Bible card', () => {
    const app = { cards: ['Maya', 'Sal', 'Bay Diner'] };
    it.each(["Shot 1A's picture is placed on its Storyboard card.", "The picture is on shot 1A's card.", "The new take is on shot 1B's card.",
        'The Storyboard card for 1A shows it.', 'The Coverage card for 1A has the new lens.', "The picture is on Maya's card."])('passes: %s', (s) => {
        expect(checkGrounded(s, [], app)).toBeUndefined();
    });
    it('a made-up Bible card is still caught', () => {
        expect(checkGrounded('The picture is on the Symphony Hall card.', [], app)?.reason).toMatch(/Symphony Hall/);
        expect(checkGrounded('The Storyboard Story Bible card is done.', [], app)?.reason).toMatch(/Storyboard/);
    });
});

describe('P-2 — a made picture that did not land: the free fetch, never a new paid make', () => {
    let id = '';
    let asks = 0;
    let lands = true;
    const onMake = (e: Event) => {
        asks++;
        const shotId = (e as CustomEvent<{ shotId: string }>).detail.shotId;
        const say = (detail: object) => window.dispatchEvent(new CustomEvent('storytown:shot-picture-result', { detail: { shotId, ...detail } }));
        if (!lands) { say({ ok: false, message: "The picture was made but couldn't be downloaded: could not reach x. Try again downloads it again without making a new one." }); return; }
        const key = `shot-img:${shotId}:${asks}`;
        void putMedia(key, new Blob([new Uint8Array(4096).fill(137)], { type: 'image/png' })).then(() => {
            useProjectStore.getState().updateShotRow(shotId, { media: { imageRef: key } } as never);
            useMadePending.setState({ pictures: {} });
            say({ ok: true });
        });
    };
    const said = (content: string) => useADConversationStore.setState({ turns: [{ role: 'user', content }], jobProjectId: null, shotFocus: null } as never);
    const model = (args: Record<string, unknown>) => executeADTool({ tool: 'makeShotPicture', args }, { fromModel: true });
    beforeEach(() => {
        vi.stubGlobal('createImageBitmap', async () => ({ width: 1600, height: 900, close: () => {} })); // the fake file "opens"
        asks = 0; lands = true; compose.mockClear();
        window.history.pushState({}, '', '/storyboard');
        window.addEventListener('storytown:make-shot-picture', onMake);
        const st = useProjectStore.getState();
        st.newProject('Maya Test');
        id = st.addShotRow(st.addScene('INT. DINER - NIGHT').id, 'Maya waits').id;
        useOutputAspect.getState().setAspect('16:9');
        useImageEngine.getState().setEngine('text-to-image', 'fal-nano-banana|nano-banana-2');
        useADSettingsStore.getState().setApprovalMode(String(useProjectStore.getState().project!.id), 'manual');
        keepPending('pictures', id, { projectId: 'p', image: { url: 'https://x/y.png', provider: 'x', model: '', promptUsed: '', timestamp: 1 } }, new Error('could not reach x'), false);
        beginADMove();
        said('Make the storyboard picture for shot 1A.');
    });
    afterEach(() => { vi.unstubAllGlobals(); window.removeEventListener('storytown:make-shot-picture', onMake); useMadePending.setState({ pictures: {}, videos: {} }); });

    it('makeShotPicture for that shot = the card\'s Try again: no card, no Prompt Composer, says nothing was spent', async () => {
        const o = await model({ shot: '1A' });
        expect(o.status, JSON.stringify(o)).toBe('done');
        if (o.status === 'done') { expect(o.result.ok, o.result.message).toBe(true); expect(o.result.message).toMatch(/already made for .*nothing was spent/i); }
        expect(asks).toBe(1);
        expect(compose).not.toHaveBeenCalled();
    });
    it('"scene 1" + "setup 1A" is the same free fetch', async () => {
        expect((await model({ scene: '1', setup: '1A' })).status).toBe('done');
    });
    it('after the fetch lands, a paid make of that shot in the same message is refused', async () => {
        await model({ shotId: id });
        const o = await model({ shotId: id });
        expect(o.status).toBe('error');
        if (o.status === 'error') expect(o.result.message).toMatch(/already worked in this request/);
        expect(asks).toBe(1);
    });
    it('a new paid one nobody asked for is refused in plain words, same turn and next turn', async () => {
        for (const words of ['Make the storyboard picture for shot 1A.', 'Try again.', "Don't make a new one, just try again."]) {
            beginADMove(); said(words);
            const o = await model({ shotId: id, newOne: true });
            expect(o.status, words).toBe('error');
            if (o.status === 'error') expect(o.result.say).toMatch(/already made and paid for.*Fetching it again is free/);
        }
        expect(asks).toBe(0);
        expect(useMadePending.getState().pictures[id]).toBeDefined();
    });
    it('the director asks for a new one → the pay card as today; the kept picture stays until the yes', async () => {
        said('Make a new one instead for shot 1A.');
        const o = await model({ shotId: id, newOne: true });
        expect(o.status, JSON.stringify(o)).toBe('needs-approval');
        expect(useMadePending.getState().pictures[id]).toBeDefined();
    });
    it('a fetch that fails again is loud and points at the free retry; the director sees only the plain reason', async () => {
        lands = false;
        const o = await model({ shotId: id });
        const r = o.status === 'needs-approval' ? null : o.result;
        expect(r?.ok).toBe(false);
        expect(r?.message).toMatch(/next step for shot 1A is makeShotPicture .*free, no card/);
        expect(r?.say).not.toMatch(/makeShotPicture/);
    });
    it('no picture waiting → the pay card as today', async () => {
        useMadePending.setState({ pictures: {} });
        expect((await model({ shotId: id })).status).toBe('needs-approval');
    });
    it('asksForNewOne', () => {
        for (const w of ['make a new one', 'I want a different picture', 'redo 1A']) expect(asksForNewOne(w), w).toBe(true);
        for (const w of ['try again', 'yes', 'get it without making a new one', 'not a new picture']) expect(asksForNewOne(w), w).toBe(false);
    });
});

describe('D-3 / D-4 — no unasked pay card; the job counts only what was asked', () => {
    beforeEach(() => { __resetADJobs(); endADRun(); beginADRun(); beginADMove(); });
    it.each(PAID.filter((t) => t !== 'makeLineRead'))('the diner sentence asks for no %s', (t) => expect(unaskedSpend(t, DINER)).toBeTruthy());
    it('"make the picture for 1A" and the usual paid asks still go through', () => {
        expect(unaskedSpend('makeShotPicture', 'make the picture for 1A')).toBeNull();
        expect(unaskedSpend('makeShotPicture', 'Make the first frame of 1A')).toBeNull();
        expect(unaskedSpend('makeSegment', 'Make shot 1B on Kling')).toBeNull();
        expect(unaskedSpend('makeSegment', "Now shot 1B's video")).toBeNull();
        expect(unaskedSpend('makeSegment', 'Now shot 1B.')).toBeNull();
        expect(unaskedSpend('editPicture', 'Fix the sign in 1A')).toBeNull();
        expect(unaskedSpend('generateMusic', 'Give me a sad piano score')).toBeNull();
    });
    it('the diner turn: the picture call is held — no pay card, not a job step, offered in words', async () => {
        const r = await loop(DINER, [block('makeShotPicture', { shot: '1A' }), 'The shot sees the counter. Want me to make a picture of it?']);
        expect(r.cards).toEqual([]);
        expect(r.turns.some((t) => t.step?.startsWith('Spend check'))).toBe(true);
        expect(jobOf(currentADMove())?.steps.some((s) => s.tool === 'makeShotPicture') ?? false).toBe(false);
    });
    it('a plan that lists the unasked picture: it is left out of the plan and the count', async () => {
        const steps = [{ tool: 'moveCoverageCamera', what: 'move 1A' }, { tool: 'setShotCamera', what: 'lens 18' }, { tool: 'makeShotPicture', what: 'make the picture' }];
        await loop(DINER, [block('planJob', { steps }), 'Which 1A do you mean?']);
        const job = jobOf(currentADMove())!;
        expect(job.steps.map((s) => s.tool)).toEqual(['moveCoverageCamera', 'setShotCamera']);
        for (const s of job.steps) s.state = 'done';
        expect(jobLine(job)).toBe('Job · 2 of 2 steps done');
        expect(askedPlanSteps(steps, 'Move 1A, lens 18, then make its picture').dropped).toEqual([]);
    });
    it('a plan of ONLY unasked paid steps makes no job', async () => {
        const r = await loop(DINER, [block('planJob', { steps: [{ tool: 'makeShotPicture', what: 'x' }] }), 'Shall I?']);
        expect(jobOf(currentADMove())?.steps ?? []).toEqual([]);
        expect(r.turns.some((t) => t.step?.includes("you didn't ask for it"))).toBe(true);
    });
});

describe('D-2 — an asked lens is set by a step the director sees', () => {
    const moved = { tool: 'moveCoverageCamera', ok: true, message: 'Camera 1A now stands by the South side.' };
    it('moving the camera alone does not set the lens → the app names setShotCamera', () => {
        expect(namedActionNotRun(DINER, [moved])).toBe('setShotCamera');
        expect(namedActionNotRun(DINER, [moved, { tool: 'setShotCamera', ok: true, message: 'That shot now reads as: Wide single, low.' }])).toBe('setShotCamera');
    });
    it('the step that says 18mm (or a failed try) settles it; no lens asked, a question, or no camera step → nothing', () => {
        expect(namedActionNotRun(DINER, [moved, { tool: 'setShotCamera', ok: true, message: 'That shot now reads as: Wide single, eye level, static, 18mm.' }])).toBeNull();
        expect(namedActionNotRun(DINER, [moved, { tool: 'setShotCamera', ok: false, message: 'no' }])).toBeNull();
        expect(namedActionNotRun('Put camera 1A at the south end', [moved])).toBeNull();
        expect(namedActionNotRun('Is camera 1A on a lens 18 mm?', [moved])).toBeNull();
        expect(namedActionNotRun('Make a portrait with a 50mm lens look', [{ tool: 'generateImage', ok: true, message: 'Made.' }])).toBeNull();
    });
    it('in the loop: sent back once; a second miss → the app says it did not run', async () => {
        endADRun(); beginADRun(); beginADMove();
        const said: ADLoopTurn[] = [{ role: 'user', content: DINER }, { role: 'user', hidden: true, content: '[studio] moveCoverageCamera done: Camera 1A now stands by the South side.' }];
        let n = 0;
        const io: ADLoopIO = { askModel: async () => { n++; return 'From there the shot sees the counter and the stools.'; }, addTurn: (t) => said.push(t), getTurns: () => said, onApproval: () => {}, shouldStop: adStopRequested, wait: async () => {} };
        await runADLoop(io);
        expect(n).toBe(2);
        expect(said.some((t) => t.hidden && /Call setShotCamera with that shot and lens "18"/.test(t.content))).toBe(true);
        expect(said.at(-1)!.content + said.map((t) => t.content).join()).toMatch(/I didn't run "Change a shot's camera"/);
    });
    it('the real tool sets 18mm and says so — also when it is already 18mm', async () => {
        const st = useProjectStore.getState();
        st.newProject('Lens');
        const row = st.addShotRow(st.addScene('INT. DINER - NIGHT').id, 'Maya waits').id;
        for (let i = 0; i < 2; i++) {
            const o = await executeADTool({ tool: 'setShotCamera', args: { shot: row, lens: '18' } });
            expect(o.status, JSON.stringify(o)).toBe('done');
            if (o.status === 'done') { expect(o.result.ok, o.result.message).toBe(true); expect(o.result.message).toMatch(/18mm/); }
        }
        expect(useProjectStore.getState().project!.shotRows.find((r) => r.id === row)!.focalLength).toBe('18mm');
    });
});

describe('D-1 — the floor plan says where each side is', () => {
    it('North is y = the top, South is y = the bottom, West is x = the left', async () => {
        const st = useProjectStore.getState();
        st.newProject('Plan');
        const scene = st.addScene('INT. DINER - NIGHT');
        st.addShotRow(scene.id, 'Maya waits');
        useScreenplayStore.setState({ document: { version: 1, conceptId: 0, title: 'Plan', lastModifiedAt: 0, hasUserEdits: true, source: 'manual',
            lines: [{ id: 'h1', type: 'scene-heading', text: 'INT. DINER - NIGHT' }, { id: 'a1', type: 'action', text: 'Maya waits.' }] } as never, isHydrated: true });
        const r = await getADTool('readFloorPlan')!.run({ scene: scene.id });
        expect(r.ok, r.message).toBe(true);
        const room = (r.data as { room: { depthM: number; widthM: number; sides: { name: string; at: string }[] } }).room;
        const at = Object.fromEntries(room.sides.map((s) => [s.name, s.at]));
        expect(at).toEqual({ North: 'y = 0', East: `x = ${room.widthM}`, South: `y = ${room.depthM}`, West: 'x = 0' });
        expect(getADTool('moveCoverageCamera')!.description).toMatch(/sides\[\]\.at/);
    });
});
