/* ═══════════════════════════════════════════════════════════════
   TAKE NO SWITCH lock (owner 2026-12-10, TAKES RULE: the result is a new take, the original stays — on the timeline too).
   Live ~19:10: every Change it result (button + AD) became Shot 1A's SHOWN take ("Take 15 · 1152 × 704" on a 1280 × 720
   shot); the next card sent the shown take → the source drifted 1280×720 → 1152×704 → … and the take-shape fit saw
   "same shape". Locks: land 2 results in a row on a 1280×720 shot → the shown take is unchanged (clip AND badge), the second
   card still sends the 1280×720 take (its recorded take, by id), the fit applies both times; the AD's result does not claim
   the timeline clip. The editor side runs the REAL vendor reducers (applyGeneratedTake + setClipTakeIndex) the applier uses.
   Mocked: no ffmpeg, no network, no paid call.
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { createInitialEditorState, type EditorState } from '../vendor/ltx-editor/frontend/views/editor/editor-state';
import { DEFAULT_LAYOUT } from '../vendor/ltx-editor/frontend/views/editor/video-editor-utils';
import * as A from '../vendor/ltx-editor/frontend/views/editor/editor-actions';
import type { Asset, TimelineClip } from '../vendor/ltx-editor/frontend/types/project-model';
import { landChangeOutput, type LandChangeDeps } from '@/components/vpb/land-change-output';
import { cardSourceTake, type CardTake } from '@/components/vpb/card-source-take';
import { takeFit } from '@/lib/shape-fit';

const SRC = { w: 1280, h: 720 };
const MADE = { w: 1152, h: 704 };
const src = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

/** Shot 1A on a timeline: one 1280×720 clip (its file's vault key = its path, so a take row's key is its path). */
function editor() {
    const asset = { id: 'a', type: 'video', path: 'k-orig', prompt: '', resolution: '', createdAt: 0, width: 1280, height: 720, duration: 5 } as Asset;
    const clip = { id: 'clip-1a', assetId: 'a', type: 'video', startTime: 0, duration: 5, trimStart: 0, trimEnd: 0, speed: 1, trackIndex: 0, asset: null } as unknown as TimelineClip;
    let s: EditorState = createInitialEditorState({ assets: [asset], bins: {}, activeTimelineId: 't',
        timelines: [{ id: 't', name: 'T', createdAt: 0, subtitles: [], tracks: [{ id: 'v1', name: 'V1', muted: false, locked: false, sourcePatched: true, kind: 'video' }], clips: [clip] }] } as unknown as EditorState['editorModel'], { ...DEFAULT_LAYOUT });
    const get = () => ({ c: s.editorModel.timelines[0].clips[0], a: s.editorModel.assets[0] });
    const shownIndex = () => { const { c, a } = get(); return c.takeIndex ?? a.activeTakeIndex ?? 0; };
    return {
        shownIndex,
        /** use-clip-ai's applier, the take part: applyGeneratedTake → (keepShown) setClipTakeIndex back to the shown take. */
        apply: (mediaKey: string, w: number, h: number, keepShown: boolean) => {
            const before = shownIndex();
            s = A.applyGeneratedTake(s, 'a', { path: mediaKey, createdAt: Date.now(), width: w, height: h }, { modelName: 'LTX 2.3 Quality', tool: 'Relight', size: `${w}×${h}` }, 'clip-1a');
            if (keepShown) s = A.setClipTakeIndex(s, 'clip-1a', before);
            return (get().a.takes?.length ?? 1) - 1;
        },
        /** the clip key reader (MuybridgeCanvasBridge): the shown take's key + size, every take with its key. */
        read: () => {
            const { a } = get();
            const i = shownIndex();
            const takes = (a.takes ?? []).map((t, n) => ({ take: n + 1, key: t.path, active: n === i, width: t.width, height: t.height }));
            const shown = a.takes?.[i] ?? a;
            return { kind: 'video', mediaKey: shown.path, savedMediaKey: shown.path, width: shown.width, height: shown.height, takes };
        },
    };
}

describe('two Change it results in a row on a 1280×720 shot', () => {
    beforeEach(async () => {
        const { useSegments } = await import('@/stores/segment-store');
        useSegments.setState({ segments: [{ id: 'seg-1a', clipId: 'clip-1a', start: 0, duration: 5, job: 'image-to-video', versions: [] } as never] });
    });

    it('shown take unchanged, the second card still sends the 1280×720 take, the fit applies both times', async () => {
        const handle = await import('@/components/vpb/ltx/muybridge-handle');
        const { useSegments } = await import('@/stores/segment-store');
        const ed = editor();
        const fitted: string[] = [];
        handle.registerClipKeyReader(() => ed.read());
        handle.registerSegmentVersionApplier(async (_clip, mediaKey, _made, _settings, opts) => ({ ok: true, takeIndex: ed.apply(mediaKey, SRC.w, SRC.h, !!opts?.keepShown) }));
        const deps: LandChangeDeps = {
            fetchBlob: async () => new Blob(['maker'], { type: 'video/mp4' }),
            cacheUrl: (k) => `cache:${k}`,
            putMediaToBin: async () => undefined,
            addSegmentVersion: handle.addSegmentVersion, // THE door, for real
            binLabel: async () => 'SC1: 1A Relight',
            say: () => {},
            readShape: async (b) => ((await b.text()) === 'maker' ? MADE : null),
            fit: async (_b, m, s) => { const f = takeFit(m, s)!; fitted.push(`${s.w}x${s.h}`); return { blob: new Blob([`${f.out.w}x${f.out.h}`], { type: 'video/mp4' }) }; },
        };
        let card: { sourceTake?: CardTake } = {};
        const sent: string[] = [];
        for (const run of [1, 2]) {
            // what buildOnModifierRun does: the card's take (recorded, by id) → its pixels = the fit's source
            const pick = cardSourceTake(handle.getClipKeyReader()!('clip-1a'), 'seg-1a', card.sourceTake);
            expect(pick && !('error' in pick)).toBe(true);
            if (!pick || 'error' in pick) return;
            if (pick.record) card = { sourceTake: pick.record };
            sent.push(`${pick.key} ${pick.measured?.width}x${pick.measured?.height}`);
            const r = await landChangeOutput({
                outUrl: 'https://v3b.fal.media/made.mp4', mediaKey: `mod-relight:p:card-1:t${run}`, fallbackLabel: 'Relight',
                tool: { key: 'relight', label: 'Relight', outputMedia: 'video' },
                shot: { segmentId: 'seg-1a', src: { w: pick.measured!.width!, h: pick.measured!.height! }, engine: 'fal-ltx-quality-effects|ltx-2-3-quality-day-to-night' },
                bin: { recipe: { tool: 'relight', params: {}, engine: 'x', timestamp: 0 }, recipeLine: 'Relight from Shot 1A' },
            }, deps);
            expect(r.ok, r.ok ? '' : r.error).toBe(true);
            expect(r.ok && r.note).toContain('1280 × 720 (made at 1152 × 704, cropped to your shot)');
            // the shown take is unchanged — the clip AND the shot's badge
            expect(ed.shownIndex()).toBe(0);
            const seg = useSegments.getState().segments[0];
            expect(seg.versions).toHaveLength(run + 1);
            expect(seg.versions!.find(v => v.id === seg.currentVersionId)?.name).toBe('Original');
        }
        handle.registerClipKeyReader(null);
        handle.registerSegmentVersionApplier(null);
        expect(sent).toEqual(['k-orig 1280x720', 'k-orig 1280x720']);
        expect(fitted).toEqual(['1280x720', '1280x720']);
    });

    it('a recorded take that is gone is a loud refusal (nothing sent), never a quiet switch to the shown one', () => {
        const ed = editor();
        ed.apply('k-2', 1152, 704, true);
        const pick = cardSourceTake(ed.read(), 'seg-1a', { segmentId: 'seg-1a', key: 'k-deleted' });
        expect(pick && 'error' in pick && pick.error).toMatch(/nothing was sent/i);
        // a card rewired to another shot records anew
        expect(cardSourceTake(ed.read(), 'seg-1b', { segmentId: 'seg-1a', key: 'k-orig' })).toMatchObject({ key: 'k-orig', record: { segmentId: 'seg-1b', key: 'k-orig' } });
    });
});

describe('the doors', () => {
    it('the Change it landing asks for keepShown; the applier pins the shown take back', () => {
        expect(src('src/components/vpb/land-change-output.ts')).toMatch(/addSegmentVersion\(a\.shot!\.segmentId, \{[^}]*keepShown: true \}/);
        const u = src('src/components/vpb/ltx/use-clip-ai.ts');
        expect(u).toContain('const shownBefore = clip.takeIndex ?? asset.activeTakeIndex ?? 0;');
        expect(u).toMatch(/if \(opts\?\.keepShown\) \{\s*actions\.setClipTakeIndex\(clip\.id, shownBefore\);/);
    });
    it('the card sends its recorded take (by id); the AD result never claims the timeline clip', () => {
        expect(src('src/components/vpb/MuybridgeNodeGraph.tsx')).toContain('await cardSendTake('); // card-source-take-2: the send step (wraps cardSourceTake)
        const c = src('src/lib/assistant-director/ad-change-card.ts');
        expect(c).toContain('takeClipId: segNow.clipId');
        expect(c).not.toMatch(/\{ clipId: segNow\.clipId \}/);
        expect(c).toContain('the shot also SWITCHED to it');
    });
    it('the landing check does not read takeClipId as a timeline claim', async () => {
        const { claimsIn } = await import('@/lib/assistant-director/ad-landing-check');
        const claims = claimsIn('makeToolCard', { cardId: 'c', video: { mediaKey: 'k' }, takeId: 'v', segmentId: 'seg-1a', takeClipId: 'clip-1a' });
        expect(claims.map(x => x.clipId)).toEqual([undefined]);
    });
});
