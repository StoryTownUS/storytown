/* LOCK — AD-FIX F1 (Klotho rerun 2, 2026-11-17): the storyboard picture path through the AD works end to end.
   Stand-in for "Klotho Rerun 2": a narrator who is a voice only (Voice Over), CONDUCTOR + ORCHESTRA present on the
   technical script's lines (the scene's old cast list holds ONLY the narrator), no Bible pictures yet.
     (a) the voice-only narrator never stops the picture; the scene's people come from the 'present' lines (KR-2)
     (b) missing Bible pictures → a plain refusal with the exact retry, no card, nothing asked of the storyboard (H4)
     (c) goAhead:true / anyway:"yes" → the card names the missing ones → Go ahead → the picture is asked for (KR-9)
     (d) size "smallest" / "1K" → the card + the request are 1584×672; a size the engine lacks → refusal (H8)
     (e) "Shot 1A of scene 1" is found from /muybridge — the refusal names it, says open the storyboard (KR-13, KR-11)
     (f) a refused run (even after Go ahead) leaves the shot unchanged: the Composer never runs (KR-11)
     (h) F4: off the storyboard the tool opens it itself (same navigator as openSection) → the card, one ask (H7)
     (g) the card shows the Prompt Composer's text, never the AD's own paragraph (KR-12)
   No paid calls: the "storyboard" is a fake window that records each picture request. */

import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const COMPOSED = 'The CONDUCTOR lifts his baton before the ORCHESTRA in the great hall.';
const composeSpy = vi.fn(async (_id: string) => ({ ok: true, text: COMPOSED, wrote: true }));

vi.mock('@/lib/providerStore', async (orig) => ({ ...(await orig<object>()), getProviderConfig: () => ({ falKey: 'f-key' }), getUserApiKey: () => undefined }));
vi.mock('@/stores/screenplay-store', () => ({ useScreenplayStore: { getState: () => ({ document: { lines: [] } }) } }));
vi.mock('@/lib/shot-description/write', () => ({
    pictureGateStop: async () => ({ ok: true, text: COMPOSED }),
    composeForPicture: (id: string) => composeSpy(id),
    shotDescriptionState: async () => ({ state: 'fresh' }),
}));
vi.mock('@/lib/assistant-director/ad-continuity', () => ({ checkShotContinuity: async () => ({ message: '', issues: [] }), autoLine: (r: { message: string }) => r.message }));
vi.mock('@/lib/coverage/shot-references', () => ({ STALE_CROP_WORDS: 'stale', shotSentRefs: () => null, shotCoverageLine: () => null }));

import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { shotPictureArgs } from '@/lib/assistant-director/ad-shot-picture';
import { registerADNavigator } from '@/lib/assistant-director/ad-page-wait';
import { pictureCastStop } from '@/lib/coverage/scene-check';
import { filmPictureSize, shotPictureSizePin } from '@/lib/image-tools/picture-cell';
import { useProjectStore } from '@/stores/project-store';
import { useADSettingsStore } from '@/stores/ad-settings-store';
import { useOutputTarget } from '@/stores/output-target-store';
import { useOutputAspect } from '@/stores/output-aspect-store';
import { useImageEngine } from '@/stores/image-engine-store';
import { putMedia } from '@/lib/media-store';

const NB2 = { providerId: 'fal-nano-banana', modelId: 'nano-banana-2', modelName: 'Nano Banana 2' };
const w = globalThis as unknown as { window?: unknown };
let asks: { shotId: string; size: string | undefined }[] = [];

function fakeWindow(pathname: string) {
    const target = new EventTarget();
    Object.assign(target, { location: { pathname, search: '' } });
    target.addEventListener('storytown:make-shot-picture', (e: Event) => {
        const id = (e as CustomEvent<{ shotId: string }>).detail.shotId;
        asks.push({ shotId: id, size: shotPictureSizePin(id) });
        const key = `shot-img:${id}:${Date.now()}`;
        void putMedia(key, new Blob([new Uint8Array(4096).fill(137)], { type: 'image/png' })).then(() => {
            useProjectStore.getState().updateShotRow(id, { media: { imageRef: key } } as never);
            target.dispatchEvent(Object.assign(new Event('storytown:shot-picture-result'), { detail: { shotId: id, ok: true } }));
        });
    });
    w.window = target;
}

/** "Klotho Rerun 2" in miniature. `placed` = who has a spot on the floor plan. */
function klotho(placed: string[] = ['conductor', 'orchestra']): { shotId: string; sceneId: string } {
    const st = useProjectStore.getState();
    st.newProject('Klotho Rerun 2');
    const scene = st.addScene('INT. LARGE GLORIOUS SYMPHONY HALL - NIGHT');
    const row = useProjectStore.getState().addShotRow(scene.id, 'The conductor raises his baton');
    const p = useProjectStore.getState().project!;
    const ch = (id: string, name: string) => ({ id, name, type: 'character', description: '' });
    useProjectStore.setState({
        project: {
            ...p,
            bibleEntities: [ch('auto-voice-over', 'Voice Over'), ch('conductor', 'CONDUCTOR'), ch('orchestra', 'ORCHESTRA'),
                { id: 'hall', name: 'Large Glorious Symphony Hall', type: 'location', description: '' }],
            scenes: p.scenes.map((s) => s.id !== scene.id ? s : {
                ...s,
                characterIds: ['auto-voice-over'], // KR-2: the old cast list held only the narrator
                techLines: [
                    { id: 't1', kind: 'action', text: 'The conductor raises his baton.', sourceLineIds: [], presence: { conductor: 'present', orchestra: 'present' } },
                    { id: 't2', kind: 'dialogue', speaker: 'auto-voice-over', text: 'Music was his life.', sourceLineIds: [], presence: { 'auto-voice-over': 'voice' } },
                ],
            }),
            shotRows: p.shotRows.map((r) => r.id !== row.id ? r : { ...r, characterIds: ['auto-voice-over', 'conductor', 'orchestra'], locationId: 'hall' }),
            coverage: {
                [scene.id]: {
                    sceneId: scene.id, setups: [], lines: [],
                    actorPositions: Object.fromEntries(placed.map((id, i) => [id, { id, x: 2 + i, y: 3, facingDeg: 90 }])),
                },
            },
        } as never,
    });
    useADSettingsStore.getState().setApprovalMode(String(useProjectStore.getState().project!.id), 'manual');
    return { shotId: row.id, sceneId: scene.id };
}

beforeEach(() => {
    asks = []; composeSpy.mockClear();
    useOutputTarget.getState().setTarget('1080p');
    useOutputAspect.getState().setAspect('2.39:1');
    useImageEngine.getState().setEngine('text-to-image', 'fal-nano-banana|nano-banana-2');
    fakeWindow('/storyboard');
});
afterEach(() => { delete w.window; });

const make = (args: Record<string, unknown>, approved = false) => executeADTool({ tool: 'makeShotPicture', args }, approved ? { approved: true } : {});

describe('AD-FIX F1 — the storyboard picture through the AD (Klotho stand-in)', () => {
    it('(a) the voice-only narrator never stops the picture; the scene\'s people come from the present lines', () => {
        const { sceneId } = klotho();
        expect(pictureCastStop(useProjectStore.getState().project!, sceneId)).toBeNull();
        // CONDUCTOR is not on the old cast list, but he is present on the lines → he must have a spot
        const again = klotho(['orchestra']);
        expect(pictureCastStop(useProjectStore.getState().project!, again.sceneId)).toBe('CONDUCTOR belongs to this scene but has no spot on the floor plan.');
    });

    it('(b) missing Bible pictures → a plain refusal with the exact retry; no card, no picture asked', async () => {
        klotho();
        const out = await make({ shot: '1A' });
        expect(out.status).toBe('error');
        expect(out.result.message).toMatch(/^CONDUCTOR, ORCHESTRA, Large Glorious Symphony Hall have no Bible picture yet/);
        expect(out.result.message).not.toMatch(/Voice Over/);
        expect(out.result.message).toContain('makeShotPicture { "shot": "1A", "anyway": true }');
        expect(asks).toEqual([]);
        expect(composeSpy).not.toHaveBeenCalled();
    });

    it('(c) goAhead:true / anyway:"yes" → the card names the missing ones → Go ahead → the picture is asked for', async () => {
        const { shotId } = klotho();
        expect(shotPictureArgs({ goAhead: true }).anyway).toBe(true);
        for (const k of ['anyway', 'force', 'withoutBiblePictures']) expect(shotPictureArgs({ [k]: 'true' }).anyway).toBe(true);
        expect(shotPictureArgs({ anyway: 'no' }).anyway).toBe(false);
        for (const args of [{ shot: '1A', goAhead: true }, { shot: '1A', anyway: 'yes' }]) {
            const card = await make(args);
            expect(card.status).toBe('needs-approval');
            expect(card.status === 'needs-approval' && card.prompt).toMatch(/^Make shot 1A \(“The conductor raises his baton”\) without pictures for CONDUCTOR, ORCHESTRA, Large Glorious Symphony Hall\?/);
        }
        const ran = await make({ shot: '1A', goAhead: true }, true);
        expect(ran.result.ok).toBe(true);
        expect(ran.result.message).toContain('without Bible pictures for CONDUCTOR, ORCHESTRA, Large Glorious Symphony Hall, as you chose');
        expect(asks).toEqual([{ shotId, size: undefined }]);
    });

    it('(d) size "smallest" / "1K" → card + request at 1584×672; a size the engine lacks → refused before the card', async () => {
        const { shotId } = klotho();
        expect(filmPictureSize(NB2, '1080p', '2.39:1', '1K').send).toEqual({ aspectRatio: '21:9', resolution: '1K' });
        for (const size of ['smallest', '1K']) {
            const card = await make({ shot: '1A', anyway: true, size });
            expect(card.status === 'needs-approval' && card.prompt).toContain('1584×672');
        }
        const ran = await make({ shot: '1A', anyway: true, resolution: 'smallest' }, true);
        expect(ran.result.message).toContain('at 1584×672');
        expect(asks).toEqual([{ shotId, size: '1K' }]);
        expect(shotPictureSizePin(shotId)).toBeUndefined(); // the pin rides ONE render only
        const no = await make({ shot: '1A', anyway: true, size: '0.5K' });
        expect(no.status).toBe('error');
        expect(no.result.message).toMatch(/^Nano Banana 2 makes 1584×672 at its smallest for 2\.39:1 .*— use that\?/);
        // no size asked → today's default (the film target)
        const plain = await make({ shot: '1A', anyway: true });
        expect(plain.status === 'needs-approval' && plain.prompt).toContain('3168×1344');
    });

    it('(e) "Shot 1A of scene 1" is found from /muybridge: the refusal names it and says open the storyboard — no card', async () => {
        klotho();
        fakeWindow('/muybridge');
        const out = await make({ shot: 'Shot 1A of scene 1', anyway: true });
        expect(out.status).toBe('error');
        expect(out.result.message).toMatch(/^Found shot 1A \(“The conductor raises his baton”\) on the storyboard, but I can't open the storyboard from here\. Open it \(openSection storyboard\)/);
        expect(asks).toEqual([]);
    });

    it('(h) F4: off the storyboard the tool opens it ITSELF (the openSection navigator) and goes on to the card — one ask', async () => {
        klotho();
        fakeWindow('/muybridge');
        const went: string[] = [];
        const loc = (w.window as { location: { pathname: string } }).location;
        registerADNavigator({ go: (href) => { went.push(href); loc.pathname = href; }, path: () => loc.pathname });
        try {
            const card = await make({ shot: '1A', anyway: true });
            expect(went).toEqual(['/storyboard']);
            expect(card.status).toBe('needs-approval');
            // a page that never comes up → a loud refusal, no card
            fakeWindow('/muybridge');
            registerADNavigator({ go: () => {}, path: () => '/muybridge', failed: () => 'the page threw' });
            const no = await make({ shot: '1A', anyway: true });
            expect(no.status).toBe('error');
            expect(no.result.message).toMatch(/^The Storyboard didn't open: the page threw\. Nothing was made\./);
        } finally { registerADNavigator(null); }
        const d = getADTool('makeShotPicture')!;
        expect(d.params.map((x) => x.id)).not.toContain('navigateForMe');
        expect(d.description).toMatch(/label like 1A is ALWAYS looked up by makeShotPicture directly — never via readTimeline/);
    });

    it('(f) a refused run — even after Go ahead — leaves the shot unchanged (the Composer never runs)', async () => {
        const { shotId } = klotho();
        const before = JSON.stringify(useProjectStore.getState().project!.shotRows.find((r) => r.id === shotId));
        fakeWindow('/muybridge');
        expect((await make({ shot: '1A', anyway: true }, true)).result.ok).toBe(false);
        fakeWindow('/storyboard');
        expect((await make({ shot: '1A' }, true)).result.ok).toBe(false); // missing pictures, no anyway
        klotho(['orchestra']);
        const id2 = useProjectStore.getState().project!.shotRows[0].id;
        const before2 = JSON.stringify(useProjectStore.getState().project!.shotRows[0]);
        expect((await make({ shot: '1A', anyway: true }, true)).result.message).toMatch(/CONDUCTOR belongs to this scene but has no spot/);
        expect(composeSpy).not.toHaveBeenCalled();
        expect(asks).toEqual([]);
        expect(JSON.stringify(useProjectStore.getState().project!.shotRows.find((r) => r.id === id2))).toBe(before2);
        expect(before).toBeTruthy();
    });

    it('(g) the card shows the Prompt Composer\'s text; the tool tells the AD not to write its own paragraph', async () => {
        klotho();
        const card = await make({ shot: '1A', anyway: true });
        expect(card.status === 'needs-approval' && card.prompt).toContain(`Prompt Composer: “${COMPOSED}”`);
        const d = getADTool('makeShotPicture')!.description;
        expect(d).toMatch(/do NOT write your own shot paragraph/);
        expect(d).toMatch(/from ANY page \(no readTimeline \/ Muybridge lookup needed\)/);
    });
});
