/* GPU TEST H4 (owner GPU test 2026-11-14 rows 2–3, job gpu-test-holes 2026-11-15): the AD could not LOOK at its own takes
   ("it CAN'T see video or stills") and could grab only the first or last frame. Now:
   - exportShotFrame takes which = first | middle | last, or atSec (any time) — the SAME runFrameExport → captureFrame the
     editor's playhead grab uses;
   - lookAtPicture looks at a still (MediaKey) or a made shot's frame (by time, captureFrame on the take's saved file) with
     the vision brain, through the continuity route's 'look' mode (Studio Bridge route(), llm-vision, BYOK keys from the
     body) — paid, so it asks first (paidWhen + ask, like bibleStatus lookAtAll), and changes nothing (READ_ONLY). */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import type { Segment } from '@/lib/segments';

const { grabs, looks, routed } = vi.hoisted(() => ({ grabs: [] as number[], looks: [] as { blob?: Blob; label: string; question: string }[], routed: [] as Record<string, unknown>[] }));
vi.mock('@/components/vpb/ltx/clip-ai', async (orig) => ({ ...(await orig<object>()), captureFrame: async (_src: string, at: number) => { grabs.push(at); return new Blob(['png'], { type: 'image/png' }); } }));
vi.mock('@/lib/assistant-director/ad-media-probe', () => ({ probeMediaKey: async () => ({ opens: true, durationS: 6, width: 2592, height: 1088 }) }));
vi.mock('@/lib/media-url-cache', () => ({ resolveMediaUrl: async (k: string) => `blob:test/${k}` }));
vi.mock('@/lib/assistant-director/ad-continuity', async (orig) => ({ ...(await orig<object>()),
    lookWithEye: async (ref: { blob?: Blob }, label: string, question: string) => { looks.push({ blob: ref.blob, label, question }); return { ok: true, seen: 'a dog in a red cape over the sea', answer: 'yes', message: 'Looked. Seen: a dog in a red cape over the sea Answer: yes' }; } }));
vi.mock('@/lib/studio-bridge', async (orig) => ({ ...(await orig<object>()),
    route: async (req: Record<string, unknown>) => { routed.push(req); return { provider: 'openai-llm', cost: 0.004, metadata: { text: '{"seen":"A dog in a red cape flies over the sea at sunset.","answer":"Yes, the cape is red."}' } }; } }));

import { frameTime, LAST_FRAME_EPSILON } from '@/components/vpb/muybridge-frame-export';
import { lookTime } from '@/lib/assistant-director/ad-look-tool';
import { getADTool, AD_TOOLS } from '@/lib/assistant-director/ad-tools';
import { READ_ONLY } from '@/lib/assistant-director/ad-change-check';
import { registerClipKeyReader } from '@/components/vpb/ltx/muybridge-handle';
import { useSegments } from '@/stores/segment-store';

beforeEach(() => {
    grabs.length = 0; looks.length = 0; routed.length = 0;
    useSegments.setState({ segments: [{ id: 'seg-B', trackId: 'V1', start: 0, duration: 6, job: 'text-to-video', prompt: 'dog', clipId: 'clip-B', source: {}, status: 'done' } as unknown as Segment] } as never);
    registerClipKeyReader(((id: string) => (id === 'clip-B' ? { mediaKey: 'take-B-2' } : null)) as never);
});

describe('H4 — any frame by time (the editor\'s grab)', () => {
    it('first / middle / last / atSec → the seek time in the take', () => {
        expect(frameTime('first', 6)).toBe(0);
        expect(frameTime('middle', 6)).toBe(3);
        expect(frameTime('last', 6)).toBe(6 - LAST_FRAME_EPSILON);
        expect(frameTime(2.5, 6)).toBe(2.5);
        expect(frameTime(99, 6)).toBe(6 - LAST_FRAME_EPSILON); // past the end = the last frame
        expect(lookTime('middle', undefined, 6)).toBe(3);
        expect(lookTime('first', 1.25, 6)).toBe(1.25); // atSec wins
    });

    it('exportShotFrame offers middle and atSec', () => {
        const t = getADTool('exportShotFrame')!;
        expect(t.params.find((p) => p.id === 'which')?.options).toEqual(['first', 'middle', 'last']);
        expect(t.params.some((p) => p.id === 'atSec')).toBe(true);
    });
});

describe('H4 — lookAtPicture: the AD looks at its own take', () => {
    it('is a reading tool appended LAST, paid (ask card), and changes nothing', () => {
        const t = getADTool('lookAtPicture')!;
        expect(AD_TOOLS.at(-70)?.key).toBe('lookAtPicture'); // take-reuse +1 2026-12-11 (reuseTakeRecipe); shot-lengths +1 2026-12-01 (setPrevisLength); previs-4-card +1 2026-11-30 (cablePrevisToShot); previs-3-print +2 2026-11-30 (printShotPrevis, listPrevisTakes); previs-2c +4 2026-11-30 (addPersonStep, removePersonStep, addCameraKey, removeCameraKey); previs-2-play +2 2026-11-30 (playShotInRoom, playSceneInRoom); cutout-as-take +1 2026-11-27 (lookAtTimelineFrame); coat-versions +1 2026-11-26 (setBiblePictureVersion); leftovers-ad +1 2026-11-26 (keepShotTake); muybridge-playhead +1 2026-11-26 (setPlayhead); bible-page +4 2026-11-26 (renameBibleCard, setPersonOnScreen, setLocationDetails, setLookRows); coverage-page +4 2026-11-25 (askCinematographer, useCinematographerPicks, removeGroupArea, removeGroupWalk); storyboard-doors-3 +5 2026-11-25; F-9 +switchTimeline 2026-11-24; gpu-activity appended cancelGpuJob after it, gpu-smoke-fixes-2 saveProjectToCloud, Step 2 readScriptAgain, Step 3 +11 technical-script tools, S24 +5 voice / line-read tools, AD-FIX F2 listLineReads + setApproval, Training captionTrainingClips; Long trainings +continueTraining 2026-11-19; Finish the film +finishFilm 2026-11-23; rehearsal-5 +1 2026-11-28 (setClipOn); set-viewer +2 2026-11-29 (openLocationSet, takeSetPicture); previs-1 +1 2026-11-30 (setPersonAction)
        expect(t.reads).toBe(true);
        expect(t.paidWhen?.({})).toBe(true);
        expect(t.ask?.({ segmentId: 'seg-B', which: 'middle' })).toMatch(/middle frame/);
        expect(READ_ONLY.has('lookAtPicture')).toBe(true);
    });

    it('a made shot\'s MIDDLE frame: grabbed from the take\'s saved file at half its length, then looked at', async () => {
        const r = await getADTool('lookAtPicture')!.run({ segmentId: 'seg-B', question: 'is the cape red?' });
        expect(r.ok).toBe(true);
        expect(grabs).toEqual([3]);
        expect(looks[0].blob).toBeInstanceOf(Blob);
        expect(looks[0].label).toMatch(/take at 3\.00 s of 6\.00 s \(2592×1088\)/);
        expect(looks[0].question).toBe('is the cape red?');
        expect(r.message).toMatch(/Seen: a dog in a red cape/);
    });

    it('a shot not made yet / a display URL → refused, nothing looked at', async () => {
        useSegments.setState({ segments: [{ id: 'seg-C', trackId: 'V1', start: 0, duration: 2, job: 'text-to-video', prompt: 'x', source: {}, status: 'idle' } as unknown as Segment] } as never);
        expect((await getADTool('lookAtPicture')!.run({ segmentId: 'seg-C' })).ok).toBe(false);
        expect((await getADTool('lookAtPicture')!.run({ mediaKey: 'blob:http://x/1' })).ok).toBe(false);
        expect(looks).toHaveLength(0);
    });

    it('the route\'s look mode: ONE picture + the question through the Studio Bridge (llm-vision), answer as plain words', async () => {
        const { POST } = await import('@/app/api/continuity-check/route');
        const res = await POST(new NextRequest('http://localhost/api/continuity-check', { method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ mode: 'look', pictures: [{ label: 'Shot B take 2', dataUrl: 'data:image/jpeg;base64,AAAA' }], context: 'is the cape red?', llmKeys: { openaiKey: 'sk-test-0000' } }) }));
        expect(res.status).toBe(200);
        const j = await res.json();
        expect(j.seen).toMatch(/red cape/);
        expect(j.answer).toMatch(/red/);
        expect(routed[0]).toMatchObject({ capability: 'llm-vision' });
        expect(String(routed[0].system)).toMatch(/LOOKING at one picture/);
        expect(JSON.stringify(routed[0].messages)).toMatch(/is the cape red\?/);
    });
});
